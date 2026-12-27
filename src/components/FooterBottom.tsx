import { Link } from 'react-router-dom'

export default function FooterBottom() {
  return (
    <div className="apple-footer-bottom flex flex-col gap-1 pt-3 text-xs sm:flex-row sm:items-center sm:justify-between">
      <p>Copyright © {new Date().getFullYear()} KW COM&apos;s. All rights reserved.</p>
      <div className="coms-footer-links">
        <a href="https://www.instagram.com/kw_coms" target="_blank" rel="noreferrer" className="coms-footer-link hover:text-[var(--app-text)]">Instagram</a>
        <a href="https://github.com/kw-coms" target="_blank" rel="noreferrer" className="coms-footer-link hover:text-[var(--app-text)]">GitHub</a>
        <a href="https://www.youtube.com/@kw_coms" target="_blank" rel="noreferrer" className="coms-footer-link hover:text-[var(--app-text)]">YouTube</a>
        <a href="mailto:kwcoms69@gmail.com" className="coms-footer-link hover:text-[var(--app-text)]">메일</a>
        <Link to="/updates" className="coms-footer-link hover:text-[var(--app-text)]">업데이트 소식</Link>
        <Link to="/privacy" className="coms-footer-link hover:text-[var(--app-text)]">개인정보처리방침</Link>
      </div>
    </div>
  )
}
