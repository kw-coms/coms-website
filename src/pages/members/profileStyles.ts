// Row and date styles shared by the member profile and its lazily loaded solved-problems block.
export const listTitleClass = 'mb-2 text-xs font-semibold text-[var(--app-subtle)]'
export const rowClass = 'flex min-h-11 items-center justify-between gap-3 py-2'
export const rowLinkClass = 'min-w-0 truncate text-sm font-semibold text-[var(--app-text)] hover:text-[var(--app-accent-text)] hover:underline'
export const metaClass = 'text-[13px] tabular-nums text-[var(--app-subtle)]'
export const shortDate = (value: string | number) => new Date(value).toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' })
