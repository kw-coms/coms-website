import { useState } from 'react'
import MemberLink from '../../components/MemberLink'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import ErrorState from '../../components/common/ErrorState'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import {
  cancelLoan, createEquipment, decideLoan, deleteEquipment, listAllLoans, listEquipment, listMyLoans, requestLoan, updateEquipment,
  type EquipmentItem, type Loan,
} from '../../services/bookingApi'
import { addDays, MAX_DAYS_AHEAD, seoulToday } from '../../utils/bookingTime'
import { josa } from '../../utils/josa'

const STATUS: Record<Loan['status'], string> = { REQUESTED: '승인 대기', APPROVED: '빌려 감', REJECTED: '거절됨', RETURNED: '반납 완료', CANCELLED: '취소됨' }
const statusText = (loan: Loan) => (loan.overdue ? '반납 지연' : STATUS[loan.status])

export default function EquipmentTab({ manager, fullMember }: { manager: boolean; fullMember: boolean }) {
  const queryClient = useQueryClient()
  const items = useQuery({ queryKey: ['booking', 'equipment'], queryFn: listEquipment })
  const mine = useQuery({ queryKey: ['booking', 'loans', 'mine'], queryFn: listMyLoans })
  const [asking, setAsking] = useState<number | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['booking'] })
  const fail = (err: Error) => showToast({ message: err.message || '처리하지 못했습니다.', tone: 'error' })
  const cancel = useMutation({ mutationFn: cancelLoan, onSuccess: () => { showToast({ message: '신청을 취소했습니다.' }); refresh() }, onError: fail })

  return (
    <div className="space-y-6">
      <section aria-label="빌릴 수 있는 장비">
        <h2 className="text-base font-bold">장비</h2>
        {items.isError && <ErrorState message="장비 목록을 불러오지 못했습니다." onRetry={() => items.refetch()} />}
        {items.data && items.data.length === 0 && <p className="mt-1 text-sm text-[var(--app-muted)]">등록된 장비가 없습니다.</p>}
        <ul className="mt-2 grid gap-3 sm:grid-cols-2">
          {(items.data ?? []).map((item) => (
            <li key={item.id} className="bk-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold [overflow-wrap:anywhere]">{item.name}</p>
                  {item.description && <p className="text-sm text-[var(--app-muted)]">{item.description}</p>}
                </div>
                <span className="bk-chip">{item.available ? `오늘 ${item.freeNow}/${item.quantity}개` : '대여 중지'}</span>
              </div>
              {item.available && !fullMember && <p className="mt-3 text-sm text-[var(--app-muted)]">정회원만 빌릴 수 있습니다.</p>}
              {item.available && fullMember && asking !== item.id && (
                <button type="button" className="apple-action-secondary mt-3 min-h-11 px-4 text-sm" aria-label={`${item.name} 빌리기`} onClick={() => setAsking(item.id)}>빌리기</button>
              )}
              {asking === item.id && <LoanForm item={item} onDone={() => { setAsking(null); refresh() }} onClose={() => setAsking(null)} fail={fail} />}
              {manager && <ItemEditor key={`${item.id}:${item.name}:${item.quantity}:${item.available}`} item={item} onChanged={refresh} fail={fail} />}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="내 대여">
        <h2 className="text-base font-bold">내 대여</h2>
        {mine.data && mine.data.length === 0 && <p className="mt-1 text-sm text-[var(--app-muted)]">신청한 대여가 없습니다.</p>}
        <ul className="mt-2 grid gap-2">
          {(mine.data ?? []).map((loan) => (
            <li key={loan.id} className="bk-line">
              <span>{loan.equipmentName} · {loan.startDate} ~ {loan.dueDate} · <b className={loan.overdue ? 'bk-late' : ''}>{statusText(loan)}</b></span>
              {loan.status === 'REQUESTED' && <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => cancel.mutate(loan.id)}>신청 취소</button>}
            </li>
          ))}
        </ul>
      </section>

      {manager && <ManagerLoans onChanged={refresh} fail={fail} />}
      {manager && <NewEquipment onChanged={refresh} fail={fail} />}
    </div>
  )
}

function LoanForm({ item, onDone, onClose, fail }: { item: EquipmentItem; onDone: () => void; onClose: () => void; fail: (err: Error) => void }) {
  const today = seoulToday()
  const [start, setStart] = useState(today)
  const [due, setDue] = useState(addDays(today, 6))
  const [note, setNote] = useState('')
  const ask = useMutation({
    mutationFn: requestLoan,
    onSuccess: () => { showToast({ message: '신청했습니다. 운영진이 승인하면 알려 드려요.', tone: 'success' }); onDone() },
    onError: fail,
  })
  return (
    <form className="mt-3 grid gap-2" aria-label={`${item.name} 빌리기`} onSubmit={(event) => { event.preventDefault(); ask.mutate({ equipmentId: item.id, startDate: start, dueDate: due, note: note.trim() }) }}>
      <div className="flex flex-wrap gap-2">
        <label className="bk-field">시작일<input type="date" className="ui-field" value={start} min={today} max={addDays(today, MAX_DAYS_AHEAD)} onChange={(event) => { setStart(event.target.value); if (due < event.target.value || due > addDays(event.target.value, 13)) setDue(event.target.value) }} required /></label>
        <label className="bk-field">반납 예정일<input type="date" className="ui-field" value={due} min={start} max={addDays(start, 13)} onChange={(event) => setDue(event.target.value)} required /></label>
      </div>
      <label className="bk-field">쓰임새 (선택)<input className="ui-field" value={note} maxLength={200} placeholder="예: 해커톤 준비" onChange={(event) => setNote(event.target.value)} /></label>
      <p className="text-xs text-[var(--app-muted)]">한 번에 최대 14일까지 빌릴 수 있어요.</p>
      <div className="flex gap-2">
        <button type="submit" className="apple-action-primary min-h-11 px-4 text-sm" disabled={ask.isPending}>신청하기</button>
        <button type="button" className="apple-action-secondary min-h-11 px-4 text-sm" onClick={onClose}>닫기</button>
      </div>
    </form>
  )
}

/** Remounted whenever the server's values change (see the key), so a stale checkbox can never undo another officer's edit. */
function ItemEditor({ item, onChanged, fail }: { item: EquipmentItem; onChanged: () => void; fail: (err: Error) => void }) {
  const [quantity, setQuantity] = useState(item.quantity)
  const [available, setAvailable] = useState(item.available)
  const save = useMutation({
    // Only what was changed here is sent; the server leaves the rest as it is.
    mutationFn: () => updateEquipment(item.id, {
      ...(quantity !== item.quantity ? { quantity } : {}),
      ...(available !== item.available ? { available } : {}),
    }),
    onSuccess: () => { showToast({ message: '저장했습니다.', tone: 'success' }); onChanged() },
    onError: fail,
  })
  const remove = useMutation({ mutationFn: () => deleteEquipment(item.id), onSuccess: () => { showToast({ message: '장비를 지웠습니다.' }); onChanged() }, onError: fail })
  return (
    <div className="bk-manager mt-3 flex flex-wrap items-end gap-2" aria-label={`${item.name} 관리`}>
      <label className="bk-field">수량<input type="number" min={1} max={999} className="ui-field w-24" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} /></label>
      <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-[18px] w-[18px]" checked={available} onChange={(event) => setAvailable(event.target.checked)} />대여 가능</label>
      <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => save.mutate()} disabled={save.isPending}>저장</button>
      <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={async () => { if (await confirmDialog({ message: `${item.name}${josa(item.name, '을', '를')} 지울까요?`, tone: 'danger' })) remove.mutate() }}>삭제</button>
    </div>
  )
}

function NewEquipment({ onChanged, fail }: { onChanged: () => void; fail: (err: Error) => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [quantity, setQuantity] = useState(1)
  const add = useMutation({
    mutationFn: createEquipment,
    onSuccess: () => { setName(''); setDescription(''); setQuantity(1); showToast({ message: '장비를 등록했습니다.', tone: 'success' }); onChanged() },
    onError: fail,
  })
  return (
    <section aria-label="운영진: 장비 등록" className="bk-manager">
      <h2 className="text-base font-bold">운영진: 장비 등록</h2>
      <form className="mt-3 flex flex-wrap items-end gap-2" aria-label="장비 등록" onSubmit={(event) => { event.preventDefault(); add.mutate({ name: name.trim(), description: description.trim(), quantity, available: true }) }}>
        <label className="bk-field bk-grow">이름<input className="ui-field" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} required /></label>
        <label className="bk-field bk-grow">설명<input className="ui-field" value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} /></label>
        <label className="bk-field">수량<input type="number" min={1} max={999} className="ui-field w-24" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} /></label>
        <button type="submit" className="apple-action-primary min-h-11 px-4 text-sm" disabled={add.isPending}>등록</button>
      </form>
    </section>
  )
}

function ManagerLoans({ onChanged, fail }: { onChanged: () => void; fail: (err: Error) => void }) {
  const all = useQuery({ queryKey: ['booking', 'loans', 'all'], queryFn: listAllLoans })
  const decide = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'approve' | 'reject' | 'return' }) => decideLoan(id, action),
    onSuccess: () => { showToast({ message: '처리했습니다.', tone: 'success' }); onChanged() },
    onError: fail,
  })
  const open = (all.data ?? []).filter((loan) => loan.status === 'REQUESTED' || loan.status === 'APPROVED')
  return (
    <section aria-label="운영진: 대여 신청" className="bk-manager">
      <h2 className="text-base font-bold">운영진: 대여 신청과 반납</h2>
      {all.isError && <ErrorState message="신청 목록을 불러오지 못했습니다." onRetry={() => all.refetch()} />}
      {all.data && open.length === 0 && <p className="mt-1 text-sm text-[var(--app-muted)]">처리할 신청이 없습니다.</p>}
      <ul className="mt-2 grid gap-2">
        {open.map((loan) => (
          <li key={loan.id} className="bk-line">
            <span>{loan.memberName ? <MemberLink profileId={loan.memberProfileId} name={loan.memberName} generation={loan.memberGeneration} dense /> : '회원'} · {loan.equipmentName} · {loan.startDate} ~ {loan.dueDate} · <b className={loan.overdue ? 'bk-late' : ''}>{statusText(loan)}</b>{loan.note ? ` · ${loan.note}` : ''}</span>
            <span className="flex gap-2">
              {loan.status === 'REQUESTED' && <>
                <button type="button" className="apple-action-primary min-h-11 px-3 text-sm" onClick={() => decide.mutate({ id: loan.id, action: 'approve' })}>승인 {loan.memberName}</button>
                <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => decide.mutate({ id: loan.id, action: 'reject' })}>거절 {loan.memberName}</button>
              </>}
              {loan.status === 'APPROVED' && <button type="button" className="apple-action-secondary min-h-11 px-3 text-sm" onClick={() => decide.mutate({ id: loan.id, action: 'return' })}>반납 처리 {loan.memberName}</button>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
