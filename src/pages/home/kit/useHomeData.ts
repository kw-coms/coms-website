import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { defaultSiteSettings, type SiteSettings } from '../../../services/siteSettingsApi'
import { listPublicNotices } from '../../../services/noticeApi'
import { listAlbums, type AlbumSummary } from '../../../services/albumApi'
import { listClubActivityTimeline } from '../../../services/clubActivityApi'
import { listClubProjects } from '../../../services/clubProjectApi'
import { listCtfChallenges } from '../../../services/ctfApi'
import { getRecordOverview, listCohorts } from '../../../services/clubRecordApi'
import { listHackathonEvents } from '../../../services/hackathonApi'
import { listSponsors } from '../../../services/sponsorApi'
import { STUDIES } from '../../study/studies'
import { studyOutline } from '../../study/studyOutline'
import { numberedProblemCount } from '../../study/exercises/problemIndex'
import { useRecruitClock } from '../../../hooks/useRecruitClock'
import { recruitState } from '../../../utils/recruitState'
import { projectMix, summarizeAlbums, summarizeCohorts, summarizeHackathon, summarizeNotices, summarizeRecords, summarizeSponsors, summarizeTimeline } from './summaries'

// The real data a themed scroll home may show, in one place. Every query fails soft (retry off): a block with no data says so.

export type HomeProject = { id: number; title: string; eyebrow?: string; category?: string; categoryName?: string; description?: string; madeBy?: string; displayUrl?: string; linkUrl?: string; viewCount?: number; images?: { id: number; url: string }[] }
export type HomeNotice = { id: number | string; title: string; createdAt?: string }

const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' })
/** "12월 10일" in Seoul time, or '' for a missing or invalid value. */
export function shortDate(value?: string | null) {
  const time = value ? Date.parse(value) : NaN
  return Number.isFinite(time) ? dateFormat.format(time) : ''
}

const soft = { retry: false, refetchOnWindowFocus: false } as const

export function useHomeData() {
  const notices = useQuery({ queryKey: ['home', 'folio-notices'], queryFn: listPublicNotices, ...soft })
  const albums = useQuery({ queryKey: ['home', 'folio-albums'], queryFn: () => listAlbums(), ...soft })
  const timeline = useQuery({ queryKey: ['home', 'activity-timeline'], queryFn: async () => { const items = await listClubActivityTimeline(); return Array.isArray(items) ? items : [] }, ...soft, refetchOnReconnect: false })
  const projects = useQuery({ queryKey: ['home', 'folio-projects'], queryFn: listClubProjects, ...soft })
  const ctf = useQuery({ queryKey: ['home', 'folio-ctf'], queryFn: listCtfChallenges, ...soft })

  const records = useQuery({ queryKey: ['home', 'records'], queryFn: getRecordOverview, ...soft })
  const cohorts = useQuery({ queryKey: ['home', 'cohorts'], queryFn: listCohorts, ...soft })
  const hackathon = useQuery({ queryKey: ['home', 'hackathon'], queryFn: listHackathonEvents, ...soft })
  const sponsors = useQuery({ queryKey: ['home', 'sponsors'], queryFn: listSponsors, ...soft })

  // Figures that need the API wait for it, but only for a short window, so the numerals can start together.
  const [rollWindowOver, setRollWindowOver] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setRollWindowOver(true), 700)
    return () => window.clearTimeout(id)
  }, [])
  const rollGo = (!ctf.isPending && !projects.isPending) || rollWindowOver

  const latestNotice = (Array.isArray(notices.data) ? notices.data : [])[0] as HomeNotice | undefined
  const publicAlbums = (albums.data ?? []).filter((a: AlbumSummary) => a.publicAlbum)
  const covers = publicAlbums.filter((a: AlbumSummary) => a.coverPhotoId).slice(0, 4)
  const photoTotal = publicAlbums.reduce((sum: number, a: AlbumSummary) => sum + (Number(a.photoCount) || 0), 0)
  const summary = summarizeTimeline(timeline.data)
  const allProjects = (Array.isArray(projects.data) ? projects.data : []) as HomeProject[]
  const mix = projectMix(allProjects)
  const ctfList = Array.isArray(ctf.data) ? ctf.data : []
  const tracks = STUDIES.map((study) => ({ id: study.id, title: study.title, chapters: studyOutline[study.id]?.length ?? 0 }))
  // Optional blocks: null = nothing to show (empty, still loading or failed), so a home leaves the block out entirely.
  const blocks = {
    albums: summarizeAlbums(albums.data),
    records: summarizeRecords(records.data),
    cohorts: summarizeCohorts(cohorts.data),
    hackathon: summarizeHackathon(hackathon.data),
    sponsors: summarizeSponsors(sponsors.data),
    notices: summarizeNotices(Array.isArray(notices.data) ? notices.data : []),
  }
  return { blocks, notices, albums, timeline, projects, ctf, rollGo, latestNotice, publicAlbums, covers, photoTotal, summary, allProjects, mix, ctfList, tracks, problemCount: numberedProblemCount }
}

/** Recruitment as a theme should show it: the live state label, and whether the period text is only the settings default (then do not print it as a fact). */
export function useRecruit(settings: SiteSettings) {
  useRecruitClock(settings)
  const recruit = recruitState(settings)
  const periodIsDefault = !settings.recruitmentPeriod?.trim() || settings.recruitmentPeriod === defaultSiteSettings.recruitmentPeriod
  const cohortState = `${settings.recruitCohort ? `${settings.recruitCohort} ` : ''}${recruit.label}`.trim()
  return { recruit, periodIsDefault, cohortState }
}
