import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { approvePendingSignup, listPendingSignupApprovals, rejectPendingSignup } from '../../services/adminApi'
import { queryKeys } from '../../services/queryKeys'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { showToast } from '../../components/common/Toast'
import { displayStudentId } from '../../utils/roleAccess'

type PendingSignupApproval = {
  id: string
  studentId: string
  name: string
  email: string
  phone: string | null
  department: string | null
  generation: string | null
  signupType: string
  requestedAt: string
  rosterPhone: string | null
  awaitingApproval: boolean
  expiresAt: string
}

const minute = (value: string) => String(value || '').slice(0, 16).replace('T', ' ')

// Signups through a roster row without an email. Name and 학번 are not secret, so the email code
// alone does not show who signed up: the account only exists once the 회장 approves here.
// Rejecting drops the signup and frees the roster row for the real member. Signups still at the
// email-code step are listed too, so one started by someone who only knows the 학번 can be cleared.
export default function AdminSignupApprovals() {
  const queryClient = useQueryClient()
  const [busyId, setBusyId] = useState<string | null>(null)
  const { data, error } = useQuery<PendingSignupApproval[]>({
    queryKey: queryKeys.admin.pendingSignups(),
    queryFn: async () => {
      const rows = await listPendingSignupApprovals()
      return Array.isArray(rows) ? rows : []
    },
  })
  const rows = data ?? []
  const waiting = rows.filter((row) => row.awaitingApproval)
  const verifying = rows.filter((row) => !row.awaitingApproval)
  // Several verified applicants can wait for one roster row; the server lists them next to each other.
  const othersFor = (row: PendingSignupApproval) =>
    waiting.filter((item) => item.studentId === row.studentId && item.id !== row.id).length
  if (!error && rows.length === 0) return null

  const decide = async (row: PendingSignupApproval, approve: boolean) => {
    const who = `${row.name} (${displayStudentId(row.studentId)})`
    const ok = await confirmDialog(approve
      ? {
        title: '가입 승인',
        message: `${who}의 가입을 승인합니다.\n명부의 전화번호와 같은지, 본인에게 직접 확인했는지 보고 승인해 주세요. 승인하면 바로 회원 권한(동방 비밀번호 포함)이 생깁니다.${othersFor(row) > 0 ? `\n같은 학번으로 기다리는 다른 신청 ${othersFor(row)}건은 거절됩니다.` : ''}`,
        confirmText: '승인',
      }
      : row.awaitingApproval
        ? {
          title: '가입 거절',
          message: `${who}의 가입 신청을 거절합니다.\n신청이 지워지고, 그 명부 자리로 다시 가입할 수 있게 됩니다.`,
          confirmText: '거절',
          tone: 'danger',
        }
        : {
          title: '신청 지우기',
          message: `${who}로 이메일 인증 중인 가입 신청을 지웁니다.\n본인이 아닌 사람이 먼저 신청해 본인이 가입하지 못할 때 쓰세요. 지우면 그 학번으로 바로 다시 가입할 수 있게 됩니다.`,
          confirmText: '지우기',
          tone: 'danger',
        })
    if (!ok) return
    setBusyId(row.id)
    try {
      await (approve ? approvePendingSignup(row.id) : rejectPendingSignup(row.id))
      showToast(approve
        ? `${row.name} 님의 가입을 승인했습니다.`
        : `${row.name} 님의 가입 신청을 ${row.awaitingApproval ? '거절했습니다' : '지웠습니다'}.`)
      queryClient.setQueryData<PendingSignupApproval[]>(queryKeys.admin.pendingSignups(),
        (current) => (current ?? []).filter((item) => item.id !== row.id && !(approve && item.studentId === row.studentId)))
      if (approve) queryClient.invalidateQueries({ queryKey: queryKeys.admin.members() })
    } catch (err) {
      showToast({ message: err.message || '처리하지 못했습니다.', tone: 'error' })
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.pendingSignups() })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section aria-labelledby="signup-approvals-heading" className="rounded-lg border border-[var(--app-accent)]/30 bg-[var(--app-accent-soft)] p-4">
      <h3 id="signup-approvals-heading" className="text-sm font-semibold text-[var(--theme-body-dark)]">
        가입 확인 대기 <span className="text-[var(--app-accent-text)]">{waiting.length}건</span>
      </h3>
      <p className="mt-1 text-xs leading-5 text-[var(--theme-body-muted)]">
        명부에 이메일이 없어 학번과 이름만으로 맞춘 가입 신청입니다. 이메일 인증은 끝났지만, 다른 사람이 대신 신청했을 수 있어 승인 전에는 계정이 없습니다. 같은 학번으로 여러 명(최대 3명)이 기다릴 수 있고, 하나를 승인하면 나머지는 거절됩니다.
        <br />
        회원의 이메일을 명부에 넣어 두면, 그 회원은 승인 없이 그 이메일로 바로 가입할 수 있습니다.
      </p>
      {error && <p className="ui-error mt-2 text-sm">{error.message || '가입 신청을 불러오지 못했습니다.'}</p>}
      <ul className="mt-3 space-y-2">
        {waiting.map((row) => {
          const phoneMatches = Boolean(row.rosterPhone) && row.rosterPhone === row.phone?.replace(/\D/g, '')
          return (
            <li key={row.id} data-pending-signup={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-[var(--app-surface)] px-3 py-2 text-sm">
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-semibold text-[var(--theme-body-dark)]">
                  {row.name} <span className="font-normal text-[var(--theme-body-muted)]">{displayStudentId(row.studentId)}{row.generation ? ` · ${row.generation}기` : ''}</span>
                  {othersFor(row) > 0 && <span className="ml-2 text-xs font-normal text-[var(--app-accent-text)]">같은 학번 신청 {othersFor(row) + 1}건 중 하나</span>}
                </p>
                <p className="break-all text-xs text-[var(--theme-body-muted)]">
                  {row.email} · 전화 {row.phone || '-'}
                  {' '}({row.rosterPhone ? (phoneMatches ? '명부와 같음' : `명부 ${row.rosterPhone}`) : '명부에 전화 없음'})
                  {' '}· 신청 {minute(row.requestedAt)}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => decide(row, true)}
                  className="apple-action-primary min-h-11 px-4 text-sm disabled:opacity-50"
                >
                  승인
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => decide(row, false)}
                  className="apple-action-secondary min-h-11 px-4 text-sm disabled:opacity-50"
                >
                  거절
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {verifying.length > 0 && (
        <>
          <h4 className="mt-4 text-sm font-semibold text-[var(--theme-body-dark)]">
            이메일 인증 중 <span className="text-[var(--theme-body-muted)]">{verifying.length}건</span>
          </h4>
          <p className="mt-1 text-xs leading-5 text-[var(--theme-body-muted)]">
            아직 이메일 인증을 마치지 않은 신청입니다. 처음 신청한 때부터 1시간 뒤 저절로 사라집니다. 학번을 아는 다른 사람이 먼저 신청해 본인이 가입하지 못한다고 하면 지워 주세요.
          </p>
          <ul className="mt-2 space-y-2">
            {verifying.map((row) => (
              <li key={row.id} data-pending-signup={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-[var(--app-surface)] px-3 py-2 text-sm">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold text-[var(--theme-body-dark)]">
                    {row.name} <span className="font-normal text-[var(--theme-body-muted)]">{displayStudentId(row.studentId)}</span>
                  </p>
                  <p className="break-all text-xs text-[var(--theme-body-muted)]">
                    {row.email} · 신청 {minute(row.requestedAt)} · {minute(row.expiresAt)} 사라짐
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => decide(row, false)}
                  className="apple-action-secondary min-h-11 px-4 text-sm disabled:opacity-50"
                >
                  지우기
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
