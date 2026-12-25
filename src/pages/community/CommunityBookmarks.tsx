import PageHeading from '../../components/PageHeading'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bookmark } from 'lucide-react'
import { listBookmarkedPosts } from '../../services/communityApi'
import { queryKeys } from '../../services/queryKeys'
import CommunityPostRow from './CommunityPostRow'
import { useBookmarkMutation } from './useBookmarkMutation'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { useScrollReveal } from '../../hooks/useScrollReveal'
import ErrorState from '../../components/common/ErrorState'

export default function CommunityBookmarks({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate()
  const bookmarkMutation = useBookmarkMutation()
  useScrollReveal()

  const { data, isPending, error, refetch } = useQuery({
    queryKey: queryKeys.community.bookmarks(),
    queryFn: async () => {
      const result = await listBookmarkedPosts()
      return Array.isArray(result) ? result : []
    },
  })
  const posts = data ?? []

  const openPost = (post) => navigate(`/community/${post.id}`)
  const handleToggleBookmark = (post) => {
    if (bookmarkMutation.isPending) return
    bookmarkMutation.mutate(post)
  }

  return (
    <div className="min-w-0 space-y-4">
      <section data-reveal className="apple-board-shell">
        <PageHeading back={{ onClick: onBack, label: '커뮤니티' }}>내 스크랩</PageHeading>

        {error && (
          <div className="mx-4 mt-4 sm:mx-8">
            <ErrorState message={error?.message || '스크랩한 글을 불러오지 못했습니다.'} onRetry={() => void refetch()} />
          </div>
        )}

        <div className="m-4 space-y-3 sm:m-8">
          {isPending && (
            <SkeletonGroup label="스크랩한 글을 불러오는 중">
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] px-4 py-4 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                  </div>
                ))}
              </div>
            </SkeletonGroup>
          )}
          {!isPending && !error && posts.length === 0 && (
            <div className="rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] px-4 py-12 text-center text-sm font-semibold text-[var(--app-muted)]">스크랩한 글이 없습니다.</div>
          )}
          {posts.map((post) => (
            <CommunityPostRow
              key={post.id}
              post={post}
              onOpen={openPost}
              onToggleBookmark={handleToggleBookmark}
              bookmarkPending={bookmarkMutation.isPending}
            />
          ))}
        </div>
      </section>
    </div>
  )
}
