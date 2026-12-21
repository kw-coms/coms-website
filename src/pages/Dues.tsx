import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Wallet } from 'lucide-react'
import DuesStatusChip from '../components/DuesStatusChip'
import PageHeading from '../components/PageHeading'
import { showToast } from '../components/common/Toast'
import { useAuth } from '../contexts/useAuth'
import { seoulDateStamp } from '../utils/seoulDate'
import { getMyDues, reportDuesPayment, type DuesMine } from '../services/duesApi'

const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`
const panel = 'rounded-xl border border-[var(--app-hairline)] bg-[var(--app-surface)] p-4'
const button = 'min-h-11 rounded-lg border border-[var(--app-hairline)] px-4 text-sm font-semibold disabled:opacity-50'

/** D-3, D-Day, D+2: whole days between today (Seoul) and the deadline day. */
function dayCount(dueDate: string): string {
  const [y, m, d] = dueDate.split('-').map(Number)
  const [ty, tm, td] = seoulDateStamp().split('-').map(Number)
  const diff = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000)
  return diff > 0 ? `D-${diff}` : diff === 0 ? 'D-Day' : `D+${-diff} 기한 지남`
}

function Guide({ item }: { item: DuesMine }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.accountNumber ?? '')
      showToast('계좌번호를 복사했습니다.')
    } catch {
      showToast('복사하지 못했습니다. 계좌번호를 눌러 선택해 복사해 주세요.')
    }
  }
  if (!item.accountNumber && !item.guideText) return <p className="text-sm text-[var(--app-muted)]">납부 안내가 아직 등록되지 않았습니다. 운영진에게 문의해 주세요.</p>
  return (
    <div className="space-y-2 rounded-lg bg-black/[0.03] p-3 text-sm">
      {item.accountNumber && (
        <dl className="grid grid-cols-[4.5rem_1fr] items-center gap-x-3 gap-y-1">
          {item.bankName && <><dt className="text-[var(--app-muted)]">은행</dt><dd className="font-semibold">{item.bankName}</dd></>}
          <dt className="text-[var(--app-muted)]">계좌번호</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="select-all break-all font-semibold tabular-nums">{item.accountNumber}</span>
            <button type="button" onClick={copy} aria-label="계좌번호 복사" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--app-hairline)] px-3 text-xs font-semibold">
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />복사
            </button>
          </dd>
          {item.accountHolder && <><dt className="text-[var(--app-muted)]">예금주</dt><dd className="font-semibold">{item.accountHolder}</dd></>}
          <dt className="text-[var(--app-muted)]">입금자명</dt><dd className="font-semibold">{item.depositFormat ?? '학번 이름'}</dd>
        </dl>
      )}
      {item.guideText && <p className="whitespace-pre-wrap break-words">{item.guideText}</p>}
    </div>
  )
}

function ReportBox({ item }: { item: DuesMine }) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const send = useMutation({
    mutationFn: () => reportDuesPayment(item.periodId, note.trim()),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['dues', 'me', user?.id] }); setOpen(false); showToast('입금 신고를 남겼습니다. 운영진이 확인하면 납부로 바뀝니다.') },
    onError: (error) => showToast(error instanceof Error ? error.message : '신고하지 못했습니다.'),
  })
  if (item.status === 'PAID') return <p className="text-sm">{item.paidOn ? `${item.paidOn}에 ` : ''}납부가 확인되었습니다.</p>
  if (item.status === 'EXEMPT') return <p className="text-sm">이번 회비는 면제되었습니다.</p>
  if (item.status === 'REPORTED') {
    return (
      <p className="text-sm">입금 신고를 남겼습니다{item.reportedAt ? ` (${item.reportedAt.slice(0, 10)})` : ''}. 운영진이 확인하면 납부로 바뀝니다.
        {item.reportNote && <span className="block break-words text-[var(--app-muted)]">남긴 말: {item.reportNote}</span>}</p>
    )
  }
  if (!open) return <button type="button" className={`${button} w-full sm:w-auto`} onClick={() => setOpen(true)}>입금했어요</button>
  return (
    <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); send.mutate() }}>
      <label className="grid gap-1 text-sm font-semibold">운영진에게 남길 말 (선택)
        <input className="min-h-11 rounded-lg border border-[var(--app-hairline)] bg-white/70 px-3 text-sm font-normal" maxLength={200} value={note}
          onChange={(event) => setNote(event.target.value)} placeholder="예: 오늘 오후 3시에 이체했습니다" /></label>
      <div className="flex gap-2">
        <button type="submit" className={button} disabled={send.isPending}>입금했어요, 확인 요청</button>
        <button type="button" className={button} onClick={() => setOpen(false)}>취소</button>
      </div>
    </form>
  )
}

function PeriodCard({ item, open, collapsible }: { item: DuesMine; open: boolean; collapsible: boolean }) {
  const inner = (
    <div className="grid gap-4 lg:grid-cols-2">
      <article className={`${panel} space-y-3`} aria-label={`${item.name} 회비`}>
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">{item.name}</h2>
          <DuesStatusChip status={item.status} />
        </header>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-[var(--app-muted)]">금액</dt><dd className="text-lg font-bold tabular-nums">{won(item.status === 'PAID' && item.paidAmount != null ? item.paidAmount : item.amount)}</dd></div>
          <div><dt className="text-[var(--app-muted)]">납부 기한</dt>
            <dd className="font-bold tabular-nums"><span className="whitespace-nowrap">{item.dueDate}</span>
              {(item.status === 'UNPAID' || item.status === 'REPORTED') && <span className="ml-1.5 whitespace-nowrap text-[var(--app-accent-text)]">{dayCount(item.dueDate)}</span>}</dd></div>
        </dl>
        <ReportBox key={`${item.periodId}-${item.status}`} item={item} />
      </article>
      <article className={`${panel} space-y-2`} aria-label={`${item.name} 납부 안내`}>
        <h3 className="text-base font-bold">납부 안내</h3>
        <Guide item={item} />
      </article>
    </div>
  )
  if (!collapsible) return inner
  return (
    <details open={open} className="group">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 py-1 text-sm font-bold">
        {item.name} <DuesStatusChip status={item.status} /><span className="whitespace-nowrap font-normal text-[var(--app-muted)]">기한 {item.dueDate}</span>
      </summary>
      {inner}
    </details>
  )
}

/** 회원 본인의 회비 현황. 서버가 본인 행만 돌려주므로 다른 회원 정보는 화면에 올 수 없다. */
export default function Dues() {
  const { user } = useAuth()
  // Keyed by the signed-in member and held until that id is known, so another account in the same tab never sees these rows.
  const memberId = user?.id
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['dues', 'me', memberId], queryFn: getMyDues, enabled: memberId != null })
  // Every period still owing gets its own guide and report button, newest first (the list is newest first); with none owing, the latest is shown.
  const owing = data?.filter((item) => item.status === 'UNPAID' || item.status === 'REPORTED') ?? []
  const shown = owing.length > 0 ? owing : data?.slice(0, 1) ?? []
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4">
      <section className="apple-board-shell">
        <div className="apple-board-hero px-5 py-6 sm:px-8 sm:py-8">
          <span className="coms-icon coms-board-icon" aria-hidden="true"><Wallet size={22} strokeWidth={2} /></span>
          <PageHeading className="apple-display mt-2 text-4xl sm:text-5xl">회비 현황</PageHeading>
          <p className="apple-copy mt-3 max-w-2xl text-base sm:text-lg">이번 학기 회비와 납부 안내, 내 납부 내역을 확인합니다. 다른 회원의 정보는 보이지 않습니다.</p>
        </div>
        <div className="space-y-4 p-4 sm:p-6">
          {isLoading && <p role="status" className="text-sm text-[var(--app-muted)]">불러오는 중입니다.</p>}
          {isError && (
            <p role="alert" className="text-sm">회비 현황을 불러오지 못했습니다.{' '}
              <button type="button" className="min-h-11 font-semibold underline" onClick={() => refetch()}>다시 시도</button></p>
          )}
          {data && data.length === 0 && <p className="text-sm text-[var(--app-muted)]">등록된 회비가 없습니다. 새 학기 회비가 열리면 여기에 나타납니다.</p>}
          {shown.map((item, index) => <PeriodCard key={item.periodId} item={item} open={index === 0} collapsible={shown.length > 1} />)}
          {data && data.length > 0 && (
            <article className={panel} aria-label="납부 내역">
              <h2 className="mb-2 text-base font-bold">납부 내역</h2>
              <ul className="divide-y divide-[var(--app-hairline)]">
                {data.map((item) => (
                  <li key={item.periodId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
                    <span className="min-w-0 font-semibold">{item.name}</span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                      <span>{won(item.status === 'PAID' && item.paidAmount != null ? item.paidAmount : item.amount)}</span>
                      <span className="text-[var(--app-muted)]">{item.status === 'PAID' && item.paidOn ? `납부일 ${item.paidOn}` : `기한 ${item.dueDate}`}</span>
                      <DuesStatusChip status={item.status} />
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          )}
        </div>
      </section>
    </div>
  )
}
