import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowUpRight, Download } from 'lucide-react'
import PageHeading from '../components/PageHeading'
import ErrorState from '../components/common/ErrorState'
import WorkComments from '../components/apps/WorkComments'
import WorkMetrics from '../components/apps/WorkMetrics'
import { useAuth } from '../contexts/useAuth'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { getClubProject, setClubProjectLike } from '../services/clubProjectApi'
import { projectAddressLabel, projectFileHref, projectImageHref, safeProjectLinkUrl } from '../utils/appProjectUrls'
import { workViewerKey } from '../utils/workViewerKey'
import '../styles/site-pages.css'
import BackLink from '../components/BackLink'

type Work = {
  id: number
  title: string
  description?: string
  madeBy?: string
  linkUrl?: string
  images?: { id: number; url: string }[]
  files?: { id: number; url: string; originalName?: string; fileSize?: number }[]
  viewCount?: number
  likeCount?: number
  commentCount?: number
  likedByMe?: boolean
}

function WorkDetail({ workId }: { workId: number }) {
  const { user, loading: authLoading } = useAuth()
  const location = useLocation()
  const [work, setWork] = useState<Work | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error' | 'notfound'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [likePending, setLikePending] = useState(false)
  const [likeError, setLikeError] = useState('')
  useDocumentTitle(work?.title)

  useEffect(() => {
    let active = true
    getClubProject(workId)
      .then((result) => {
        if (!active) return
        setWork(result)
        setLoadState('ready')
      })
      .catch((cause: { status?: number }) => { if (active) setLoadState(cause?.status === 404 ? 'notfound' : 'error') })
    return () => { active = false }
  }, [workId, attempt])

  const onCountChange = useCallback((count: number) => {
    setWork((current) => current && current.commentCount !== count ? { ...current, commentCount: count } : current)
  }, [])

  const like = async () => {
    if (!work || !user || likePending) return
    setLikePending(true)
    setLikeError('')
    try {
      const counts = await setClubProjectLike(workId, !work.likedByMe)
      setWork((current) => current?.id === workId ? { ...current, ...counts } : current)
    } catch (cause) {
      setLikeError(cause instanceof Error ? cause.message : '추천을 저장하지 못했습니다. 다시 시도해 주세요.')
    } finally { setLikePending(false) }
  }

  const link = safeProjectLinkUrl(work?.linkUrl)
  const images = (Array.isArray(work?.images) ? work.images : []).flatMap((image) => {
    const href = projectImageHref(image.url)
    return href ? [{ id: image.id, href }] : []
  })
  const files = Array.isArray(work?.files) ? work.files : []

  return (
    <div className="site-page">
      <div className="site-page-inner max-w-4xl">
        <BackLink to="/apps">작품 목록으로</BackLink>
        {loadState === 'loading' && <p role="status" className="mt-8 text-[var(--app-muted)]">작품을 불러오는 중...</p>}
        {loadState === 'notfound' && <div role="alert" className="mt-5"><PageHeading>작품을 찾을 수 없습니다.</PageHeading><p className="mt-3 text-base text-[var(--app-muted)]">삭제되었거나 주소가 잘못되었습니다. 목록에서 다른 작품을 열어 보세요.</p></div>}
        {loadState === 'error' && <ErrorState className="mt-8" title="작품을 불러오지 못했습니다." onRetry={() => { setLoadState('loading'); setAttempt((value) => value + 1) }} retryLabel="다시 불러오기" />}
        {loadState === 'ready' && work && (
          <>
            <div className="mt-5"><PageHeading>{work.title}</PageHeading></div>
            {work.madeBy?.trim() && <p className="mt-3 min-w-0 break-words text-sm font-semibold text-[var(--app-muted)]">제작자 {work.madeBy.trim()}</p>}
            <p className="mt-4 whitespace-pre-wrap break-words text-base leading-7 text-[var(--app-text)]">{work.description}</p>
            <div className="mt-5 flex flex-wrap items-center gap-4 text-sm text-[var(--app-muted)]">
              <WorkMetrics work={work} />
              {user ? (
                <button type="button" aria-pressed={Boolean(work.likedByMe)} disabled={likePending} onClick={like} className="apple-action-secondary min-h-11 px-4 text-sm">{likePending ? '저장 중…' : work.likedByMe ? '추천 취소' : '추천하기'}</button>
              ) : !authLoading && <Link to="/login" state={{ from: location }} className="font-semibold text-[var(--app-accent-text)] underline">추천하려면 로그인</Link>}
            </div>
            {likeError && <p role="alert" className="ui-error mt-3">{likeError}</p>}
            {link && <div className="flex flex-wrap items-baseline gap-3"><a href={link} target="_blank" rel="noreferrer" className="apple-action-primary mt-6 inline-flex min-h-11 items-center gap-2 px-5 text-sm">작품 열기 <ArrowUpRight size={16} aria-hidden="true" /></a><span className="break-all text-sm text-[var(--app-muted)]">{projectAddressLabel(work.linkUrl)}</span></div>}
            {images.length > 0 && <section aria-label="작품 사진" className="mt-7 grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
              {images.map(({ id, href }, index) => (
                <a key={id} href={href} target="_blank" rel="noreferrer" aria-label={`${work.title} 사진 ${index + 1} 크게 보기`}
                  className={`min-w-0 overflow-hidden rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-accent)] ${index === 0 ? 'col-span-full aspect-video' : 'aspect-[4/3]'}`}>
                  <img src={href} alt={`${work.title} 사진 ${index + 1}`} loading={index === 0 ? 'eager' : 'lazy'} decoding="async"
                    className="block size-full object-contain" />
                </a>
              ))}
            </section>}
            {files.length > 0 && <section aria-label="배포 파일" className="mt-7 flex flex-wrap gap-2">
              {files.map((file) => {
                const href = projectFileHref(file.url)
                return href !== '#' && <a key={file.id} href={href} className="apple-action-secondary inline-flex min-h-11 max-w-full items-center gap-2 px-4 text-sm"><Download size={15} aria-hidden="true" /><span className="min-w-0 truncate">{file.originalName || '배포 파일'}</span></a>
              })}
            </section>}
            <WorkComments workId={workId} onCountChange={onCountChange} />
          </>
        )}
      </div>
    </div>
  )
}

export default function WorkDetailPage() {
  const { workId } = useParams()
  const { user, loading } = useAuth()
  if (!workId || !/^[1-9]\d*$/.test(workId) || !Number.isSafeInteger(Number(workId))) {
    return <div className="site-page"><div className="site-page-inner max-w-4xl"><BackLink to="/apps">작품 목록으로</BackLink><div role="alert" className="mt-5"><PageHeading>작품을 찾을 수 없습니다.</PageHeading><p className="mt-3 text-base text-[var(--app-muted)]">삭제되었거나 주소가 잘못되었습니다. 목록에서 다른 작품을 열어 보세요.</p></div></div></div>
  }
  if (loading && !user) return <div className="site-page"><p role="status" className="site-page-inner">로그인 상태를 확인하는 중...</p></div>
  return <WorkDetail key={`${workId}:${workViewerKey(user)}`} workId={Number(workId)} />
}
