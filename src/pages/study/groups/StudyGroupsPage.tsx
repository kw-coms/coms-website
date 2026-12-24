import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import ErrorState from '../../../components/common/ErrorState'
import PageHeading from '../../../components/PageHeading'
import { useAuth } from '../../../contexts/useAuth'
import { usePermissions } from '../../../contexts/usePermissions'
import { createStudyGroup, listStudyGroups, type GroupKind, type GroupWrite } from '../../../services/studyGroupApi'
import { groupCounts, GROUPS_KEY } from './studyGroupHelpers'
import { GroupCards } from './StudyGroupCards'
import StudyList from './StudyList'
import './studyGroups.css'

const dayKeys = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
const dayNames = ['월', '화', '수', '목', '금', '토', '일']
const emptyForm: GroupWrite = { name: '', description: '', topicTags: [], term: '', schedule: '', place: '', capacity: null }

function ProposalForm({ onCreated, onCancel, direct, kind: initialKind }: { onCreated: (id: number, kind: GroupKind) => void; onCancel: () => void; direct: boolean; kind: GroupKind }) {
  const [kind, setKind] = useState<GroupKind>(initialKind)
  const noun = kind === 'CLUB' ? '소모임' : '스터디'
  const immediate = direct || kind === 'CLUB'
  const { user } = useAuth()
  const [value, setValue] = useState<GroupWrite>(emptyForm)
  const [tags, setTags] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true); setError('')
    try {
      const result = await createStudyGroup({ ...value, kind, topicTags: tags.split(',').map(tag => tag.trim()).filter(Boolean) }, direct)
      onCreated(result.id, kind)
    } catch (cause) { setError(cause instanceof Error ? cause.message : "모임 정보를 저장하지 못했습니다.") }
    finally { setPending(false) }
  }
  return <form className="study-group-form" onSubmit={submit}>
    <h2>{direct ? `${noun} 바로 만들기` : `${noun} ${kind === 'CLUB' ? '만들기' : '제안하기'}`}</h2>
    <label>종류 <select value={kind} onChange={event => setKind(event.target.value as GroupKind)}><option value="STUDY">스터디 (회차·출석·자료)</option><option value="CLUB">소모임 (공지·대화)</option></select>
      <small>{immediate ? '만들면 바로 모집이 시작됩니다.' : '운영진이 승인하면 모집이 시작됩니다.'}</small></label>
    <label>이름 <input required maxLength={100} value={value.name} onChange={event => setValue({ ...value, name: event.target.value })} placeholder={kind === 'CLUB' ? '예: 보드게임 소모임' : '예: 웹 개발 스터디'} /></label>
    <label>소개 <textarea required maxLength={3000} rows={3} value={value.description} onChange={event => setValue({ ...value, description: event.target.value })} /></label>
    <label>주제 태그 <input maxLength={200} value={tags} onChange={event => setTags(event.target.value)} placeholder="React, 프론트엔드" /><small>쉼표로 구분해 주세요.</small></label>
    <div className="study-group-form-pair">
      <label>학기 <input value={value.term} onChange={event => setValue({ ...value, term: event.target.value })} placeholder="2026 2학기" /></label>
      <label>일정 <input value={value.schedule} onChange={event => setValue({ ...value, schedule: event.target.value })} placeholder="매주 화 19:00" /></label>
    </div>
    <div className="study-group-form-pair">
      <label>장소 <input value={value.place} onChange={event => setValue({ ...value, place: event.target.value })} placeholder="동아리방" /></label>
      <label>정원 <input type="number" min="1" value={value.capacity ?? ''} onChange={event => setValue({ ...value, capacity: event.target.value ? Number(event.target.value) : null })} placeholder="제한 없음" /></label>
    </div>
    <div className="study-group-form-pair">
      <label>가입 방식 <select value={value.joinMode ?? 'APPROVAL'} onChange={event => setValue({ ...value, joinMode: event.target.value as GroupWrite['joinMode'] })}>
        <option value="APPROVAL">리더가 승인</option><option value="OPEN">바로 가입</option><option value="INVITE">초대 링크로만</option></select></label>
      <label>수준 <select value={value.level ?? 'NONE'} onChange={event => setValue({ ...value, level: event.target.value as GroupWrite['level'] })}>
        <option value="NONE">제한 없음</option><option value="BEGINNER">입문</option><option value="INTERMEDIATE">중급</option><option value="ADVANCED">심화</option></select></label>
    </div>
    <fieldset className="group-days"><legend>정기 모임 요일</legend>{dayKeys.map((day, index) => {
      const on = value.scheduleDays?.includes(day) ?? false
      return <button key={day} type="button" aria-label={`${dayNames[index]}요일`} aria-pressed={on}
        onClick={() => setValue({ ...value, scheduleDays: on ? (value.scheduleDays ?? []).filter(item => item !== day) : [...(value.scheduleDays ?? []), day] })}>{dayNames[index]}</button>
    })}</fieldset>
    <div className="study-group-form-pair">
      <label>시작 시각 <input type="time" value={value.startTime ?? ''} onChange={event => setValue({ ...value, startTime: event.target.value })} /></label>
      <label>온라인 주소 <input type="url" pattern="https://.*" maxLength={300} value={value.onlineUrl ?? ''} onChange={event => setValue({ ...value, onlineUrl: event.target.value })} placeholder="https://" /><small>https 주소만 쓸 수 있습니다.</small></label>
    </div>
    {direct && <label>리더 학번 <input required={user?.role === 'ASSOCIATE'} value={value.leaderStudentId ?? ''} onChange={event => setValue({ ...value, leaderStudentId: event.target.value })} placeholder={user?.role === 'ASSOCIATE' ? '정회원 학번 입력' : '비워 두면 본인'} /><small>정회원만 리더가 될 수 있습니다.</small></label>}
    {error && <p role="alert" className="ui-error">{error}</p>}
    <div className="study-group-actions"><button disabled={pending} className="apple-action-primary" type="submit">{pending ? '저장 중…' : direct || kind === 'CLUB' ? '모임 만들기' : '제안 등록'}</button><button className="apple-action-secondary" type="button" onClick={onCancel}>취소</button></div>
  </form>
}

export default function StudyGroupsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const { can } = usePermissions()
  const club = useLocation().pathname.startsWith('/groups')
  const kind: GroupKind = club ? 'CLUB' : 'STUDY'
  const noun = club ? '소모임' : '스터디'
  const base = club ? '/groups' : '/study/groups'
  const [sort, setSort] = useState('')
  const [creating, setCreating] = useState(params.has('propose'))
  const [direct, setDirect] = useState(false)
  const query = useQuery({ queryKey: [...GROUPS_KEY, user?.studentId, sort, kind], queryFn: () => listStudyGroups(sort, kind) })
  const groups = query.data ?? []
  const counts = groupCounts(groups)
  const eligible = user && (user.role !== 'ASSOCIATE' || can('activity.write'))
  function onCreated(id: number, created: GroupKind) {
    void queryClient.invalidateQueries({ queryKey: GROUPS_KEY })
    navigate(`${created === 'CLUB' ? '/groups' : '/study/groups'}/${id}`)
  }
  const sortControl = user && <label className="study-group-sort">정렬 <select value={sort} onChange={event => setSort(event.target.value)}><option value="">최근순</option><option value="interest">관심 많은 순</option></select></label>
  return <main className="study-groups-page">
    <div className="study-groups-inner">
      <Link to={club ? '/' : '/study'} className="study-group-back">{club ? '← 홈' : '← 스터디 자료'}</Link>
      {club ? <div className="study-groups-head"><div><PageHeading>소모임</PageHeading><p>관심사가 같은 사람끼리 공지와 대화를 한곳에서 나누세요.</p></div>
          {eligible && <div className="study-group-actions">{user.role !== 'ASSOCIATE' && <button className="apple-action-primary" onClick={() => { setDirect(false); setCreating(true) }}>{noun} 제안하기</button>}{can('activity.write') && <button className="apple-action-secondary" onClick={() => { setDirect(true); setCreating(true) }}>바로 만들기</button>}</div>}
        </div>
      : <div className="study-head"><PageHeading>스터디 모임</PageHeading>
        {eligible && (user.role !== 'ASSOCIATE'
          ? <button className="apple-action-primary" onClick={() => { setDirect(false); setCreating(true) }}>제안하기</button>
          : <button className="apple-action-primary" onClick={() => { setDirect(true); setCreating(true) }}>바로 만들기</button>)}
      </div>}
      {creating && eligible && (direct || user.role !== 'ASSOCIATE') && <ProposalForm direct={direct} kind={kind} onCancel={() => setCreating(false)} onCreated={onCreated} />}
      {!user && <p className="study-group-note">모집 중인 {club ? '소모임' : '스터디'}에 참여하려면 <Link to="/login">로그인</Link>해 주세요.</p>}
      {club && <div className="study-group-counts"><span>진행 중 {counts.ACTIVE}</span><span>모집 중 {counts.RECRUITING}</span>{user && <span>제안 {counts.PROPOSED}</span>}</div>}
      {club && sortControl}
      {query.isPending && <p role="status">{club ? '소모임을' : '스터디를'} 불러오는 중…</p>}
      {query.isError && (club ? <p role="alert" className="ui-error">목록을 불러오지 못했습니다. <button className="study-group-link-button" onClick={() => void query.refetch()}>다시 시도</button></p>
        : <ErrorState title="스터디를 불러오지 못했습니다." retryLabel="다시 불러오기" onRetry={() => void query.refetch()} />)}
      {query.isSuccess && groups.length === 0 && <p className="ui-empty">아직 {club ? '소모임이' : '스터디 모임이'} 없습니다.</p>}
      {club ? <GroupCards groups={groups} /> : <StudyList groups={groups} tools={sortControl} />}
      <div className="study-group-related">{!club && eligible && user.role !== 'ASSOCIATE' && can('activity.write') && <button type="button" className="apple-action-secondary" onClick={() => { setDirect(true); setCreating(true) }}>바로 만들기</button>}<Link className="apple-action-secondary" to="/gatherings">자유 모임 보기</Link><Link className="apple-action-secondary" to="/meet">모임 일정 투표 보기</Link></div>
    </div>
  </main>
}
