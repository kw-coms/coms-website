import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useAuth } from '../contexts/useAuth'
import { queryKeys } from '../services/queryKeys'
import { getClubChannels } from '../services/siteSettingsApi'
import { dismissWelcome, isNewcomer, readOpened, welcomeDismissed } from '../utils/clubChannels'
import { useAskObstacle } from './ask/askObstacles'

/** A small fixed card on the home of every theme, for a newcomer who has not opened the must-join channels yet. */
export default function ChannelsWelcome() {
  const { user } = useAuth()
  const owner = user?.profileId ?? user?.studentId ?? ''
  const [now] = useState(Date.now)
  const [dismissed, setDismissed] = useState('')
  const wanted = Boolean(owner) && isNewcomer(user?.joinedAt, now) && dismissed !== owner && !welcomeDismissed(owner)
  const { data } = useQuery({ queryKey: queryKeys.channels(owner), queryFn: getClubChannels, enabled: wanted, retry: false })
  const opened = wanted ? readOpened(owner) : []
  const left = wanted ? (data?.channels ?? []).filter((channel) => channel.group === 'MUST' && !opened.includes(channel.id!)).length : 0
  useAskObstacle(left > 0)
  if (!left) return null

  return (
    <aside className="coms-channels-welcome" aria-label="처음 온 부원 안내">
      <p>먼저 들어올 채널 {left}곳</p>
      <Link to="/channels">보기</Link>
      <button type="button" aria-label="그만 보기" title="그만 보기" onClick={() => { dismissWelcome(owner); setDismissed(owner) }}><X size={18} aria-hidden="true" /></button>
    </aside>
  )
}
