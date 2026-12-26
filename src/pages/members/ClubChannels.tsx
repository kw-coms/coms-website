import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, ExternalLink, House, Link as LinkIcon, MessageCircle, MessagesSquare } from 'lucide-react'
import PageHeading from '../../components/PageHeading'
import ErrorState from '../../components/common/ErrorState'
import { Skeleton, SkeletonGroup } from '../../components/common/Skeleton'
import { useAuth } from '../../contexts/useAuth'
import { usePermissions } from '../../contexts/usePermissions'
import { queryKeys } from '../../services/queryKeys'
import { defaultSiteSettings, getClubChannels, getPublicSiteSettings, type ClubChannel } from '../../services/siteSettingsApi'
import { channelKind, markOpened, readOpened } from '../../utils/clubChannels'
import { canEditSiteSettings } from '../../utils/roleAccess'
import './club-channels.css'

const KINDS = {
  kakao: { icon: MessageCircle, label: '카카오톡 방' },
  discord: { icon: MessagesSquare, label: '디스코드' },
  home: { icon: House, label: '홈페이지' },
  other: { icon: LinkIcon, label: '링크' },
}

/** /channels: where to join after signing up. Signed-in members only, associates included. */
export default function ClubChannels() {
  const { user } = useAuth()
  const { permissions } = usePermissions()
  const owner = user?.profileId ?? user?.studentId ?? ''
  const list = useQuery({ queryKey: queryKeys.channels(owner), queryFn: getClubChannels, retry: false, staleTime: 0 })
  const settings = useQuery({ queryKey: ['site-settings', 'public'], queryFn: getPublicSiteSettings }).data ?? defaultSiteSettings
  const [marks, setMarks] = useState(() => ({ owner, opened: readOpened(owner) }))
  // Another account signed in from a second tab: its own marks, not the ones of whoever was here before.
  if (marks.owner !== owner) setMarks({ owner, opened: readOpened(owner) })
  const { opened } = marks

  const channels = list.data?.channels ?? []
  const of = (group: ClubChannel['group']) => channels.filter((channel) => channel.group === group)
  const must = of('MUST')

  const join = (channel: ClubChannel) => {
    const done = opened.includes(channel.id!)
    return (
      <a className={`ui-btn ${done ? 'ui-btn--secondary' : 'ui-btn--primary'} cc-join`} href={channel.url} target="_blank" rel="noopener noreferrer"
        aria-label={`${channel.name} ${done ? '열어 봤어요' : '들어가기'}, 새 탭`} onClick={() => setMarks({ owner, opened: markOpened(owner, channel.id!) })}>
        {done ? <Check size={16} aria-hidden="true" /> : <ExternalLink size={16} aria-hidden="true" />}{done ? '열어 봤어요' : '들어가기'}
      </a>
    )
  }
  const about = (channel: ClubChannel) => {
    const { icon: Icon, label } = KINDS[channelKind(channel.url, window.location.hostname)]
    return (
      <>
        <span className="cc-icon" title={label}><Icon size={20} aria-hidden="true" /><span className="sr-only">{label}</span></span>
        <div className="cc-text">
          <h3>{channel.name}</h3>
          {channel.description && <p>{channel.description}</p>}
        </div>
      </>
    )
  }

  return (
    <div className="club-channels">
      <PageHeading note="로그인한 동아리원에게만 보여요.">동아리 채널</PageHeading>
      {list.isPending && <SkeletonGroup label="동아리 채널을 불러오는 중"><Skeleton className="h-40 w-full" /></SkeletonGroup>}
      {list.isError && !list.data && <ErrorState title="동아리 채널을 불러오지 못했어요." onRetry={() => void list.refetch()} />}
      {list.data && channels.length === 0 && (
        <div className="cc-empty">
          <p>아직 등록된 채널이 없어요.</p>
          {canEditSiteSettings(permissions) && <Link to="/admin?tab=site-settings#club-channels" className="ui-btn ui-btn--primary cc-join">채널 등록하러 가기</Link>}
        </div>
      )}
      {must.length > 0 && (
        <section aria-labelledby="cc-must">
          <h2 id="cc-must">여기부터 들어와 주세요</h2>
          <ol className="cc-must">
            {must.map((channel, index) => (
              <li key={channel.id}>
                <span className="cc-number" aria-hidden="true">{index + 1}</span>
                {about(channel)}
                {join(channel)}
              </li>
            ))}
          </ol>
        </section>
      )}
      {([['ACTIVITY', '활동별 방'], ['OTHER', '그 밖의 채널']] as const).map(([group, title]) => of(group).length > 0 && (
        <section key={group} aria-labelledby={`cc-${group}`}>
          <h2 id={`cc-${group}`}>{title}</h2>
          <ul className="cc-rows">
            {of(group).map((channel) => <li key={channel.id}>{about(channel)}{join(channel)}</li>)}
          </ul>
        </section>
      ))}
      <section aria-labelledby="cc-first">
        <h2 id="cc-first">처음이라면 알아 두세요</h2>
        <dl className="cc-notes">
          <div>
            <dt>처음에는 준회원이에요</dt>
            <dd>활동에 3번 참여하고 회지 1편을 쓰면 정회원이 돼요. 준회원은 정회원과 함께 있을 때 동아리방을 써요.</dd>
          </div>
          <div>
            <dt>회비 {settings.recruitFee}</dt>
            <dd>한 학기에 한 번 내요. 휴학 중에는 내지 않아요.</dd>
          </div>
          <div>
            <dt>동아리방 {settings.recruitRoom}</dt>
            <dd>쓴 자리는 정리해 주세요. 냉장고 음식에는 이름을 적어요. 게임하거나 자는 것은 오후 6시부터예요.</dd>
          </div>
        </dl>
      </section>
    </div>
  )
}
