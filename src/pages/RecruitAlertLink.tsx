import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PageHeading from '../components/PageHeading'
import { confirmRecruitAlert, unsubscribeRecruitAlert } from '../services/recruitApi'

// Landing pages for the links in recruit-alert mail. The token is in the address fragment
// (#t=...): it never reaches server logs. Both actions need a click, because mail scanners
// prefetch links and a page load must not confirm or delete anyone.
export default function RecruitAlertLink({ kind }: { kind: 'confirm' | 'unsubscribe' }) {
  // Keep the credential in state and take it out of the address bar, history and Referer.
  const [token] = useState(() => new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t') ?? '')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(token ? '' : '링크가 올바르지 않습니다.')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname)
  }, [])

  async function submit() {
    setBusy(true)
    setError('')
    try {
      const result = kind === 'confirm' ? await confirmRecruitAlert(token) : await unsubscribeRecruitAlert(token)
      setMessage(result?.message || (kind === 'confirm' ? '모집 알림 신청이 확인되었습니다.' : '모집 알림 신청을 삭제했습니다.'))
    } catch (e) {
      setError(e instanceof Error ? e.message : '처리하지 못했습니다. 잠시 후 다시 시도해주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="apple-soft-panel mx-auto max-w-xl p-5 sm:p-7">
      <PageHeading>{kind === 'confirm' ? '모집 알림 신청 확인' : '모집 알림 삭제'}</PageHeading>
      <div className="mt-6 space-y-4 text-[var(--app-text)]" aria-live="polite">
        {error && <p role="alert">{error}</p>}
        {message ? <p role="status">{message}</p> : token && (
          <>
            <p>{kind === 'confirm'
              ? '모집이 시작되면 메일로 알려 드릴게요. 아래 버튼을 눌러 신청을 확인해 주세요.'
              : '모집 알림 신청(이메일)을 삭제할까요? 삭제하면 모집 알림을 받지 못합니다.'}</p>
            <button type="button" onClick={submit} disabled={busy} className="apple-action-primary inline-flex min-h-11 items-center px-5 text-sm disabled:opacity-60">
              {busy ? '처리하는 중...' : kind === 'confirm' ? '신청 확인' : '신청 삭제'}
            </button>
          </>
        )}
        <p className="text-sm"><Link to="/recruit" className="underline">모집 안내 보기</Link></p>
      </div>
    </div>
  )
}
