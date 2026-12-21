import { useEffect, useState } from 'react'
import { request } from '../services/apiClient'

const stateKey = 'coms.discord.state'

export default function DiscordLink() {
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let cancelled = false
    async function connect() {
      await Promise.resolve()
      if (cancelled) return
      const params = new URLSearchParams(window.location.search)
      const state = params.get('state')
      if (!state?.startsWith('coms-')) {
        void request('/api/discord/status').then(data => setEnabled(data?.enabled === true)).catch(() => {})
        return
      }
      window.history.replaceState(window.history.state, '', '/settings#settings-discord')
      requestAnimationFrame(() => document.getElementById('settings-discord')?.scrollIntoView())
      setEnabled(true)
      const code = params.get('code')
      if (!code || state !== sessionStorage.getItem(stateKey)) {
        setMessage('연결이 취소됐거나 세션이 만료됐어요. 다시 시작해 주세요.')
        return
      }
      sessionStorage.removeItem(stateKey)
      setBusy(true)
      void request('/api/discord/finish', { method: 'POST', body: JSON.stringify({ code, state }) })
        .then(data => setMessage('역할을 확인했어요 · ' + data.generation + ' · ' + data.status))
        .catch(error => setMessage(error?.status === 409
          ? '이미 연결된 계정이 있거나 명부 정보 확인이 필요해요. 운영진에게 문의해 주세요.'
          : "COM's 디스코드 서버에 가입한 뒤 다시 시도해 주세요. 계속 실패하면 운영진에게 알려 주세요."))
        .finally(() => setBusy(false))
    }
    void connect()
    return () => { cancelled = true }
  }, [])

  async function start() {
    setBusy(true)
    try {
      const data = await request('/api/discord/start', { method: 'POST' })
      const url = new URL(data.url)
      if (url.origin !== 'https://discord.com' || url.pathname !== '/oauth2/authorize') throw new Error()
      sessionStorage.setItem(stateKey, data.state)
      window.location.assign(url.href)
    } catch {
      setMessage('이메일 인증과 회원 명부 등록 여부를 확인해 주세요. 연결 설정은 운영진에게 문의해 주세요.')
      setBusy(false)
    }
  }

  if (!enabled) return null
  return (
    <div id="settings-discord" className="mt-4 rounded-xl border border-[var(--app-hairline)] p-4">
      <h3 className="font-semibold">디스코드 회원 인증</h3>
      <p className="my-2 text-sm">본인의 디스코드 계정을 연결하면 계정 ID를 저장하고 기수와 재학 구분을 서버 역할로 표시합니다. 운영진이 지정한 재학 구분을 우선 적용하고, 지정되지 않은 경우 입학 후 7년부터 졸업생으로 추정해요. 등록된 학과도 디스코드에 표시돼요. 정보가 다르면 연결 전에 운영진에게 문의해 주세요.</p>
      <button type="button" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white" disabled={busy} onClick={start}>
        {busy ? '확인 중…' : '디스코드 연결 및 역할 갱신'}
      </button>
      <p role="status" className="mt-2 text-sm">{message}</p>
    </div>
  )
}
