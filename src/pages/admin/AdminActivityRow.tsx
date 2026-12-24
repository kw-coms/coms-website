import { Link } from 'react-router-dom'
import type { ActivityRecord } from '../../features/activityLog/activityForm'

const statusNames: Record<string, string> = { PLANNED: '예정', CONFIRMED: '확정', LIVE: '진행 중', DONE: '완료' }

export default function AdminActivityRow({ item, photoCount, categories, onDelete }: {
  item: ActivityRecord & { categoryName?: string }
  photoCount: number
  categories: { key?: string; name: string }[]
  onDelete: (item: ActivityRecord) => void
}) {
  const categoryName = categories.find((category) => category.key === item.category)?.name || item.categoryName || item.category

  return (
    <article className="shape-cut-sm border border-[var(--app-hairline)] bg-black/5 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-[var(--theme-body-dark)]">{item.title}</p>
          <p className="text-xs text-[var(--theme-body-muted)]">
            {item.kind === 'SCHEDULE' ? '일정' : '활동'} · {categoryName} · {item.dateLabel || item.eventDate || '날짜 미정'}
            {item.endDate && item.endDate !== item.eventDate && ` ~ ${item.endDate}`}
            {photoCount > 0 && ` · 사진 ${photoCount}장`}
            {(item.fileInfos?.length ?? 0) > 0 && ` · 첨부 ${item.fileInfos.length}개`}
          </p>
          <span className="mt-1 inline-block rounded border border-[var(--app-hairline)] px-2 py-0.5 text-xs font-semibold">{statusNames[item.resolvedStatus || ''] || '상태 확인 중'}{item.showOnTimeline ? ' · 방문자에게 공개' : ' · 회원만'}</span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Link to={`/activity-log?edit=${item.id}`} state={{ back: '/admin?tab=activities' }} className="text-xs font-semibold text-[var(--app-accent-text)] transition hover:underline">수정</Link>
          <button
            type="button"
            onClick={() => onDelete(item)}
            className="text-xs font-semibold text-[var(--verdict-wrong)] transition hover:underline"
          >
            삭제
          </button>
        </div>
      </div>
    </article>
  )
}
