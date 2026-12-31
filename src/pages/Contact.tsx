import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import PageHeading from '../components/PageHeading'
import ErrorState from '../components/common/ErrorState'
import { useAuth } from '../contexts/useAuth'
import { sendAsk } from '../services/askApi'
import { getPublicSiteSettings } from '../services/siteSettingsApi'

const field = 'ui-field mt-2 w-full'

export default function Contact() {
  const { user } = useAuth()
  const settings = useQuery({ queryKey: ['site-settings', 'public'], queryFn: getPublicSiteSettings })
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const enabled = Boolean(settings.data?.askEnabled)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!enabled || pending) return
    const data = new FormData(event.currentTarget)
    const value = (name: string) => String(data.get(name) ?? '').trim()
    const detail = value('detail')
    if (detail.length < 5) { setError('제안 내용을 다섯 글자 이상 입력해 주세요.'); return }
    const question = value('title') + '\n\n' + '소속·팀: ' + (value('organization') || '개인') + '\n\n' + detail
    setPending(true)
    setError('')
    try {
      await sendAsk({ question, replyEmail: value('reply'), name: value('name'), honeypot: value('website'), pagePath: '/contact', topic: 'COLLABORATION' })
      setDone(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '제안을 보내지 못했습니다.')
    } finally {
      setPending(false)
    }
  }

  return <div className="site-page"><main className="site-page-inner page-read">
    <PageHeading note="운영진이 확인하고 남겨 주신 이메일로 답변합니다.">협업 제안</PageHeading>
    {settings.isPending && <p role="status" className="mt-5 text-sm">제안 접수 상태를 확인하는 중…</p>}
    {settings.isError && <ErrorState className="mt-5" title="접수 상태를 확인하지 못했습니다." onRetry={() => void settings.refetch()} retryLabel="다시 확인" />}
    {settings.isSuccess && !enabled && <p role="status" className="ui-empty mt-5">지금은 협업 제안을 받지 않고 있습니다.</p>}
    {done ? <div role="status" className="mt-6 rounded-lg bg-[var(--app-accent-soft)] p-5">협업 제안을 보냈습니다. 남겨 주신 이메일로 답변을 드릴게요.</div>
      : <form onSubmit={submit} aria-label="협업 제안 보내기" className="mt-7 rounded-lg border border-[var(--app-hairline)] bg-[var(--app-surface)] p-5 sm:p-7">
        <fieldset disabled={!enabled || pending} className="grid min-w-0 gap-4">
          <legend className="sr-only">제안 내용과 연락처</legend>
          <label className="text-sm font-semibold">제안 제목<input name="title" className={field} required maxLength={100} placeholder="예: 연합 해커톤 공동 기획" /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            {!user && <label className="text-sm font-semibold">이름<input name="name" className={field} required maxLength={60} autoComplete="name" /></label>}
            <label className="text-sm font-semibold">소속·팀 (선택)<input name="organization" className={field} maxLength={100} autoComplete="organization" /></label>
          </div>
          <label className="text-sm font-semibold">답장받을 이메일<input key={user?.email ?? 'guest'} name="reply" className={field} type="email" required maxLength={254} autoComplete="email" defaultValue={user?.email} /></label>
          <label className="text-sm font-semibold">제안 내용<textarea name="detail" className={field} rows={7} required minLength={5} maxLength={1700} placeholder="함께 하고 싶은 일, 제안하는 일정, COM’s에 바라는 역할을 알려 주세요." /></label>
          <div aria-hidden="true" className="absolute left-[-10000px] h-px w-px overflow-hidden"><label>웹사이트<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
          <p className="text-sm text-[var(--app-muted)]">제안과 연락처는 운영진의 확인과 회신에 사용됩니다.{!user && ' 스팸을 막기 위해 로그인하지 않으면 링크는 보낼 수 없어요. 필요한 링크는 답장으로 받을게요.'}</p>
          <button type="submit" className="apple-action-primary min-h-11 justify-self-start px-5 text-sm disabled:opacity-50" disabled={!enabled || pending}>{pending ? '보내는 중…' : '협업 제안 보내기'}</button>
        </fieldset>
        {error && <p role="alert" className="ui-error mt-3">{error}</p>}
      </form>}
  </main></div>
}
