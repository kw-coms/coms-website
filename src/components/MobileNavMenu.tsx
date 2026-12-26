import { flushSync } from 'react-dom'
import { Compass, LogOut, Search, Shield, UserRound, X } from 'lucide-react'
import { getLogoAsset } from '../utils/logoAssets'
import { useAuth } from '../contexts/useAuth'
import { usePermissions } from '../contexts/usePermissions'
import { navGroups, navItemPages, type NavItem } from '../data/homeContent'
import { ROLE_LABELS, canAccessOperationsPanel } from '../utils/roleAccess'
import { useModalFocus } from '../hooks/useModalFocus'
import { openQuickSearch } from '../utils/quickSearch'
import { startSiteTour } from './tour/tourState'
import NotificationButton from './NotificationButton'
import MemberLock from './MemberLock'
import { memberProfilePath } from '../utils/memberProfile'

type Props = {
  /** Paths of the most visited items; empty until the visitor has enough visits. */
  frequent: NavItem[]
  activePath: string | null
  onGo: (path: string, options?: { auth?: boolean }) => void
  onLogout: () => void
  onClose: () => void
  guidedPreview?: boolean
}

/**
 * The phone menu: a full-screen overlay with every group open in two columns, so nothing hides
 * behind a second tap and the list stays within about one screen. What a shared entry holds
 * (수상 기록 under 소개) is found through the search row on top. It is modal: focus stays inside, Escape closes, the page behind does not scroll.
 */
export default function MobileNavMenu({ frequent, activePath, onGo, onLogout, onClose, guidedPreview = false }: Props) {
  const { user, loading: authLoading } = useAuth()
  const { permissions } = usePermissions()
  const containerRef = useModalFocus(!guidedPreview, onClose)

  const row = (item: NavItem) => (
    <li key={item.id}>
      <button
        type="button"
        className="nav-m-item"
        data-tour-path={item.path}
        aria-current={navItemPages(item).some((page) => page.path === activePath) ? 'page' : undefined}
        disabled={item.auth && authLoading}
        onClick={() => onGo(item.path, { auth: item.auth })}
      >
        <item.icon size={17} aria-hidden="true" className="nav-m-icon" />
        <span className="nav-m-label">{item.label}</span>
        {item.auth && <MemberLock />}
      </button>
    </li>
  )

  return (
    <div ref={containerRef} className="nav-m-overlay" data-tour-guided={guidedPreview ? 'true' : undefined}
      role={guidedPreview ? undefined : 'dialog'} aria-modal={guidedPreview ? undefined : 'true'} aria-label="메뉴">
      <div className="nav-m-top">
        <span className="nav-m-brand">
          <img src={getLogoAsset('COMs_logo_vec')} alt="" className="h-6 w-6 shrink-0 object-contain" />
          <span>KW COM&apos;s</span>
        </span>
        <button type="button" className="nav-m-close" onClick={onClose} aria-label="메뉴 닫기">
          <X size={21} strokeWidth={2.1} aria-hidden="true" />
        </button>
      </div>
      <nav id="mobile-menu" aria-label="모바일 메뉴" className="nav-m-body">
        <button type="button" className="nav-m-search" onClick={() => { flushSync(onClose); openQuickSearch() /* it stays shut while a dialog, this menu, is up */ }}>
          <Search size={17} aria-hidden="true" />
          <span>페이지, 공지, 글 찾기</span>
        </button>
        {frequent.length > 0 && (
          <section aria-labelledby="nav-m-frequent" className="nav-m-section">
            <p id="nav-m-frequent" className="nav-m-title">자주 가는 곳</p>
            <ul className="nav-m-tiles">{frequent.map((item) => row(item))}</ul>
          </section>
        )}
        {navGroups.map((group) => (
          <section key={group.id} data-tour-group={group.id} aria-labelledby={`nav-m-${group.id}`} className="nav-m-section">
            <p id={`nav-m-${group.id}`} className="nav-m-title">{group.label}</p>
            <ul className="nav-m-grid">{group.items.map((item) => row(item))}</ul>
          </section>
        ))}
        <section className="nav-m-section nav-m-account" aria-label="계정과 도움말">
          {!user && <button type="button" onClick={() => onGo('/login')} data-tour="login" disabled={authLoading} className="nav-m-login">로그인</button>}
          <div className="nav-m-grid">
            {user && <>
              <button type="button" onClick={() => onGo('/settings')} data-tour="account" className="nav-m-item">
                <span className="nav-m-initial" aria-hidden="true">{user.name?.[0] ?? '?'}</span>
                <span className="nav-m-label">{user.name}<small>계정 설정</small></span>
              </button>
              <button type="button" onClick={() => onGo(memberProfilePath(user.profileId))} className="nav-m-item">
                <UserRound size={17} aria-hidden="true" className="nav-m-icon" />
                <span className="nav-m-label">내 프로필</span>
              </button>
              <NotificationButton alignLeft variant="mobileMenu" />
              {canAccessOperationsPanel(permissions) && (
                <button type="button" onClick={() => onGo('/admin')} className="nav-m-item">
                  <Shield size={17} aria-hidden="true" className="nav-m-icon" />
                  <span className="nav-m-label">{(ROLE_LABELS[user.role] || '임원') + ' 패널'}</span>
                </button>
              )}
            </>}
            <button type="button" className="nav-m-item" onClick={() => { onClose(); startSiteTour() }}>
              <Compass size={17} aria-hidden="true" className="nav-m-icon" />
              <span className="nav-m-label">튜토리얼 시작</span>
            </button>
            {user && (
              <button type="button" onClick={onLogout} className="nav-m-item">
                <LogOut size={17} aria-hidden="true" className="nav-m-icon" />
                <span className="nav-m-label">로그아웃</span>
              </button>
            )}
          </div>
        </section>
      </nav>
    </div>
  )
}
