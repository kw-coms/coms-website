import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Check, Loader2, Pencil, Search } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import MembersGate from '../../components/MembersGate'
import ErrorState from '../../components/common/ErrorState'
import { confirmDialog } from '../../components/common/ConfirmDialog'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { showToast } from '../../components/common/Toast'
import { useAuth } from '../../contexts/useAuth'
import ProfileBackground from '../../features/rewards/art/ProfileBackground'
import { apiUrl } from '../../services/apiClient'
import {
  equipRewards, getIntroductions, getMemberProfile, getMyRewards, saveProfileEdits,
  type MemberIntroduction, type MemberProfile,
} from '../../services/memberProfileApi'
import { queryKeys } from '../../services/queryKeys'
import { HEADLINE_MAX, MAX_INTERESTS, memberProfilePath, PROFILE_COLORS, PROFILE_INTERESTS, profileColor, profileInitials } from '../../utils/memberProfile'
import AvatarEditor from './AvatarEditor'
import './member-intros.css'

const PLAIN = { id: 'bg:plain', artKey: 'bg:plain', imageUrl: null }

/** /members: the members who wrote a line about themselves, by generation; full members only. */
export default function MemberIntros() {
  const { user } = useAuth()
  if (user?.role === 'ASSOCIATE') {
    return <MembersGate signedIn title="정회원 전용 공간이에요">멤버 소개는 정회원이 되면 볼 수 있어요.</MembersGate>
  }
  return <Directory />
}

const generationLabel = (generation: string | null) => {
  const digits = (generation ?? '').trim().replace(/기$/, '')
  return /^\d{1,3}$/.test(digits) && Number(digits) > 0 ? `${Number(digits)}기` : '기수 없음'
}

function Directory() {
  const { user } = useAuth()
  const viewer = user?.studentId ?? ''
  const profileId = user?.profileId ?? ''
  const list = useQuery({ queryKey: [...queryKeys.members.introductions(), viewer], queryFn: getIntroductions, retry: false, staleTime: 0 })
  // The whole own profile: saving replaces it, so the editor must hold what it does not show.
  const own = useQuery({ queryKey: queryKeys.members.profile(profileId), queryFn: () => getMemberProfile(profileId), enabled: Boolean(profileId), retry: false, staleTime: 0 })
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState('')
  const [editing, setEditing] = useState(false)
  const [refocus, setRefocus] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const me = own.isFetchedAfterMount ? own.data : undefined
  const unwritten = me ? !me.headline : false

  // Back to the card that was being edited once the editor is gone.
  useEffect(() => {
    if (refocus && !editing && editButton.current) {
      editButton.current.focus()
      setRefocus(false)
    }
  }, [refocus, editing, list.data])

  const people = list.data ?? []
  const interests = PROFILE_INTERESTS.filter((item) => people.some((person) => person.interests.includes(item)))
  const interest = interests.includes(picked) ? picked : ''
  const text = query.trim().toLowerCase()
  const shown = people.filter((person) => (!interest || person.interests.includes(interest))
    && (!text || `${person.name} ${person.headline}`.toLowerCase().includes(text)))
  // The server sends them newest generation first, so the groups keep that order.
  const groups = new Map<string, MemberIntroduction[]>()
  for (const person of shown) {
    const label = generationLabel(person.generation)
    groups.set(label, [...(groups.get(label) ?? []), person])
  }
  const close = () => { setEditing(false); setRefocus(true) }

  return (
    <div className="member-intros">
      <PageHeading note="정회원에게만 보여요. 한 줄 소개를 쓴 사람만 나와요.">멤버 소개</PageHeading>
      {own.isError && !own.data && <ErrorState title="내 소개를 불러오지 못했어요." onRetry={() => void own.refetch()} />}
      {/* Keyed by whether there is a line: taking the card down starts the editor again from what is saved. */}
      {me && (editing || unwritten) && <MyIntro key={`${me.profileId}:${Boolean(me.headline)}`} profile={me} onClose={editing ? close : undefined} onSaved={close} />}

      {list.isPending && (
        <SkeletonGroup label="멤버 소개를 불러오는 중">
          <div className="mi-grid mi-section">{[0, 1, 2].map((item) => <Skeleton key={item} className="h-56 w-full" />)}</div>
        </SkeletonGroup>
      )}
      {list.isError && !list.data && <ErrorState title="멤버 소개를 불러오지 못했어요." onRetry={() => void list.refetch()} />}
      {list.data && people.length === 0 && (
        <div className="mi-empty">
          <h2>첫 소개를 남겨 보세요</h2>
          <p>아직 올라온 소개가 없어요. 한 줄만 쓰면 여기에 첫 카드가 생겨요.</p>
        </div>
      )}
      {people.length > 0 && (
        <div className="mi-tools">
          <label className="mi-search">
            <span className="sr-only">이름이나 소개로 찾기</span>
            <Search size={18} aria-hidden="true" />
            <input type="search" className="ui-field" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="이름이나 소개로 찾기" />
          </label>
          {interests.length > 0 && (
            <div className="mi-chips" role="group" aria-label="관심 분야로 거르기">
              {['', ...interests].map((item) => (
                <button key={item || 'all'} type="button" className="mi-chip" aria-pressed={interest === item} onClick={() => setPicked(item)}>{item || '전체'}</button>
              ))}
            </div>
          )}
          <p className="sr-only" role="status">{shown.length}명</p>
        </div>
      )}
      {people.length > 0 && shown.length === 0 && (
        <div className="mi-empty">
          <p>찾는 부원이 없어요. 검색어나 관심 분야를 바꿔 보세요.</p>
          <button type="button" className="ui-btn ui-btn--secondary" onClick={() => { setQuery(''); setPicked('') }}>전체 보기</button>
        </div>
      )}
      {[...groups].map(([generation, members]) => (
        <section key={generation} className="mi-section" aria-label={generation}>
          <h2>{generation} <span>{members.length}명</span></h2>
          <ul className="mi-grid">
            {members.map((person) => (
              <li key={person.profileId} className="mi-card" style={{ '--who': profileColor(person.color) } as CSSProperties}>
                <Face name={person.name} avatar={person.avatar?.large} background={person.background} />
                <div className="mi-card__body">
                  <p className="mi-card__line">{person.headline}</p>
                  <p className="mi-card__name">
                    <Link to={memberProfilePath(person.profileId)} className="mi-card__link">{person.name}</Link>
                    {person.interests.length > 0 && <span>{person.interests.join(', ')}</span>}
                  </p>
                  {person.mine && (
                    <button ref={editButton} type="button" className="ui-btn ui-btn--secondary mi-card__edit" onClick={() => setEditing(true)}>
                      <Pencil size={16} aria-hidden="true" />고치기
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** The picture of a card: the photo, else the background art with the given name, else the name on the member's colour. */
function Face({ name, avatar, background }: { name: string; avatar?: string | null; background: MemberIntroduction['background'] }) {
  return (
    <div className="mi-face" aria-hidden="true">
      {avatar ? <img src={apiUrl(avatar)} alt="" loading="lazy" decoding="async" /> : (
        <>
          {background.id !== PLAIN.id && <ProfileBackground artKey={background.artKey} imageUrl={background.imageUrl ? apiUrl(background.imageUrl) : null} className="mi-face__art" />}
          <span>{profileInitials(name)}</span>
        </>
      )}
    </div>
  )
}

/**
 * The own card and everything that dresses it. One line is all it asks for; the line, interests and colour are saved by
 * the button, the photo and the background the moment they are picked (they have their own endpoints).
 */
function MyIntro({ profile, onClose, onSaved }: { profile: MemberProfile; onClose?: () => void; onSaved: () => void }) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const studentId = user?.studentId ?? ''
  // The values the editor opened with: what still equals these was not touched here.
  const [opened] = useState(profile)
  const [headline, setHeadline] = useState(profile.headline)
  const [interests, setInterests] = useState(profile.interests)
  const [color, setColor] = useState(profile.color)
  const [error, setError] = useState('')
  const rewards = useQuery({ queryKey: queryKeys.members.rewards(studentId), queryFn: getMyRewards, retry: false })

  const save = useMutation({
    // An empty line is "목록에서 내리기": it goes whatever the form opened with, and nothing else does.
    mutationFn: (line: string) => saveProfileEdits(profile.profileId, line ? opened : {}, line ? { headline: line, interests, color } : { headline: '' }),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.members.introductions() })
      queryClient.setQueryData(queryKeys.members.profile(saved.profileId), saved)
      showToast({ message: saved.headline ? '소개를 올렸어요.' : '카드를 목록에서 내렸어요.', tone: 'success' })
      onSaved()
    },
    onError: (err: Error) => setError(err.message || '저장하지 못했어요. 다시 시도해 주세요.'),
  })
  const equip = useMutation({
    mutationFn: (background: string) => equipRewards({ background }),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.members.rewards(studentId), saved)
      void queryClient.invalidateQueries({ queryKey: queryKeys.members.profile(profile.profileId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.members.introductions() })
      setError('')
    },
    onError: (err: Error) => setError(err.message || '배경을 바꾸지 못했어요.'),
  })

  // The list shows a free or a granted background (see MemberRewardService.listBackgrounds); only those are offered here.
  const choices = (rewards.data?.rewards ?? []).filter((item) => item.type === 'BACKGROUND' && item.unlocked && (item.unlock === 'FREE' || item.unlock === 'GRANT'))
  const equipped = choices.find((item) => item.id === rewards.data?.background)
  const line = headline.trim()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (line) save.mutate(line)
  }
  const takeDown = async () => {
    if (await confirmDialog({ title: '카드를 목록에서 내릴까요?', message: '한 줄 소개가 지워져요. 사진과 자기소개, 링크는 그대로 남아요.', confirmText: '내리기', tone: 'danger' })) save.mutate('')
  }

  return (
    <section className="mi-mine" aria-label="내 소개" style={{ '--who': profileColor(color) } as CSSProperties}>
      <div className="mi-preview">
        <div className="mi-card">
          <Face name={profile.name} avatar={profile.avatar?.large} background={equipped ?? PLAIN} />
          <div className="mi-card__body">
            <p className="mi-card__line">{line || '여기에 한 줄 소개가 보여요'}</p>
            <p className="mi-card__name">{profile.name}{interests.length > 0 && <span>{interests.join(', ')}</span>}</p>
          </div>
        </div>
        <p className="mi-hint">미리 보기</p>
      </div>

      <div className="mi-editor">
        <form onSubmit={submit}>
          <label htmlFor="my-line">{profile.name}님, 요즘 뭐 하고 있어요?</label>
          <input id="my-line" className="ui-field w-full" value={headline} maxLength={HEADLINE_MAX} autoFocus={Boolean(onClose)} autoComplete="off"
            onChange={(event) => setHeadline(event.target.value)} placeholder="예: 작은 게임을 만들고 있어요" />
          <p className="mi-label" id="my-interests">관심 분야 <span>{MAX_INTERESTS}개까지</span></p>
          <div className="mi-chips" role="group" aria-labelledby="my-interests">
            {PROFILE_INTERESTS.map((item) => {
              const on = interests.includes(item)
              return (
                <button key={item} type="button" className="mi-chip" aria-pressed={on} disabled={!on && interests.length >= MAX_INTERESTS}
                  onClick={() => setInterests(on ? interests.filter((value) => value !== item) : [...interests, item])}>{item}</button>
              )
            })}
          </div>
          <p className="mi-label" id="my-color">내 색</p>
          <div className="mi-colors" role="group" aria-labelledby="my-color">
            {Object.entries(PROFILE_COLORS).map(([token, { label, value }]) => (
              <button key={token} type="button" aria-label={label} title={label} aria-pressed={color === token} onClick={() => setColor(token)}>
                <span style={{ background: value }}>{color === token && <Check size={16} aria-hidden="true" />}</span>
              </button>
            ))}
          </div>
          {error && <p role="alert" className="ui-error mi-error"><AlertCircle size={14} aria-hidden="true" />{error}</p>}
          <div className="mi-actions">
            <button type="submit" className="ui-btn ui-btn--primary" disabled={!line || save.isPending} aria-busy={save.isPending}>
              {save.isPending && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}{profile.headline ? '저장' : '소개 올리기'}
            </button>
            {onClose && <button type="button" className="ui-btn ui-btn--secondary" onClick={onClose}>닫기</button>}
            {profile.headline && <button type="button" className="ui-btn ui-btn--quiet mi-takedown" disabled={save.isPending} onClick={() => void takeDown()}>목록에서 내리기</button>}
          </div>
        </form>

        <div className="mi-dress">
          <p className="mi-label">사진 <span>{profile.avatar ? '카드에는 사진이 먼저 보여요' : '없으면 배경이나 색에 이름이 보여요'}</span></p>
          <AvatarEditor profile={profile} color={color} />
          <p className="mi-label" id="my-background">배경 <span>고르면 카드와 프로필에 바로 바뀌어요</span></p>
          {rewards.isPending && <p role="status" className="mi-hint">배경을 불러오는 중…</p>}
          {rewards.isError && (
            <p role="alert" className="mi-hint">배경을 불러오지 못했어요. <button type="button" className="ui-btn ui-btn--quiet" onClick={() => void rewards.refetch()}>다시 시도</button></p>
          )}
          {rewards.data && (
            <div className="mi-backgrounds" role="group" aria-labelledby="my-background">
              {choices.map((item) => (
                <button key={item.id} type="button" aria-label={item.id === PLAIN.id ? '내 색' : item.name} title={item.id === PLAIN.id ? '내 색' : item.name}
                  aria-pressed={equipped?.id === item.id} disabled={equip.isPending} onClick={() => equip.mutate(item.id)}>
                  {item.id === PLAIN.id
                    ? <span className="mi-backgrounds__plain" />
                    : <ProfileBackground artKey={item.artKey} imageUrl={item.imageUrl ? apiUrl(item.imageUrl) : null} className="mi-backgrounds__art" />}
                </button>
              ))}
            </div>
          )}
          <p className="mi-hint">
            {rewards.data && !equipped && '지금 쓰는 배경은 프로필에서만 보여요. '}활동으로 받은 다른 배경은 <Link to="/rewards">보상</Link>에서 골라 프로필에 걸 수 있어요.
          </p>
        </div>
      </div>
    </section>
  )
}
