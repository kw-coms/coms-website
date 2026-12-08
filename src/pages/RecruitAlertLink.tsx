import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PageHeading from '../components/PageHeading'
import { confirmRecruitAlert, describeRecruitAlertUnsubscribe, unsubscribeRecruitAlert } from '../services/recruitApi'

// Landing pages for the links in recruit-alert mail. The token in the link is the credential.
// Confirming runs on load (a mail scanner that only fetches the page never runs it); deleting
// needs the button, so a prefetched link cannot remove anyone.
export default function RecruitAlertLink({ kind }: { kind: 'confirm' | 'unsubscribe' }) {
  const [params] = useSearchParams()
  // Keep the credential in state and take it out of the address bar, history and Referer.
  const [token] = useState(() => params.get('token') ?? '')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(token ? '' : '링크가 올바르지 않습니다.')
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname)
  }, [])

  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    if (kind === 'confirm') {
      confirmRecruitAlert(token).then((r) => setMessage(r?.message || '모집 알림 신청이 확인되었습니다.')).catch((e) => setError(e.message))
    } else {
      describeRecruitAlertUnsubscribe(token).then(() => setReady(true)).catch((e) => setError(e.message))
    }
  }, [kind, token])

  async function remove() {
    setBusy(true)
    try {
      setMessage((await unsubscribeRecruitAlert(token))?.message || '모집 알림 신청을 삭제했습니다.')
      setReady(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : '삭제하지 못했습니다.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHeading>{kind === 'confirm' ? '모집 알림 신청 확인' : '모집 알림 삭제'}</PageHeading>
      <div className="mt-6 space-y-4 text-[var(--app-text)]" aria-live="polite">
        {error ? <p role="alert">{error}</p>
          : message ? <p role="status">{message}</p>
          : ready ? (
            <>
              <p>모집 알림 신청(이메일)을 삭제할까요? 삭제하면 모집 알림을 받지 못합니다.</p>
              <button type="button" onClick={remove} disabled={busy} className="apple-action-primary inline-flex min-h-11 items-center px-5 text-sm disabled:opacity-60">
                {busy ? '삭제하는 중...' : '신청 삭제'}
              </button>
            </>
          ) : <p>링크를 확인하는 중입니다...</p>}
        <p className="text-sm"><Link to="/recruit" className="underline">모집 안내 보기</Link></p>
      </div>
    </div>
  )
}
