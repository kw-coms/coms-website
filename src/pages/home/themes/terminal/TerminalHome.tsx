import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useCalm } from '../../../../hooks/useCalm'
import { isFullPageLink } from '../../../../utils/fullPageLink'
import RoomNowCard from '../../RoomNowCard'
import { useOneScreen, type HomeEntry, type OneScreenProps } from '../oneScreen'
import { FOUNDED_YEAR } from '../../kit/summaries'
import { FACE } from '../logoCube'
import LogoCube from './LogoCube'
import { Wordmark } from './Wordmark'

// The one-screen home of the terminal theme: the terminal of the scroll home (same window, colours and paper) with one short session.
// `neofetch` shows a machine's logo with its facts beside it; here it is the club's logo, a cube of characters that turns. `ls` lists every
// page as a plain link, and the prompt works. Nobody has to type; the prompt opens the same pages by name. Pointing at a folder turns its
// face of the cube to the front.

type Folder = { id: string; title: string; entries: HomeEntry[] }

const HELP: [string, string][] = [
  ['open 회로 Lab', '페이지 열기 (이름만 써도 됩니다)'],
  ['ls', '폴더 안 보기'],
  ['neofetch', '동아리 정보'],
  ['cd 배움', '폴더로 이동'],
  ['cat 모집', '모집 안내'],
  ['clear', '화면 지우기'],
]
const COMMANDS = ['help', 'ls', 'tree', 'cd', 'open', 'cat', 'neofetch', 'clear']

// The shown name comes first; only that one is searched in the middle, so that `ps` does not open /apps.
const plain = (text: string) => text.replace(/[\s/]+/g, '').toLowerCase()
function match<T>(items: T[], names: (item: T) => string[], typed: string) {
  const key = plain(typed)
  if (!key) return undefined
  const by = (test: (name: string) => boolean) => items.find((item) => names(item).some((name) => test(plain(name))))
  return by((name) => name === key) ?? by((name) => name.startsWith(key)) ?? (key.length > 1 ? items.find((item) => plain(names(item)[0]).includes(key)) : undefined)
}
const findEntry = (entries: HomeEntry[], typed: string) => match(entries, (entry) => [entry.label, entry.id], typed)
const findFolder = (folders: Folder[], typed: string) => match(folders, (folder) => [folder.title], typed)

const Ps = ({ user, path = '' }: { user: string; path?: string }) => <span className="tm-ps">{user}@coms:~{path && `/${path}`}$</span>

function EntryLink({ entry, hit, onPeek }: { entry: HomeEntry; hit?: boolean; onPeek?: (entry: HomeEntry | null) => void }) {
  return (
    <Link to={entry.to} reloadDocument={isFullPageLink(entry.to)} data-hit={hit || undefined} onPointerEnter={() => onPeek?.(entry)} onPointerLeave={() => onPeek?.(null)} onFocus={() => onPeek?.(entry)} onBlur={() => onPeek?.(null)}>
      <strong>{entry.label}</strong>
      {entry.note && <small>{entry.note}</small>}
    </Link>
  )
}

export default function TerminalHome(props: OneScreenProps) {
  const { member, settings } = props
  const calm = useCalm()
  const navigate = useNavigate()
  const { lead, recruit, groups, today, tools } = useOneScreen(props)
  const [value, setValue] = useState('')
  const [path, setPath] = useState('')
  const [peek, setPeek] = useState<HomeEntry | null>(null)
  const [log, setLog] = useState<{ id: number; path: string; cmd: string; body: ReactNode }[]>([])
  const history = useRef<string[]>([])
  const at = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const user = member ? 'member' : 'guest'
  const title = settings.homeHeroTitle

  const folders: Folder[] = [...groups, ...(member ? [{ id: 'members', title: '부원', entries: tools }] : [])]
  const pages = folders.flatMap((folder) => folder.entries)
  const apply: HomeEntry = { id: 'apply', label: recruit.canApply ? '지원하기' : '모집 알림 받기', to: '/recruit' }
  const recruitNotice: HomeEntry = { id: 'recruit-notice', label: '모집 공지', to: '/recruit-notice' }
  const openable = [...pages, apply, recruitNotice, ...(member ? today : [])]
  const facts: [string, string][] = [
    ['창립', `${FOUNDED_YEAR}년, ${new Date().getFullYear() - FOUNDED_YEAR}주년`],
    ...(settings.recruitRoom ? [['동아리방', settings.recruitRoom] as [string, string]] : []),
  ]
  const cohort = `${settings.recruitCohort} ${recruit.label}`.trim()

  // What Enter would open, shown in the tree while typing. A command word on its own opens nothing.
  const wanted = value.replace(/^\s*open\s+/, '')
  const hit = COMMANDS.includes(value.trim().split(/\s+/)[0]) && wanted === value ? undefined : findEntry(openable, wanted)

  const pointed = peek ?? hit
  const face = FACE[folders.find((folder) => folder.entries.some((entry) => entry.id === pointed?.id))?.id ?? ''] ?? null

  // Printing pushes the prompt down: keep it in sight, as a terminal does.
  useEffect(() => { if (log.length) input.current?.scrollIntoView({ block: 'nearest' }) }, [log])

  const list = (folder: Folder) => <ul className="tmh-ls">{folder.entries.map((entry) => <li key={entry.id}><EntryLink entry={{ ...entry, note: undefined }} /></li>)}</ul>
  const recruitText = <><p>{cohort}. {settings.recruitmentPeriod}</p><ul className="tmh-ls">{[apply, recruitNotice].map((entry) => <li key={entry.id}><EntryLink entry={entry} /></li>)}</ul></>

  const run = (text: string): ReactNode => {
    const [name, ...rest] = text.split(/\s+/)
    const arg = rest.filter((word) => !word.startsWith('-')).join(' ')
    const missing = <p>{name}: no such file or directory: {arg}<br />그런 이름이 없습니다. ls 를 입력하면 이름을 볼 수 있습니다.</p>
    if (name === 'help') return <dl className="tmh-help">{HELP.map(([cmd, note]) => <div key={cmd}><dt>{cmd}</dt><dd>{note}</dd></div>)}</dl>
    if (name === 'neofetch') return <dl className="tmh-facts">{[...facts, ['모집', cohort]].map(([key, text]) => <div key={key}><dt>{key}</dt><dd>{text}</dd></div>)}</dl>
    if (name === 'cat') {
      if (arg === 'motd') return <p>{settings.homeHeroCopy}</p>
      if (arg === '모집') return recruitText
      return missing
    }
    if (name === 'ls' || name === 'tree' || name === 'cd') {
      const top = ['~', '/', '..'].includes(arg)
      if (name === 'cd' && (top || !arg)) { setPath(''); return null }
      const folder = top ? undefined : findFolder(folders, arg || path)
      if (name === 'cd' && folder) { setPath(folder.title); return list(folder) }
      if (folder) return list(folder)
      return arg && !top ? missing : folders.map((item) => <div key={item.id}><p>{item.title}/</p>{list(item)}</div>)
    }
    if (name === 'open' && !arg) return <p>open 뒤에 페이지 이름을 써 주세요. ls 를 입력하면 이름을 볼 수 있습니다.</p>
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
    const printed = run(cmd)
    setLog((prev) => [...prev, { id: (prev.at(-1)?.id ?? 0) + 1, path, cmd, body: printed }])
  }

  const onKey = (key: KeyboardEvent<HTMLInputElement>) => {
    const composing = key.nativeEvent.isComposing
    if (composing && key.key !== 'Tab') return
    if (key.key === 'ArrowUp' || key.key === 'ArrowDown') {
      key.preventDefault()
      if (!history.current.length) return
      at.current = Math.min(history.current.length, Math.max(0, at.current + (key.key === 'ArrowUp' ? -1 : 1)))
      setValue(history.current[at.current] ?? '')
    } else if (key.key === 'Tab' && !key.shiftKey && value.trim()) {
      // Tab completes; with nothing left to complete it moves on to the next control as everywhere else.
      const [, head = '', tail] = /^(\s*(?:open|cd|ls|tree|cat)\s+)?(.*)$/.exec(value) ?? []
      const names = !head ? [...COMMANDS, ...openable.map((entry) => entry.label)]
        : head.trim() === 'open' ? openable.map((entry) => entry.label)
          : head.trim() === 'cat' ? ['motd', '모집'] : folders.map((folder) => folder.title)
      const full = match(names, (name) => [name], tail)
      if (full && full !== tail) {
        key.preventDefault()
        // The last Hangul syllable is still being composed when Tab comes: leaving the field and returning settles it first.
        if (composing) { key.currentTarget.blur(); key.currentTarget.focus({ preventScroll: true }) }
        setValue(head + full)
      }
    }
  }

  // A click on the empty part of a terminal goes to its prompt. Not on touch: that would open the keyboard.
  const onScreen = (click: MouseEvent) => {
    if ((click.nativeEvent as PointerEvent).pointerType !== 'mouse' || (click.target as Element).closest('a, button, input') || window.getSelection()?.toString()) return
    input.current?.focus({ preventScroll: true })
  }

  return (
    <main className="tm-scroll tm-home theme-home" data-lead={lead} data-member={member || undefined} data-motion={calm ? undefined : 'on'}>
      <div className="tm-main tmh-win" onClick={onScreen}>
        <p className="tm-pane__title" aria-hidden="true"><span>zsh</span> — {user}@coms: ~</p>
        <div className="tmh-body">
          <p aria-hidden="true"><Ps user={user} /> neofetch</p>
          <div className="tmh-hero">
            <LogoCube calm={calm} face={face} />
            <div className="tmh-lead">
              <header id="opening">
                <h1>{/^COM['’]s$/i.test(title.trim()) ? <><Wordmark /><span className="tm-sr">{title}</span></> : title}</h1>
                <p className="tmh-copy">{settings.homeHeroCopy}</p>
              </header>
              {member ? (
                <section className="tmh-news" aria-label="오늘">
                  <ul>{today.map((entry) => <li key={entry.id}><EntryLink entry={entry} hit={entry.id === hit?.id} /></li>)}</ul>
                  <RoomNowCard />
                </section>
              ) : (
                <section id="recruit" className="tmh-recruit" aria-labelledby="tmh-recruit">
                  <dl className="tmh-facts">{facts.map(([key, text]) => <div key={key}><dt>{key}</dt><dd>{text}</dd></div>)}</dl>
                  <h2 id="tmh-recruit"><span>모집</span> {cohort}</h2>
                  <p>{settings.recruitmentPeriod}</p>
                  <div className="tmh-actions">
                    <Link className="tm-cta tm-cta--go" to={apply.to}>{apply.label}<ArrowRight size={16} aria-hidden="true" /></Link>
                    <Link className="tm-cta" to={recruitNotice.to}>{recruitNotice.label}</Link>
                  </div>
                </section>
              )}
            </div>
            {lead === 'works' && <figure className="tmh-photo"><img src="/site-layout-lab.jpg" width="1152" height="591" decoding="async" alt="COM’s 회로 Lab에서 아두이노와 LED 회로를 연결한 화면" /><figcaption>회로 Lab에서 만든 회로</figcaption></figure>}
          </div>

          <p aria-hidden="true"><Ps user={user} /> ls</p>
          <nav className="tmh-dirs" aria-label="전체 페이지">
            {folders.map((folder) => (
              <section key={folder.id} id={folder.id} aria-labelledby={`${folder.id}-h`}>
                <h2 id={`${folder.id}-h`}>{folder.title}<span aria-hidden="true">/</span></h2>
                <ul>{folder.entries.map((entry) => <li key={entry.id} data-id={entry.id}><EntryLink entry={entry} hit={entry.id === hit?.id} onPeek={setPeek} /></li>)}</ul>
              </section>
            ))}
          </nav>

          <div className="tmh-log" role="log" aria-label="명령 결과">
            {log.map((entry) => <div key={entry.id}><p><Ps user={user} path={entry.path} /> {entry.cmd}</p>{entry.body}</div>)}
          </div>
        </div>
        <form className="tmh-prompt" onSubmit={onSubmit}>
          <label htmlFor="tmh-input"><Ps user={user} path={path} /></label>
          <input
            id="tmh-input"
            ref={input}
            value={value}
            onChange={(change) => setValue(change.target.value)}
            onKeyDown={onKey}
            placeholder={peek ? `open ${peek.label}${peek.note ? `  # ${peek.note}` : ''}` : 'help'}
            aria-label="명령 입력"
            aria-describedby="tmh-hint"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
          />
          <span id="tmh-hint" className="tm-sr">페이지 이름을 입력하고 Enter를 누르면 열립니다. help 를 입력하면 명령 목록이 나옵니다.</span>
        </form>
      </div>
    </main>
  )
}
