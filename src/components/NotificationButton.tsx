import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { getNotificationSummary, listNotifications, markAllNotificationsRead, markNotificationRead } from '../services/notificationApi'
import { useAuth } from '../contexts/useAuth'
import { SkeletonGroup, SkeletonLine } from './common/Skeleton'

// The badge needs only the summary; the list is fetched when the popover opens.
const SUMMARY_QUERY_KEY = ['app-shell', 'notifications', 'summary']
const LIST_QUERY_KEY = ['app-shell', 'notifications', 'list']

type NotificationItem = {
  id: string | number
  read?: boolean
  acceptUrl?: string
  type?: string
  noticeId?: string | number
  postId?: string | number
  commentId?: string | number
  [key: string]: unknown
}

export default function NotificationButton({ alignLeft = false, variant = 'icon' }: {
  alignLeft?: boolean
  variant?: 'icon' | string
}) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [dropdownStyle, setDropdownStyle] = useState({})
  const btnRef = useRef(null)
  const dropdownRef = useRef(null)
  // Two instances can be mounted at once (header bell + mobile menu row), so no fixed id.
  const popoverId = useId()
  const effectiveOpen = open && Boolean(user)

  const summaryQuery = useQuery({
    queryKey: SUMMARY_QUERY_KEY,
    queryFn: async () => (await getNotificationSummary())?.unreadCount || 0,
    enabled: Boolean(user),
    // Match the previous behavior: a failed fetch shows no badge, never an error UI.
    placeholderData: (previous) => previous,
  })
  const listQuery = useQuery({
    queryKey: LIST_QUERY_KEY,
    queryFn: async () => {
      const list = await listNotifications()
      return Array.isArray(list) ? list : []
    },
    enabled: effectiveOpen,
    placeholderData: (previous) => previous,
  })

  const unreadCount = summaryQuery.data ?? 0
  const items = listQuery.data ?? []

  const openNotification = async (item) => {
    try {
      await markNotificationRead(item.id)
      queryClient.setQueryData(LIST_QUERY_KEY, (prev: NotificationItem[] | undefined) => prev?.map((n) => (n.id === item.id ? { ...n, read: true } : n)))
      queryClient.setQueryData(SUMMARY_QUERY_KEY, (prev: number | undefined) => Math.max(0, (prev ?? 0) - (item.read ? 0 : 1)))
    } catch {
      // Navigation should still work if the read marker fails.
    }
    setOpen(false)
    const safeAcceptUrl = typeof item.acceptUrl === 'string' && /^https?:\/\//i.test(item.acceptUrl)
    if (safeAcceptUrl) {
      window.open(item.acceptUrl, '_blank', 'noopener,noreferrer')
      // This page stays where it is, so focus goes back to the bell (the other branches navigate).
      btnRef.current?.focus()
    } else if (item.type === 'STUDY_ACTIVITY' && item.acceptUrl === '/records') {
      navigate('/records')
    } else if (item.type === 'STUDY_ACTIVITY' && /^\/(study\/)?groups\/[1-9]\d*(\?(notice|round)=[1-9]\d*)?$/.test(item.acceptUrl || '')) {
      navigate(item.acceptUrl)
    } else if (item.type === 'STUDY_ACTIVITY' && item.acceptUrl === '/booking') {
      navigate('/booking')
    } else if (item.type === 'STUDY_ACTIVITY' && item.acceptUrl === '/rewards') {
      navigate('/rewards')
    } else if (item.type === 'DUES_REMINDER') {
      navigate('/dues')
    } else if (item.type === 'COMMUNITY_POST_DELETED') {
      navigate('/community?view=deleted')
    } else if (item.type === 'COMMUNITY_REPORT') {
      navigate('/admin?tab=community')
    } else if (item.type === 'RECRUIT_APPLICATION') {
      navigate('/admin?tab=recruit')
    } else if (item.type === 'SIGNUP_WITHOUT_ROSTER_EMAIL') {
      // The approve / reject buttons live at the top of the 명부 인증 tab.
      navigate('/admin?tab=roster')
    } else if (item.noticeId) {
      navigate(`/notices/${item.noticeId}`)
    } else if (item.postId) {
      navigate(`/community/${item.postId}${item.commentId ? `#comment-${item.commentId}` : ''}`)
    }
  }

  const readAll = async () => {
    await markAllNotificationsRead()
    queryClient.setQueryData(LIST_QUERY_KEY, (prev: NotificationItem[] | undefined) => prev?.map((item) => ({ ...item, read: true })))
    queryClient.setQueryData(SUMMARY_QUERY_KEY, 0)
  }

  const positionDropdown = useCallback(() => {
    if (!btnRef.current) return
    const rect = btnRef.current.getBoundingClientRect()
    const dropdownWidth = dropdownRef.current?.offsetWidth || Math.min(352, window.innerWidth - 32)
    const dropdownHeight = dropdownRef.current?.offsetHeight || 0
    const left = alignLeft
      ? Math.min(Math.max(16, rect.left), window.innerWidth - dropdownWidth - 16)
      : Math.min(Math.max(16, rect.right - dropdownWidth), window.innerWidth - dropdownWidth - 16)
    const below = rect.bottom + 8
    const top = below + dropdownHeight <= window.innerHeight - 16
      ? below
      : Math.max(16, rect.top - dropdownHeight - 8)
    setDropdownStyle({ top, left })
  }, [alignLeft])

  useEffect(() => {
    if (!effectiveOpen) return undefined
    positionDropdown()
    window.addEventListener('scroll', positionDropdown, true)
    window.addEventListener('resize', positionDropdown)
    return () => {
      window.removeEventListener('scroll', positionDropdown, true)
      window.removeEventListener('resize', positionDropdown)
    }
  }, [effectiveOpen, positionDropdown])

  // While open: a press outside closes the popover (it is portaled to <body>, so "outside"
  // means neither the popover nor the bell, whose own click already toggles) and so does
  // Escape, which hands focus back to the bell. Escape is taken on window in the capture
  // phase and stopped so the mobile menu this row sits in stays open until the next Escape.
  useEffect(() => {
    if (!effectiveOpen) return undefined
    // The popover is the last element in <body>; Tab from the bell would never reach it.
    dropdownRef.current?.focus({ preventScroll: true })
    const onDocMouseDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (btnRef.current?.contains(target) || dropdownRef.current?.contains(target)) return
      setOpen(false)
    }
    // Inside a modal (the phone menu) the popover is the topmost layer: it owns Tab as well.
    const inModal = Boolean(btnRef.current?.closest('[aria-modal="true"]'))
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && inModal) {
        event.stopPropagation()
        const dropdown = dropdownRef.current as HTMLElement | null
        const items = Array.from(dropdown?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]') ?? [])
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement
        const inside = Boolean(dropdown?.contains(active)) && active !== dropdown
        if (!first) event.preventDefault()
        else if (event.shiftKey && (!inside || active === first)) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && (!inside || active === last)) { event.preventDefault(); first.focus() }
        return
      }
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      btnRef.current?.focus()
    }
    // On window, in the capture phase: it runs before the modal's own document-level handlers, so
    // one Escape (or Tab) is the popover's alone.
    document.addEventListener('mousedown', onDocMouseDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [effectiveOpen])

  const toggle = () => {
    setOpen((v) => !v)
    if (!user) return
    summaryQuery.refetch()
    // A list fetched for an earlier opening is refreshed every time the popover opens again.
    void queryClient.invalidateQueries({ queryKey: LIST_QUERY_KEY })
  }

  if (!user) return null
  const mobileMenu = variant === 'mobileMenu'

  return (
    <div>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className={mobileMenu
          ? 'apple-mobile-menu-item apple-mobile-menu-notification'
          : 'relative inline-flex size-9 items-center justify-center rounded-full text-[var(--theme-body-dark)] transition hover:bg-black/5'}
        aria-label={unreadCount > 0 ? `알림, 읽지 않음 ${unreadCount > 99 ? '99+' : unreadCount}개` : '알림'}
        aria-haspopup="dialog"
        aria-expanded={effectiveOpen}
        aria-controls={popoverId}
      >
        {mobileMenu ? (
          <>
            <Bell size={17} aria-hidden="true" className="nav-m-icon" />
            <span>알림</span>
            <span className="ml-auto text-xs text-[var(--app-muted)]">
              {unreadCount > 0 ? (
                <span className="inline-flex min-w-5 justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-black leading-none text-white">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              ) : '새 알림 없음'}
            </span>
          </>
        ) : (
          <>
            <Bell size={15} />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-black leading-none text-white">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </>
        )}
      </button>
      {effectiveOpen && createPortal(
        <div
          ref={dropdownRef}
          id={popoverId}
          role="dialog"
          aria-label="알림"
          tabIndex={-1}
          className="theme-popover notification-popover fixed z-[9999] w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] text-[var(--theme-body-dark)] shadow-2xl"
          style={dropdownStyle}
        >
          <div className="flex items-center justify-between border-b border-[var(--app-hairline)] px-4 py-3">
            <span className="text-sm font-black">알림</span>
            <button type="button" onClick={readAll} className="text-xs font-bold text-[var(--app-accent-text)] hover:underline">모두 읽음</button>
          </div>
          <div className="notification-popover-list max-h-80 overflow-auto">
            {listQuery.isPending ? (
              <SkeletonGroup label="알림을 불러오는 중"><div className="space-y-3 px-4 py-4"><SkeletonLine /><SkeletonLine /><SkeletonLine /></div></SkeletonGroup>
            ) : items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-[var(--theme-body-muted)]">새 알림이 없습니다.</p>
            ) : items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openNotification(item)}
                className={`notification-row block w-full border-b border-black/8 px-4 py-3 text-left text-sm last:border-b-0 ${item.read ? 'notification-row-read' : 'notification-row-unread'}`}
              >
                <span className="flex items-start gap-2">
                  <span className="notification-dot mt-1.5" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    {item.actorLabel && (
                      <span className="mb-1 inline-block rounded bg-black/5 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--theme-body-muted)]">{item.actorLabel}</span>
                    )}
                    <span className={`block ${item.read ? 'font-medium' : 'font-bold'}`}>{item.message}</span>
                    {item.acceptUrl && (
                      <span className="mt-1 block text-[11px] font-bold text-[var(--app-accent-text)]">{item.acceptUrl === '/booking' ? '예약 현황 보기 →' : '눌러서 수락하러 가기 →'}</span>
                    )}
                    <span className="mt-1 block text-[11px] text-[var(--theme-body-muted)]">{new Date(item.createdAt).toLocaleString('ko-KR')}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
