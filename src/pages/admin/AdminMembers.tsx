import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listEligibleMembers } from '../../services/adminApi'
import { useAdminMembers } from './useAdminMembers'
import { showToast } from '../../components/common/Toast'
import { confirmDialog, promptDialog } from '../../components/common/ConfirmDialog'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import ErrorState from '../../components/common/ErrorState'
import { ASSIGNABLE_ROLES, ROLE_LABELS, displayStudentId } from '../../utils/roleAccess'
import RoleTag from '../../components/common/RoleTag'
import { Download } from 'lucide-react'
import { downloadMembersCsv } from './memberCsv'
import { ListCount, ListSearch, ListSelect, SortDirectionButton } from '../../components/common/ListTools'
import { compareNumber, compareRank, compareText, sortedBy, type SortDirection } from '../../utils/listTools'

const PAGE_SIZE = 30

const CREATE_MEMBER_ROLES = ['ASSOCIATE', 'USER', 'OFFICER', 'VICE_PRESIDENT']
const ROLE_FILTER_OPTIONS = [
  { value: 'ALL', label: '전체 역할' },
  ...ASSIGNABLE_ROLES.map((role) => ({ value: role as string, label: ROLE_LABELS[role] })),
]
const STATUS_FILTER_OPTIONS = [
  { value: 'ALL', label: '전체 인증 상태' },
  { value: 'VERIFIED', label: '이메일 인증' },
  { value: 'UNVERIFIED', label: '이메일 미인증' },
]
const MEMBER_SORT_OPTIONS = [
  { value: 'default', label: '기본 순서' },
  { value: 'name', label: '이름순' },
  { value: 'studentId', label: '학번순' },
  { value: 'generation', label: '기수순' },
  { value: 'role', label: '역할순' },
]

const initialCreateForm = {
  studentId: '',
  name: '',
  email: '',
  password: '',
  generation: '',
  role: 'USER',
  department: '',
  phone: '',
}

function parseInterests(raw) {
  if (!raw) return []
  return raw.split(',').map((item) => {
    if (item.startsWith('기타:')) return `기타 (${item.slice(3)})`
    return item
  })
}



export default function AdminMembers({ currentUser }: { currentUser: { studentId?: string } }) {
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const { members, total, loading, fetching, error, refetch, addMember, updateRole, updateGeneration, removeMember, resetPassword } = useAdminMembers({ page, size: PAGE_SIZE, search: query, role: roleFilter, status: statusFilter })
  const fetchingRef = useRef(fetching)
  useEffect(() => { fetchingRef.current = fetching }, [fetching])
  const [expanded, setExpanded] = useState(null)
  // The roster (명부), to show who is on it. The same list the 명부 인증 tab loads; if it cannot
  // be loaded the mark is simply left out.
  const rosterQuery = useQuery({
    queryKey: ['admin', 'eligible-members'],
    queryFn: async () => {
      const data = await listEligibleMembers()
      return Array.isArray(data) ? data : []
    },
  })
  const rosterIds = useMemo(() => {
    if (!rosterQuery.data) return null
    return {
      studentIds: new Set(rosterQuery.data.map((row) => String(row.studentId || '')).filter(Boolean)),
      graduateIds: new Set(rosterQuery.data.map((row) => String(row.id))),
    }
  }, [rosterQuery.data])
  const isOnRoster = (member) => {
    if (!rosterIds) return null
    const graduate = /^G\d{4}-(\d+)$/.exec(String(member.studentId || ''))
    return graduate ? rosterIds.graduateIds.has(graduate[1]) : rosterIds.studentIds.has(String(member.studentId || ''))
  }
  const [createExpanded, setCreateExpanded] = useState(false)
  const [createForm, setCreateForm] = useState(initialCreateForm)
  const [createError, setCreateError] = useState('')
  const [creating, setCreating] = useState(false)
  const createSubmitInFlightRef = useRef(false)
  const [sortKey, setSortKey] = useState('default')
  const [direction, setDirection] = useState<SortDirection>('asc')

  // Search and filters are applied by the server before pagination; sort only orders this page.
  const visibleMembers = useMemo(() => {
    if (sortKey === 'name') return sortedBy(members, (a, b) => compareText(a.name, b.name, direction))
    if (sortKey === 'studentId') return sortedBy(members, (a, b) => compareText(a.studentId, b.studentId, direction))
    if (sortKey === 'generation') return sortedBy(members, (a, b) => compareNumber(a.generation, b.generation, direction))
    if (sortKey === 'role') return sortedBy(members, (a, b) => compareRank(a.role || 'USER', b.role || 'USER', ASSIGNABLE_ROLES, direction))
    return members
  }, [members, sortKey, direction])

  const handleCreateChange = (event) => {
    const { name, value } = event.target
    setCreateForm((prev) => ({ ...prev, [name]: value }))
  }

  const validateCreateForm = () => {
    if (!/^\d{10}$/.test(createForm.studentId.trim())) return '학번은 숫자 10자리여야 합니다.'
    if (!createForm.name.trim()) return '이름을 입력해주세요.'
    if (!createForm.email.trim() || !createForm.email.includes('@')) return '올바른 이메일을 입력해주세요.'
    if (!createForm.password.trim()) return '임시 비밀번호를 입력해주세요.'
    if (!/^\d{1,3}$/.test(createForm.generation.trim())) return '기수는 숫자(1~3자리)로 입력해주세요.'
    if (!CREATE_MEMBER_ROLES.includes(createForm.role)) return '선택할 수 없는 역할입니다.'
    return ''
  }

  const handleCreateSubmit = async (event) => {
    event.preventDefault()
    if (createSubmitInFlightRef.current) return
    setCreateError('')
    const validationMessage = validateCreateForm()
    if (validationMessage) {
      setCreateError(validationMessage)
      return
    }

    createSubmitInFlightRef.current = true
    setCreating(true)
    try {
      await addMember({
        studentId: createForm.studentId.trim(),
        name: createForm.name.trim(),
        email: createForm.email.trim(),
        password: createForm.password,
        generation: createForm.generation.trim(),
        role: createForm.role,
        department: createForm.department.trim(),
        phone: createForm.phone.trim(),
      })
      await refetch()
      setCreateForm(initialCreateForm)
      setCreateExpanded(false)
      showToast({ message: '회원이 추가되었습니다.', tone: 'success' })
    } catch (err) {
      setCreateError(err.message || '회원 추가 중 오류가 발생했습니다.')
      showToast({ message: err.message || '회원 추가 중 오류가 발생했습니다.', tone: 'error' })
    } finally {
      createSubmitInFlightRef.current = false
      setCreating(false)
    }
  }

  const handleRoleUpdate = async (member, newRole) => {
    if (fetchingRef.current || !newRole || newRole === member.role) return
    try {
      await updateRole({ id: member.id, role: newRole })
    } catch (err) {
      showToast({ message: err.message || '역할 변경 중 오류가 발생했습니다.', tone: 'error' })
    }
  }

  const handleGenerationEdit = async (member) => {
    if (fetchingRef.current) return
    const generation = await promptDialog({
      message: `${member.name} 회원의 기수를 입력하세요. (숫자만, 예: 60)`,
      defaultValue: member.generation || '',
    })
    if (generation === null || fetchingRef.current) return
    if (!/^\d{1,3}$/.test(generation.trim())) {
      showToast({ message: '기수는 숫자(1~3자리)로 입력해주세요.', tone: 'error' })
      return
    }
    try {
      await updateGeneration({ id: member.id, generation: generation.trim() })
      showToast({ message: '기수가 변경되었습니다.' })
    } catch (err) {
      showToast({ message: err.message || '기수 변경 중 오류가 발생했습니다.', tone: 'error' })
    }
  }

  const handleDelete = async (member) => {
    if (fetchingRef.current) return
    if (!(await confirmDialog({ message: `${member.name} 회원을 삭제하시겠습니까?`, tone: 'danger' }))) return
    if (fetchingRef.current) return
    try {
      await removeMember(member.id)
      if (members.length === 1 && page > 0) setPage(page - 1)
    } catch (err) {
      showToast({ message: err.message || '삭제 중 오류가 발생했습니다.', tone: 'error' })
    }
  }

  const handlePasswordReset = async (member) => {
    if (fetchingRef.current) return
    const newPassword = await promptDialog({ message: `${member.name} (${member.studentId}) 회원의 새 임시 비밀번호를 입력하세요.\n(관리자 초기화는 공백만 입력할 수 없습니다.)` })
    if (!newPassword || fetchingRef.current) return
    try {
      await resetPassword({ id: member.id, password: newPassword })
      showToast({ message: '비밀번호가 초기화되었습니다.', tone: 'success' })
    } catch (err) {
      showToast({ message: err.message || '비밀번호 초기화 중 오류가 발생했습니다.', tone: 'error' })
    }
  }

  // The list as it is on screen (narrowed and ordered) as a spreadsheet file. It is personal
  // data leaving the site, so the president confirms first.
  const handleExport = async () => {
    if (fetchingRef.current || visibleMembers.length === 0) return
    const ok = await confirmDialog({
      message: `현재 페이지의 회원 ${visibleMembers.length}명의 이름, 학번, 이메일, 전화번호를 CSV 파일로 내려받습니다.\n개인정보이니 필요한 곳에만 쓰고, 쓴 뒤에는 지워 주세요.`,
    })
    if (!ok || fetchingRef.current) return
    downloadMembersCsv(visibleMembers)
    showToast({ message: `현재 페이지 회원 ${visibleMembers.length}명을 CSV로 내려받았습니다.`, tone: 'success' })
  }

  const createMemberPanel = (
    <section className="shape-cut-sm border border-[var(--app-hairline)] bg-black/5 p-4" aria-labelledby="add-member-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="add-member-heading" className="text-sm font-semibold text-[var(--theme-body-dark)]">회원 추가</h3>
          <p className="mt-1 text-xs leading-5 text-[var(--theme-body-muted)]">
            이메일 인증 완료 상태로 생성됩니다. 임시 비밀번호는 최초 로그인 후 변경하도록 안내해주세요.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateExpanded((prev) => !prev)}
          aria-expanded={createExpanded}
          aria-controls="add-member-form"
          className="apple-action-secondary px-3 py-2 text-sm"
        >
          회원 추가
        </button>
      </div>

      {createExpanded && (
        <form id="add-member-form" onSubmit={handleCreateSubmit} className="mt-4 grid gap-3">
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label htmlFor="addMemberStudentId" className="mb-1 block text-xs font-semibold text-[var(--theme-body-dark)]">학번</label>
              <input id="addMemberStudentId" name="studentId" value={createForm.studentId} onChange={handleCreateChange} inputMode="numeric" maxLength={10} className="w-full rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="addMemberName" className="mb-1 block text-xs font-semibold text-[var(--theme-body-dark)]">이름</label>
              <input id="addMemberName" name="name" value={createForm.name} onChange={handleCreateChange} className="w-full rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="addMemberEmail" className="mb-1 block text-xs font-semibold text-[var(--theme-body-dark)]">이메일</label>
              <input id="addMemberEmail" name="email" type="email" value={createForm.email} onChange={handleCreateChange} className="w-full rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-4">
            <div>
              <label htmlFor="addMemberPassword" className="mb-1 block text-xs font-semibold text-[var(--theme-body-dark)]">임시 비밀번호</label>
              <input id="addMemberPassword" name="password" type="password" value={createForm.password} onChange={handleCreateChange} autoComplete="new-password" className="w-full rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="addMemberGeneration" className="mb-1 block text-xs font-semibold text-[var(--theme-body-dark)]">기수</label>
              <input id="addMemberGeneration" name="generation" value={createForm.generation} onChange={handleCreateChange} inputMode="numeric" maxLength={3} className="w-full rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="addMemberRole" className="mb-1 block text-xs font-semibold text-[var(--theme-body-dark)]">역할</label>
              <select id="addMemberRole" name="role" value={createForm.role} onChange={handleCreateChange} className="w-full rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 py-2 text-sm">
                {CREATE_MEMBER_ROLES.map((role) => (
                  <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <button type="submit" disabled={creating} className="apple-action-primary min-h-10 w-full px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60">
                {creating ? '저장 중...' : '저장'}
              </button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="addMemberDepartment" className="mb-1 block text-xs font-semibold text-[var(--theme-body-dark)]">학과</label>
              <input id="addMemberDepartment" name="department" value={createForm.department} onChange={handleCreateChange} className="w-full rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="addMemberPhone" className="mb-1 block text-xs font-semibold text-[var(--theme-body-dark)]">전화번호</label>
              <input id="addMemberPhone" name="phone" value={createForm.phone} onChange={handleCreateChange} inputMode="tel" className="w-full rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-3 py-2 text-sm" />
            </div>
          </div>

          {createError && <p role="alert" className="rounded bg-[color-mix(in_srgb,var(--verdict-wrong)_10%,transparent)] px-3 py-2 text-sm font-semibold text-[var(--verdict-wrong)]">{createError}</p>}
        </form>
      )}
    </section>
  )

  if (loading) {
    return (
      <div className="space-y-3">
        {createMemberPanel}
        <SkeletonGroup label="회원 목록을 불러오는 중">
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="shape-cut-sm border border-[var(--app-hairline)] bg-black/5 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-56" />
                  </div>
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
            ))}
          </div>
        </SkeletonGroup>
      </div>
    )
  }
  if (error) return <ErrorState message={error} onRetry={() => refetch()} />

  return (
    <div className="space-y-3">
      {createMemberPanel}
      <div className="flex flex-wrap items-center gap-2" role="search" aria-label="회원 목록 찾기">
          <ListSearch value={query} onChange={(value) => { setQuery(value); setPage(0) }} placeholder="이름, 학번, 이메일, 학과, 전화번호" label="회원 검색" />
          <ListSelect value={roleFilter} onChange={(value) => { setRoleFilter(value); setPage(0) }} options={ROLE_FILTER_OPTIONS} label="역할로 거르기" />
          <ListSelect value={statusFilter} onChange={(value) => { setStatusFilter(value); setPage(0) }} options={STATUS_FILTER_OPTIONS} label="인증 상태로 거르기" />
          <ListSelect value={sortKey} onChange={setSortKey} options={MEMBER_SORT_OPTIONS} label="현재 페이지 정렬 기준" />
          <SortDirectionButton direction={direction} onChange={setDirection} disabled={sortKey === 'default'} />
          <ListCount shown={visibleMembers.length} total={total} />
          <button
            type="button"
            onClick={handleExport}
            disabled={fetching || visibleMembers.length === 0}
            className="apple-action-secondary inline-flex min-h-10 items-center gap-1.5 px-3 text-xs disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download size={13} aria-hidden="true" />
            현재 페이지 CSV 내보내기
          </button>
      </div>
      {fetching && <p role="status" className="text-xs text-[var(--theme-body-muted)]">회원 목록을 갱신하는 중...</p>}
      {visibleMembers.length === 0 && (
        <p className="text-sm text-[var(--theme-body-muted)]">조건에 맞는 회원이 없습니다.</p>
      )}
      {visibleMembers.map((member) => {
        const isSelf = member.studentId === currentUser.studentId
        const isExpanded = expanded === member.id
        const interests = parseInterests(member.interests)
        const hasExtra = member.aspiration || interests.length > 0

        return (
          <div key={member.id} className="shape-cut-sm border border-[var(--app-hairline)] bg-black/5">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-full sm:basis-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--theme-body-dark)]">{member.name}</span>
                  <span className="text-xs text-[var(--theme-body-muted)]">{displayStudentId(member.studentId)}</span>
                  {member.generation && <span className="text-xs font-semibold text-[var(--theme-body-muted)]">{member.generation}기</span>}
                  <RoleTag role={member.role} />
                  {isOnRoster(member) !== null && (
                    <span
                      data-testid={`roster-mark-${member.id}`}
                      className="rounded bg-black/8 px-2 py-0.5 text-xs font-semibold text-[var(--theme-body-dark)]"
                    >
                      {isOnRoster(member) ? '명부 등록' : '명부에 없음'}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 break-words text-xs text-[var(--theme-body-muted)]">
                  {member.email}
                  {member.emailVerified ? ' · 이메일 인증' : ' · 이메일 미인증'}
                  {member.phone && ` · ${member.phone}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {hasExtra && (
                  <button
                    type="button"
                    onClick={() => setExpanded(isExpanded ? null : member.id)}
                    className="text-xs font-semibold text-[var(--app-accent-text)] transition hover:underline"
                  >
                    {isExpanded ? '접기' : '상세'}
                  </button>
                )}
                {!isSelf && (
                  <>
                    <select
                      value={member.role || 'USER'}
                      disabled={fetching}
                      onChange={(event) => handleRoleUpdate(member, event.target.value)}
                      aria-label={`${member.name} 역할 변경`}
                      className="rounded border border-[var(--app-hairline)] bg-[var(--app-surface)] px-1.5 py-0.5 text-xs font-semibold text-[var(--app-text)]"
                    >
                      {ASSIGNABLE_ROLES.map((role) => (
                        <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={fetching}
                      onClick={() => handleGenerationEdit(member)}
                      className="text-xs font-semibold text-[var(--app-accent-text)] transition hover:underline"
                    >
                      기수 변경
                    </button>
                    <button
                      type="button"
                      disabled={fetching}
                      onClick={() => handlePasswordReset(member)}
                      className="text-xs font-semibold text-amber-800 transition hover:underline"
                    >
                      비번 초기화
                    </button>
                    <button
                      type="button"
                      disabled={fetching}
                      onClick={() => handleDelete(member)}
                      className="text-xs font-semibold text-[var(--verdict-wrong)] transition hover:underline"
                    >
                      삭제
                    </button>
                  </>
                )}
              </div>
            </div>

            {isExpanded && hasExtra && (
              <div className="space-y-2 border-t border-[var(--app-hairline)] bg-black/3 px-4 py-3">
                {interests.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-body-muted)]">관심 분야</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {interests.map((item) => (
                        <span key={item} className="rounded bg-black/8 px-2 py-0.5 text-xs font-semibold text-[var(--theme-body-dark)]">
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {member.aspiration && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--theme-body-muted)]">포부</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-[var(--theme-body-dark)]">{member.aspiration}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}
      <div className="flex items-center justify-between gap-3" aria-label="회원 목록 페이지">
        <button type="button" onClick={() => setPage((current) => current - 1)} disabled={page === 0 || fetching} className="apple-action-secondary px-3 py-2 text-sm disabled:opacity-50">이전</button>
        <span className="text-sm text-[var(--theme-body-muted)]">{page + 1} / {Math.max(1, Math.ceil(total / PAGE_SIZE))} 페이지</span>
        <button type="button" onClick={() => setPage((current) => current + 1)} disabled={(page + 1) * PAGE_SIZE >= total || fetching} className="apple-action-secondary px-3 py-2 text-sm disabled:opacity-50">다음</button>
      </div>
    </div>
  )
}
