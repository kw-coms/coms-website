import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import MemberLink from '../../components/MemberLink'
import { useModalFocus } from '../../hooks/useModalFocus'
import { ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react'
import { photoUrl, type AlbumPhoto } from '../../services/albumApi'

const SWIPE_PX = 50

/** Full-size viewer: arrow keys and swipes move, Escape closes, focus returns to the grid. */
export default function PhotoViewer({ photos, index, canDelete, onStep, onClose, onDelete }: {
  photos: AlbumPhoto[]
  index: number
  canDelete: (photo: AlbumPhoto) => boolean
  /** One photo on (1) or back (-1); at either end nothing happens. */
  onStep: (step: number) => void
  onClose: () => void
  onDelete: (photo: AlbumPhoto) => void
}) {
  const photo = photos[index]
  const closeRef = useRef<HTMLButtonElement>(null)
  const touchStart = useRef<number | null>(null)
  const viewer = useModalFocus(true, onClose, { initialFocusRef: closeRef })
  // The key handler is registered once; it reads the latest callback from here.
  const latest = useRef(onStep)
  useEffect(() => { latest.current = onStep })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      const at = document.activeElement
      // An arrow button that turned disabled leaves the focus on the page; a question over the photo has it itself.
      if (step && (at === document.body || viewer.current?.contains(at))) latest.current(step)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [viewer])

  if (!photo) return null
  const date = new Date(photo.createdAt).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })
  // Outside the page: a layer inside it stays under the site header, which then covers the buttons at the top.
  return createPortal(
    <div
      ref={viewer}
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
        if (Math.abs(delta) >= SWIPE_PX) onStep(delta < 0 ? 1 : -1)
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
        <button type="button" className="album-viewer-nav is-prev" onClick={() => onStep(-1)} disabled={index === 0} aria-label="이전 사진">
          <ChevronLeft size={26} aria-hidden="true" />
        </button>
        <img key={photo.id} src={photoUrl(photo.id, 'image')} alt={photo.uploaderName ? `${photo.uploaderName}님이 올린 사진` : `사진 ${index + 1}`} className="album-viewer-image" />
        <button type="button" className="album-viewer-nav is-next" onClick={() => onStep(1)} disabled={index === photos.length - 1} aria-label="다음 사진">
          <ChevronRight size={26} aria-hidden="true" />
        </button>
      </div>
      <p className="album-viewer-meta">{photo.uploaderName ? <><MemberLink profileId={photo.uploaderProfileId} name={photo.uploaderName} generation={photo.uploaderGeneration} dense /> · {date}</> : date}</p>
    </div>,
    document.body,
  )
}
