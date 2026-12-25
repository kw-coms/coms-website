import { ArchiveCategory } from '../../contract/enums'
import { enumLabels } from '../../contract/labels'
import type { ArchiveVisibility } from '../../services/archiveApi'

export const ARCHIVE_VISIBILITY_LABELS: Record<ArchiveVisibility, string> = {
  PUBLIC: '전체 공개',
  MEMBERS: '동아리원',
  OFFICERS: '임원',
  SELECTED: '지정 회원',
  GROUP: '스터디 멤버',
}

export function archiveAttachments(file) {
  return file.attachments?.length ? file.attachments : [{
    id: null,
    originalName: file.originalName,
    mimeType: file.mimeType,
    fileSize: file.fileSize,
    contentVersion: file.contentVersion,
  }]
}

export function archiveFileSize(file) {
  return archiveAttachments(file).reduce((total, attachment) => total + attachment.fileSize, 0)
}

export function formatSize(bytes) {
  if (!Number.isFinite(bytes)) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function formatDate(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function openRowWithKeyboard(event, open) {
  // Keys bubble up from anything focusable inside the row. Only a key pressed on the row
  // itself opens it; otherwise Enter on the row's download link was swallowed by
  // preventDefault and opened the detail page instead of downloading.
  if (event.target !== event.currentTarget) return
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    open()
  }
}

export function clickableCell(open) {
  return { onClick: open }
}

// Labels keyed by the canonical ArchiveFile.Category enum (drift-guarded);
// 'ALL' is a UI-only pseudo-category, not part of the contract.
export const ARCHIVE_CATEGORY_LABELS = enumLabels(ArchiveCategory, {
  [ArchiveCategory.GENERAL]: '일반 자료',
  [ArchiveCategory.ACADEMIC_JOURNAL]: '학술회지',
})

export const ARCHIVE_CATEGORIES = [
  { value: 'ALL', label: '전체' },
  { value: ArchiveCategory.GENERAL, label: ARCHIVE_CATEGORY_LABELS[ArchiveCategory.GENERAL] },
  { value: ArchiveCategory.ACADEMIC_JOURNAL, label: ARCHIVE_CATEGORY_LABELS[ArchiveCategory.ACADEMIC_JOURNAL] },
]

export const ARCHIVE_SORT_OPTIONS = [
  { value: 'default', label: '기본 순서' },
  { value: 'newest', label: '최신순' },
  { value: 'oldest', label: '오래된순' },
  { value: 'name', label: '이름순' },
  { value: 'size', label: '큰 파일순' },
  { value: 'views', label: '조회순' },
  { value: 'upvotes', label: '추천순' },
]

export const WRITABLE_ARCHIVE_CATEGORIES = ARCHIVE_CATEGORIES.filter((item) => item.value !== 'ALL')

export function categoryLabel(value) {
  return ARCHIVE_CATEGORIES.find((item) => item.value === value)?.label || '일반 자료'
}
