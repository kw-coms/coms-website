import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import SettingsSection from '../components/common/SettingsSection'
import ErrorState from '../components/common/ErrorState'
import { DISCORD_STATUS_KEY, useDiscordStatus } from '../hooks/useDiscordStatus'
import { request } from '../services/apiClient'

const stateKey = 'coms.discord.state'

export default function DiscordLink({ cardClass, helperTextClass, primaryBtnClass }: { cardClass: string; helperTextClass: string; primaryBtnClass: string }) {
  const client = useQueryClient()
  const status = useDiscordStatus()
  // Back from Discord: the section is on the page at once, whatever the status says by then.
  const [returned] = useState(() => new URLSearchParams(window.location.search).get('state')?.startsWith('coms-') === true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function finish() {
      await Promise.resolve()
      if (cancelled) return
      const params = new URLSearchParams(window.location.search)
      const state = params.get('state')
      if (!state?.startsWith('coms-')) return
      window.history.replaceState(window.history.state, '', '/settings#settings-discord')
      // replaceState is silent, and on a phone the section starts closed: this opens it and scrolls to it.
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      const code = params.get('code')
      if (!code || state !== sessionStorage.getItem(stateKey)) {
        setError('연결이 취소됐거나 시간이 지났어요. 다시 시작해 주세요.')
        return
      }
      sessionStorage.removeItem(stateKey)
      setBusy(true)
      void request('/api/discord/finish', { method: 'POST', body: JSON.stringify({ code, state }) })
        .then(() => setMessage('디스코드 역할을 맞췄어요.'))
        .catch(cause => setError(cause?.status === 409
          ? '이미 연결된 계정이 있거나 명부 정보 확인이 필요해요. 운영진에게 문의해 주세요.'
          : "COM's 디스코드 서버에 가입한 뒤 다시 시도해 주세요. 계속 실패하면 운영진에게 알려 주세요."))
        .finally(() => {
          setBusy(false)
          // A first status request still on its way was answered before the link: drop it, or it would be kept as the answer.
          void client.cancelQueries({ queryKey: DISCORD_STATUS_KEY }).then(() => client.invalidateQueries({ queryKey: DISCORD_STATUS_KEY }))
        })
    }
    void finish()
    return () => { cancelled = true }
  }, [client])

  async function start() {
    setBusy(true); setError(''); setMessage('')
    try {
      const data = await request('/api/discord/start', { method: 'POST' })
      const url = new URL(data.url)
      if (url.origin !== 'https://discord.com' || url.pathname !== '/oauth2/authorize') throw new Error()
      sessionStorage.setItem(stateKey, data.state)
      window.location.assign(url.href)
    } catch {
      setError('디스코드로 넘어가지 못했어요. 잠시 뒤 다시 시도하고, 계속 안 되면 운영진에게 알려 주세요.')
      setBusy(false)
    }
  }

  const { linked, roles, blocker } = status.data ?? {}
  if (!returned && !status.listed) return null
  return (
    <SettingsSection id="settings-discord" title="디스코드">
      {status.unavailable ? <ErrorState title="디스코드 연결 상태를 불러오지 못했습니다." onRetry={() => void status.refetch()} /> : (
        <div className={cardClass}>
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="font-semibold">디스코드 회원 인증</h3>
              <p className={helperTextClass}>디스코드 계정을 연결하면 COM&apos;s 서버에서 부원 역할을 받아요.</p>
            </div>
            {linked !== undefined && (
              <span className={`inline-flex h-6 w-fit shrink-0 items-center rounded-full border px-2.5 text-xs font-semibold ${linked ? 'border-[var(--app-accent-border)] bg-[var(--app-accent-soft)] text-[var(--app-accent-text)]' : 'border-[var(--app-hairline)] text-[var(--app-muted)]'}`}>
                {linked ? '연결됨' : '연결 안 됨'}
              </span>
            )}
          </div>
          {roles && (
            <dl className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <dt className="text-[var(--app-muted)]">받는 역할</dt>
              <dd className="font-semibold">{[roles.generation, roles.status, roles.department].filter(Boolean).join(', ')}</dd>
            </dl>
          )}
          {blocker === 'EMAIL' && <p className="mb-3 text-sm"><a href="#settings-email" className="font-semibold text-[var(--app-accent-text)] underline">이메일 인증</a>을 먼저 마쳐 주세요.</p>}
          {blocker === 'ROSTER' && <p className="mb-3 text-sm">회원 명부에서 기수를 확인하지 못했어요. 운영진에게 알려 주세요.</p>}
          <button type="button" className={primaryBtnClass} disabled={busy || Boolean(blocker)} onClick={() => void start()}>
            {busy ? '확인 중…' : linked ? '역할 다시 맞추기' : '디스코드 연결'}
          </button>
          <p className={`mt-3 ${helperTextClass}`}>연결하면 디스코드 계정 ID를 저장하고, 역할은 서버의 다른 사람에게도 보여요. 역할이 실제와 다르면 운영진에게 먼저 알려 주세요.</p>
        </div>
      )}
      {/* Outside the card: what Discord answered stays on screen when the status cannot be read afterwards. */}
      <p role="status" className={message ? 'text-sm text-[var(--app-accent-text)]' : 'sr-only'}>{message}</p>
      {error && <p role="alert" className="ui-error">{error}</p>}
    </SettingsSection>
  )
}
