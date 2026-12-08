import { useQuery } from '@tanstack/react-query'
import { Download, Trash2 } from 'lucide-react'
import { RECRUIT_ALERTS_QUERY_KEY, deleteRecruitAlert, exportRecruitAlertsCsv, listRecruitAlerts } from '../../services/recruitApi'
import { queryClient } from '../../services/queryClient'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import Chip from '../../components/common/Chip'
import { seoulDateStamp } from '../../utils/seoulDate'

const when = (value: string | null) => (value ? value.slice(0, 16).replace('T', ' ') : '-')

/** 모집 알림 신청자(방문자 이메일, 개인정보). 신청 1년 뒤(확인 안 한 신청은 3일 뒤) 자동으로 지워진다. */
export default function AdminRecruitAlerts() {
  const query = useQuery({ queryKey: RECRUIT_ALERTS_QUERY_KEY, queryFn: listRecruitAlerts, retry: 1, gcTime: 0 })
  const data = query.data ?? null
  const error = query.isError ? (query.error instanceof Error && query.error.message) || '신청자 목록을 불러오지 못했습니다.' : ''
  const load = () => { void query.refetch() }

  const remove = async (id: number, email: string) => {
    if (!(await confirmDialog({ message: `${email} 신청을 삭제할까요?`, tone: 'danger' }))) return
    try {
      await deleteRecruitAlert(id)
      await queryClient.invalidateQueries({ queryKey: RECRUIT_ALERTS_QUERY_KEY })
    } catch (err) {
      showToast({ message: err instanceof Error && err.message ? err.message : '삭제하지 못했습니다.', tone: 'error' })
    }
  }

  const exportCsv = async () => {
    try {
      const blob = await exportRecruitAlertsCsv()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `recruit-alerts-${seoulDateStamp(new Date())}.csv`
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      showToast({ message: err instanceof Error && err.message ? err.message : '내보내지 못했습니다.', tone: 'error' })
    }
  }

  return (
    <section className="mt-8 rounded-lg border border-[var(--app-hairline)] bg-white/60 p-4" data-testid="admin-recruit-alerts" aria-labelledby="recruit-alerts-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="recruit-alerts-title" className="text-base font-bold text-[var(--theme-body-dark)]">모집 알림 신청자</h2>
          <p className="mt-1 text-sm text-[var(--theme-body-muted)]">
            {data ? `전체 ${data.count}명 · 확인 ${data.confirmedCount}명` : '불러오는 중...'} · 이메일은 개인정보라 신청 1년 뒤 자동 삭제됩니다.
          </p>
        </div>
        <button type="button" onClick={exportCsv} disabled={!data || data.count === 0} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--app-hairline)] px-3 text-sm font-semibold disabled:opacity-50">
          <Download size={15} aria-hidden="true" />신청자 목록 내려받기 (CSV)
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[var(--verdict-wrong)]">{error} <button type="button" onClick={load} className="underline">다시 불러오기</button></p>}
      {data && data.items.length === 0 && <p className="mt-3 text-sm text-[var(--theme-body-muted)]">아직 신청한 사람이 없습니다.</p>}
      {data && data.items.length > 0 && (
        <ul className="mt-3 divide-y divide-[var(--app-hairline)]">
          {data.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
              <span className="min-w-0 flex-1 basis-52 wrap-anywhere"><strong>{item.email}</strong>{item.name && <span className="ml-2 text-[var(--theme-body-muted)]">{item.name}</span>}</span>
              <span className="flex flex-wrap items-center gap-2">
                <Chip>{item.confirmed ? '확인됨' : '확인 대기'}</Chip>
                {item.notifiedAt && <Chip>알림 발송 {when(item.notifiedAt)}</Chip>}
                <span className="text-xs text-[var(--theme-body-muted)]">신청 {when(item.createdAt)}</span>
              </span>
              <button type="button" onClick={() => remove(item.id, item.email)} aria-label={`${item.email} 삭제`} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--app-hairline)] text-[var(--verdict-wrong)]">
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
