import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { type SiteSettings } from '../../../../services/siteSettingsApi'
import { photoUrl } from '../../../../services/albumApi'
import { sponsorImageSrc } from '../../../../services/sponsorApi'
import { useCalm } from '../../../../hooks/useCalm'
import { projectAddressLabel, projectImageHref, safeProjectLinkUrl } from '../../../../utils/appProjectUrls'
import { FOUNDED_YEAR, STATUS_LABEL, studyMap } from '../../kit/summaries'
import { Count } from '../../kit/Count'
import JudgeStill from '../../kit/JudgeStill'
import { CASE_SIZES } from '../../../study/exercises/liveJudge/judgeCases'
import { useHomeData, useRecruit, shortDate } from '../../kit/useHomeData'
import { usePhone } from '../../../../hooks/usePhone'
import { useWide } from '../../kit/useScroll'
import Shelf from '../../kit/Shelf'
import { studyPanes } from '../../kit/studyPanes'
import { useAskObstacle } from '../../../../components/ask/askObstacles'
import RoomNowCard from '../../RoomNowCard'
import TerminalField from './TerminalField'

// The scroll home of the terminal theme: ONE terminal that stays on screen. On a wide screen the viewport is the terminal, split
// into tmux-like panes (a file tree, the main pane where the session runs, a monitor with the real numbers) and scrolling does not
// move a tall page past the visitor: it advances the session in the main pane (the next command is typed, its output replaces the
// last). The tree and the status line follow it and jump it. The prompt at the bottom really works (help, ls, cat now.txt, ls
// activities, ls apps, tree study, ./judge, ./join, clear) with history and Tab completion, as an addition for the curious.
// Every step's output is in the DOM, in order, whether or not it is the visible one. Under reduced motion, lite mode, on narrow
// screens and on short ones nothing is pinned: the same steps lay out as one readable log, the tree becomes a collapsible bar.
// The content and the judge are the kit's real ones; a block with no data says so.

const Judge = lazy(() => import('../../kit/JudgePanel'))

type Props = {
  member: boolean
  settings: SiteSettings
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
}

const STEPS = [
  { id: 'tm-intro', label: '소개', cmd: 'motd' },
  { id: 'tm-now', label: '지금', cmd: 'cat now.txt' },
  { id: 'tm-club', label: '활동·작품', cmd: 'ls -l activities/ apps/' },
  { id: 'tm-try', label: '직접 풀기', cmd: './judge solution.js' },
  { id: 'tm-learn', label: '배울 것', cmd: 'tree study/' },
  { id: 'tm-join', label: '가입', cmd: './join' },
] as const
const [INTRO, NOW, CLUB, TRY, LEARN, JOIN] = [0, 1, 2, 3, 4, 5]
const N = STEPS.length
// What the monitor shows for the current step: the open file and the command that continues the session.
const MON_FILE = ['motd', 'now.txt', 'activities/  apps/', 'judge', 'study/', 'join']
const MON_NEXT = ['cat now.txt', 'ls activities', './judge', 'tree study', './join', 'help']

// The "filesystem": what the tree shows and what `ls` prints. `step` is where opening it takes the session.
const FILES = [
  { name: 'motd', step: INTRO, note: '인사말' },
  { name: 'now.txt', step: NOW, note: '지금 하는 일' },
  { name: 'activities/', step: CLUB, note: '이번 학기 활동' },
  { name: 'apps/', step: CLUB, note: '부원 앱' },
  { name: 'judge', step: TRY, note: '직접 풀어 보기', exec: true },
  { name: 'study/', step: LEARN, note: '배울 것' },
  { name: 'join', step: JOIN, note: '함께하기', exec: true },
] as const

const HELP: [string, string][] = [
  ['help', '쓸 수 있는 명령'],
  ['ls', '파일 목록'],
  ['cat now.txt', '지금 하는 일'],
  ['ls activities', '이번 학기 활동'],
  ['ls apps', '부원 앱'],
  ['tree study', '배울 것'],
  ['./judge', '채점기 열기'],
  ['./join', '가입 안내'],
  ['clear', '화면 지우기'],
]
// Command text -> the step it opens. Flags such as -l are accepted and ignored.
const OPEN: Record<string, number> = {
  'cat now.txt': NOW, 'cat now': NOW,
  'ls activities': CLUB, 'ls activities/': CLUB, 'ls apps': CLUB, 'ls apps/': CLUB,
  'tree study': LEARN, 'tree study/': LEARN,
  './judge': TRY, './judge solution.js': TRY, judge: TRY,
  './join': JOIN, join: JOIN,
}

// 5x7 dot-matrix wordmark. Pure SVG: scales exactly, needs no font, and every lit dot can glow like a phosphor.
const GLYPH: Record<string, string[]> = {
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#'],
  "'": ['.#', '.#', '#.', '..', '..', '..', '..'],
  s: ['.....', '.....', '.####', '#....', '.###.', '....#', '####.'],
}
const WORD = ['C', 'O', 'M', "'", 's']
const DOTS = (() => {
  const dots: { x: number; y: number }[] = []
  let x = 0
  for (const ch of WORD) {
    const g = GLYPH[ch]
    g.forEach((row, y) => [...row].forEach((c, i) => { if (c === '#') dots.push({ x: x + i, y }) }))
    x += g[0].length + 1
  }
  return { dots, cols: x - 1 }
})()

function Wordmark({ outline = false }: { outline?: boolean }) {
  const { dots, cols } = DOTS
  return (
    <svg className={`tm-mark${outline ? ' tm-mark--outline' : ''}`} viewBox={`-0.5 -0.5 ${cols + 1} 8`} aria-hidden="true" focusable="false">
      {dots.map((d, k) => <rect key={k} x={d.x + 0.07} y={d.y + 0.07} width={0.86} height={0.86} rx={0.1} style={{ '--c': d.x } as CSSProperties} />)}
    </svg>
  )
}

function Prompt({ user, cmd }: { user: string; cmd: string }) {
  return (
    <span className="tm-line" aria-hidden="true">
      <span className="tm-ps">{user}@coms:~$</span>{' '}
      <span className="tm-typed" style={{ '--n': cmd.length } as CSSProperties}>{cmd}</span><i className="tm-caret" />
    </span>
  )
}

function useMedia(query: string) {
  const [match, setMatch] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

type Entry = { id: number; cmd: string; body: ReactNode }
type JudgeState = 'idle' | 'run' | 'ok' | 'bad'

export default function TerminalScroll({ member, settings, activity, recentActivity }: Props) {
  void recentActivity
  const { recruit, periodIsDefault, cohortState } = useRecruit(settings)
  const calm = useCalm()
  const wide = useWide()
  const phone = usePhone()
  useAskObstacle() // the status bar is a fixed bottom bar: the 질문하기 / 맨위로 buttons stack above it
  const tall = useMedia('(min-width: 1180px) and (min-height: 600px)')
  const pinned = !calm && tall
  const motion = !calm
  const root = useRef<HTMLElement | null>(null)
  const track = useRef<HTMLDivElement | null>(null)
  const stage = useRef<HTMLDivElement | null>(null)
  const input = useRef<HTMLInputElement | null>(null)
  const shell = useRef<HTMLDivElement | null>(null)
  const [step, setStep] = useState(INTRO)
  const [treeOpen, setTreeOpen] = useState(false)
  const [entries, setEntries] = useState<Entry[]>([])
  const [announce, setAnnounce] = useState('')
  const [judge, setJudge] = useState<JudgeState>('idle')
  const [value, setValue] = useState('')
  const history = useRef<string[]>([])
  const cursor = useRef(-1)
  const serial = useRef(0)
  // While a jump's smooth scroll is still travelling, the scroll measurement must not report the screens it passes through:
  // each report changes the step, which clears the prompt's replies (a Tab typed right after a jump lost its answer).
  const jumping = useRef<{ to: number; timer: number } | null>(null)
  const { blocks, ctf, projects, timeline, rollGo, latestNotice, summary, allProjects, mix, ctfList, tracks, problemCount } = useHomeData()
  const { albums, records, cohorts, hackathon, sponsors, notices } = blocks
  const user = member ? 'member' : 'guest'
  const liveRows = summary.rows.filter((row) => row.status === 'live')
  const smap = studyMap()
  const trackById = new Map(tracks.map((t) => [t.id, t]))
  const panes = studyPanes(tracks)
  // On a phone a part with nothing to show is not drawn at all (and not in the status line): once its data has arrived and is empty.
  // While it loads, the space is held so nothing above the reader moves when the answer comes.
  const clubEmpty = summary.total + allProjects.length === 0
  const clubLoading = timeline.isPending || projects.isPending
  const hideClub = phone && clubEmpty && !clubLoading
  const holdClub = phone && clubEmpty && clubLoading
  const shown = STEPS.map((_, i) => !(i === CLUB && hideClub))
  const year = new Date().getFullYear()
  const nextText = activity ? `${activity.title} · ${activity.live ? '진행 중' : activity.days === 0 ? '오늘' : `D-${activity.days}`}` : ''

  // The boot log: facts the club's own settings and timeline state.
  const boot: [string, ReactNode][] = [
    ['창립', `${FOUNDED_YEAR}년 · ${year - FOUNDED_YEAR}주년`],
    ...(summary.total ? [['이번 학기', `${summary.term ? `${summary.term} · ` : ''}활동 ${summary.total}건`] as [string, string]] : []),
    ...(nextText ? [['다음', nextText] as [string, string]] : []),
    ['모집', cohortState],
    ...(settings.recruitRoom ? [['동아리방', settings.recruitRoom] as [string, string]] : []),
    ...(cohorts ? [['이력', <Link key="c" to={cohorts.to}>{cohorts.founded}년 창립 · {cohorts.oldest}기–{cohorts.newest}기 · {cohorts.generations}기수 · 부원 {cohorts.members}명</Link>] as [string, ReactNode]] : []),
    ...(hackathon ? [['해커톤', <Link key="h" to={hackathon.to}>{hackathon.title} · {hackathon.state}</Link>] as [string, ReactNode]] : []),
    ...(records ? [['기록', <Link key="r" to={records.to}>수상·대회 {records.total}건{records.latest[0] ? ` · ${records.latest[0].title}` : ''}</Link>] as [string, ReactNode]] : []),
  ]

  const liveNow = liveRows[0]
  const nowItem = liveNow
    ? { title: liveNow.title, tag: STATUS_LABEL.live, meta: [liveNow.kind, liveNow.when].filter(Boolean).join(' · '), to: '/activities' }
    : activity ? { title: activity.title, tag: activity.live ? STATUS_LABEL.live : activity.days === 0 ? '오늘' : `D-${activity.days}`, meta: summary.term, to: '/activities#act-upcoming' } : null
  const leadRows = ([
    ['진행 중', liveRows.length ? `활동 ${liveRows.length}개` : ''],
    ['모집', cohortState],
    ['다음', nextText],
  ] as [string, string | undefined][]).filter(([, value]) => value)
  const leadFacts = leadRows.length > 0 && <dl className="tm-lead__facts">{leadRows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  const featuredWork = [...allProjects].sort((a, b) => (b.images?.length ? 1 : 0) - (a.images?.length ? 1 : 0) || (Number(b.viewCount) || 0) - (Number(a.viewCount) || 0))[0]
  const featuredImage = projectImageHref(featuredWork?.images?.[0]?.url)
  const recruitMeta = settings.recruitCohort ? `${settings.recruitCohort}${periodIsDefault ? '' : ` · ${settings.recruitmentPeriod}`}` : periodIsDefault ? '' : settings.recruitmentPeriod
  const FEATURED_APPS = 3
  const appRows = allProjects.filter((p) => p.id !== featuredWork?.id).slice(0, phone ? 2 : FEATURED_APPS) // on a phone the two panes sit side by side: as tall as the activities
  const appMore = Math.max(0, allProjects.length - appRows.length)

  const figures: { key: string; value: number | null; label: string; hint: string; to: string }[] = [
    { key: 'problems', value: problemCount, label: '알고리즘 문제', hint: '브라우저에서 바로 채점', to: '/study/algorithms' },
    ...(ctfList.length ? [{ key: 'ctf', value: ctfList.length, label: 'CTF 문제', hint: `${new Set(ctfList.map((c) => c.category)).size}개 분야`, to: '/study/ctf' }] : ctf.isPending ? [{ key: 'ctf', value: null, label: 'CTF 문제', hint: ' ', to: '/study/ctf' }] : []),
    { key: 'tracks', value: tracks.length, label: '스터디 트랙', hint: `${tracks.reduce((n, t) => n + t.chapters, 0)}개 단원`, to: '/study' },
    ...(allProjects.length ? [{ key: 'apps', value: allProjects.length, label: '부원 앱', hint: `${mix.length}개 분야`, to: '/apps' }] : projects.isPending ? [{ key: 'apps', value: null, label: '부원 앱', hint: ' ', to: '/apps' }] : []),
  ]
  const facts: [string, string][] = ([
    ...(periodIsDefault ? [] : [['모집 기간', settings.recruitmentPeriod]]),
    ['회비', settings.recruitFee],
    ['동아리방', settings.recruitRoom],
  ] as [string, string][]).filter(([, value]) => value?.trim())
  const contacts = (settings.contactLinks ?? []).filter((link) => link?.label && /^(https?:|mailto:)/.test(link.href))

  const figureList = (where: 'mon' | 'log') => (
    <ul className={`tm-figs tm-figs--${where}`} aria-label="COM’s에서 할 수 있는 것">
      {figures.map((f) => (
        <li key={f.key} data-pending={f.value === null ? '' : undefined} aria-hidden={f.value === null ? true : undefined}>
          <Link to={f.to} tabIndex={f.value === null ? -1 : undefined}>
            <b className="tm-figs__n">{f.value === null ? '00' : <Count to={f.value} run={motion && (where === 'mon' ? true : step >= NOW)} wait={!rollGo} prefix="tm" />}</b>
            <span className="tm-figs__label">{f.label}</span>
            <small>{f.hint}</small>
          </Link>
        </li>
      ))}
    </ul>
  )

  // --- which step is showing: scroll progress through the pinned track, or the section nearest the top in the plain log ---
  useEffect(() => {
    const el = root.current
    if (!el) return
    let frame = 0
    const report = (next: number) => {
      const flight = jumping.current
      if (flight) {
        if (next !== flight.to) return
        window.clearTimeout(flight.timer)
        jumping.current = null
      }
      setStep(next)
    }
    const measure = () => {
      frame = 0
      const vh = window.innerHeight
      const trackEl = track.current
      const stageEl = stage.current
      if (pinned && trackEl && stageEl) {
        const rect = trackEl.getBoundingClientRect()
        const lead = parseFloat(getComputedStyle(trackEl).paddingTop) || 0
        const range = rect.height - lead - stageEl.offsetHeight
        const p = range > 0 ? Math.min(1, Math.max(0, -rect.top / range)) : 0
        el.style.setProperty('--tp', p.toFixed(4))
        report(Math.min(N - 1, Math.floor(p * N)))
      } else {
        const rect = el.getBoundingClientRect()
        const total = el.scrollHeight - vh
        el.style.setProperty('--tp', String(total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0))
        let current = 0
        STEPS.forEach((s, i) => { const node = document.getElementById(s.id); if (node && node.getBoundingClientRect().top <= vh * 0.4) current = i })
        report(current)
      }
    }
    const on = () => { if (!frame) frame = requestAnimationFrame(measure) }
    on()
    window.addEventListener('scroll', on, { passive: true })
    window.addEventListener('resize', on)
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); if (frame) cancelAnimationFrame(frame) }
  }, [pinned])

  useEffect(() => { if (root.current) root.current.dataset.step = String(step) }, [step])
  // A reply printed by the prompt belongs to the screen it was asked on.
  // 단계가 바뀌면 그 전에 찍힌 결과만 지운다. 바뀐 직후에 친 명령(Tab 완성 등)의 결과까지 지우지 않는다.
  useEffect(() => {
    const upTo = serial.current
    const t = window.setTimeout(() => setEntries((prev) => prev.filter((entry) => entry.id > upTo)), 0)
    return () => window.clearTimeout(t)
  }, [step])

  // The judge drives the whole screen's mood while it runs (a data attribute, no render) and the monitor reads its state.
  useEffect(() => {
    const el = root.current
    if (!el) return
    let clearJudge = 0
    const on = (event: Event) => {
      const detail = (event as CustomEvent).detail as { stage?: string; verdict?: { kind?: string } } | undefined
      if (detail?.stage === 'start') { el.dataset.judge = 'run'; setJudge('run') }
      else if (detail?.stage === 'verdict') {
        el.dataset.judge = 'done'
        setJudge(detail.verdict?.kind === 'ac' ? 'ok' : 'bad')
        window.clearTimeout(clearJudge)
        clearJudge = window.setTimeout(() => { if (el.dataset.judge === 'done') delete el.dataset.judge }, 1600)
      }
    }
    window.addEventListener('fs:judge', on)
    return () => { window.removeEventListener('fs:judge', on); window.clearTimeout(clearJudge) }
  }, [])

  const jump = useCallback((to: number) => {
    setStep(to)
    if (jumping.current) window.clearTimeout(jumping.current.timer)
    // Released when the scroll arrives, or after a second in case it never does (the page cannot scroll that far, or the user scrolled away); then it measures again.
    jumping.current = { to, timer: window.setTimeout(() => { jumping.current = null; window.dispatchEvent(new Event('scroll')) }, 1000) }
    setTreeOpen(false)
    const behavior: ScrollBehavior = calm ? 'auto' : 'smooth'
    const trackEl = track.current
    const stageEl = stage.current
    if (pinned && trackEl && stageEl) {
      const rect = trackEl.getBoundingClientRect()
      const lead = parseFloat(getComputedStyle(trackEl).paddingTop) || 0
      const range = rect.height - lead - stageEl.offsetHeight
      window.scrollTo({ top: window.scrollY + rect.top + ((to + 0.5) / N) * range, behavior })
    } else {
      const target = document.getElementById(STEPS[to].id)
      target?.scrollIntoView({ behavior, block: 'start' })
    }
  }, [calm, pinned])

  const onNav = (to: number) => (event: React.MouseEvent) => { event.preventDefault(); jump(to) }
  // Tabbing into a step that is not on screen brings it on screen (the log itself can not scroll).
  const onFocusLog = (event: React.FocusEvent) => {
    if (!pinned) return
    const node = (event.target as HTMLElement).closest<HTMLElement>('[data-step]')
    const to = node ? Number(node.dataset.step) : -1
    if (to >= 0 && to !== step) jump(to)
  }
  const onPointerMove = (event: React.PointerEvent) => {
    if (!motion || !root.current) return
    root.current.style.setProperty('--lx', ((event.clientX / window.innerWidth - 0.5) * 2).toFixed(2))
    root.current.style.setProperty('--ly', ((event.clientY / window.innerHeight - 0.4) * 2).toFixed(2))
  }

  // Optional blocks add their own files and commands, and only while they have something to show.
  const extraFiles: { name: string; step: number; note: string; cmds: string[]; help: string }[] = [
    ...(cohorts || hackathon || records ? [{ name: 'history.log', step: INTRO, note: '이력', cmds: ['cat history.log'], help: '창립 이력' }] : []),
    ...(albums ? [{ name: 'photos/', step: CLUB, note: '활동 사진', cmds: ['ls photos', 'ls photos/'], help: '활동 사진' }] : []),
    ...(notices ? [{ name: 'notices/', step: CLUB, note: '최근 공지', cmds: ['tail notices', 'tail -n 2 notices', 'tail notices/', 'tail -n 2 notices/'], help: '최근 공지' }] : []),
    ...(sponsors ? [{ name: 'thanks', step: JOIN, note: '후원', cmds: ['cat thanks'], help: '도움 주신 곳' }] : []),
  ]
  const files = [...FILES, ...extraFiles].filter((f) => shown[f.step]).sort((a, b) => a.step - b.step)
  const openMap: Record<string, number> = { ...OPEN, ...Object.fromEntries(extraFiles.flatMap((f) => f.cmds.map((c) => [c, f.step]))) }
  const help: [string, string][] = [...HELP.slice(0, -1), ...extraFiles.map((f) => [f.cmds[0], f.help] as [string, string]), HELP[HELP.length - 1]].filter(([c]) => openMap[c] === undefined || shown[openMap[c]])
  const commands = help.map(([c]) => c)

  // --- the prompt ---
  const say = (cmd: string, body: ReactNode) => {
    setEntries((prev) => [...prev.slice(-2), { id: ++serial.current, cmd, body }])
    window.setTimeout(() => {
      shell.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
      if (shell.current) shell.current.scrollTop = shell.current.scrollHeight // the newest answer, not the oldest, is what stays in view
    }, 30)
  }
  const fileLinks = (
    <ul className="tm-sh__files">
      {files.map((f) => (
        <li key={f.name}>
          <a href={`#${STEPS[f.step].id}`} onClick={onNav(f.step)} data-x={'exec' in f ? '' : undefined}>{f.name}</a>
          <span>{f.note}</span>
        </li>
      ))}
    </ul>
  )
  const run = (raw: string) => {
    const line = raw.trim().replace(/\s+/g, ' ')
    if (!line) return
    history.current.push(line)
    cursor.current = history.current.length
    const key = line.replace(/ -[a-zA-Z]+\b/g, '')
    if (key === 'clear') { setEntries([]); setAnnounce('화면을 지웠습니다.'); return }
    if (Object.hasOwn(openMap, key) && !shown[openMap[key]]) { say(line, <p className="tm-sh__err">아직 올라온 항목이 없어요.</p>); return }
    if (Object.hasOwn(openMap, key)) {
      const to = openMap[key]
      setEntries([])
      setAnnounce(`${line}: ${STEPS[to].label} 화면으로 이동했습니다.`)
      jump(to)
      return
    }
    if (key === 'help' || key === '?') {
      say(line, (
        <>
          <dl className="tm-sh__help">
            {help.map(([c, d]) => <div key={c}><dt>{c}</dt><dd>{d}</dd></div>)}
          </dl>
          <p className="tm-sh__note">Tab 으로 완성하고 ↑ ↓ 로 지난 명령을 불러옵니다. 입력하지 않아도 스크롤과 왼쪽 목록으로 모두 볼 수 있습니다.</p>
        </>
      ))
      return
    }
    if (key === 'ls' || key === 'ls ~' || key === 'ls .') { say(line, fileLinks); return }
    const first = key.split(' ')[0]
    say(line, <p className="tm-sh__err">zsh: command not found: {first}<br />쓸 수 있는 명령은 <code>help</code> 로 볼 수 있습니다.</p>)
  }
  const onSubmit = (event: FormEvent) => { event.preventDefault(); run(value); setValue('') }
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (!history.current.length) return
      event.preventDefault()
      cursor.current = Math.min(history.current.length, Math.max(0, cursor.current + (event.key === 'ArrowUp' ? -1 : 1)))
      setValue(history.current[cursor.current] ?? '')
    } else if (event.key === 'Tab' && !event.shiftKey && value.trim()) {
      const typed = value.replace(/^\s+/, '')
      const hits = commands.filter((c) => c.startsWith(typed))
      if (!hits.length) return
      event.preventDefault()
      let common = hits[0]
      for (const h of hits) while (!h.startsWith(common)) common = common.slice(0, -1)
      if (common.length > typed.length) setValue(common)
      else if (hits.length > 1) say(typed, <ul className="tm-sh__files tm-sh__files--plain">{hits.map((h) => <li key={h}><code>{h}</code></li>)}</ul>)
    } else if (event.key === 'Escape') {
      setEntries([])
    }
  }

  const actRows = summary.rows.slice(0, phone ? 5 : 7)
  const hasApps = appRows.length > 0 || Boolean(featuredWork)
  const colAct = (
    <div className="tm-col">
      <p className="tm-total">activities/ — total {summary.total}{summary.term ? ` · ${summary.term}` : ''}</p>
      {summary.total > 0 ? (
        <ol className="tm-ls" aria-label="이번 학기 활동">
          {actRows.map((row, i) => (
            <li key={row.id} data-s={row.status} style={{ '--i': i } as CSSProperties}>
              <Link to="/activities">
                <span className="tm-st">{STATUS_LABEL[row.status]}</span>
                <span className="tm-kind">{row.kind}</span>
                <span className="tm-when">{row.when}</span>
                <strong>{row.title}/</strong>
              </Link>
            </li>
          ))}
        </ol>
      ) : <p className="tm-empty">이번 학기 공개 활동이 아직 없습니다.</p>}
      <p className="tm-more"><Link to="/activities">활동 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
      {albums && (
        <>
          <p className="tm-total">photos/ — total {albums.photoTotal}</p>
          <ul className="tm-photos" aria-label="활동 사진">
            {albums.photos.slice(0, 3).map((photo, i) => (
              <li key={photo.photoId} style={{ '--i': i } as CSSProperties}>
                <Link to={photo.to}>
                  <img src={photoUrl(photo.photoId, 'thumb')} alt="" loading="lazy" decoding="async" width={480} height={360} />
                  <span>{photo.title}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="tm-more"><Link to="/albums">사진 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
        </>
      )}
    </div>
  )
  const colApp = (
    <div className="tm-col">
      <p className="tm-total">apps/ — total {allProjects.length}{mix.length ? ` · ${mix.slice(0, 3).map((m) => `${m.name} ${m.count}`).join(' · ')}` : ''}</p>
      {hasApps ? (
        <>
          <ul className="tm-ls tm-ls--apps" aria-label="부원 앱">
            {appRows.map((row, i) => {
              const href = safeProjectLinkUrl(row.linkUrl)
              const image = projectImageHref(row.images?.[0]?.url)
              return (
                <li key={row.id} style={{ '--i': i } as CSSProperties}>
                  {image ? <img src={image} alt="" loading="lazy" decoding="async" width={160} height={100} /> : <span className="tm-kind">{row.eyebrow || row.categoryName || row.category || 'app'}</span>}
                  <div className="tm-app">
                    <Link className="tm-app__title" to={`/apps/${row.id}`}>{row.title}/</Link>
                    <span className="tm-by">{row.madeBy}</span>
                    {row.description && <small>{row.description}</small>}
                    {href && <a className="tm-app__url" href={href} target="_blank" rel="noreferrer noopener">{projectAddressLabel(row.linkUrl, row.displayUrl)}</a>}
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="tm-more"><Link to="/apps">{appMore > 0 ? `… ${appMore}개 더 보기` : '부원 앱 전체 보기'}<ArrowRight size={15} aria-hidden="true" /></Link></p>
        </>
      ) : <p className="tm-empty">부원 앱이 올라오면 이곳에 나타납니다.</p>}
      {notices && (
        <>
          <p className="tm-total">$ tail -n {notices.length} notices/</p>
          <ul className="tm-tail" aria-label="최근 공지">
            {notices.map((n) => <li key={n.id}><Link to={n.to}><span>{shortDate(n.date) || n.date}</span><strong>{n.title}</strong></Link></li>)}
          </ul>
        </>
      )}
    </div>
  )
  // On a phone only the columns that have something are panes of one shelf.
  const clubPanes = [
    ...(summary.total > 0 || albums ? [{ key: 'act', label: 'activities/', node: colAct }] : []),
    ...(hasApps || notices ? [{ key: 'app', label: 'apps/', node: colApp }] : []),
  ]
  const shelfHint = ({ index, count, labels, go }: { index: number; count: number; labels: string[]; go: (to: number) => void }) => (
    <div className="tm-hint">
      <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label="이전 칸">◂</button>
      <span aria-hidden="true">[{index + 1}/{count}] {labels[index]}</span>
      <button type="button" onClick={() => go(index + 1)} disabled={index === count - 1} aria-label="다음 칸">▸</button>
    </div>
  )

  const rel = (i: number) => (i < step ? 'past' : i === step ? 'now' : 'next')
  const stepProps = (i: number) => ({
    id: STEPS[i].id,
    'data-step': i,
    'data-rel': rel(i),
    className: `tm-step${i === step ? ' is-in' : ''}`,
  })
  const head = (i: number, title: string) => (
    <h2 id={`${STEPS[i].id}-h`} className="tm-h">
      <span className="tm-sr">{title}</span>
      <Prompt user={user} cmd={STEPS[i].cmd} />
    </h2>
  )
  const filesActive = (f: { step: number; name: string }) => f.step === step && (f.name !== 'apps/' || step === CLUB)

  return (
    <main className="tm-scroll theme-home" ref={root} data-motion={motion ? 'on' : undefined} data-pin={pinned ? '' : undefined} onPointerMove={onPointerMove} style={{ '--n': N } as CSSProperties}>
      <TerminalField calm={calm} />
      <div className="tm-track" ref={track}>
        <div className="tm-stage" ref={stage}>
          <div className="tm-win">
            <nav className="tm-tree" aria-label="파일 목록" data-open={treeOpen || undefined}>
              <button type="button" className="tm-tree__toggle" aria-expanded={treeOpen} aria-controls="tm-tree-list" onClick={() => setTreeOpen((open) => !open)}>
                <span aria-hidden="true">~/coms {treeOpen ? '▾' : '▸'}</span>
                <span className="tm-sr">파일 목록 {treeOpen ? '접기' : '펼치기'}</span>
                <small>{files.find((f) => f.step === step)?.name}</small>
              </button>
              <p className="tm-pane__title" aria-hidden="true">~/coms</p>
              <ul id="tm-tree-list">
                {files.map((f, i) => (
                  <li key={f.name}>
                    <a href={`#${STEPS[f.step].id}`} onClick={onNav(f.step)} aria-current={filesActive(f) ? 'location' : undefined}>
                      <span className="tm-br" aria-hidden="true">{i === files.length - 1 ? '└─' : '├─'}</span>
                      <span className="tm-fn" data-x={'exec' in f ? '' : undefined}>{f.name}</span>
                    </a>
                  </li>
                ))}
              </ul>
              <p className="tm-tree__hint" aria-hidden="true">아래 프롬프트에<br /><code>help</code> 를 입력해 보세요</p>
            </nav>

            <div className="tm-main">
              <p className="tm-pane__title" aria-hidden="true"><span>zsh</span> — {user}@coms: ~</p>
              <div className="tm-view">
                <div className="tm-log" style={{ '--idx': step } as CSSProperties} onFocusCapture={onFocusLog}>
                  <section {...stepProps(INTRO)} aria-labelledby="tm-intro-h">
                    <p className="tm-label">{settings.homeHeroTitle} / {settings.semesterLabel}</p>
                    <dl className="tm-boot" aria-label="동아리 현재 상태">
                      {boot.map(([term, val], i) => <div key={term} style={{ '--i': i } as CSSProperties}><dt>{term}</dt><dd>{val}</dd></div>)}
                    </dl>
                    <Wordmark />
                    <h1 id="tm-intro-h">{String(settings.homeHeroCopy ?? '').split('\n').map((line, i, all) => <span key={i} className="tm-hline">{line}{i < all.length - 1 ? '\n' : ''}</span>)}</h1>
                    <div className="tm-actions">
                      <Link className="tm-cta tm-cta--go" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
                      <Link className="tm-cta" to="/activities">활동 둘러보기</Link>
                    </div>
                    {member && <RoomNowCard />}
                  </section>

                  <section {...stepProps(NOW)} aria-labelledby="tm-now-h">
                    {head(NOW, '지금')}
                    <div className="tm-now">
                      {nowItem ? (
                        <Link className="tm-card tm-card--lead" to={nowItem.to} style={{ '--i': 0 } as CSSProperties}>
                          <span className="tm-key">지금 하는 일</span>
                          <b className="tm-tag">{nowItem.tag}</b>
                          <strong className="tm-big">{nowItem.title}</strong>
                          {nowItem.meta && <small>{nowItem.meta}</small>}
                          {leadFacts}
                        </Link>
                      ) : (
                        <Link className="tm-card tm-card--lead" to="/activities" style={{ '--i': 0 } as CSSProperties}>
                          <span className="tm-key">지금 하는 일</span>
                          <strong className="tm-big">공개된 진행 중 활동이 아직 없습니다</strong>
                          <small>활동 기록 보기</small>
                          {leadFacts}
                        </Link>
                      )}
                      {featuredWork ? (
                        <Link className="tm-card tm-card--work" to={`/apps/${featuredWork.id}`} style={{ '--i': 1 } as CSSProperties}>
                          {featuredImage && <img src={featuredImage} alt="" loading="lazy" decoding="async" width={480} height={300} />}
                          <span className="tm-key">부원 작품{featuredWork.madeBy ? ` · ${featuredWork.madeBy}` : ''}</span>
                          <strong className="tm-big tm-big--s">{featuredWork.title}</strong>
                          {featuredWork.description && <small>{featuredWork.description}</small>}
                        </Link>
                      ) : null}
                      <Link className="tm-card tm-card--recruit" to="/recruit" style={{ '--i': 2 } as CSSProperties}>
                        <span className="tm-key">모집</span>
                        <strong className="tm-mid">{recruit.label}</strong>
                        {recruitMeta && <small>{recruitMeta}</small>}
                        {latestNotice && <small>최근 공지 · {shortDate(latestNotice.createdAt)} {latestNotice.title}</small>}
                      </Link>
                    </div>
                    <div className="tm-wc">
                      <p className="tm-cmd2" aria-hidden="true">{user}@coms:~$ wc -l problems ctf study apps</p>
                      {figureList('log')}
                    </div>
                  </section>

                  {!hideClub && (
                  <section {...stepProps(CLUB)} aria-labelledby="tm-club-h">
                    {head(CLUB, '활동과 작품')}
                    {holdClub ? <div className="tm-hold" aria-hidden="true" /> : clubEmpty ? (
                      <p className="tm-empty">공개된 활동 기록과 프로젝트가 올라오면 이곳에 나타납니다.</p>
                    ) : phone ? (
                      clubPanes.length > 1 ? (
                        <Shelf className="tm-shelf" label="활동과 작품" calm={calm} panes={clubPanes} hint={(h) => shelfHint(h)} />
                      ) : clubPanes[0]?.node
                    ) : (
                      <div className="tm-club">
                        {colAct}
                        {colApp}
                      </div>
                    )}
                  </section>
                  )}

                  <section {...stepProps(TRY)} aria-labelledby="tm-try-h">
                    {head(TRY, '직접 풀어 보기')}
                    <p className="tm-lede"># 코드를 고치고 제출하면 {CASE_SIZES.length}개 테스트 케이스(최대 N={Math.max(...CASE_SIZES).toLocaleString('ko-KR')}, 케이스당 1,000 ms)가 이 브라우저 안에서 채점됩니다. 서버를 거치지 않습니다. <Link className="tm-link" to="/study/algorithms">알고리즘 문제 전체 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
                    <div className="tm-try__panel">
                      {wide ? (
                        <Suspense fallback={<JudgeStill compact={false} prefix="tm" />}><Judge auto={motion} prefix="tm" /></Suspense>
                      ) : (
                        <JudgeStill compact prefix="tm" />
                      )}
                    </div>
                  </section>

                  <section {...stepProps(LEARN)} aria-labelledby="tm-learn-h">
                    {head(LEARN, '배울 것')}
                    {phone ? (
                      <Shelf className="tm-shelf" label="분야별 스터디 트랙" calm={calm} hint={(h) => shelfHint(h)} panes={panes.map((p) => ({
                        key: p.id,
                        label: `${p.title}/`,
                        node: (
                          <div className="tm-grp">
                            <p className="tm-grp__name">{p.title}/</p>
                            <ul aria-label={`${p.title} 트랙`}>
                              {p.shown.map((t, k) => (
                                <li key={t.id}>
                                  <span className="tm-br" aria-hidden="true">{k === p.shown.length - 1 ? '└──' : '├──'}</span>
                                  <Link to={`/study/${t.id}`}>
                                    <strong>{t.title}</strong>
                                    <span className="tm-n">{t.chapters}단원</span>
                                    {t.after.length > 0 && <small>← 먼저 {t.after.join(', ')}</small>}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                            <p className="tm-more"><Link to="/study">{p.title} {p.total}개 모두 보기<ArrowRight size={15} aria-hidden="true" /></Link></p>
                          </div>
                        ),
                      }))} />
                    ) : (
                    <div className="tm-tree3">
                      {smap.groups.map((g) => (
                        <div className="tm-grp" key={g.id}>
                          <p className="tm-grp__name">{g.title}/</p>
                          <ul aria-label={`${g.title} 트랙`}>
                            {g.courses.map((id, k) => {
                              const t = trackById.get(id)
                              if (!t) return null
                              // The line above already says "take this first" for the course listed right before: name only the others.
                              const after = smap.edges.filter((e) => e.to === id && e.from !== g.courses[k - 1]).map((e) => trackById.get(e.from)?.title).filter(Boolean)
                              return (
                                <li key={id} style={{ '--i': k } as CSSProperties}>
                                  <span className="tm-br" aria-hidden="true">{k === g.courses.length - 1 ? '└──' : '├──'}</span>
                                  <Link to={`/study/${t.id}`}>
                                    <strong>{t.title}</strong>
                                    <span className="tm-n">{t.chapters}단원</span>
                                    {after.length > 0 && <small>← 먼저 {after.join(', ')}</small>}
                                  </Link>
                                </li>
                              )
                            })}
                          </ul>
                        </div>
                      ))}
                    
                    </div>
                    )}
                  </section>

                  <section {...stepProps(JOIN)} aria-labelledby="tm-join-h">
                    {head(JOIN, '함께하려면')}
                    <div className="tm-join">
                      <div className="tm-join__main">
                        <p className="tm-join__state">{cohortState}</p>
                        {facts.length > 0 && (
                          <dl className="tm-facts">
                            {facts.map(([term, val]) => <div key={term}><dt>{term}</dt><dd>{val}</dd></div>)}
                          </dl>
                        )}
                        <div className="tm-actions">
                          <Link className="tm-cta tm-cta--go" to="/recruit">{recruit.canApply ? '지원하기' : '모집 알림 받기'}<ArrowRight size={16} aria-hidden="true" /></Link>
                          <Link className="tm-cta" to="/recruit-notice">모집 공지 보기</Link>
                        </div>
                        {periodIsDefault && settings.recruitmentPeriod && <p className="tm-join__note"># {settings.recruitmentPeriod}</p>}
                      </div>
                      <div className="tm-join__side">
                        <Wordmark outline />
                        {sponsors && (
                          <>
                            <p className="tm-cmd2" aria-hidden="true">{user}@coms:~$ cat thanks</p>
                            <ul className="tm-thanks" aria-label="후원">
                              {sponsors.sponsors.slice(0, 8).map((sp) => {
                                const body = sp.logoUrl ? <img src={sponsorImageSrc(sp.logoUrl)} alt={sp.name} loading="lazy" decoding="async" height={24} /> : sp.name
                                return <li key={sp.name}>{sp.href ? <a href={sp.href} target="_blank" rel="noreferrer noopener">{body}</a> : <Link to={sponsors.to}>{body}</Link>}</li>
                              })}
                            </ul>
                          </>
                        )}
                        {contacts.length > 0 && (
                          <>
                            <p className="tm-cmd2" aria-hidden="true">{user}@coms:~$ ./join --contact</p>
                            <ul className="tm-contacts" aria-label="문의">
                              {contacts.map((link) => <li key={link.href}><a href={link.href}>{link.label}</a></li>)}
                            </ul>
                          </>
                        )}
                      </div>
                    </div>
                  </section>
                </div>
              </div>

              <div className="tm-sh" ref={shell} role="log" aria-label="명령 결과" data-open={entries.length ? '' : undefined}>
                {entries.length > 0 && <button type="button" className="tm-sh__close" onClick={() => { setEntries([]); input.current?.focus() }}>닫기 <kbd>Esc</kbd></button>}
                {entries.map((e) => (
                  <div className="tm-sh__entry" key={e.id}>
                    <p className="tm-sh__cmd"><span className="tm-ps">{user}@coms:~$</span> {e.cmd}</p>
                    {e.body}
                  </div>
                ))}
              </div>
              <form className="tm-prompt" onSubmit={onSubmit}>
                <label htmlFor="tm-cmd" className="tm-ps">{user}@coms:~$</label>
                <input
                  id="tm-cmd"
                  ref={input}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  onKeyDown={onKey}
                  placeholder="help"
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  aria-describedby="tm-cmd-hint"
                />
                <span id="tm-cmd-hint" className="tm-prompt__hint">명령을 입력하세요. help 로 목록을 봅니다. <kbd>Tab</kbd> 완성 <kbd>↑</kbd> 기록</span>
              </form>
            </div>

            <aside className="tm-mon" aria-label="상태">
              <p className="tm-pane__title" aria-hidden="true">monitor</p>
              <p className="tm-mon__cmd" aria-hidden="true">$ wc -l problems ctf study apps</p>
              {figureList('mon')}
              <dl className="tm-mon__facts">
                <div><dt>파일</dt><dd><code>{MON_FILE[step]}</code></dd></div>
                {[INTRO, NOW, CLUB, LEARN, JOIN].includes(step) && <div><dt>모집</dt><dd>{cohortState}</dd></div>}
                {(step === NOW || step === JOIN) && nextText && <div><dt>다음</dt><dd>{nextText}</dd></div>}
                {(step === NOW || step === CLUB) && latestNotice && <div><dt>최근 공지</dt><dd>{shortDate(latestNotice.createdAt)} {latestNotice.title}</dd></div>}
                {(step === NOW || step === TRY || judge !== 'idle') && <div><dt>채점기</dt><dd className="tm-mon__judge" data-j={judge}>{judge === 'idle' ? '대기' : judge === 'run' ? '채점 중' : judge === 'ok' ? 'AC' : 'FAIL'}</dd></div>}
                <div><dt>다음 명령</dt><dd><code>{MON_NEXT[step]}</code></dd></div>
              </dl>
              <ol className="tm-mon__steps" aria-hidden="true">
                {STEPS.map((s, i) => <li key={s.id} data-on={i === step ? '' : undefined} data-done={i < step ? '' : undefined}><span>{i}</span>{s.label}</li>)}
              </ol>
            </aside>

            <nav className="tm-status" aria-label="이 페이지의 구성">
              <span className="tm-status__host" aria-hidden="true">[coms]</span>
              <ol>
                {STEPS.flatMap((s, i) => (shown[i] ? [[s, i] as const] : [])).map(([s, i], n) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`} onClick={onNav(i)} aria-current={step === i ? 'location' : undefined}>
                      <span aria-hidden="true">{n}:</span>{s.label}
                    </a>
                  </li>
                ))}
              </ol>
              <span className="tm-status__pos" aria-hidden="true"><i /></span>
            </nav>
          </div>
        </div>
      </div>
      <p className="tm-sr" role="status" aria-live="polite">{announce}</p>
    </main>
  )
}
