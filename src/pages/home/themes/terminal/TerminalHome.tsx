import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAskObstacle } from '../../../../components/ask/askObstacles'
import { useCalm } from '../../../../hooks/useCalm'
import { isFullPageLink } from '../../../../utils/fullPageLink'
import RoomNowCard from '../../RoomNowCard'
import { useOneScreen, type HomeEntry, type OneScreenProps } from '../oneScreen'
import { Wordmark } from './Wordmark'

// The one-screen home of the terminal theme: the main menu of a 1990s dial-up service (PC통신). Every entry has a number, one
// reverse-video bar shows the chosen entry, and the prompt at the bottom takes a number or a name. All entries are plain links,
// so nobody has to use the prompt. The scroll home (TerminalScroll) is the shell session; this one is the menu.

type Row = HomeEntry & { no: number }
type Block = { id: string; title: string; rows: Row[]; text?: string; kind?: 'recruit' | 'tools' }

// The number belongs to the entry, not to its place on the screen: it stays the same when the site layout moves a group.
const FIRST_NUMBER: Record<string, number> = { about: 11, activities: 21, projects: 31 }
const numbered = (entries: HomeEntry[], first: number): Row[] => entries.map((entry, index) => ({ ...entry, no: first + index }))

const plain = (text: string) => text.replace(/\s+/g, '').toLowerCase()
function find(rows: Row[], typed: string) {
  const key = plain(typed)
  if (/^\d+$/.test(key)) return rows.find((row) => String(row.no) === key) ?? rows.find((row) => String(row.no).startsWith(key))
  return rows.find((row) => plain(row.label).startsWith(key)) ?? rows.find((row) => plain(row.label).includes(key))
}

export default function TerminalHome(props: OneScreenProps) {
  const { member, settings } = props
  const calm = useCalm()
  const navigate = useNavigate()
  useAskObstacle()
  const { lead, recruit, groups, today, tools } = useOneScreen(props)
  const [picked, setPicked] = useState(1)
  const [typed, setTyped] = useState('')
  // Said only for what the prompt did, not for the mouse passing over the list.
  const [spoken, setSpoken] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const title = settings.homeHeroTitle

  const blocks: Block[] = [
    member
      ? { id: 'tm-today', title: '오늘', rows: numbered(today, 1) }
      : {
          id: 'recruit', kind: 'recruit', title: `${settings.recruitCohort} ${recruit.label}`.trim(), text: settings.recruitmentPeriod,
          rows: numbered([
            { id: 'apply', label: recruit.canApply ? '지원하기' : '모집 알림 받기', to: '/recruit' },
            { id: 'recruit-notice', label: '모집 공지', to: '/recruit-notice' },
          ], 1),
        },
    ...groups.map((group) => ({ id: group.id, title: group.title, rows: numbered(group.entries, FIRST_NUMBER[group.id]) })),
    ...(member ? [{ id: 'members', kind: 'tools' as const, title: '부원', rows: numbered(tools, 41) }] : []),
  ]
  const rows = blocks.flatMap((block) => block.rows)
  const missing = typed.trim() !== '' && !find(rows, typed)
  const current = rows.find((row) => row.no === picked) ?? rows[0]
  const missingText = `「${typed.trim()}」에 맞는 메뉴가 없습니다. 목록에 있는 번호나 이름을 입력하세요.`

  const pick = (row: Row) => { setPicked(row.no); setSpoken(`${row.no}번 ${row.label}. ${row.note ?? ''}`) }
  const onType = (value: string) => {
    setTyped(value)
    const row = value.trim() ? find(rows, value) : undefined
    if (row) pick(row)
  }
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    event.preventDefault()
    const at = rows.indexOf(current) + (event.key === 'ArrowDown' ? 1 : -1)
    setTyped('')
    pick(rows[(at + rows.length) % rows.length])
  }
  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (missing) { setSpoken(missingText); input.current?.select(); return }
    if (isFullPageLink(current.to)) window.location.assign(current.to)
    else navigate(current.to)
  }

  return (
    <main className="tm-scroll tm-home theme-home" data-lead={lead} data-member={member || undefined} data-motion={calm ? undefined : 'on'}>
      <div className="tmh-sheet">
        <header id="opening" className="tmh-mast">
          <h1>{/^COM['’]s$/i.test(title.trim()) ? <><Wordmark /><span className="tm-sr">{title}</span></> : title}</h1>
          <p>{settings.homeHeroCopy}</p>
        </header>

        <div className="tmh-blocks">
          {blocks.map((block) => (
            <section key={block.id} id={block.id} className="tmh-block" data-kind={block.kind} aria-labelledby={`${block.id}-h`}>
              <h2 id={`${block.id}-h`}><span>{block.title}</span></h2>
              {block.text && <p>{block.text}</p>}
              <ul>
                {block.rows.map((row) => (
                  <li key={row.id} data-id={row.id}>
                    <Link to={row.to} reloadDocument={isFullPageLink(row.to)} data-picked={row === current || undefined} onPointerEnter={() => setPicked(row.no)} onFocus={() => setPicked(row.no)}>
                      <span className="tmh-no" aria-hidden="true">{row.no}</span>
                      <strong>{row.label}</strong>
                      {row.note && <><i aria-hidden="true" /><small>{row.note}</small></>}
                    </Link>
                  </li>
                ))}
              </ul>
              {block.id === 'tm-today' && <RoomNowCard />}
            </section>
          ))}
        </div>

        <form className="tmh-prompt" onSubmit={onSubmit}>
          <label htmlFor="tmh-pick">번호 입력 <span aria-hidden="true">&gt;&gt;</span></label>
          <input
            id="tmh-pick"
            ref={input}
            value={typed}
            onChange={(event) => onType(event.target.value)}
            onKeyDown={onKey}
            placeholder={String(current.no)}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-invalid={missing || undefined}
            aria-describedby="tmh-hint"
          />
          <p className="tmh-now" aria-hidden="true">{missing ? missingText : <><b>{current.label}</b>{current.note && ` ${current.note}`}</>}</p>
          <p id="tmh-hint" className="tmh-hint">번호나 이름을 치고 <kbd>Enter</kbd>, <kbd>↑</kbd><kbd>↓</kbd>로 고르기</p>
          <p className="tm-sr" role="status">{spoken}</p>
        </form>
      </div>
    </main>
  )
}
