import { useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { renewSessionAfter401, sessionGeneration } from '../../../services/apiClient'
import { sendAsk, type AskPayload } from '../../../services/askApi'
import { getPublicSiteSettings } from '../../../services/siteSettingsApi'
import './club-social.css'

const MIN = 5
const MAX = 2000
const PATH_MAX = 200

/** 오류 신고: mails the club through the ask endpoint. `label` names the problem, e.g. "알고리즘 1001번 제목". */
export default function ProblemReport({ label }: { label: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const settings = useQuery({ queryKey: ['site-settings', 'public'], queryFn: getPublicSiteSettings })
  // Only a loaded "off" blocks the form; a failed settings request still lets the server answer.
  const unavailable = settings.data !== undefined && !settings.data.askEnabled && !settings.isFetching
  const prefix = `[${label}] `

  const close = () => dialog.current?.close()
  // A cached "off" may be stale: ask again each time the dialog opens.
  const open = () => { setDone(false); setError(''); dialog.current?.showModal(); void settings.refetch() }
  const post = async (payload: AskPayload) => {
    const generation = sessionGeneration()
    try {
      await sendAsk(payload)
    } catch (caught) {
      // Members only reach this button. An expired access cookie makes the server see a guest without a
      // reply address (400): renew the session once and send again as the member.
      const status = (caught as { status?: number })?.status
      if (status !== 400 && status !== 401) throw caught
      if (await renewSessionAfter401(generation) !== 'refreshed') throw caught
      await sendAsk(payload)
    }
  }
  const send = async (event: FormEvent) => {
    event.preventDefault()
    const body = text.trim()
    if (sending || unavailable) return
    if (body.length < MIN || prefix.length + body.length > MAX) {
      setError(`내용은 ${MIN}자 이상 ${MAX - prefix.length}자 이하로 적어 주세요.`)
      return
    }
    setSending(true)
    setError('')
    try {
      // The server fills the reply address from the account.
      await post({ question: prefix + body, replyEmail: '', honeypot: '', topic: 'PROBLEM_REPORT',
        pagePath: window.location.pathname.slice(0, PATH_MAX) })
      setText('')
      setDone(true)
    } catch (caught) {
      const status = (caught as { status?: number })?.status
      setError(status === 429 ? '신고를 너무 많이 보내셨어요. 조금 뒤에 다시 시도해 주세요.'
        : status === 503 ? '지금은 신고를 받지 못하고 있어요. 잠시 뒤에 다시 시도해 주세요.'
          : status === 400 ? '입력한 내용을 확인한 뒤 다시 시도해 주세요.'
            : '신고를 보내지 못했어요. 연결을 확인하고 다시 시도해 주세요.')
    } finally {
      setSending(false)
    }
  }

  return <>
    <button type="button" className="club-report-open" onClick={open}>오류 신고</button>
    <dialog ref={dialog} className="club-report" aria-labelledby="club-report-title" onClick={(event) => { if (event.target === dialog.current) close() }}>
      <h2 id="club-report-title">문제 오류 신고</h2>
      <p className="club-report-target">{label}</p>
      {unavailable ? <>
        <p role="status">지금은 오류 신고를 받을 수 없어요.</p>
        <div className="club-report-actions"><button type="button" onClick={close}>닫기</button></div>
      </> : done ? <>
        <p role="status">신고를 보냈어요. 확인해서 고칠게요. 고맙습니다.</p>
        <div className="club-report-actions"><button type="button" onClick={close}>닫기</button></div>
      </> : <form onSubmit={(event) => void send(event)}>
        <label htmlFor="club-report-text">어떤 오류인가요?</label>
        <textarea id="club-report-text" value={text} maxLength={MAX - prefix.length} rows={5} readOnly={sending}
          placeholder="틀린 설명, 예제나 테스트 오류, 플래그가 맞는데 거절되는 경우 등을 적어 주세요."
          onChange={(event) => setText(event.target.value)} />
        {error && <p role="alert">{error}</p>}
        <div className="club-report-actions">
          <button type="button" onClick={close}>취소</button>
          <button type="submit" disabled={sending}>{sending ? '보내는 중...' : '신고 보내기'}</button>
        </div>
      </form>}
    </dialog>
  </>
}
