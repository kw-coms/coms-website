import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import PageHeading from '../components/PageHeading'
import { useAuth } from '../contexts/useAuth'
import { DUES_STATUS_LABEL, getMyDues } from '../services/duesApi'

/** 회원 본인의 회비 현황. 서버가 본인 행만 돌려주므로 다른 회원 정보는 화면에 올 수 없다. */
export default function Dues({ onBack }: { onBack: () => void }) {
  const { user } = useAuth()
  // Keyed by the signed-in member and held until that id is known, so another account in the same tab never sees these rows.
  const memberId = user?.id
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['dues', 'me', memberId], queryFn: getMyDues, enabled: memberId != null })
  return (
    <section className="mx-auto w-full max-w-2xl space-y-5 px-1 py-6">
      <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[var(--app-muted)]">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> 돌아가기
      </button>
      <PageHeading>회비 현황</PageHeading>
      <p className="text-sm text-[var(--app-muted)]">내 회비 납부 상태입니다. 다른 회원의 정보는 보이지 않습니다.</p>
      {isLoading && <p role="status" className="text-sm text-[var(--app-muted)]">불러오는 중입니다.</p>}
      {isError && (
        <p role="alert" className="text-sm">회비 현황을 불러오지 못했습니다.{' '}
          <button type="button" className="min-h-11 font-semibold underline" onClick={() => refetch()}>다시 시도</button></p>
      )}
      {data && data.length === 0 && <p className="text-sm text-[var(--app-muted)]">등록된 회비가 없습니다.</p>}
      <ul className="space-y-3">
        {data?.map((item) => (
          <li key={item.periodId} className="rounded-xl border border-[var(--app-hairline)] bg-[var(--app-surface)] p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-base font-bold">{item.name}</h2>
              <span className="text-sm font-bold">
                {DUES_STATUS_LABEL[item.status]}{item.status === 'PAID' && item.paidOn ? ` (${item.paidOn})` : ''}
              </span>
            </div>
            <p className="mt-1 text-sm">{item.amount.toLocaleString('ko-KR')}원 · 납부 기한 {item.dueDate}</p>
            {item.guideText && <p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.guideText}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
