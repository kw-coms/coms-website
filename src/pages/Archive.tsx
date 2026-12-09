import PageHeading from '../components/PageHeading'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { confirmDialog } from '../components/common/ConfirmDialog'
import AuthorChangeDialog from '../components/common/AuthorChangeDialog'
import { canEditArchive } from '../utils/contentEditing'
import { useScrollReveal } from '../hooks/useScrollReveal'
import { useVisibleCount } from '../hooks/useVisibleCount'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { ArrowLeft, FileUp, FolderOpen } from 'lucide-react'
import { compareDate, compareNumber, compareText, sortedBy } from '../utils/listTools'
import { deleteFile, listFiles, voteArchiveFile, updateArchiveAuthor } from '../services/archiveApi'
import { useAuth } from '../contexts/useAuth'
import { richBodyToPlainText } from '../components/richEditor/renderRichBody'
import { ArchiveDetailView } from '../components/archive/ArchiveDetailView'
import { ArchiveListView } from '../components/archive/ArchiveListView'
import { WriteForm } from '../components/archive/WriteForm'
import { ARCHIVE_CATEGORIES, archiveFileSize, categoryLabel } from '../components/archive/archiveUtils'
import { PERMISSIONS } from '../utils/roleAccess'
import { usePermissions } from '../contexts/usePermissions'
import { showToast } from '../components/common/Toast'
import ErrorState from '../components/common/ErrorState'

export default function Archive({ onBack }: { onBack: () => void }) {
  const { user, loading } = useAuth()
  if (loading) return <div role="status" className="p-6 text-sm text-[var(--app-muted)]">자료실을 불러오는 중...</div>
  return <ArchiveContent key={`${user?.studentId || 'guest'}:${user?.role || ''}`} onBack={onBack} />
}

function ArchiveContent({ onBack }: { onBack: () => void }) {
  // 자료 상세는 /resources/:id 로 열린다 — 브라우저 뒤로가기가 자료실 목록으로 돌아오도록.
  const navigate = useNavigate()
  const { id: urlId } = useParams()
  const { user } = useAuth()
  const { permissions, can } = usePermissions()
  const [files, setFiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // A failed list load leaves files empty, which must not read as "this file does not exist".
  const [loadFailed, setLoadFailed] = useState(false)
  const [notice, setNotice] = useState('')
  const [mode, setMode] = useState('list')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [authorFile, setAuthorFile] = useState<any>(null)
  // Same query-string mirror as the notices list (replace, no extra history entries): App
  // remounts this page between /resources and /resources/:id, so without it Back from a file
  // landed on an unfiltered list. State stays the source of truth for the search box.
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') ?? '')
  const [activeCategory, setActiveCategory] = useState(() => {
    const category = searchParams.get('category')
    return ARCHIVE_CATEGORIES.some((item) => item.value === category) ? category : 'ALL'
  })
  const updateListFilter = (category, query) => {
    setActiveCategory(category)
    setSearchQuery(query)
    const params = new URLSearchParams()
    if (category !== 'ALL') params.set('category', category)
    if (query) params.set('q', query)
    try {
      setSearchParams(params, { replace: true })
    } catch {
      // Safari throws once replaceState is called 100+ times in a few seconds (a held key).
      // The filter above is already applied; only the URL misses this keystroke.
    }
  }

  useScrollReveal([files.length, loading])

  const canEdit = (file) => canEditArchive(user, file, permissions)
  const canDelete = (file) => !!user && (user.studentId === file.uploadedBy || can(PERMISSIONS.archiveDelete))

  const loadFiles = ({ showLoading = true } = {}) => {
    if (showLoading) setLoading(true)
    setError('')
    setLoadFailed(false)
    listFiles()
      .then((data) => setFiles(Array.isArray(data) ? data : []))
      .catch((err) => { setError(err.message || '자료실 목록을 불러오지 못했습니다.'); setLoadFailed(true) })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    let mounted = true
    listFiles()
      .then((data) => { if (mounted) setFiles(Array.isArray(data) ? data : []) })
      .catch((err) => { if (mounted) { setError(err.message || '자료실 목록을 불러오지 못했습니다.'); setLoadFailed(true) } })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  const filteredFiles = useMemo(() => {
    const byCategory = activeCategory === 'ALL'
      ? files
      : files.filter((f) => (f.category || 'GENERAL') === activeCategory)
    if (!searchQuery.trim()) return byCategory
    const q = searchQuery.toLowerCase()
    return byCategory.filter((f) =>
      (f.title || f.originalName || '').toLowerCase().includes(q) ||
      richBodyToPlainText(f.description).toLowerCase().includes(q) ||
      (f.uploaderName || f.uploadedBy || '').toLowerCase().includes(q) ||
      categoryLabel(f.category || 'GENERAL').toLowerCase().includes(q)
    )
  }, [activeCategory, files, searchQuery])

  // "default" is the order the server sends.
  const [sortKey, setSortKey] = useState('default')
  const sortedFiles = useMemo(() => {
    if (sortKey === 'newest') return sortedBy(filteredFiles, (a, b) => compareDate(a.uploadedAt, b.uploadedAt, 'desc'))
    if (sortKey === 'oldest') return sortedBy(filteredFiles, (a, b) => compareDate(a.uploadedAt, b.uploadedAt, 'asc'))
    if (sortKey === 'name') return sortedBy(filteredFiles, (a, b) => compareText(a.title || a.originalName, b.title || b.originalName))
    if (sortKey === 'size') return sortedBy(filteredFiles, (a, b) => compareNumber(archiveFileSize(a), archiveFileSize(b), 'desc'))
    if (sortKey === 'views') return sortedBy(filteredFiles, (a, b) => compareNumber(a.viewCount, b.viewCount, 'desc'))
    if (sortKey === 'upvotes') return sortedBy(filteredFiles, (a, b) => compareNumber(a.upvotes, b.upvotes, 'desc'))
    return filteredFiles
  }, [filteredFiles, sortKey])

  const { visible, canLoadMore, loadMore, total } = useVisibleCount(
    filteredFiles.length,
    20,
    `${activeCategory}|${searchQuery}|${sortKey}`,
  )
  const visibleFiles = sortedFiles.slice(0, visible)

  const categoryCounts = useMemo(() => {
    const counts = {
      ALL: files.length,
      GENERAL: 0,
      ACADEMIC_JOURNAL: 0,
    }
    files.forEach((file) => {
      const category = file.category || 'GENERAL'
      counts[category] = (counts[category] || 0) + 1
    })
    return counts
  }, [files])

  const handleDelete = async (id) => {
    if (!(await confirmDialog({ message: '자료를 삭제하시겠습니까?', tone: 'danger' }))) return
    setError('')
    setNotice('')
    try {
      await deleteFile(id)
      setFiles((prev) => prev.filter((f) => f.id !== id))
      if (detailFile?.id === id) navigate('/resources', { replace: true })
      setNotice('자료가 삭제되었습니다.')
    } catch (err) {
      setError(err.message || '삭제 중 오류가 발생했습니다.')
    }
  }

  const openFile = (file) => {
    // 표 행과 셀 양쪽에 클릭 핸들러가 있어 한 번의 클릭이 같은 틱에 두 번 도착한다.
    // 라우터 상태(urlId)는 아직 이전 값이므로, pushState 직후 즉시 바뀌는 location 으로 판단한다.
    const target = '/resources/' + file.id
    if (window.location.pathname === target) return
    // Remembered so "목록" on the file returns to the filtered list it was opened from.
    navigate(target, { state: { listSearch: location.search } })
  }

  // 상세 파일은 URL에서 파생된다 — 뒤로가기로 /resources 에 돌아오면 자동으로 목록.
  const routeFileId = urlId === undefined ? null : Number(urlId)
  const detailFile = routeFileId === null ? null : files.find((f) => f.id === routeFileId) ?? null
  const view = detailFile ? editingId === detailFile.id ? 'edit' : 'detail' : mode
  useDocumentTitle(detailFile ? detailFile.title || detailFile.originalName : null)

  // 없는 id 로 들어온 경우(삭제됨·오타)는 목록으로 돌려보낸다.
  useEffect(() => {
    if (loading || loadFailed || routeFileId === null) return
    if (Number.isNaN(routeFileId) || !files.some((f) => f.id === routeFileId)) {
      navigate('/resources', { replace: true })
    }
  }, [loading, loadFailed, routeFileId, files, navigate])

  const [voting, setVoting] = useState(false)
  const handleVote = async () => {
    if (!user || !detailFile || voting) return
    setVoting(true)
    try {
      const updated = await voteArchiveFile(detailFile.id, detailFile.myVote === 1 ? 0 : 1)
      setFiles((prev) => prev.map((f) => (f.id === updated.id ? { ...f, ...updated } : f)))
    } catch (err) {
      setError(err.message || '추천 중 오류가 발생했습니다.')
    } finally {
      setVoting(false)
    }
  }

  const handleSave = (savedList) => {
    const saved = Array.isArray(savedList) ? savedList : [savedList]
    if (editingId !== null) {
      setFiles(prev => prev.map(file => file.id === editingId ? saved[0] : file))
      setEditingId(null)
      showToast({ message: '자료가 수정되었습니다.' })
      return
    }
    setFiles((prev) => [...saved, ...prev])
    setError('')
    setNotice('자료가 등록되었습니다.')
    setMode('list')
  }

  const backToList = () => {
    setEditingId(null)
    setMode('list')
    if (detailFile) navigate('/resources' + (typeof location.state?.listSearch === 'string' ? location.state.listSearch : ''))
  }

  return (
    <div className="w-full space-y-4 text-[var(--app-text)]">
      {authorFile && <AuthorChangeDialog name={authorFile.uploaderName} allowMemberSelection={user?.role === 'ADMIN'} onClose={() => setAuthorFile(null)} onSave={async payload => {
        const updated = await updateArchiveAuthor(authorFile.id, payload.studentId ? { studentId: payload.studentId } : { uploaderName: payload.name })
        setFiles(prev => prev.map(file => file.id === updated.id ? updated : file))
        showToast({ message: '작성자가 변경되었습니다.' })
      }} />}
      {view === 'list' && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={onBack}
            className="page-back apple-detail-home-button w-full sm:w-auto"
          >
            <ArrowLeft size={14} />
            메인으로 돌아가기
          </button>
        </div>
      )}

      <section className="apple-board-shell">
        <div className="apple-board-hero px-5 py-6 sm:px-8 sm:py-8">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0" data-reveal>
              <span className="coms-icon coms-board-icon" aria-hidden="true"><FolderOpen size={22} strokeWidth={2} /></span>
              <PageHeading className="mt-2 text-3xl font-bold leading-tight tracking-normal sm:text-4xl">
                {view === 'write' ? '자료 등록' : view === 'edit' ? '자료 수정' : view === 'detail' ? '자료 상세' : '자료실'}
              </PageHeading>
              {view === 'list' && (
                <p className="mt-2 text-sm font-bold text-[var(--app-accent-text)]">다시 찾는 자료실</p>
              )}
              <p className="apple-copy mt-3 max-w-2xl">
                {view === 'list' ? '세미나, 프로젝트, 학술회지 자료를 카테고리와 검색으로 빠르게 다시 찾습니다.' : ''}
              </p>
            </div>
            {view === 'list' && user ? (
              <button
                type="button"
                onClick={() => setMode('write')}
                className="apple-action-primary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-sm max-md:w-full sm:min-h-10"
              >
                <FileUp size={15} />
                자료 올리기
              </button>
            ) : view !== 'list' ? (
              <button
                type="button"
                onClick={backToList}
                className="apple-action-secondary inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm max-md:w-full sm:min-h-10"
              >
                <ArrowLeft size={15} />
                목록
              </button>
            ) : null}
          </div>
        </div>

        {view === 'write' && user && (
          <div className="bg-[var(--app-surface-soft)] p-5 sm:p-7">
            <WriteForm onCancel={backToList} onSave={handleSave} />
          </div>
        )}
        {view === 'edit' && detailFile && canEdit(detailFile) && <WriteForm key={detailFile.id} initialFile={detailFile} onCancel={() => setEditingId(null)} onSave={handleSave} />}

        {view === 'list' && routeFileId !== null && loadFailed && (
          <ErrorState className="m-4 sm:m-8" title="자료를 불러오지 못했습니다." message={<>{error} <Link to="/resources" className="font-bold underline">목록으로</Link></>} onRetry={() => loadFiles()} />
        )}

        {view === 'list' && !(routeFileId !== null && loadFailed) && (
          <ArchiveListView
            activeCategory={activeCategory}
            onCategoryChange={(category) => updateListFilter(category, searchQuery)}
            categoryCounts={categoryCounts}
            searchQuery={searchQuery}
            onSearchChange={(query) => updateListFilter(activeCategory, query)}
            filteredFiles={filteredFiles}
            sortKey={sortKey}
            onSortChange={setSortKey}
            notice={notice}
            error={error}
            onReload={() => loadFiles()}
            loading={loading}
            visibleFiles={visibleFiles}
            total={total}
            canLoadMore={canLoadMore}
            loadMore={loadMore}
            onOpenFile={openFile}
          />
        )}

        {view === 'detail' && detailFile && (
          <ArchiveDetailView
            onAuthorEdit={can(PERMISSIONS.archiveAuthorChange) ? setAuthorFile : undefined}
            onEdit={canEdit(detailFile) ? () => setEditingId(detailFile.id) : undefined}
            detailFile={detailFile}
            canDelete={canDelete(detailFile)}
            canVote={!!user}
            voting={voting}
            onVote={handleVote}
            onDelete={handleDelete}
          />
        )}
      </section>
    </div>
  )
}
