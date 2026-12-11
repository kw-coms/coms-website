import { CirclePlus, SlidersHorizontal, Wrench } from 'lucide-react'
import PageHeading from '../components/PageHeading'
import { UPDATE_NOTES } from '../updateNotes'

const CATEGORIES = {
  feature: { label: '새 기능', Icon: CirclePlus },
  improvement: { label: '개선', Icon: SlidersHorizontal },
  fix: { label: '고침', Icon: Wrench },
}

function dateLabel(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return `${year}년 ${month}월 ${day}일`
}

export default function UpdateNotes() {
  return (
    <div className="apple-board-shell">
      <header className="apple-board-hero px-5 py-8 sm:px-8 sm:py-10">
        <PageHeading className="apple-display text-4xl sm:text-5xl">업데이트 소식</PageHeading>
        <p className="apple-copy mt-3 text-base">COM&apos;s 사이트에 새로 생긴 기능과 달라진 점을 확인하세요.</p>
      </header>

      <div className="divide-y divide-[var(--app-hairline)] px-5 sm:px-8">
        {UPDATE_NOTES.map(({ date, notes }) => (
          <section
            key={date}
            aria-labelledby={`updates-${date}`}
            className="grid min-w-0 gap-3 py-6 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-6 sm:py-7"
          >
            <h2 id={`updates-${date}`} className="text-base font-bold text-[var(--app-text)]">
              <time dateTime={date}>{dateLabel(date)}</time>
            </h2>
            <ul className="grid gap-3" role="list">
              {notes.map(({ id, category, text }) => {
                const { Icon, label } = CATEGORIES[category]
                return (
                  <li key={id} className="grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-2 sm:gap-3">
                    <span className="inline-flex w-fit items-center gap-1 rounded-md bg-[var(--app-surface-soft)] px-1.5 py-0.5 text-xs font-bold leading-5 text-[var(--app-text)]">
                      <Icon size={13} aria-hidden="true" />
                      {label}
                    </span>
                    <p className="break-words text-sm leading-6 text-[var(--app-muted)] sm:text-base">{text}</p>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
