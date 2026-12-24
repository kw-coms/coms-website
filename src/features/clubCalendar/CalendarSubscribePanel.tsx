import { useEffect, useState, type ReactNode } from 'react'
import { CalendarPlus, Copy } from 'lucide-react'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import { apiUrl } from '../../services/apiClient'
import {
  PUBLIC_FEED_PATH,
  getCalendarFeedStatus,
  revokeCalendarFeed,
  rotateCalendarFeed,
} from '../../services/calendarFeedApi'

const absolute = (path: string) => new URL(apiUrl(path), window.location.origin).href
const webcal = (url: string) => url.replace(/^https?:/, 'webcal:')
const googleAdd = (url: string) => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal(url))}`

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    showToast({ message: '주소를 복사했습니다.', tone: 'success' })
  } catch {
    showToast({ message: '복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요.', tone: 'error' })
  }
}

function FeedLinks({ url, label }: { url: string; label: string }) {
  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2">
        <input
          readOnly
          value={url}
          aria-label={`${label} 주소`}
          onFocus={(event) => event.currentTarget.select()}
          className="min-h-11 min-w-0 flex-1 basis-56 rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 text-sm"
        />
        <button type="button" onClick={() => copy(url)} className="apple-action-secondary inline-flex min-h-11 items-center gap-2 px-4 text-sm">
          <Copy size={15} aria-hidden="true" />
          {label} 주소 복사
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <a href={webcal(url)} className="apple-action-secondary inline-flex min-h-11 items-center px-4 text-sm">{label} 캘린더 앱에서 열기</a>
        <a href={googleAdd(url)} target="_blank" rel="noreferrer" className="apple-action-secondary inline-flex min-h-11 items-center px-4 text-sm">{label} 구글 캘린더에 추가</a>
      </div>
    </div>
  )
}

export function CalendarSubscribePanel({ loggedIn, children }: { loggedIn: boolean; children?: ReactNode }) {
  const [active, setActive] = useState<boolean | null>(null)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Adds ?external=1 to the addresses shown below, so the feed also carries Codeforces/CTFtime contests.
  const [external, setExternal] = useState(false)
  // On for a new address only: the ones members already subscribed to have no ?school=1 and stay as they were.
  const [school, setSchool] = useState(true)
  const withOptions = (url: string) => {
    const query = [external && 'external=1', school && 'school=1'].filter(Boolean).join('&')
    return query ? `${url}?${query}` : url
  }

  useEffect(() => {
    if (!loggedIn) return
    let cancelled = false
    getCalendarFeedStatus()
      .then((status) => { if (!cancelled) setActive(Boolean(status?.active)) })
      .catch(() => { if (!cancelled) setActive(null) })
    return () => { cancelled = true }
  }, [loggedIn])

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : failure)
    } finally {
      setBusy(false)
    }
  }

  const create = async () => {
    if (active && !(await confirmDialog({ message: '새 주소를 만들면 지금 쓰는 주소는 더 이상 동작하지 않습니다. 계속할까요?', tone: 'danger' }))) return
    await run(async () => {
      const created = await rotateCalendarFeed()
      setToken(created.token)
      setActive(true)
    }, '구독 주소를 만들지 못했습니다.')
  }

  const stop = async () => {
    if (!(await confirmDialog({ message: '구독을 끊으면 폰 캘린더에서 일정이 더 이상 갱신되지 않습니다. 계속할까요?', tone: 'danger' }))) return
    await run(async () => {
      await revokeCalendarFeed()
      setToken('')
      setActive(false)
    }, '구독을 끊지 못했습니다.')
  }

  const personalUrl = token ? withOptions(absolute(`/api/calendar/feed/${token}.ics`)) : ''

  return (
    <details className="cal-add" data-testid="calendar-subscribe">
      <summary className="cal-chip-button">
        <CalendarPlus size={15} aria-hidden="true" />
        <span className="cal-add-long">내 캘린더에 추가</span>
        <span className="cal-add-short">캘린더 추가</span>
      </summary>
      <div className="cal-add-box">
      {children}

      <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={school} onChange={(event) => setSchool(event.target.checked)} className="size-4 accent-[var(--app-accent)]" />
        학교 일정도 함께 구독
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={external} onChange={(event) => setExternal(event.target.checked)} className="size-4 accent-[var(--app-accent)]" />
        외부 대회(Codeforces·CTFtime)도 함께 구독
      </label>

      {loggedIn && (
        <section className="mt-4" aria-label="내 일정 구독">
          <h3 className="text-sm font-semibold">내 일정 (회원 일정 + 내 스터디 회차)</h3>
          {personalUrl && (
            <>
              <p className="mt-1 text-sm text-[var(--app-muted)]">이 주소는 지금 한 번만 보여 드립니다. 다른 사람과 공유하지 마세요.</p>
              <FeedLinks url={personalUrl} label="내 일정" />
            </>
          )}
          {!personalUrl && active && (
            <p className="mt-1 text-sm text-[var(--app-muted)]">구독 주소가 있습니다. 주소는 만들 때 한 번만 보여 드리므로, 다시 필요하면 새 주소를 만드세요.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={create} disabled={busy} className="apple-action-primary inline-flex min-h-11 items-center px-4 text-sm disabled:opacity-50">
              {active ? '새 주소 만들기' : '내 구독 주소 만들기'}
            </button>
            {active && (
              <button type="button" onClick={stop} disabled={busy} className="apple-action-secondary apple-action-danger inline-flex min-h-11 items-center px-4 text-sm disabled:opacity-50">
                구독 끊기
              </button>
            )}
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-[var(--appearance-error-text,var(--verdict-wrong))]">{error}</p>}
        </section>
      )}

      <section className="mt-5" aria-label="공개 일정 구독">
        <h3 className="text-sm font-semibold">공개 일정 (누구나)</h3>
        <FeedLinks url={withOptions(absolute(PUBLIC_FEED_PATH))} label="공개 일정" />
      </section>

      <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-[var(--app-muted)]">
        <li>아이폰: 캘린더 앱에서 열기를 누르고 구독을 확인하세요.</li>
        <li>안드로이드: 구글 캘린더에 추가를 누르거나, 구글 캘린더 웹의 다른 캘린더 추가에서 URL로 붙여 넣으세요.</li>
      </ul>
      </div>
    </details>
  )
}
