import type { CSSProperties } from 'react'
import { Download, RefreshCw, Search } from 'lucide-react'
import { memberLabel } from '../../utils/memberProfile'
import { ListSelect } from '../common/ListTools'
import { downloadUrl } from '../../services/archiveApi'
import { richBodyToPlainText } from '../richEditor/renderRichBody'
import { CategorySegment } from './CategorySegment'
import { ARCHIVE_CATEGORIES, ARCHIVE_VISIBILITY_LABELS, archiveAttachments, archiveFileSize, categoryLabel, clickableCell, formatDate, formatSize, openRowWithKeyboard } from './archiveUtils'
import type { ArchiveVisibility } from '../../services/archiveApi'

const ARCHIVE_SORT_OPTIONS = [
  { value: 'default', label: '기본 순서' },
  { value: 'newest', label: '최신순' },
  { value: 'oldest', label: '오래된순' },
  { value: 'name', label: '이름순' },
  { value: 'size', label: '큰 파일순' },
  { value: 'views', label: '조회순' },
  { value: 'upvotes', label: '추천순' },
]

// The edge cover of .coms-scroll-x must match the card this table sits on; a layout rule sets it to the page colour for board shells.
const SCROLL_COVER = { '--scroll-cover': 'var(--app-surface)' } as CSSProperties

export function ArchiveListView({
  activeCategory,
  onCategoryChange,
  categoryCounts,
  searchQuery,
  onSearchChange,
  filteredFiles,
  sortKey,
  onSortChange,
  notice,
  error,
  onReload,
  loading,
  visibleFiles,
  total,
  canLoadMore,
  loadMore,
  onOpenFile,
}: {
  activeCategory: string
  onCategoryChange: (value: string) => void
  categoryCounts: Record<string, number>
  searchQuery: string
  onSearchChange: (value: string) => void
  filteredFiles: unknown[]
  sortKey: string
  onSortChange: (value: string) => void
  notice: string
  error: string
  onReload: () => void
  loading: boolean
  visibleFiles: any[]
  total: number
  canLoadMore: boolean
  loadMore: () => void
  onOpenFile: (file: any) => void
}) {
  return (
    <>
      <div className="apple-control-strip flex flex-col gap-3 px-4 py-4 sm:px-7 lg:flex-row lg:items-center lg:justify-between">
        <CategorySegment
          value={activeCategory}
          onChange={onCategoryChange}
          items={ARCHIVE_CATEGORIES}
          counts={categoryCounts}
        />
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex min-w-0 items-center">
            <Search size={14} className="pointer-events-none absolute left-3 text-[var(--app-subtle)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="세미나, 프로젝트, 작성자 검색"
              aria-label="자료 검색"
              className="h-11 w-full rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface)] py-2 pl-8 pr-3 text-sm text-[var(--app-text)] placeholder:text-[var(--app-subtle)] outline-none transition focus:ring-2 focus:ring-[var(--app-accent)]/24 sm:h-10 sm:w-64"
            />
          </div>
          <ListSelect value={sortKey} onChange={onSortChange} options={ARCHIVE_SORT_OPTIONS} label="자료 정렬" />
          <div className="text-xs font-bold text-[var(--app-subtle)]">{filteredFiles.length}개</div>
        </div>
      </div>

      {notice && (
        <div className="mx-5 mt-5 rounded-lg border border-[var(--app-accent)]/20 bg-[#e8f3ff] px-4 py-3 text-sm font-bold text-[var(--app-accent-text)] sm:mx-7">
          {notice}
        </div>
      )}

      {error && (
        <div className="mx-5 mt-5 flex flex-col gap-3 ui-error ui-error--box sm:mx-7 sm:flex-row sm:items-center sm:justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={onReload}
            className="apple-action-secondary inline-flex min-h-10 items-center justify-center gap-2 px-3 text-sm"
          >
            <RefreshCw size={15} />
            다시 시도
          </button>
        </div>
      )}

      <div className="m-4 overflow-hidden rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:m-7">
        {loading ? (
          <>
            {/* Mobile skeleton cards */}
            <div className="grid gap-3 p-4 lg:hidden">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="apple-soft-panel p-4">
                  <span className="flex items-center gap-2">
                    <div className="skeleton h-6 w-20 rounded-full" />
                    <div className="skeleton ml-auto h-4 w-10 rounded" />
                  </span>
                  <div className="skeleton skeleton-line mt-3 w-4/5" />
                  <div className="skeleton skeleton-line mt-1 w-2/3" />
                  <div className="skeleton skeleton-line mt-3 w-1/2" />
                  <div className="mt-4 flex justify-end border-t border-[var(--app-hairline)] pt-3">
                    <div className="skeleton h-10 w-28 rounded-full" />
                  </div>
                </div>
              ))}
            </div>
            {/* Desktop skeleton table */}
            <div className="coms-scroll-x hidden overflow-x-auto lg:block" style={SCROLL_COVER}>
              <table className="apple-table w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-[var(--app-hairline)]">
                  <tr>
                    <th className="w-16 px-4 py-3">번호</th>
                    <th className="w-32 px-4 py-3">카테고리</th>
                    <th className="min-w-[12rem] px-4 py-3">제목</th>
                    <th className="w-28 px-4 py-3">크기</th>
                    <th className="w-28 px-4 py-3">작성자</th>
                    <th className="w-36 px-4 py-3">날짜</th>
                    <th className="w-36 px-4 py-3 text-right">동작</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-hairline)]">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td className="px-4 py-4"><div className="skeleton h-4 w-8 rounded" /></td>
                      <td className="px-4 py-4"><div className="skeleton h-6 w-20 rounded-full" /></td>
                      <td className="px-4 py-4">
                        <div className="skeleton h-4 w-56 rounded" />
                        <div className="skeleton mt-1 h-3 w-36 rounded" />
                      </td>
                      <td className="px-4 py-4"><div className="skeleton h-4 w-14 rounded" /></td>
                      <td className="px-4 py-4"><div className="skeleton h-4 w-16 rounded" /></td>
                      <td className="px-4 py-4">
                        <div className="skeleton h-4 w-24 rounded" />
                        <div className="skeleton mt-1 h-3 w-20 rounded" />
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="skeleton ml-auto h-9 w-24 rounded-full" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : filteredFiles.length === 0 ? (
          <div className="flex min-h-[12rem] items-center justify-center px-5 py-12 text-center text-sm font-medium text-[var(--app-muted)] sm:min-h-[14rem]">
            {searchQuery ? '검색 결과가 없습니다.' : '등록된 자료가 없습니다.'}
          </div>
        ) : (
          <>
          <div className="grid grid-cols-1 gap-3 p-4 lg:hidden">
            {visibleFiles.map((file) => {
              const open = () => onOpenFile(file)
              const attachmentCount = archiveAttachments(file).length
              return (
                <article key={file.id} className="apple-soft-panel min-w-0 p-4">
                  <button
                    type="button"
                    onClick={open}
                    className="block w-full text-left focus:outline-none focus:bg-[var(--app-surface-soft)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="rounded-full bg-[var(--app-accent-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--app-accent-text)]">
                        {categoryLabel(file.category || 'GENERAL')}
                      </span>
                      <span className="rounded-full border border-[var(--app-hairline)] px-2.5 py-1 text-[11px] font-bold text-[var(--app-subtle)]">{ARCHIVE_VISIBILITY_LABELS[(file.visibility || 'MEMBERS') as ArchiveVisibility]}</span>
                      <span className="ml-auto shrink-0 text-[11px] font-bold text-[var(--app-subtle)]">{formatSize(archiveFileSize(file))}</span>
                    </span>
                    <span className="mt-3 line-clamp-2 [overflow-wrap:anywhere] text-[15px] font-bold leading-6 text-[var(--app-text)]" title={file.title || file.originalName}>
                      {file.title || file.originalName}
                    </span>
                    {richBodyToPlainText(file.description) && (
                      <span className="mt-1 line-clamp-2 [overflow-wrap:anywhere] text-xs leading-5 text-[var(--app-muted)]">
                        {richBodyToPlainText(file.description)}
                      </span>
                    )}
                    <span className="mt-3 block break-keep text-xs font-semibold text-[var(--app-subtle)]">
                      {file.uploaderName ? memberLabel(file.uploaderName, file.uploaderGeneration) : file.uploadedBy || '-'} · {formatDate(file.uploadedAt)} · 조회 {file.viewCount ?? 0} · 추천 {file.upvotes ?? 0}
                    </span>
                  </button>
                  <div className="mt-3.5 flex justify-end border-t border-[var(--app-hairline)] pt-3.5">
                    {attachmentCount > 1 ? <button
                      type="button"
                      onClick={open}
                      className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface)] px-4 text-sm font-bold text-[var(--app-accent-text)] transition hover:bg-[var(--app-surface-elevated)]"
                    >
                      <Download size={15} />
                      첨부파일 {attachmentCount}개
                    </button> : <a
                      href={downloadUrl(file.id, file.contentVersion)}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface)] px-4 text-sm font-bold text-[var(--app-accent-text)] transition hover:bg-[var(--app-surface-elevated)]"
                    >
                      <Download size={15} />
                      다운로드
                    </a>}
                  </div>
                </article>
              )
            })}
          </div>
          <div className="coms-scroll-x hidden overflow-x-auto lg:block" style={SCROLL_COVER}>
            <table className="apple-table w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-[var(--app-hairline)]">
                <tr>
                  <th className="w-16 px-4 py-3">번호</th>
                  <th className="w-32 px-4 py-3">카테고리</th>
                  <th className="min-w-[12rem] px-4 py-3">제목</th>
                  <th className="w-28 px-4 py-3">크기</th>
                  <th className="w-28 px-4 py-3">작성자</th>
                  <th className="w-36 px-4 py-3">날짜</th>
                  <th className="w-36 px-4 py-3 text-right">동작</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-hairline)]">
                {visibleFiles.map((file) => {
                  const open = () => onOpenFile(file)
                  const attachmentCount = archiveAttachments(file).length
                  return (
                    <tr
                      key={file.id}
                      tabIndex={0}
                      role="button"
                      onClick={open}
                      onKeyDown={(event) => openRowWithKeyboard(event, open)}
                      className="cursor-pointer text-[var(--app-muted)] focus:outline-none focus:bg-[var(--app-surface-soft)]"
                    >
                      <td {...clickableCell(open)} className="cursor-pointer px-4 py-4 text-[var(--app-subtle)]">{file.id}</td>
                      <td {...clickableCell(open)} className="cursor-pointer px-4 py-4">
                        <span className="inline-flex whitespace-nowrap rounded-full bg-[var(--app-accent-soft)] px-2.5 py-1 text-xs font-bold text-[var(--app-accent-text)]">
                          {categoryLabel(file.category || 'GENERAL')}
                        </span>
                        <span className="mt-1 inline-flex whitespace-nowrap rounded-full border border-[var(--app-hairline)] px-2.5 py-1 text-xs font-bold text-[var(--app-subtle)]">{ARCHIVE_VISIBILITY_LABELS[(file.visibility || 'MEMBERS') as ArchiveVisibility]}</span>
                      </td>
                      {/* w-full + max-w-0: the title takes what the other columns leave and truncates, so a long title never pushes the download button out of the table */}
                      <td {...clickableCell(open)} className="w-full max-w-0 cursor-pointer px-4 py-4">
                        <span className="block truncate font-bold text-[var(--app-text)]" title={file.title || file.originalName}>
                          {file.title || file.originalName}
                        </span>
                        {richBodyToPlainText(file.description) && (
                          <span className="mt-0.5 block truncate text-xs text-[var(--app-subtle)]">
                            {richBodyToPlainText(file.description)}
                          </span>
                        )}
                      </td>
                      <td {...clickableCell(open)} className="cursor-pointer whitespace-nowrap px-4 py-4">{formatSize(archiveFileSize(file))}</td>
                      <td {...clickableCell(open)} className="cursor-pointer whitespace-nowrap px-4 py-4">{file.uploaderName ? memberLabel(file.uploaderName, file.uploaderGeneration) : file.uploadedBy || '-'}</td>
                      <td {...clickableCell(open)} className="cursor-pointer px-4 py-4">
                        <span className="block whitespace-nowrap">{formatDate(file.uploadedAt)}</span>
                        <span className="mt-0.5 block text-xs text-[var(--app-subtle)]">조회 {file.viewCount ?? 0} · 추천 {file.upvotes ?? 0}</span>
                      </td>
                      <td {...clickableCell(open)} className="cursor-pointer px-4 py-4 text-right">
                        <div className="flex justify-end gap-2">
                          {attachmentCount > 1 ? <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); open() }}
                            className="inline-flex min-h-9 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 font-bold text-[var(--app-accent-text)] transition hover:bg-[var(--app-surface-elevated)]"
                          >
                            <Download size={15} />
                            첨부파일 {attachmentCount}개
                          </button> : <a
                            href={downloadUrl(file.id, file.contentVersion)}
                            onClick={(event) => event.stopPropagation()}
                            className="inline-flex min-h-9 items-center justify-center gap-2 rounded-full border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 font-bold text-[var(--app-accent-text)] transition hover:bg-[var(--app-surface-elevated)]"
                          >
                            <Download size={15} />
                            다운로드
                          </a>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col items-center gap-2 border-t border-[var(--app-hairline)] px-4 py-5">
            <span className="text-xs font-bold text-[var(--app-subtle)]">
              전체 {total}개 중 {visibleFiles.length}개 표시
            </span>
            {canLoadMore && (
              <button
                type="button"
                onClick={loadMore}
                className="apple-action-secondary inline-flex min-h-11 items-center justify-center px-6 text-sm sm:min-h-10"
              >
                더 보기
              </button>
            )}
          </div>
          </>
        )}
      </div>
    </>
  )
}
