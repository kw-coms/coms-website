import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { deleteClubActivity, listClubActivities, listClubActivityCategories } from '../../services/clubActivityApi'
import { showToast } from '../../components/common/Toast'
import AdminActivityCategories from './AdminActivityCategories'
import AdminActivityRow from './AdminActivityRow'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import ErrorState from '../../components/common/ErrorState'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { useActivityAlbums } from '../../features/albums/useActivityAlbums'

export default function AdminActivities() {
  const albums = useActivityAlbums()
  const [items, setItems] = useState([])
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const loadActivities = () => {
    setLoadError('')
    listClubActivities()
      .then((data) => setItems(Array.isArray(data) ? data : []))
      .catch((err) => setLoadError(err.message || '활동 기록을 불러오지 못했습니다.'))
      .finally(() => setLoading(false))
  }

  const loadCategories = () => {
    listClubActivityCategories()
      .then((data) => setCategories(Array.isArray(data) ? data : []))
      .catch((err) => showToast({ message: err.message || '활동 분류를 불러오지 못했습니다.', tone: 'error' }))
  }

  useEffect(() => {
    let mounted = true
    Promise.all([listClubActivities(), listClubActivityCategories()])
      .then(([activityData, categoryData]) => {
        if (!mounted) return
        setItems(Array.isArray(activityData) ? activityData : [])
        setCategories(Array.isArray(categoryData) ? categoryData : [])
      })
      .catch((err) => { if (mounted) setLoadError(err.message || '활동 기록을 불러오지 못했습니다.') })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  const handleDelete = async (item) => {
    if (!(await confirmDialog({ message: `${item.title} 기록을 삭제하시겠습니까?`, tone: 'danger' }))) return
    try {
      await deleteClubActivity(item.id)
      setItems((prev) => prev.filter((entry) => entry.id !== item.id))
    } catch (err) {
      showToast({ message: err.message || '활동 기록을 삭제하지 못했습니다.', tone: 'error' })
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/activity-log?write=1" state={{ back: '/admin?tab=activities' }} className="apple-action-primary inline-flex min-h-11 items-center px-5 text-sm">활동 올리기</Link>
        <Link to="/monthly-calendar" className="apple-action-secondary inline-flex min-h-11 items-center px-4 text-sm">일정은 월별 일정에서 추가</Link>
        <button type="button" onClick={() => { setLoading(true); loadActivities() }} className="apple-action-secondary inline-flex min-h-11 items-center px-4 text-sm">새로고침</button>
      </div>

      <AdminActivityCategories
        categories={categories}
        onChanged={() => { loadCategories(); loadActivities() }}
      />

      {/* 목록이 이미 있을 때 다시 불러오기가 실패하면, 보이는 목록이 예전 것임을 알린다. */}
      {loadError && items.length > 0 && <p role="alert" className="mt-2 text-xs font-semibold text-[var(--verdict-wrong)]">{loadError}</p>}

      {loading ? (
        <SkeletonGroup label="활동 기록을 불러오는 중">
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="shape-cut-sm flex items-center justify-between gap-3 border border-[var(--app-hairline)] bg-black/5 px-4 py-3">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <Skeleton className="h-3 w-16" />
              </div>
            ))}
          </div>
        </SkeletonGroup>
      ) : loadError && items.length === 0 ? (
        <ErrorState title="활동 기록을 불러오지 못했습니다." message={loadError} onRetry={() => { setLoading(true); loadActivities() }} />
      ) : items.length === 0 ? (
        <p className="text-sm text-[var(--theme-body-muted)]">등록된 활동 기록이 없습니다.</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <AdminActivityRow
              key={item.id}
              item={item}
              photoCount={(item.imageInfos?.length ?? 0) + (albums?.get(item.id)?.photoCount ?? 0)}
              categories={categories}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}
    </div>
  )
}
