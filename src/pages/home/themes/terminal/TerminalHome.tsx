import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAskObstacle } from '../../../../components/ask/askObstacles'
import { useCalm } from '../../../../hooks/useCalm'
import { isFullPageLink } from '../../../../utils/fullPageLink'
import RoomNowCard from '../../RoomNowCard'
import { useOneScreen, type HomeEntry, type OneScreenProps } from '../oneScreen'
import { Wordmark } from './Wordmark'

// The one-screen home of the terminal theme: the whole screen is one terminal, split in two like tmux. The left pane is a shell
// session (commands and what they printed, then a prompt that works), the right pane is `tree`: every page as a plain link.
// Nobody has to type; the prompt opens the same pages by name.

type Folder = { id: string; title: string; entries: HomeEntry[] }

const HELP: [string, string][] = [
  ['open 회로 Lab', '페이지 열기 (이름만 써도 됩니다)'],
  ['ls', '폴더 안 보기'],
  ['cd 배움', '폴더로 이동'],
  ['cat 모집', '모집 안내'],
  ['clear', '화면 지우기'],
]
const COMMANDS = ['help', 'ls', 'tree', 'cd', 'open', 'cat', 'clear']

const plain = (text: string) => text.replace(/[\s/]+/g, '').toLowerCase()
function match<T>(items: T[], names: (item: T) => string[], typed: string) {
  const key = plain(typed)
  if (!key) return undefined
  const by = (test: (name: string) => boolean) => items.find((item) => names(item).some((name) => test(plain(name))))
  return by((name) => name === key) ?? by((name) => name.startsWith(key)) ?? (key.length > 1 ? by((name) => name.includes(key)) : undefined)
}
const findEntry = (entries: HomeEntry[], typed: string) => match(entries, (entry) => [entry.label, entry.id], typed)
const findFolder = (folders: Folder[], typed: string) => match(folders, (folder) => [folder.title], typed)

const clock = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
function Clock() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  return <span>{clock.format(now)}</span>
}

const Ps = ({ user, path = '' }: { user: string; path?: string }) => <><span className="tm-ps">{user}@coms</span>:<b className="tmh-dir">~{path && `/${path}`}</b>$</>

function EntryLink({ entry, hit }: { entry: HomeEntry; hit?: boolean }) {
  return (
    <Link to={entry.to} reloadDocument={isFullPageLink(entry.to)} data-hit={hit || undefined}>
      <strong>{entry.label}</strong>
      {entry.note && <small>{entry.note}</small>}
    </Link>
  )
}

export default function TerminalHome(props: OneScreenProps) {
  const { member, settings } = props
  const calm = useCalm()
  const navigate = useNavigate()
  useAskObstacle() // the status line is a bar at the bottom of the screen
  const { lead, recruit, groups, today, tools } = useOneScreen(props)
  const [value, setValue] = useState('')
  const [path, setPath] = useState('')
  const [log, setLog] = useState<{ id: number; path: string; cmd: string; body: ReactNode }[]>([])
  const history = useRef<string[]>([])
  const at = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const user = member ? 'member' : 'guest'
  const title = settings.homeHeroTitle

  // The next or latest activity is news: the session prints it, the tree lists the pages.
  const event = groups.flatMap((group) => group.entries).filter((entry) => entry.id === 'event')
  const news = [...(member ? today : []), ...event]
  const folders: Folder[] = [
    ...groups.map((group) => ({ ...group, entries: group.entries.filter((entry) => entry.id !== 'event') })),
    ...(member ? [{ id: 'members', title: '부원', entries: tools }] : []),
  ]
  const pages = folders.flatMap((folder) => folder.entries)
  const apply: HomeEntry = { id: 'apply', label: recruit.canApply ? '지원하기' : '모집 알림 받기', to: '/recruit' }
  const recruitNotice: HomeEntry = { id: 'recruit-notice', label: '모집 공지', to: '/recruit-notice' }
  const openable = [...pages, apply, recruitNotice, ...news]
  const cohort = `${settings.recruitCohort} ${recruit.label}`.trim()

  // What Enter would open, shown in the tree while typing. A command word on its own opens nothing.
  const wanted = value.replace(/^\s*open\s+/, '')
  const hit = COMMANDS.includes(value.trim().split(/\s+/)[0]) && wanted === value ? undefined : findEntry(openable, wanted)

  // Printing pushes the prompt down: keep it in sight, as a terminal does.
  useEffect(() => { if (log.length) input.current?.scrollIntoView({ block: 'nearest' }) }, [log])

  const list = (folder: Folder) => <ul className="tmh-ls">{folder.entries.map((entry) => <li key={entry.id}><EntryLink entry={{ ...entry, note: undefined }} /></li>)}</ul>
  const recruitText = <><p>{cohort}. {settings.recruitmentPeriod}</p><ul className="tmh-ls">{[apply, recruitNotice].map((entry) => <li key={entry.id}><EntryLink entry={entry} /></li>)}</ul></>

  const run = (text: string): ReactNode => {
    const [name, ...rest] = text.split(/\s+/)
    const arg = rest.filter((word) => !word.startsWith('-')).join(' ')
    const missing = <p>{name}: no such file or directory: {arg}<br />그런 이름이 없습니다. ls 를 입력하면 이름을 볼 수 있습니다.</p>
    if (name === 'help') return <dl className="tmh-help">{HELP.map(([cmd, note]) => <div key={cmd}><dt>{cmd}</dt><dd>{note}</dd></div>)}</dl>
    if (name === 'cat') {
      if (arg === 'motd') return <p>{settings.homeHeroCopy}</p>
      if (arg === '모집') return recruitText
      if (arg === '소식') return news.length === 0 ? <p>새 소식이 없습니다.</p> : <ul className="tmh-news">{news.map((entry) => <li key={entry.id}><EntryLink entry={entry} /></li>)}</ul>
      return missing
    }
    if (name === 'cd' && ['', '~', '/', '..'].includes(arg)) { setPath(''); return null }
    if (name === 'ls' || name === 'tree' || name === 'cd') {
      const folder = findFolder(folders, arg || path)
      if (name === 'cd' && folder) { setPath(folder.title); return list(folder) }
      if (folder) return list(folder)
      return arg ? missing : folders.map((item) => <div key={item.id}><p className="tmh-dir">{item.title}/</p>{list(item)}</div>)
    }
    const entry = findEntry(openable, name === 'open' ? arg : text)
    if (!entry) return name === 'open' ? missing : <p>zsh: command not found: {text}<br />help 를 입력하면 쓸 수 있는 명령이 나옵니다.</p>
    if (isFullPageLink(entry.to)) window.location.assign(entry.to)
    else navigate(entry.to)
    return <p>{entry.label} 여는 중</p>
  }

  const onSubmit = (submit: FormEvent) => {
    submit.preventDefault()
    const cmd = value.trim()
    setValue('')
    if (!cmd) return
    history.current.push(cmd)
    at.current = history.current.length
    if (cmd === 'clear') { setLog([]); return }
    const body = run(cmd)
    setLog((prev) => [...prev, { id: (prev.at(-1)?.id ?? 0) + 1, path, cmd, body }])
  }

  const onKey = (key: KeyboardEvent<HTMLInputElement>) => {
    if (key.nativeEvent.isComposing) return
    if (key.key === 'ArrowUp' || key.key === 'ArrowDown') {
      key.preventDefault()
      at.current = Math.min(history.current.length, Math.max(0, at.current + (key.key === 'ArrowUp' ? -1 : 1)))
      setValue(history.current[at.current] ?? '')
    } else if (key.key === 'Tab' && !key.shiftKey && value.trim()) {
      // Tab completes; with nothing left to complete it moves on to the next control as everywhere else.
      const [, head = '', tail] = /^(\s*(?:open|cd|ls|tree|cat)\s+)?(.*)$/.exec(value) ?? []
      const names = !head ? [...COMMANDS, ...openable.map((entry) => entry.label)]
        : head.trim() === 'open' ? openable.map((entry) => entry.label)
          : head.trim() === 'cat' ? ['motd', '모집', '소식'] : folders.map((folder) => folder.title)
      const full = match(names, (name) => [name], tail)
      if (full && full !== tail) { key.preventDefault(); setValue(head + full) }
    }
  }

  // A click on the empty part of a terminal goes to its prompt. Not on touch: that would open the keyboard.
  const onScreen = (click: MouseEvent) => {
    if ((click.nativeEvent as PointerEvent).pointerType !== 'mouse' || (click.target as Element).closest('a, button, input') || window.getSelection()?.toString()) return
    input.current?.focus({ preventScroll: true })
  }

  return (
    <main className="tm-scroll tm-home theme-home" data-lead={lead} data-member={member || undefined} data-motion={calm ? undefined : 'on'}>
      <div className="tmh-panes" onClick={onScreen}>
        <div className="tmh-session">
          <section id="opening">
            <p className="tmh-cmd" aria-hidden="true"><Ps user={user} /> cat motd</p>
            <h1>{/^COM['’]s$/i.test(title.trim()) ? <><Wordmark /><span className="tm-sr">{title}</span></> : title}</h1>
            <p className="tmh-copy">{settings.homeHeroCopy}</p>
          </section>
          {!member && (
            <section id="recruit" aria-labelledby="tmh-recruit">
              <p className="tmh-cmd" aria-hidden="true"><Ps user={user} /> cat 모집</p>
              <h2 id="tmh-recruit">{cohort}</h2>
              <p>{settings.recruitmentPeriod}</p>
              <p className="tmh-actions">
                <Link className="tm-cta tm-cta--go" to={apply.to}>{apply.label}</Link>
                <Link className="tm-cta" to={recruitNotice.to}>{recruitNotice.label}</Link>
              </p>
            </section>
          )}
          {news.length > 0 && (
            <section aria-label="소식">
              <p className="tmh-cmd" aria-hidden="true"><Ps user={user} /> cat 소식</p>
              <ul className="tmh-news">{news.map((entry) => <li key={entry.id} data-id={entry.id}><EntryLink entry={entry} hit={entry === hit} /></li>)}</ul>
              {member && <RoomNowCard />}
            </section>
          )}
          <div className="tmh-shell">
            <div className="tmh-log" role="log" aria-label="명령 결과">
              {log.map((entry) => <div key={entry.id}><p className="tmh-cmd"><Ps user={user} path={entry.path} /> {entry.cmd}</p>{entry.body}</div>)}
            </div>
            <form className="tmh-prompt" onSubmit={onSubmit}>
              <label htmlFor="tmh-input"><Ps user={user} path={path} /></label>
              <input
                id="tmh-input"
                ref={input}
                value={value}
                onChange={(change) => setValue(change.target.value)}
                onKeyDown={onKey}
                placeholder="help"
                aria-label="명령 입력"
                aria-describedby="tmh-hint"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
              />
            </form>
          </div>
        </div>

        <nav className="tmh-tree" aria-label="전체 페이지">
          <p className="tmh-cmd" aria-hidden="true"><Ps user={user} /> tree</p>
          {folders.map((folder) => (
            <section key={folder.id} id={folder.id} aria-labelledby={`${folder.id}-h`}>
              <h2 id={`${folder.id}-h`} className="tmh-dir">{folder.title}<span aria-hidden="true">/</span></h2>
              <ul>{folder.entries.map((entry) => <li key={entry.id} data-id={entry.id}><EntryLink entry={entry} hit={entry.id === hit?.id} /></li>)}</ul>
            </section>
          ))}
        </nav>
      </div>

      <div className="tm-status tmh-status">
        <span className="tm-status__host" aria-hidden="true">[coms]</span>
        <span aria-hidden="true">0:zsh*</span>
        <span id="tmh-hint">페이지 이름을 치고 Enter, Tab 완성, ↑ 이전 명령</span>
        <Clock />
      </div>
    </main>
  )
}
