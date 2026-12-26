import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../../../contexts/useAuth'
import { addStudyMember, findStudyMemberCandidates, type GroupView, type MemberCandidate, type Membership } from '../../../services/studyGroupApi'
import { memberLabel } from '../../../utils/memberProfile'
import { useAction } from './groupHooks'

/** The server sends no more than this many people. */
const MOST = 20

/** Officers put a full member in without an application. The field keeps the focus, so several names can be typed in a row. */
export function AddMember({ group, members, refresh }: { group: GroupView; members: Membership[]; refresh: () => void }) {
  const { user } = useAuth()
  const field = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [added, setAdded] = useState('')
  const action = useAction(refresh)
  const term = text.trim()
  const found = useQuery({ queryKey: ['study', group.id, user?.studentId, 'candidates', term], queryFn: () => findStudyMemberCandidates(group.id, term), enabled: term.length > 1 })
  const inside = new Set(members.filter(member => member.status === 'APPROVED').map(member => member.studentId))
  const add = (person: MemberCandidate) => action.run(async () => {
    try {
      await addStudyMember(group.id, person.studentId)
      setAdded(`${memberLabel(person.name, person.generation)}님을 넣었어요.`)
      // The next name may already be typed while the server answers.
      setText(now => now.trim() === term ? '' : now)
    } finally {
      field.current?.focus()
    }
  })
  const count = found.data?.length ?? 0
  const status = added || (term.length < 2 ? '' : found.isFetching ? '찾는 중…' : !found.data ? '' : count === 0 ? '일치하는 회원이 없어요.'
    : count < MOST ? `${count}명을 찾았어요.` : `${MOST}명까지만 보여요. 이름을 더 적어 주세요.`)
  return <div className="study-member-add">
    <label>멤버 추가 <input ref={field} type="search" autoComplete="off" placeholder="이름이나 학번 두 글자 이상" value={text} onChange={event => { setText(event.target.value); setAdded(''); action.clear() }} /></label>
    <p role="status" className="study-quiet">{status}</p>
    {found.isError && <p role="alert" className="ui-error">회원을 찾지 못했어요. 잠시 뒤 다시 입력해 주세요.</p>}
    {action.error && <p role="alert" className="ui-error">{action.error}</p>}
    {count > 0 && <ul aria-label="찾은 회원">{found.data?.map(person => <li key={person.studentId} className="study-group-member">
      <span><strong>{memberLabel(person.name, person.generation)}</strong> <span className="study-quiet">{person.studentId}</span></span>
      {inside.has(person.studentId) ? <span className="study-quiet">이미 멤버예요</span>
        : !person.fullMember ? <span className="study-quiet">정회원만 넣을 수 있어요</span>
          : <button type="button" className="apple-action-secondary" disabled={action.busy} aria-label={`${memberLabel(person.name, person.generation)} 추가`} onClick={() => void add(person)}>추가</button>}
    </li>)}</ul>}
  </div>
}
