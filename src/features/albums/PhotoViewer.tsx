import { useEffect, useRef } from 'react'
import MemberLink from '../../components/MemberLink'
import { ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react'
import { photoUrl, type AlbumPhoto } from '../../services/albumApi'

const SWIPE_PX = 50

/** Full-size viewer: arrow keys and swipes move, Escape closes, focus returns to the grid. */
export default function PhotoViewer({ photos, index, canDelete, onIndex, onClose, onDelete }: {
  photos: AlbumPhoto[]
  index: number
  canDelete: (photo: AlbumPhoto) => boolean
  onIndex: (next: number) => void
  onClose: () => void
  onDelete: (photo: AlbumPhoto) => void
}) {
  const photo = photos[index]
  const closeRef = useRef<HTMLButtonElement>(null)
  const touchStart = useRef<number | null>(null)
  const go = (step: number) => {
    const next = index + step
    if (next >= 0 && next < photos.length) onIndex(next)
  }
  // The key handler is registered once; it reads the latest callbacks from here.
  const latest = useRef({ go, onClose })
  useEffect(() => { latest.current = { go, onClose } })

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') latest.current.onClose()
      else if (event.key === 'ArrowLeft') latest.current.go(-1)
      else if (event.key === 'ArrowRight') latest.current.go(1)
      else if (event.key === 'Tab') {
        // Two controls always stay in the dialog; keep Tab inside it.
        const focusable = Array.from(document.querySelectorAll<HTMLElement>('.album-viewer button:not([disabled])'))
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      opener?.focus?.()
    }
  }, [])

  if (!photo) return null
  const date = new Date(photo.createdAt).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })
  return (
    <div
      className="album-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`사진 ${index + 1} / ${photos.length}`}
      onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null }}
      onTouchEnd={(event) => {
        const start = touchStart.current
        touchStart.current = null
        if (start === null) return
        const delta = (event.changedTouches[0]?.clientX ?? start) - start
        if (Math.abs(delta) >= SWIPE_PX) go(delta < 0 ? 1 : -1)
      }}
    >
      <div className="album-viewer-bar">
        <span className="album-viewer-count" aria-live="polite">{index + 1} / {photos.length}</span>
        <div className="album-viewer-actions">
          {canDelete(photo) && (
            <button type="button" onClick={() => onDelete(photo)} className="album-viewer-button" aria-label="이 사진 지우기">
              <Trash2 size={18} aria-hidden="true" />
            </button>
          )}
          <button ref={closeRef} type="button" onClick={onClose} className="album-viewer-button" aria-label="닫기">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="album-viewer-stage">
        <button type="button" className="album-viewer-nav is-prev" onClick={() => go(-1)} disabled={index === 0} aria-label="이전 사진">
          <ChevronLeft size={26} aria-hidden="true" />
        </button>
        <img key={photo.id} src={photoUrl(photo.id, 'image')} alt={photo.uploaderName ? `${photo.uploaderName}님이 올린 사진` : `사진 ${index + 1}`} className="album-viewer-image" />
        <button type="button" className="album-viewer-nav is-next" onClick={() => go(1)} disabled={index === photos.length - 1} aria-label="다음 사진">
          <ChevronRight size={26} aria-hidden="true" />
        </button>
      </div>
      <p className="album-viewer-meta">{photo.uploaderName ? <><MemberLink profileId={photo.uploaderProfileId} name={photo.uploaderName} generation={photo.uploaderGeneration} dense /> · {date}</> : date}</p>
    </div>
  )
}
