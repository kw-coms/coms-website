import { request, requestNoContent } from '../../services/apiClient'
import { useEffect, useMemo, useRef, useState } from 'react'
import { displayStudentId } from '../../utils/roleAccess'
import { importEligibleMembers, addEligibleMember, listEligibleMembers, updateEligibleMember, deleteEligibleMember, applyEligibleMemberSuggestion } from '../../services/adminApi'
import { showToast } from '../../components/common/Toast'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { ListCount, ListSearch, ListSelect, SortableTh } from '../../components/common/ListTools'
import { useAdminMembers } from './useAdminMembers'
import { compareNumber, compareText, matchesQuery, nextColumnSort, sortedBy, type SortDirection } from '../../utils/listTools'
import { Download, Printer } from 'lucide-react'
import RosterBooklet from '../../features/rosterBooklet/BookletPrintView'
import { listClubOfficers } from '../../services/clubOfficerApi'
import type { TermView } from '../../features/clubOfficers/clubOfficers'
import { downloadRosterCsv, isGraduateRow } from './rosterCsv'
import AdminSignupApprovals from './AdminSignupApprovals'
import '../../styles/admin-roster.css'
import ErrorState from '../../components/common/ErrorState'

type RosterSortKey = 'studentId' | 'name' | 'generation'

const SIGNUP_FILTER_OPTIONS = [
  { value: 'ALL', label: '전체' },
  { value: 'JOINED', label: '가입함' },
  { value: 'NOT_JOINED', label: '미가입' },
]

// Account id issued to a graduate at signup: G{입학연도}-{명부 id}. Same shape roleAccess's
// displayStudentId() recognises.
const GRADUATE_ACCOUNT_ID = /^G\d{4}-\d+$/

type MergeRow = {
  id: number; name: string; studentId?: string; generation?: string; admissionYear?: number
  phone?: string; email?: string; department?: string; officerHistory?: string
  academicStatus?: string; initialRole?: string; suggestedMemberId?: number
  phoneFromAccount?: boolean; emailFromAccount?: boolean
}

const mergeFields = [
  ['phone', '전화번호'], ['email', '이메일'], ['department', '학부/학과'], ['officerHistory', '회장단 이력'],
] as const

function RosterMerge({ rows, linked, refresh }: {
  rows: MergeRow[]; linked: (row: MergeRow) => boolean; refresh: () => Promise<void>
}) {
  const [pair, setPair] = useState('')
  const [reverse, setReverse] = useState(false)
  const [take, setTake] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pairs = useMemo(() => {
    const found = new Map<string, [MergeRow, MergeRow]>()
    const groups = new Map<string, MergeRow[]>()
    for (const row of rows) {
      const digits = (row.phone || '').replace(/\D/g, '')
      const keys = ['n' + row.name.trim(), digits && !row.phoneFromAccount ? 'p' + digits : '']
      for (const key of keys.filter(k => k.length > 1)) {
        const group = groups.get(key) || []
        for (const prev of group) found.set(Math.min(prev.id, row.id) + ':' + Math.max(prev.id, row.id), [prev, row])
        group.push(row)
        groups.set(key, group)
      }
    }
    return found
  }, [rows])
  const [excluded, setExcluded] = useState<string[] | null>(null)
  const [archive, setArchive] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    request('/api/admin/eligible-members/distinct-pairs')
      .then(data => { if (active) setExcluded(data) })
      .catch(() => { if (active) setError('제외 목록을 불러오지 못했습니다.') })
    return () => { active = false }
  }, [retry, rows])
  const allRows = new Map(rows.map(row => [String(row.id), row] as const))
  const hidden = new Set(excluded || [])
  const candidates = [...pairs].filter(([key]) => !hidden.has(key))
  const archived: [string, [MergeRow, MergeRow]][] = []
  for (const key of hidden) {
    const [left, right] = key.split(':')
    const a = allRows.get(left)
    const b = allRows.get(right)
    if (a && b) archived.push([key, [a, b]])
  }
  const options = archive ? archived : candidates
  const selected = options.find(([key]) => key === pair)?.[1]
  async function changePair() {
    if (!selected || busy) return
    const [a, b] = selected
    const action = archive ? '중복 후보로 복구' : '동명이인으로 제외'
    setBusy(true)
    setError('')
    try {
      if (!(await confirmDialog({ message: labelRow(a) + ' ↔ ' + labelRow(b) + ' 두 행을 ' + action + '하시겠습니까? 모든 관리자에게 적용되며 명부 정보는 유지됩니다.' }))) return
      const query = new URLSearchParams({ first: String(a.id), second: String(b.id), excluded: String(!archive) })
      await requestNoContent('/api/admin/eligible-members/distinct-pairs?' + query, { method: 'PUT' })
      setExcluded(prev => archive ? (prev || []).filter(k => k !== pair) : [...new Set([...(prev || []), pair])])
      reset('')
      setRetry(v => v + 1)
      showToast({ message: action + '했습니다.', tone: 'success' })
    } catch (err) {
      setError(err instanceof Error ? err.message : '처리하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }
  const keep = selected?.[reverse ? 1 : 0]
  const remove = selected?.[reverse ? 0 : 1]
  const blocked = remove && (linked(remove) || remove.studentId || remove.suggestedMemberId)
  function reset(value: string, swap = false) {
    setPair(value)
    setReverse(swap)
    setTake([])
    setError('')
  }
  async function submitMerge() {
    if (!keep || !remove || busy || blocked) return
    setBusy(true)
    setError('')
    try {
      const ok = await confirmDialog({
        tone: 'danger',
        message: keep.name + ' (#' + keep.id + ') 행을 남기고 ' + remove.name + ' (#' + remove.id +
          ') 행을 삭제합니다. 이전할 항목은 ' + (mergeFields.filter(([k]) => take.includes(k)).map(([, label]) => label).join(', ') || '없음') +
          '입니다. 선택하지 않은 대상 정보는 사라집니다. 같은 사람임을 확인했으며 병합하시겠습니까?',
      })
      if (!ok) return
      await requestNoContent('/api/admin/eligible-members/merge', {
        method: 'POST', body: JSON.stringify({ keep, remove, take, confirmed: true }),
      })
      reset('')
      showToast({ message: '두 명부 행을 병합했습니다.', tone: 'success' })
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : '병합에 실패했습니다.')
    } finally {
      setBusy(false)
    }
  }
  const labelRow = (r: MergeRow) => (r.generation || '?') + '기 ' + r.name + ' (#' + r.id + ')' + (linked(r) ? ' · 가입함' : '')
  if (!excluded) return <div className="my-3 text-sm" role="status">{error || '중복 후보 불러오는 중…'}
    {error && <button type="button" onClick={() => { setError(''); setRetry(v => v + 1) }}>다시 시도</button>}
  </div>
  return (
    <details className="my-4 rounded-xl border border-current/20 p-4 text-sm">
      <summary className="cursor-pointer font-semibold">중복 명부 비교 및 병합 · {candidates.length}쌍 · 제외 {archived.length}쌍</summary>
      <p className="my-3">이름 또는 전화번호가 같은 행입니다. 동명이인은 병합하지 마세요. 이름·학번·기수·재학 구분·등급은 남길 행을 따릅니다.</p>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-2">
          {[false, true].map(mode => <button type="button" key={String(mode)} aria-pressed={archive === mode}
            className={(archive === mode ? 'apple-action-primary' : 'apple-action-secondary') + ' px-3 py-2'}
            onClick={() => { reset(''); setArchive(mode) }}>
            {mode ? '제외한 동명이인 (' + archived.length + ')' : '중복 후보 (' + candidates.length + ')'}
          </button>)}
        </div>
        {options.length === 0 && <p>{archive ? '제외한 동명이인이 없습니다.' : '현재 중복 후보가 없습니다.'}</p>}
        <select disabled={!options.length} aria-label="비교할 명부 두 행" className="w-full rounded-lg border p-2 text-black bg-white" value={pair} onChange={e => reset(e.target.value)}>
          <option value="">비교할 두 행 선택</option>
          {options.map(([id, [a, b]]) => <option key={id} value={id}>{labelRow(a)} ↔ {labelRow(b)}</option>)}
        </select>
        {keep && remove && archive && <div className="overflow-x-auto">
          <table aria-label="제외한 두 행 비교" className="w-full text-left [&_td]:p-2 [&_th]:p-2">
            <thead><tr><th>항목</th><th>{labelRow(keep)}</th><th>{labelRow(remove)}</th></tr></thead>
            <tbody>{([['studentId', '학번'], ['admissionYear', '입학연도'], ...mergeFields] as const).map(([k, label]) =>
              <tr key={k}><th>{label}</th><td>{keep[k] || '—'}</td><td>{remove[k] || '—'}</td></tr>)}</tbody>
          </table>
        </div>}
        {keep && remove && !archive && <>
          <button type="button" className="apple-action-secondary px-3 py-2" onClick={() => reset(pair, !reverse)}>남길 행 바꾸기</button>
          <div className="overflow-x-auto">
            <table aria-label="병합 전 비교" className="w-full text-left [&_td]:p-2 [&_th]:p-2 [&_tr]:border-b">
              <thead><tr><th>항목</th><th>남길 행</th><th>삭제할 행</th><th>병합 결과</th></tr></thead>
              <tbody>
                <tr><th>회원</th><td>{labelRow(keep)}</td><td>{labelRow(remove)}</td><td>{labelRow(keep)}</td></tr>
                {([['studentId','학번'],['admissionYear','입학연도'],['academicStatus','재학 구분'],['initialRole','가입 등급']] as const).map(([k, label]) =>
                  <tr key={k}><th>{label}</th><td>{keep[k] || '—'}</td><td>{remove[k] || '—'}</td><td>{keep[k] || '—'}</td></tr>)}
                {mergeFields.map(([k, label]) => <tr key={k}>
                  <th>{label}</th><td>{keep[k] || '—'}</td><td>{remove[k] || '—'}
                    {remove[k] && remove[k] !== keep[k] && <label className="block whitespace-nowrap">
                      <input type="checkbox" checked={take.includes(k)} onChange={e => setTake(e.target.checked ? [...take, k] : take.filter(x => x !== k))} /> {label} 가져오기
                    </label>}
                  </td><td className="font-semibold">{(take.includes(k) ? remove[k] : keep[k]) || '—'}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          {blocked && <p role="alert">학번이나 연결 계정이 있는 행은 삭제할 수 없습니다. 남길 행을 바꿔 주세요.</p>}
          <button type="button" className="apple-action-primary px-4 py-2 disabled:opacity-50" disabled={!!blocked || busy} onClick={submitMerge}>병합 내용 확인</button>
        </>}
        {selected && <button type="button" className="apple-action-secondary px-4 py-2" onClick={changePair}>
          {archive ? '중복 후보로 복구' : '동명이인으로 제외'}
        </button>}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </details>
  )
}

export default function AdminRoster() {
  const fileInputRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [roster, setRoster] = useState([])
  const [loadingRoster, setLoadingRoster] = useState(true)
  const [rosterError, setRosterError] = useState('')
  const [addForm, setAddForm] = useState({ mode: 'current', studentId: '', name: '', admissionYear: '', generation: '', phone: '', email: '', department: '', officerHistory: '' })
  // 졸업생 폼에서 자동 채움된 쪽. 관리자가 직접 친 필드는 자동 계산으로 덮어쓰지 않는다.
  const [autoFilled, setAutoFilled] = useState<'admissionYear' | 'generation' | null>(null)
  const [adding, setAdding] = useState(false)
  const [addResult, setAddResult] = useState('')
  const [addError, setAddError] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState({ academicStatus: 'AUTO', studentId: '', name: '', phone: '', email: '', generation: '', department: '', officerHistory: '' })
  const [editSaving, setEditSaving] = useState(false)
  const [applyingId, setApplyingId] = useState<number | null>(null)
  const [applyError, setApplyError] = useState<{ id: number; message: string } | null>(null)
  const editOriginalRef = useRef(null)
  const [rosterQuery, setRosterQuery] = useState('')
  const [rosterSort, setRosterSort] = useState<{ key: RosterSortKey; direction: SortDirection } | null>(null)
  const [signupFilter, setSignupFilter] = useState('ALL')

  // Which roster rows already have an account. A member's id is the row's 학번; a graduate's
  // is G{입학연도}-{명부 id}. Unknown until the member list has loaded (and if it cannot be
  // loaded, the column simply stays empty).
  const { members: signedUpMembers, loading: membersLoading, error: membersError } = useAdminMembers()
  const signupKnown = !membersLoading && !membersError
  const { accountIds, graduateRosterIds } = useMemo(() => {
    const ids = new Set<string>()
    const rosterIds = new Set<string>()
    for (const member of signedUpMembers) {
      const id = String(member.studentId || '')
      if (!id) continue
      ids.add(id)
      const graduate = /^G\d{4}-(\d+)$/.exec(id)
      if (graduate) rosterIds.add(graduate[1])
    }
    return { accountIds: ids, graduateRosterIds: rosterIds }
  }, [signedUpMembers])
  const hasAccount = (member: { id: number | string; studentId?: string | null }) => (
    (Boolean(member.studentId) && accountIds.has(String(member.studentId))) || graduateRosterIds.has(String(member.id))
  )

  // What the table shows: narrowed by the search, then ordered by the column whose heading was
  // pressed. The row being edited stays in view even if it no longer matches the search.
  const visibleRoster = useMemo(() => {
    const narrowed = roster.filter((member) => {
      if (member.id === editingId) return true
      if (signupKnown && signupFilter !== 'ALL' && hasAccount(member) !== (signupFilter === 'JOINED')) return false
      return matchesQuery(rosterQuery, [member.name, member.studentId, member.department, member.phone, member.email, member.officerHistory, statusLabel(member), member.generation && `${member.generation}기`])
    })
    if (!rosterSort) return narrowed
    const { key, direction } = rosterSort
    if (key === 'generation') return sortedBy(narrowed, (a, b) => compareNumber(a.generation, b.generation, direction))
    return sortedBy(narrowed, (a, b) => compareText(a[key], b[key], direction))
    // hasAccount reads the two sets, which are in the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster, rosterQuery, rosterSort, editingId, signupFilter, signupKnown, accountIds, graduateRosterIds])
  const sortRosterBy = (key: RosterSortKey) => setRosterSort((current) => nextColumnSort(current, key))

  const loadRoster = async () => {
    setRosterError('')
    try {
      const data = await listEligibleMembers()
      setRoster(data)
    } catch (err) {
      setRosterError(err.message || '명부를 불러오지 못했습니다.')
    } finally {
      setLoadingRoster(false)
    }
  }

  useEffect(() => {
    let mounted = true
    listEligibleMembers()
      .then((data) => { if (mounted) setRoster(data) })
      .catch((err) => { if (mounted) setRosterError(err.message || '명부를 불러오지 못했습니다.') })
      .finally(() => { if (mounted) setLoadingRoster(false) })
    return () => { mounted = false }
  }, [])

  const handleUpload = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    setUploading(true)
    setResult(null)
    setError('')
    try {
      const data = await importEligibleMembers(file)
      setResult(data)
      await loadRoster()
    } catch (err) {
      setError(err.message || '명부를 가져오지 못했습니다.')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleAdd = async (e) => {
    e.preventDefault()
    const isGraduate = addForm.mode === 'graduate'
    if (!addForm.name.trim()) return
    if (!isGraduate && !addForm.studentId.trim() && !addForm.generation.trim()) return
    if (isGraduate && !addForm.studentId.trim() && !addForm.admissionYear.trim() && !addForm.generation.trim()) return
    if (isGraduate && !addForm.studentId.trim() && !addForm.admissionYear.trim() && parseInt(addForm.generation.trim(), 10) < 1) return
    setAdding(true)
    setAddResult('')
    setAddError('')
    try {
      const payload: { name: string; studentId?: string; admissionYear?: string; generation?: string; phone?: string; email?: string; department?: string; officerHistory?: string; graduate?: boolean } = { name: addForm.name.trim() }
      if (!isGraduate) {
        // 학번 미상이면 이름+기수(+전화)만으로 임시 등록되고, 학번은 나중에 편집으로 채운다.
        if (addForm.studentId.trim()) payload.studentId = addForm.studentId.trim()
        if (addForm.generation.trim()) payload.generation = addForm.generation.trim()
      } else {
        // 입학연도와 기수는 따로 정할 수 있다(2학년 가입 등) — 둘 다 있으면 둘 다 보낸다.
        // 학번이 있으면 입학연도는 학번이 정하므로 따로 보내지 않는다(서버가 졸업 연도인지 확인한다).
        if (addForm.studentId.trim()) {
          payload.studentId = addForm.studentId.trim()
          payload.graduate = true
        } else if (addForm.admissionYear.trim()) {
          payload.admissionYear = addForm.admissionYear.trim()
        }
        if (addForm.generation.trim()) payload.generation = addForm.generation.trim()
      }
      if (addForm.phone.trim()) payload.phone = addForm.phone.trim()
      if (addForm.email.trim()) payload.email = addForm.email.trim()
      if (addForm.department.trim()) payload.department = addForm.department.trim()
      if (addForm.officerHistory.trim()) payload.officerHistory = addForm.officerHistory.trim()
      await addEligibleMember(payload)
      const label = !isGraduate
        ? `${addForm.name} (${addForm.studentId.trim() || `${addForm.generation}기 · 학번 미입력`})`
        : addForm.studentId.trim()
          ? `${addForm.name} (${addForm.studentId.trim()})`
          : addForm.admissionYear.trim()
          ? `${addForm.name} (${addForm.admissionYear}학번)`
          : `${addForm.name} (${addForm.generation}기)`
      setAddResult(`${label} 명부에 추가됐습니다.`)
      setAddForm((p) => ({ ...p, studentId: '', name: '', admissionYear: '', generation: '', phone: '', email: '', department: '', officerHistory: '' }))
      setAutoFilled(null)
      await loadRoster()
    } catch (err) {
      setAddError(err.message || '추가 중 오류가 발생했습니다.')
    } finally {
      setAdding(false)
    }
  }

  // The list as it is on screen (narrowed and ordered) as a spreadsheet file. It is personal
  // data leaving the site, so the president confirms first.
  const handleExport = async () => {
    if (visibleRoster.length === 0) return
    const ok = await confirmDialog({
      message: `화면에 보이는 명부 ${visibleRoster.length}명의 이름, 학번, 전화번호, 이메일을 CSV 파일로 내려받습니다.\n개인정보이니 필요한 곳에만 쓰고, 쓴 뒤에는 지워 주세요.`,
    })
    if (!ok) return
    downloadRosterCsv(visibleRoster.map((member) => ({
      ...member,
      joined: signupKnown ? hasAccount(member) : undefined,
    })))
    showToast({ message: `명부 ${visibleRoster.length}명을 CSV로 내려받았습니다.`, tone: 'success' })
  }

  // 회지용 인쇄: 검색·정렬과 상관없이 명부 전체와 역대 회장단을 두 표로 인쇄한다(화면에 보이는 행이
  // 아니다. 회지에는 모든 회원이 실려야 한다). 회장단을 못 받으면 표가 빠진 채 인쇄하지 않고 알린다.
  const [booklet, setBooklet] = useState<TermView[] | null>(null)
  const [bookletBusy, setBookletBusy] = useState(false)
  const handleBookletPrint = async () => {
    if (roster.length === 0 || bookletBusy) return
    const ok = await confirmDialog({
      message: `명부 전체 ${roster.length}명의 이름, 기수, 이메일, 전화번호를 회지용 표로 만들어 인쇄 창을 엽니다.\n개인정보이니 필요한 곳에만 쓰고, 쓴 뒤에는 지워 주세요.`,
    })
    if (!ok) return
    setBookletBusy(true)
    try {
      setBooklet(await listClubOfficers())
    } catch {
      showToast({ message: '역대 회장단을 불러오지 못해 인쇄하지 않았습니다. 잠시 뒤 다시 시도해 주세요.', tone: 'error' })
    } finally {
      setBookletBusy(false)
    }
  }
  useEffect(() => {
    if (!booklet) return undefined
    const done = () => setBooklet(null)
    // afterprint 가 오지 않는 환경에서도 표가 남아 다음 일반 인쇄에 섞이지 않도록, 인쇄 창이 닫혀
    // 창이 다시 포커스를 받거나 화면을 누르면 치운다.
    const events = ['afterprint', 'focus', 'pointerdown'] as const
    events.forEach((name) => window.addEventListener(name, done))
    const frame = requestAnimationFrame(() => window.print())
    return () => { cancelAnimationFrame(frame); events.forEach((name) => window.removeEventListener(name, done)) }
  }, [booklet])

  const startEdit = (member) => {
    editOriginalRef.current = member
    setEditingId(member.id)
    // A graduate's synthetic account id is an internal key, not a 학번: sent back as studentId,
    // the server re-derives the row from it and drops the admission year. Leave the field empty
    // for those rows (an empty 학번 is saved as "keep the current id").
    const studentId = GRADUATE_ACCOUNT_ID.test(member.studentId || '') ? '' : (member.studentId || '')
    setEditForm({
      studentId,
      name: member.name,
      phone: member.phone || '',
      email: member.email || '',
      generation: member.generation == null ? '' : String(member.generation),
      department: member.department || '',
      academicStatus: member.academicStatus || 'AUTO',
      officerHistory: member.officerHistory || '',
    })
  }

  const handleEditSave = async (id) => {
    if (!editForm.name.trim()) return
    const original = editOriginalRef.current
    // 추가할 때와 같은 10자리 검사. 서버와 같이 학번을 바꿀 때만 보고, 손대지 않은 옛 식별자는 둔다.
    const draftStudentId = editForm.studentId.trim()
    const originalStudentId = GRADUATE_ACCOUNT_ID.test(original?.studentId || '') ? '' : (original?.studentId || '')
    if (draftStudentId && draftStudentId !== originalStudentId && !/^\d{10}$/.test(draftStudentId)) {
      showToast({ message: '학번은 숫자 10자리여야 합니다.', tone: 'error' })
      return
    }
    setEditSaving(true)
    try {
      await updateEligibleMember(
        id,
        original?.studentIdFromAccount && editForm.studentId.trim() === original.studentId ? null : editForm.studentId.trim() || null,
        editForm.name.trim(),
        original?.phoneFromAccount && editForm.phone.trim() === original.phone ? null : editForm.phone.trim(),
        editForm.generation.trim(),
        // Empty string explicitly clears the department; null would keep the stored value.
        editForm.department.trim(),
        original?.emailFromAccount && editForm.email.trim() === original.email ? null : editForm.email.trim(),
        editForm.officerHistory.trim(),
        editForm.academicStatus === (original?.academicStatus || 'AUTO') ? undefined : editForm.academicStatus,
      )
      setEditingId(null)
      await loadRoster()
    } catch (err) {
      showToast({ message: err.message || '수정 중 오류가 발생했습니다.', tone: 'error' })
    } finally {
      setEditSaving(false)
    }
  }

  const handleDelete = async (member) => {
    // Rows without a 학번 (졸업생, 학번 미입력) used to read "이름 (null)".
    if (!(await confirmDialog({ message: `${member.name} (${displayStudentId(member.studentId) || '학번 없음'}) 항목을 명부에서 삭제하시겠습니까?`, tone: 'danger' }))) return
    try {
      await deleteEligibleMember(member.id)
      setRoster((prev) => prev.filter((m) => m.id !== member.id))
    } catch (err) {
      showToast({ message: err.message || '삭제 중 오류가 발생했습니다.', tone: 'error' })
    }
  }

  const handleApplySuggestion = async (member) => {
    if (member.suggestedMemberId == null) return
    setApplyingId(member.id)
    setApplyError(null)
    try {
      await applyEligibleMemberSuggestion(member.id, member.suggestedMemberId)
      await loadRoster()
    } catch (err) {
      setApplyError({ id: member.id, message: err.message || '추정 정보를 적용하지 못했습니다.' })
    } finally {
      setApplyingId(null)
    }
  }

  const GRAD_BASE_YEAR = 1966
  const currentYY = new Date().getFullYear() % 100

  const thisYear = new Date().getFullYear()

  const handleAdmissionYearChange = (raw) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2)
    const n = parseInt(digits, 10)
    const fullYear = n <= currentYY ? 2000 + n : 1900 + n
    const canFill = !addForm.generation || autoFilled === 'generation'
    if (digits.length === 2 && canFill && fullYear >= GRAD_BASE_YEAR && fullYear <= thisYear) {
      setAutoFilled('generation')
      setAddForm((p) => ({ ...p, admissionYear: digits, generation: String(fullYear - GRAD_BASE_YEAR) }))
      return
    }
    // 직접 입력한 값: 이 칸이 자동 채움이었다면 이제 수동 값이다. 자동 채움 기수는 오래된 값이라 비운다.
    const staleGeneration = autoFilled === 'generation'
    if (autoFilled !== null) setAutoFilled(null)
    setAddForm((p) => ({ ...p, admissionYear: digits, ...(staleGeneration ? { generation: '' } : {}) }))
  }

  // 졸업생 학번이 10자리가 되면 입학연도(끝 두자리)를 학번에서 채우고, 기수도 자동 채움 규칙대로 따라온다.
  const handleGraduateStudentIdChange = (raw) => {
    const digits = raw.replace(/\D/g, '').slice(0, 10)
    if (digits.length < 10) {
      setAddForm((p) => ({ ...p, studentId: digits }))
      return
    }
    const fullYear = parseInt(digits.slice(0, 4), 10)
    const canFill = !addForm.generation || autoFilled === 'generation'
    if (canFill && fullYear >= GRAD_BASE_YEAR && fullYear <= thisYear) {
      setAutoFilled('generation')
      setAddForm((p) => ({ ...p, studentId: digits, admissionYear: digits.slice(2, 4), generation: String(fullYear - GRAD_BASE_YEAR) }))
      return
    }
    setAddForm((p) => ({ ...p, studentId: digits, admissionYear: digits.slice(2, 4) }))
  }

  const handleGenerationChange = (raw) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2)
    const gen = parseInt(digits, 10)
    const canFill = !addForm.admissionYear || autoFilled === 'admissionYear'
    if (canFill && !isNaN(gen) && gen > 0 && gen + GRAD_BASE_YEAR <= thisYear) {
      setAutoFilled('admissionYear')
      setAddForm((p) => ({ ...p, generation: digits, admissionYear: String(gen + GRAD_BASE_YEAR).slice(-2) }))
      return
    }
    const staleYear = autoFilled === 'admissionYear'
    if (autoFilled !== null) setAutoFilled(null)
    setAddForm((p) => ({ ...p, generation: digits, ...(staleYear ? { admissionYear: '' } : {}) }))
  }

  const inputCls = 'shape-cut-sm border border-[var(--app-hairline)] bg-white/70 px-2 py-1 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50'

  return (
    <div className="space-y-6">
      <datalist id="roster-departments">
        {rosterDepartments.map(name => <option key={name} value={name} />)}
      </datalist>
      {booklet && <RosterBooklet members={roster} terms={booklet} />}
      <AdminSignupApprovals />
      <div className="rounded-lg border border-[var(--app-hairline)] bg-black/5 p-4">
        <p className="text-sm font-semibold text-[var(--theme-body-dark)]">개별 회원 추가</p>
        <p className="mt-1 text-xs text-[var(--theme-body-muted)]">명부에 직접 추가합니다. 재학생은 10자리 학번, 졸업생은 입학년도 끝 두자리 또는 기수로 추가합니다. 둘 중 하나 입력 시 나머지가 자동 계산되며, 직접 고칠 수 있습니다. (예: 2학년 때 가입한 경우 기수를 직접 고치세요.)</p>
        <div className="mt-3 flex gap-1">
          {[{ id: 'current', label: '재학생' }, { id: 'graduate', label: '졸업생' }].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setAutoFilled(null)
                setAddForm((p) => ({ ...p, mode: m.id }))
              }}
              className={`shape-cut-sm px-3 py-1 text-xs font-semibold transition ${
                addForm.mode === m.id
                  ? 'bg-[var(--theme-text)] text-[var(--theme-bg)]'
                  : 'border border-[var(--app-hairline)] bg-white/60 text-[var(--theme-body-dark)] hover:bg-white/80'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <form onSubmit={handleAdd} className="coms-roster-add mt-3 flex flex-wrap items-end gap-2">
          {addForm.mode === 'current' ? (
            <div className="coms-roster-add-row flex flex-wrap items-end gap-2">
              <input
                value={addForm.studentId}
                onChange={(e) => setAddForm((p) => ({ ...p, studentId: e.target.value }))}
                placeholder="학번 (10자리)"
                maxLength={10}
                className="shape-cut-sm w-40 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
              />
              <input
                value={addForm.generation}
                onChange={(e) => {
                  setAutoFilled(null)
                  setAddForm((p) => ({ ...p, generation: e.target.value.replace(/[^0-9]/g, '') }))
                }}
                placeholder="기수 (학번 없으면 필수)"
                maxLength={3}
                inputMode="numeric"
                className="shape-cut-sm w-44 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
              />
              <input
                value={addForm.phone}
                onChange={(e) => setAddForm((p) => ({ ...p, phone: e.target.value.replace(/[^0-9]/g, '') }))}
                placeholder="전화번호 (선택)"
                maxLength={11}
                inputMode="tel"
                className="shape-cut-sm w-40 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
              />
            </div>
          ) : (
            <div className="coms-roster-add-row flex flex-wrap items-end gap-2">
              <input
                value={addForm.studentId}
                onChange={(e) => handleGraduateStudentIdChange(e.target.value)}
                placeholder="학번 (선택, 10자리)"
                maxLength={10}
                inputMode="numeric"
                className="shape-cut-sm w-44 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
              />
              <input
                value={addForm.admissionYear}
                onChange={(e) => handleAdmissionYearChange(e.target.value)}
                placeholder="입학년도 끝 두자리 (예: 19)"
                maxLength={2}
                inputMode="numeric"
                className="shape-cut-sm w-44 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
              />
              <input
                value={addForm.generation}
                onChange={(e) => handleGenerationChange(e.target.value)}
                placeholder="기수 (예: 53)"
                maxLength={2}
                inputMode="numeric"
                className="shape-cut-sm w-32 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
              />
              <input
                value={addForm.phone}
                onChange={(e) => setAddForm((p) => ({ ...p, phone: e.target.value.replace(/[^0-9]/g, '') }))}
                placeholder="전화번호 (선택)"
                maxLength={11}
                inputMode="tel"
                className="shape-cut-sm w-40 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
              />
            </div>
          )}
          <label className="flex flex-col gap-0.5 text-[10px] text-[var(--theme-body-muted)]">
            학부/학과
            <input
              list="roster-departments" value={addForm.department}
              onChange={(e) => setAddForm((p) => ({ ...p, department: e.target.value }))}
              placeholder="컴퓨터정보공학부"
              maxLength={100}
              className="shape-cut-sm w-48 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-[var(--theme-body-muted)]">
            이메일
            <input
              type="email"
              value={addForm.email}
              onChange={(e) => setAddForm((p) => ({ ...p, email: e.target.value }))}
              placeholder="test@example.com"
              maxLength={255}
              className="shape-cut-sm w-56 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[10px] text-[var(--theme-body-muted)]">
            회장단 이력
            <input
              value={addForm.officerHistory}
              onChange={(e) => setAddForm((p) => ({ ...p, officerHistory: e.target.value }))}
              placeholder="2018 회장, 2017 2학기 부회장"
              maxLength={500}
              className="shape-cut-sm w-64 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
            />
          </label>
          <input
            value={addForm.name}
            onChange={(e) => setAddForm((p) => ({ ...p, name: e.target.value }))}
            placeholder="이름"
            maxLength={20}
            className="shape-cut-sm w-32 border border-[var(--app-hairline)] bg-white/70 px-3 py-2 text-sm text-[var(--theme-body-dark)] outline-none focus:ring-2 focus:ring-[var(--theme-accent)]/50"
          />
          <button
            type="submit"
            disabled={
              adding || !addForm.name.trim() ||
              (addForm.mode === 'current'
                ? !addForm.studentId.trim() && !addForm.generation.trim()
                : !addForm.studentId.trim() && !addForm.admissionYear.trim() && !addForm.generation.trim())
            }
            className="shape-cut-sm bg-[var(--theme-text)] px-4 py-2 text-sm font-semibold text-[var(--theme-bg)] transition hover:opacity-90 disabled:opacity-50"
          >
            {adding ? '추가 중...' : '추가'}
          </button>
        </form>
        {addResult && <p className="mt-2 text-xs font-semibold text-[var(--app-accent-text)]">{addResult}</p>}
        {addError && <p className="mt-2 text-xs font-semibold text-[var(--verdict-wrong)]">{addError}</p>}
      </div>

      <div className="rounded-lg border border-[var(--app-hairline)] bg-black/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--theme-body-dark)]">명부 확인 · 편집</p>
            <p className="mt-1 text-xs text-[var(--theme-body-muted)]">수정에서 재학 구분을 지정하면 자동 추정보다 우선합니다. 학과는 목록에서 선택해 주세요. 디스코드 역할은 회원이 다음에 인증할 때 갱신됩니다.</p>
          </div>
          <button
            type="button"
            onClick={() => { setLoadingRoster(true); loadRoster() }}
            className="shape-cut-sm border border-[var(--app-hairline)] bg-white/60 px-3 py-2 text-xs font-semibold text-[var(--theme-body-dark)] transition hover:bg-white/80"
          >
            새로고침
          </button>
        </div>

        {loadingRoster && (
          <SkeletonGroup label="명부를 불러오는 중">
            <div className="mt-4 overflow-hidden rounded-lg border border-[var(--app-hairline)]">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 border-b border-black/10 px-3 py-3 last:border-b-0">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-3 w-12" />
                  <Skeleton className="h-3 w-24" />
                </div>
              ))}
            </div>
          </SkeletonGroup>
        )}
        {signupKnown && !loadingRoster && !rosterError && editingId == null && roster.length > 0 && (
          <RosterMerge key={JSON.stringify(roster.map(r => r.id))} rows={roster} linked={hasAccount} refresh={loadRoster} />
        )}
        {rosterError && <div className="mt-4"><ErrorState message={rosterError} onRetry={() => { setLoadingRoster(true); void loadRoster() }} /></div>}
        {!loadingRoster && !rosterError && roster.length === 0 && (
          <p className="mt-4 text-sm text-[var(--theme-body-muted)]">등록된 명부가 없습니다.</p>
        )}
        {!loadingRoster && !rosterError && roster.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2" role="search" aria-label="명부 찾기">
            <ListSearch value={rosterQuery} onChange={setRosterQuery} placeholder="이름, 학번, 학부/학과, 기수, 전화번호, 이메일, 회장단 이력" label="명부 검색" />
            {signupKnown && <ListSelect value={signupFilter} onChange={setSignupFilter} options={SIGNUP_FILTER_OPTIONS} label="가입 여부로 거르기" />}
            <ListCount shown={visibleRoster.length} total={roster.length} />
            <button
              type="button"
              onClick={handleExport}
              disabled={visibleRoster.length === 0}
              className="apple-action-secondary inline-flex min-h-10 items-center gap-1.5 px-3 text-xs disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download size={13} aria-hidden="true" />
              CSV 내보내기
            </button>
            <button
              type="button"
              onClick={handleBookletPrint}
              disabled={bookletBusy}
              className="apple-action-secondary inline-flex min-h-10 items-center gap-1.5 px-3 text-xs disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer size={13} aria-hidden="true" />
              회지용 인쇄
            </button>
          </div>
        )}
        {!loadingRoster && !rosterError && roster.length > 0 && (
          <div className="coms-roster-scroll mt-3 max-h-96 overflow-auto rounded-lg border border-[var(--app-hairline)]">
            <table role="table" aria-label="가입 허용 명부" className="coms-roster-table w-max min-w-full table-fixed divide-y divide-black/10 text-left text-sm">
              <colgroup>
                <col style={{ width: '136px' }} />
                <col style={{ width: '88px' }} />
                <col style={{ width: '160px' }} />
                <col style={{ width: '64px' }} />
                <col style={{ width: '124px' }} />
                <col style={{ width: '220px' }} />
                <col style={{ width: '200px' }} />
                <col style={{ width: '176px' }} />
              </colgroup>
              <thead role="rowgroup" className="sticky top-0 bg-[var(--app-surface)] text-xs font-semibold text-[var(--theme-body-muted)]">
                <tr role="row">
                  <SortableTh label="학번" className="px-3 py-3" active={rosterSort?.key === 'studentId'} direction={rosterSort?.direction ?? 'asc'} onSort={() => sortRosterBy('studentId')} />
                  <SortableTh label="이름" className="px-3 py-3" active={rosterSort?.key === 'name'} direction={rosterSort?.direction ?? 'asc'} onSort={() => sortRosterBy('name')} />
                  <th className="px-3 py-3 whitespace-nowrap">학부/학과</th>
                  <SortableTh label="기수" className="px-3 py-3" active={rosterSort?.key === 'generation'} direction={rosterSort?.direction ?? 'asc'} onSort={() => sortRosterBy('generation')} />
                  <th className="px-3 py-3 whitespace-nowrap">전화번호</th>
                  <th className="px-3 py-3 whitespace-nowrap">이메일</th>
                  <th className="px-3 py-3 whitespace-nowrap">회장단 이력</th>
                  <th className="px-3 py-3"><span className="sr-only">관리</span></th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-black/10 bg-white/50">
                {visibleRoster.length === 0 && (
                  <tr role="row">
                    <td role="cell" colSpan={8} className="px-3 py-6 text-center text-sm text-[var(--theme-body-muted)]">조건에 맞는 명부가 없습니다.</td>
                  </tr>
                )}
                {visibleRoster.map((member) => (
                  <tr role="row" key={member.id}>
                    {editingId === member.id ? (
                      <td role="cell" colSpan={8} className="coms-roster-edit px-3 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-[var(--theme-body-muted)]">재학 구분</span>
                            <select aria-label="재학 구분" className={inputCls} value={editForm.academicStatus} onChange={e => setEditForm(p => ({ ...p, academicStatus: e.target.value }))}>
                              <option value="AUTO">자동 추정 (입학 후 7년)</option>
                              <option value="STUDENT">재학생</option>
                              <option value="GRADUATE">졸업생</option>
                            </select>
                          </label>
                          {/* Always rendered. Showing it only while the draft had a value hid it for
                              학번 미입력 rows (which are completed right here) and unmounted it the
                              moment an existing 학번 was cleared to retype it. */}
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-[var(--theme-body-muted)]">학번</span>
                            <input value={editForm.studentId} onChange={(e) => setEditForm((p) => ({ ...p, studentId: e.target.value }))} maxLength={10} placeholder="학번 없음" className={`${inputCls} w-36`} />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-[var(--theme-body-muted)]">이름</span>
                            <input value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} maxLength={20} className={`${inputCls} w-28`} />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-[var(--theme-body-muted)]">학부/학과</span>
                            <input list="roster-departments" value={editForm.department} onChange={(e) => setEditForm((p) => ({ ...p, department: e.target.value }))} maxLength={100} placeholder="컴퓨터정보공학부" className={`${inputCls} w-48`} />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-[var(--theme-body-muted)]">기수</span>
                            <input value={editForm.generation} onChange={(e) => setEditForm((p) => ({ ...p, generation: e.target.value.replace(/[^0-9]/g, '') }))} maxLength={3} placeholder="60" className={`${inputCls} w-16`} />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-[var(--theme-body-muted)]">전화번호</span>
                            <input value={editForm.phone} onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))} maxLength={11} placeholder="01012345678" className={`${inputCls} w-36`} />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-[var(--theme-body-muted)]">이메일</span>
                            <input type="email" value={editForm.email} onChange={(e) => setEditForm((p) => ({ ...p, email: e.target.value }))} maxLength={255} placeholder="test@example.com" className={`${inputCls} w-56`} />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-[var(--theme-body-muted)]">회장단 이력</span>
                            <input value={editForm.officerHistory} onChange={(e) => setEditForm((p) => ({ ...p, officerHistory: e.target.value }))} maxLength={500} placeholder="2018 회장, 2017 2학기 부회장" className={`${inputCls} w-64`} />
                          </label>
                          <div className="flex items-end gap-2 self-end pb-px">
                            <button type="button" onClick={() => handleEditSave(member.id)} disabled={editSaving} className="shape-cut-sm bg-[var(--app-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--app-accent-hover)] disabled:opacity-50">저장</button>
                            <button type="button" onClick={() => setEditingId(null)} className="text-xs font-semibold text-[var(--theme-body-muted)] hover:underline">취소</button>
                          </div>
                        </div>
                      </td>
                    ) : (
                      <>
                        <td role="cell" data-label="학번" className="px-3 py-3 font-mono text-xs text-[var(--theme-body-dark)]"><span>{displayStudentId(member.studentId) || '-'} {member.studentIdFromAccount && <span className="coms-roster-account" role="note" aria-label="계정에서 채운 학번">계정</span>}</span></td>
                        <td role="cell" data-label="이름" className="px-3 py-3 font-semibold text-[var(--theme-body-dark)]">
                          <span className="inline-flex items-center gap-1.5">
                            {member.name}
                            {signupKnown && hasAccount(member) && (
                              <span
                                title="이 명부 행으로 가입한 계정이 있습니다."
                                className="rounded-full bg-[var(--app-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--app-accent-text)]"
                              >
                                가입함
                              </span>
                            )}
                            {member.initialRole === 'ASSOCIATE' && (
                              <span
                                title="리크루팅 합격으로 등록된 행입니다. 가입하면 준회원으로 시작합니다."
                                className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                              >
                                준회원
                              </span>
                            )}
                          </span>
                        </td>
                        <td role="cell" data-label="학부/학과" className="px-3 py-3 text-xs text-[var(--theme-body-muted)]">{member.department || '-'}</td>
                        <td role="cell" data-label="기수" className="px-3 py-3 text-xs text-[var(--theme-body-muted)]">{member.generation ? `${member.generation}기` : '-'}<span className="block whitespace-nowrap text-[11px]">{statusLabel(member)}</span></td>
                        <td role="cell" data-label="전화번호" className="px-3 py-3 text-xs text-[var(--theme-body-muted)]"><span>{member.phone || '-'} {member.phoneFromAccount && <span className="coms-roster-account" role="note" aria-label="계정에서 채운 전화번호">계정</span>}</span></td>
                        <td role="cell" data-label="이메일" className="px-3 py-3 text-xs text-[var(--theme-body-muted)]"><span>{member.email || '-'} {member.emailFromAccount && <span className="coms-roster-account" role="note" aria-label="계정에서 채운 이메일">계정</span>}</span></td>
                        <td role="cell" data-label="회장단 이력" title={member.officerHistory || undefined} className="px-3 py-3 text-xs text-[var(--theme-body-muted)]"><span className="block truncate">{member.officerHistory || '-'}</span></td>
                        <td role="cell" data-label="관리" className="px-3 py-3">
                          {member.suggestedMemberId != null && (
                            <div className="mb-2 border-l-2 border-amber-500 pl-2 text-xs text-[var(--theme-body-dark)]" role="note" aria-label="추정 · 확인 필요">
                              <strong>추정 · 확인 필요</strong>
                              <p className="[overflow-wrap:anywhere]">학번 {displayStudentId(member.suggestedStudentId) || '-'} · 이메일 {member.suggestedEmail || '-'}</p>
                              <p className="text-[var(--theme-body-muted)]">계정에 입력된 이름과 전화번호가 일치합니다. 본인 확인 후 적용하세요.</p>
                              <button type="button" disabled={applyingId !== null} onClick={() => handleApplySuggestion(member)} className="mt-1 min-h-11 rounded border border-[var(--app-hairline-strong)] bg-[var(--app-surface-soft)] px-2 font-semibold text-[var(--app-text)] disabled:opacity-50">
                                {applyingId === member.id ? '적용 중...' : '적용'}
                              </button>
                            </div>
                          )}
                          {applyError?.id === member.id && <p role="alert" className="mb-2 text-xs text-[var(--verdict-wrong)]">{applyError.message}</p>}
                          <div className="flex gap-3">
                            <button type="button" onClick={() => startEdit(member)} className="text-xs font-semibold text-[var(--app-accent-text)] hover:underline">편집</button>
                            <button type="button" onClick={() => handleDelete(member)} className="text-xs font-semibold text-[var(--verdict-wrong)] hover:underline">삭제</button>
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[var(--app-hairline)] bg-black/5 p-4">
        <p className="text-sm font-semibold text-[var(--theme-body-dark)]">명부 일괄 업로드</p>
        <p className="mt-2 text-sm leading-6 text-[var(--theme-body-muted)]">
          엑셀(.xlsx) 또는 구글 폼 CSV를 업로드하면 회원가입 시 학번·이름을 대조합니다.
          전화번호와 이메일 열이 있으면 저장해 관리자가 확인할 수 있습니다. 기수는 직접 입력한 값이 우선이며, 미입력 시 학번에서 자동 계산됩니다.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.csv"
          className="hidden"
          onChange={handleUpload}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="mt-3 shape-cut-sm border border-[var(--app-hairline)] bg-white/60 px-4 py-2 text-sm font-semibold text-[var(--theme-body-dark)] transition hover:bg-white/80 disabled:opacity-50"
        >
          {uploading ? '명부 가져오는 중...' : '명부 업로드 (.xlsx / .csv)'}
        </button>

        {result && (
          <p className="mt-3 shape-cut-sm bg-[var(--app-accent-soft)] px-4 py-3 text-sm font-semibold text-[var(--app-accent-text)]">
            {result.message} 가져온 행: {result.imported}, 건너뜀: {result.skipped}
            {result.phoneFilled > 0 && `, 전화번호 채움: ${result.phoneFilled}`}
            {result.departmentFilled > 0 && `, 학부 채움: ${result.departmentFilled}`}
            {result.officerHistoryTooLong > 0 && `, 회장단 이력 500자 초과로 건너뜀: ${result.officerHistoryTooLong}`}
          </p>
        )}
        {error && (
          <p className="mt-3 shape-cut-sm bg-[color-mix(in_srgb,var(--verdict-wrong)_10%,transparent)] px-4 py-3 text-sm font-semibold text-[var(--verdict-wrong)]">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}

const rosterDepartments = [
  '전자공학과',
  '전자통신공학과',
  '전자융합공학과',
  '전기공학과',
  '전자재료공학과',
  '반도체시스템공학부',
  '컴퓨터정보공학부',
  '소프트웨어학부',
  '정보융합학부',
  '로봇학부',
  '지능형로봇학과',
  '건축공학과',
  '화학공학과',
  '환경공학과',
  '건축학과',
  '수학과',
  '전자바이오물리학과',
  '화학과',
  '스포츠융합과학과',
  '정보콘텐츠학과(야)',
  '국어국문학과',
  '영어산업학과',
  '미디어커뮤니케이션학부',
  '산업심리학과',
  '동북아문화산업학부',
  '행정학과',
  '법학부',
  '국제학부',
  '자산관리학과',
  '경영학부',
  '국제통상학부',
  '금융부동산법무학과',
  '게임콘텐츠학과',
  '스마트전기전자학과',
  '스포츠상담재활학과',
  '자율전공학부',
  '정과원 · 컴퓨터공학',
  '정과원 · 전자공학',
  '정과원 · 정보보호학',
  '정과원 · 인공지능',
  '정과원 · 멀티미디어학',
  '정과원 · 게임프로그래밍학',
  '정과원 · 만화예술(웹툰)',
  '정과원 · 경영학',
  '정과원 · 사회복지학',
  '정과원 · 관광경영학',
  '정과원 · 호텔경영학',
  '정과원 · 외식경영학',
  '정과원 · 체육학(체육학)',
  '정과원 · 체육학(스포츠건강재활학)',
  '정과원 · 디지털아트학(영상편집)',
  '정과원 · 문예창작학(웹소설·드라마작가과정)',
]

const statusLabel = (member: Parameters<typeof isGraduateRow>[0]) => {
  const graduate = isGraduateRow(member)
  if (graduate === null) return '미확인'
  const manual = member.academicStatus && member.academicStatus !== 'AUTO'
  return (graduate ? '졸업생' : '재학생') + (manual ? ' · 지정' : ' · 추정')
}
