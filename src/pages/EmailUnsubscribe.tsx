import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PageHeading from '../components/PageHeading'
import { confirmEmailUnsubscribe, describeEmailUnsubscribe } from '../services/notificationApi'

type Scope = { categories: string[]; all: boolean }

function scopeLabel(scope: Scope) {
  return scope.all ? '모든 이메일 알림' : `${scope.categories.join(', ')} 메일`
}

// Landing page for the "메일 끄기" links in notification mail. The token in the link is the
// credential, so this works without logging in. Opening the page only shows what the link turns
// off; the button does it (mail scanners that prefetch links must not unsubscribe anyone).
export default function EmailUnsubscribe() {
  const [params] = useSearchParams()
  // The token is a credential. Keep it in state and take it out of the address bar right away,
  // so it does not linger in browser history or leak to other sites in the Referer header.
  const [token] = useState(() => params.get('token') ?? '')
  const [scope, setScope] = useState<Scope | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(token ? '' : '수신 거부 링크가 올바르지 않습니다.')

  useEffect(() => {
    if (window.location.search) {
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }
  }, [])

  useEffect(() => {
    if (!token) return
    let active = true
    describeEmailUnsubscribe(token)
      .then((result) => { if (active) setScope(result) })
      .catch((err) => { if (active) setError(err.message) })
    return () => { active = false }
  }, [token])

  async function unsubscribe() {
    setBusy(true)
    try {
      setScope(await confirmEmailUnsubscribe(token))
      setDone(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHeading>이메일 알림 끄기</PageHeading>
      <div className="mt-6 space-y-4 text-[var(--app-text)]" aria-live="polite">
        {error ? (
          <p role="alert">{error}</p>
        ) : !scope ? (
          <p>링크를 확인하는 중입니다...</p>
        ) : done ? (
          <p>{scopeLabel(scope)}을 껐습니다. 다시 받으려면 알림 설정에서 켜 주세요.</p>
        ) : (
          <>
            <p>{scopeLabel(scope)}을 더 받지 않으시겠어요?</p>
            <button
              type="button"
              onClick={unsubscribe}
              disabled={busy}
              className="min-h-11 rounded-lg bg-[var(--app-accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? '끄는 중...' : '메일 끄기'}
            </button>
          </>
        )}
        <p className="text-sm">
          <Link to="/settings" className="underline">알림 설정 바꾸기</Link>
        </p>
      </div>
    </div>
  )
}
