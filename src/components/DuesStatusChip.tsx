import { Check, CircleAlert, Clock, Minus } from 'lucide-react'
import { DUES_STATUS_LABEL, type DuesStatus } from '../services/duesApi'

// Text stays in the theme's own colour (readable in light and dark); the tint and the icon carry the state.
const LOOK: Record<DuesStatus, { tone: string; icon: typeof Check }> = {
  PAID: { tone: 'border-[var(--app-accent)]/50 bg-[var(--app-accent-soft)] text-[var(--app-accent-text)]', icon: Check },
  REPORTED: { tone: 'border-amber-500/50 bg-amber-500/10 text-[var(--app-text)]', icon: Clock },
  UNPAID: { tone: 'border-rose-500/50 bg-rose-500/10 text-[var(--app-text)]', icon: CircleAlert },
  EXEMPT: { tone: 'border-[var(--app-hairline)] bg-black/[0.04] text-[var(--app-muted)]', icon: Minus },
}

/** The dues state as an icon plus a word, never colour alone. */
export default function DuesStatusChip({ status }: { status: DuesStatus }) {
  const { tone, icon: Icon } = LOOK[status]
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold leading-4 ${tone}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />{DUES_STATUS_LABEL[status]}
    </span>
  )
}
