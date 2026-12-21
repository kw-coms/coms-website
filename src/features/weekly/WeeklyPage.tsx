import { Link } from 'react-router-dom'
import PageHeading from '../../components/PageHeading'
import { useWeeklyDigest } from './useWeeklyDigest'

const range = (start: string, end: string) => {
  const fmt = (value: string) => `${Number(value.slice(5, 7))}월 ${Number(value.slice(8, 10))}일`
  return `${fmt(start)} ~ ${fmt(end)}`
}

export default function WeeklyPage() {
  const { data, isLoading, isError, refetch } = useWeeklyDigest()
  return (
    <section className="bg-[var(--app-surface-soft)] px-5 pb-12 pt-[calc(var(--apple-nav-height,44px)+env(safe-area-inset-top,0px)+2.5rem)] sm:pb-16">
      <div className="mx-auto max-w-3xl">
        <PageHeading className="apple-display text-4xl sm:text-5xl">이번 주 소식</PageHeading>
        {data && <p className="apple-copy mt-3 text-base" data-testid="weekly-range">{range(data.weekStart, data.weekEnd)} (월~일)</p>}
        {isLoading && <p className="mt-6 text-sm text-[var(--app-muted)]">불러오는 중...</p>}
        {isError && (
          <div className="mt-6" role="alert">
            <p className="text-sm">이번 주 소식을 불러오지 못했습니다.</p>
            <button type="button" onClick={() => refetch()} className="apple-action-secondary mt-2 inline-flex min-h-10 items-center px-4 text-sm">다시 시도</button>
          </div>
        )}
        <div className="mt-6 space-y-4">
          {data?.sections.map((section) => (
            <section key={section.key} aria-labelledby={`weekly-${section.key}`} className="rounded-xl border border-[var(--app-hairline)] bg-[var(--app-surface)] p-4">
              <h2 id={`weekly-${section.key}`} className="text-base font-bold">{section.title}</h2>
              {section.items.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--app-muted)]">이번 주는 없음</p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--app-hairline)]">
                  {section.items.map((item, index) => (
                    <li key={`${item.title}-${index}`} className="py-2 text-sm">
                      {item.when && <span className="mr-2 text-[var(--app-muted)]">{item.when}</span>}
                      {item.path ? <Link to={item.path} className="font-semibold underline-offset-2 hover:underline">{item.title}</Link> : item.title}
                      {item.detail && <span className="ml-2 text-[var(--app-muted)]">{item.detail}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
        <p className="mt-6 text-sm text-[var(--app-muted)]">
          매주 월요일 아침 8시에 메일로 받을 수 있습니다. <Link to="/settings#settings-notifications" className="underline">알림 설정</Link>에서 켜세요.
        </p>
      </div>
    </section>
  )
}
