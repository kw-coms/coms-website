import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { showToast } from '../../components/common/Toast'
import {
  DUES_STATUS_LABEL, addDuesTargets, createDuesPeriod, deleteDuesPeriod, exportDuesCsv, getDuesDetail, getDuesHistory,
  listDuesCandidates, listDuesPeriods, remindDues, removeDuesTargets, updateDuesPeriod, updateDuesRecords,
  type DuesPeriod, type DuesStatus,
} from '../../services/duesApi'

const input = 'min-h-11 rounded-lg border border-[var(--app-hairline)] bg-white/70 px-3 text-sm'
const button = 'min-h-11 rounded-lg border border-[var(--app-hairline)] px-3 text-sm font-semibold disabled:opacity-50'
const message = (error: unknown) => (error instanceof Error ? error.message : '처리하지 못했습니다.')

function PeriodForm({ period, onDone }: { period?: DuesPeriod; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ name: period?.name ?? '', amount: String(period?.amount ?? ''), dueDate: period?.dueDate ?? '', guideText: period?.guideText ?? '' })
  const save = useMutation({
    mutationFn: () => {
      const body = { name: form.name, amount: Number(form.amount), dueDate: form.dueDate, guideText: form.guideText }
      return period ? updateDuesPeriod(period.id, body) : createDuesPeriod(body)
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['dues'] }); showToast('저장했습니다.'); onDone() },
    onError: (error) => showToast(message(error)),
  })
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); save.mutate() }}>
      <label className="grid gap-1 text-sm font-semibold">이름
        <input className={input} required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="2026 2학기" /></label>
      <label className="grid gap-1 text-sm font-semibold">금액(원)
        <input className={input} required type="number" min={0} inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
      <label className="grid gap-1 text-sm font-semibold">납부 기한
        <input className={input} required type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></label>
      <label className="grid gap-1 text-sm font-semibold sm:col-span-2">납부 안내 문구
        <textarea className={`${input} py-2`} rows={3} maxLength={1000} value={form.guideText} onChange={(e) => setForm({ ...form, guideText: e.target.value })} placeholder="입금 계좌 등" /></label>
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className={button} disabled={save.isPending}>{period ? '수정 저장' : '기간 만들기'}</button>
        <button type="button" className={button} onClick={onDone}>취소</button>
      </div>
    </form>
  )
}

function PeriodPanel({ period }: { period: DuesPeriod }) {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<number[]>([])
  const [status, setStatus] = useState<DuesStatus>('PAID')
  const [paidOn, setPaidOn] = useState('')
  const [memo, setMemo] = useState('')
  const [clearMemo, setClearMemo] = useState(false)
  const [editing, setEditing] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const detail = useQuery({ queryKey: ['dues', 'detail', period.id], queryFn: () => getDuesDetail(period.id) })
  const history = useQuery({ queryKey: ['dues', 'history', period.id], queryFn: () => getDuesHistory(period.id), enabled: showHistory })
  const candidates = useQuery({ queryKey: ['dues', 'candidates', period.id], queryFn: () => listDuesCandidates(period.id) })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['dues'] })
  const run = <T,>(fn: () => Promise<T>, ok: string) => ({ mutationFn: fn, onSuccess: () => { refresh(); showToast(ok) }, onError: (error: unknown) => { setSelected([]); refresh(); showToast(message(error)) } })
  const apply = useMutation(run(() => updateDuesRecords(period.id, { recordIds: selected, status, paidOn: status === 'PAID' && paidOn ? paidOn : null, memo: clearMemo ? null : memo || null, clearMemo }), '변경했습니다.'))
  // The removed rows are gone: keep their ids out of the next bulk edit.
  const remove = useMutation({ ...run(() => removeDuesTargets(period.id, selected), '대상에서 뺐습니다.'), onSuccess: () => { setSelected([]); refresh(); showToast('대상에서 뺐습니다.') } })
  const add = useMutation(run(async () => addDuesTargets(period.id, [Number(pick)]), '대상에 더했습니다.'))
  const remind = useMutation({ mutationFn: () => remindDues(period.id), onSuccess: (r) => { refresh(); showToast(`미납자 ${r.sent}명에게 알렸습니다.`) }, onError: (e) => showToast(message(e)) })
  const drop = useMutation(run(() => deleteDuesPeriod(period.id), '기간을 지웠습니다.'))
  const [pick, setPick] = useState('')
  const records = detail.data?.records ?? []
  const toggle = (id: number) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  const download = async () => {
    try {
      const url = URL.createObjectURL(await exportDuesCsv(period.id))
      const a = document.createElement('a'); a.href = url; a.download = `dues-${period.id}.csv`; a.click(); URL.revokeObjectURL(url)
    } catch (error) { showToast(message(error)) }
  }
  return (
    <article className="space-y-3 rounded-xl border border-[var(--app-hairline)] p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-bold">{period.name} · {period.amount.toLocaleString('ko-KR')}원 · 기한 {period.dueDate}</h3>
        <p className="text-sm">납부 {period.paid} · 미납 {period.unpaid} · 면제 {period.exempt}</p>
      </header>
      {editing ? <PeriodForm period={period} onDone={() => setEditing(false)} /> : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => setEditing(true)}>기간 수정</button>
          <button type="button" className={button} disabled={remind.isPending || period.unpaid === 0} onClick={() => { if (window.confirm('미납자에게만 알림을 보냅니다. 하루에 한 번만 보낼 수 있습니다.')) remind.mutate() }}>미납자에게 알림</button>
          <button type="button" className={`${button} inline-flex items-center gap-1.5`} onClick={download}><Download className="h-4 w-4" aria-hidden="true" />CSV</button>
          <button type="button" className={button} onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>변경 기록</button>
          <button type="button" className={button} onClick={() => { if (window.confirm('이 기간과 납부 기록을 모두 지웁니다.')) drop.mutate() }}>기간 삭제</button>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2" role="group" aria-label="선택한 회원 일괄 변경">
        <label className="grid gap-1 text-xs font-semibold">상태
          <select className={input} value={status} onChange={(e) => setStatus(e.target.value as DuesStatus)}>
            {(Object.keys(DUES_STATUS_LABEL) as DuesStatus[]).map((s) => <option key={s} value={s}>{DUES_STATUS_LABEL[s]}</option>)}
          </select></label>
        {status === 'PAID' && <label className="grid gap-1 text-xs font-semibold">납부일(비우면 기존 납부일, 없으면 오늘)<input className={input} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></label>}
        <label className="grid gap-1 text-xs font-semibold">메모(운영진만 봄)<input className={input} maxLength={500} value={memo} disabled={clearMemo} onChange={(e) => setMemo(e.target.value)} /></label>
        <label className="flex min-h-11 items-center gap-2 text-xs font-semibold"><input type="checkbox" className="h-5 w-5" checked={clearMemo} onChange={(e) => setClearMemo(e.target.checked)} />메모 지우기</label>
        <p className="basis-full text-xs text-[var(--app-muted)]">메모를 적으면 선택한 모든 회원의 기존 메모를 덮어씁니다. 비워 두면 메모는 그대로입니다.</p>
        <button type="button" className={button} disabled={selected.length === 0 || apply.isPending} onClick={() => apply.mutate()}>선택 {selected.length}명 적용</button>
        <button type="button" className={button} disabled={selected.length === 0 || remove.isPending} onClick={() => remove.mutate()}>대상에서 빼기</button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-semibold">대상에 더하기
          <select className={input} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">회원 선택</option>
            {(candidates.data ?? []).some((c) => c.eligible) && <optgroup label="이 기간 대상이 아닌 정회원">
              {(candidates.data ?? []).filter((c) => c.eligible).map((c) => <option key={c.memberId} value={c.memberId}>{c.name} ({c.studentId})</option>)}
            </optgroup>}
            {(candidates.data ?? []).some((c) => !c.eligible) && <optgroup label="정회원이 아닌 회원">
              {(candidates.data ?? []).filter((c) => !c.eligible).map((c) => <option key={c.memberId} value={c.memberId}>{c.name} ({c.studentId})</option>)}
            </optgroup>}
          </select></label>
        <button type="button" className={button} disabled={!pick || add.isPending} onClick={() => add.mutate()}>더하기</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <caption className="sr-only">{period.name} 회원별 납부 현황</caption>
          <thead><tr><th scope="col" className="w-10 py-2"><span className="sr-only">선택</span></th><th scope="col">이름</th><th scope="col">상태</th><th scope="col">납부일</th><th scope="col">메모</th></tr></thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.id} className="border-t border-[var(--app-hairline)]">
                <td className="py-1"><input type="checkbox" className="h-5 w-5" aria-label={`${r.name} 선택`} checked={selected.includes(r.id)} onChange={() => toggle(r.id)} /></td>
                <td>{r.name} <span className="text-xs text-[var(--app-muted)]">{r.studentId}</span></td>
                <td>{DUES_STATUS_LABEL[r.status]}</td><td>{r.paidOn ?? '-'}</td><td className="break-words">{r.memo ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {showHistory && (
        <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
          {(history.data ?? []).map((h, i) => <li key={i}>{h.createdAt.slice(0, 16).replace('T', ' ')} · {h.actorName ?? '-'} · {h.action} · {h.detail ?? ''}</li>)}
          {history.data?.length === 0 && <li>기록이 없습니다.</li>}
        </ul>
      )}
    </article>
  )
}

export default function AdminDues() {
  const [creating, setCreating] = useState(false)
  const periods = useQuery({ queryKey: ['dues', 'periods'], queryFn: listDuesPeriods })
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--theme-body-muted)]">학기별 회비 기간을 만들고 회원별 납부 상태를 관리합니다. 회원은 자기 상태만 볼 수 있습니다.</p>
        {!creating && <button type="button" className={button} onClick={() => setCreating(true)}>회비 기간 만들기</button>}
      </div>
      {creating && <PeriodForm onDone={() => setCreating(false)} />}
      {periods.isError && <p role="alert" className="text-sm">회비 기간을 불러오지 못했습니다.</p>}
      {periods.data?.length === 0 && <p className="text-sm">등록된 회비 기간이 없습니다.</p>}
      {periods.data?.map((period) => <PeriodPanel key={period.id} period={period} />)}
    </div>
  )
}
