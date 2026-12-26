import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ImagePlus, Loader2, Trash2, ZoomIn } from 'lucide-react'
import { showToast } from '../../components/common/Toast'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { removeMyAvatar, uploadMyAvatar, type MemberProfile } from '../../services/memberProfileApi'
import { queryKeys } from '../../services/queryKeys'
import { avatarCrop } from '../../utils/memberProfile'
import ProfileAvatar from './ProfileAvatar'

const PREVIEW = 176
const OUTPUT = 800
const MAX_FILE_BYTES = 15 * 1024 * 1024
const smallButton = 'apple-action-secondary inline-flex h-9 items-center justify-center gap-1.5 px-3.5 text-[13px] disabled:cursor-not-allowed disabled:opacity-45'
const primarySmall = 'apple-action-primary inline-flex h-9 items-center justify-center gap-1.5 px-3.5 text-[13px] disabled:cursor-not-allowed disabled:opacity-45'
const nudgeButton = 'apple-action-secondary inline-flex size-11 items-center justify-center'
// Each step moves the square 8 preview pixels; the arrow keys on the preview do the same.
const STEP = 8
const NUDGES = [
  { label: '자를 위치 왼쪽으로', icon: ArrowLeft, key: 'ArrowLeft', dx: STEP, dy: 0 },
  { label: '자를 위치 위로', icon: ArrowUp, key: 'ArrowUp', dx: 0, dy: STEP },
  { label: '자를 위치 아래로', icon: ArrowDown, key: 'ArrowDown', dx: 0, dy: -STEP },
  { label: '자를 위치 오른쪽으로', icon: ArrowRight, key: 'ArrowRight', dx: -STEP, dy: 0 },
] as const

type Picked = { url: string; image: HTMLImageElement; zoom: number; centerX: number; centerY: number }

/**
 * The photo row of "프로필 꾸미기": pick a photo, frame it (drag or arrow keys to move, the slider to zoom) and upload
 * the square as one JPEG. The browser re-encodes it, so WebP works and no camera data leaves the device; the server
 * checks and re-encodes it again. Without a photo the initials on the profile colour stand in.
 */
export default function AvatarEditor({ profile, color }: { profile: MemberProfile; color: string }) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const hintId = useId()
  const [picked, setPicked] = useState<Picked | null>(null)
  const [error, setError] = useState('')
  // The preview's blob address lives as long as that photo is picked (zooming and moving keep it).
  const pickedUrl = picked?.url
  useEffect(() => () => { if (pickedUrl) URL.revokeObjectURL(pickedUrl) }, [pickedUrl])

  const setAvatar = (avatar: MemberProfile['avatar']) => {
    queryClient.setQueryData<MemberProfile>(queryKeys.members.profile(profile.profileId), (current) => current && { ...current, avatar })
    void queryClient.invalidateQueries({ queryKey: queryKeys.members.introductions() })
  }
  const upload = useMutation({
    mutationFn: async () => uploadMyAvatar(await cropped(picked!)),
    onSuccess: (avatar) => {
      setAvatar(avatar)
      setPicked(null)
      setError('')
      showToast({ message: '프로필 사진을 바꿨어요.', tone: 'success' })
    },
    onError: (err: Error) => setError(err.message || '사진을 올리지 못했습니다.'),
  })
  const remove = useMutation({
    mutationFn: removeMyAvatar,
    onSuccess: () => {
      setAvatar(null)
      setError('')
      showToast({ message: '프로필 사진을 지웠어요.', tone: 'success' })
    },
    onError: (err: Error) => setError(err.message || '사진을 지우지 못했습니다.'),
  })

  const choose = (file: File | undefined) => {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('JPG, PNG, WebP 사진만 올릴 수 있어요.'); return }
    if (file.size > MAX_FILE_BYTES) { setError('15MB 이하의 사진을 골라 주세요.'); return }
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      setError('')
      setPicked({ url, image, zoom: 1, centerX: image.naturalWidth / 2, centerY: image.naturalHeight / 2 })
    }
    image.onerror = () => { URL.revokeObjectURL(url); setError('사진을 읽지 못했어요. 다른 사진을 골라 주세요.') }
    image.src = url
  }

  // Moves the middle of the square by a distance on screen, then keeps it on the photo.
  const move = (dx: number, dy: number) => setPicked((current) => {
    if (!current) return current
    const crop = avatarCrop(current.image.naturalWidth, current.image.naturalHeight, current.zoom, current.centerX, current.centerY)
    const scale = crop.size / PREVIEW
    const next = avatarCrop(current.image.naturalWidth, current.image.naturalHeight, current.zoom, crop.x + crop.size / 2 - dx * scale, crop.y + crop.size / 2 - dy * scale)
    return { ...current, centerX: next.x + next.size / 2, centerY: next.y + next.size / 2 }
  })
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY }
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    move(event.clientX - drag.current.x, event.clientY - drag.current.y)
    drag.current = { x: event.clientX, y: event.clientY }
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const nudge = NUDGES.find((item) => item.key === event.key)
    if (!nudge) return
    event.preventDefault()
    move(nudge.dx, nudge.dy)
  }

  const busy = upload.isPending || remove.isPending
  const crop = picked && avatarCrop(picked.image.naturalWidth, picked.image.naturalHeight, picked.zoom, picked.centerX, picked.centerY)
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <ProfileAvatar name={profile.name} color={color} src={profile.avatar?.small} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={smallButton} disabled={busy} onClick={() => input.current?.click()}>
            <ImagePlus size={15} aria-hidden="true" />{profile.avatar ? '사진 바꾸기' : '사진 올리기'}
          </button>
          {profile.avatar && (
            <button type="button" className={smallButton} disabled={busy} onClick={async () => {
              if (await confirmDialog({ title: '프로필 사진을 지울까요?', message: '지우면 이름 글자와 프로필 색으로 보여요.', confirmText: '지우기', tone: 'danger' })) remove.mutate()
            }}>
              <Trash2 size={15} aria-hidden="true" />사진 지우기
            </button>
          )}
        </div>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="프로필 사진 고르기"
          onChange={(event) => { choose(event.target.files?.[0]); event.target.value = '' }} />
      </div>

      {picked && crop && (
        <div className="mt-3 flex flex-wrap items-end gap-4 rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] p-3" role="group" aria-label="사진 자르기" aria-describedby={hintId}>
          <div tabIndex={0} role="img" aria-label="자를 위치 미리보기" aria-describedby={hintId}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
            onKeyDown={onKeyDown}
            className="relative shrink-0 cursor-grab touch-none overflow-hidden rounded-full bg-[var(--app-surface)] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--app-accent)] active:cursor-grabbing"
            style={{ width: PREVIEW, height: PREVIEW }}>
            <img src={picked.url} alt="" draggable={false} className="pointer-events-none absolute max-w-none select-none"
              style={{
                left: -crop.x * (PREVIEW / crop.size), top: -crop.y * (PREVIEW / crop.size),
                width: picked.image.naturalWidth * (PREVIEW / crop.size), height: picked.image.naturalHeight * (PREVIEW / crop.size),
              }} />
          </div>
          <div className="flex min-w-48 flex-1 flex-col gap-3">
            <p id={hintId} className="text-[13px] leading-snug text-[var(--app-muted)]">사진을 끌거나, 미리보기를 고른 뒤 화살표 키로 옮겨요. 아래 버튼으로도 옮길 수 있어요.</p>
            <div className="flex gap-1" role="group" aria-label="자를 위치 옮기기">
              {NUDGES.map(({ label, icon: Icon, dx, dy }) => (
                <button key={label} type="button" className={nudgeButton} aria-label={label} title={label} onClick={() => move(dx, dy)}>
                  <Icon size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--app-text)]">
              <ZoomIn size={15} aria-hidden="true" />확대
              <input type="range" min={1} max={4} step={0.05} value={picked.zoom} aria-label="사진 확대"
                onChange={(event) => setPicked({ ...picked, zoom: Number(event.target.value) })} className="min-w-0 flex-1 accent-[var(--app-accent)]" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primarySmall} disabled={busy} aria-busy={upload.isPending} onClick={() => upload.mutate()}>
                {upload.isPending && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}이 사진으로 저장
              </button>
              <button type="button" className={smallButton} disabled={busy} onClick={() => setPicked(null)}>취소</button>
            </div>
          </div>
        </div>
      )}
      {error && <p role="alert" className="ui-error mt-2 flex items-center gap-1.5"><AlertCircle size={14} aria-hidden="true" />{error}</p>}
    </div>
  )
}

/** The framed square at OUTPUT px as a JPEG (no metadata: a canvas keeps none). */
function cropped(picked: Picked): Promise<Blob> {
  const crop = avatarCrop(picked.image.naturalWidth, picked.image.naturalHeight, picked.zoom, picked.centerX, picked.centerY)
  const side = Math.min(OUTPUT, Math.round(crop.size))
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  const context = canvas.getContext('2d')!
  // A transparent PNG would turn black in a JPEG.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, side, side)
  context.drawImage(picked.image, crop.x, crop.y, crop.size, crop.size, 0, 0, side, side)
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('사진을 만들지 못했습니다.')), 'image/jpeg', 0.9))
}
