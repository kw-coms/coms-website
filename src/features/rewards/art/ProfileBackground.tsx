// placeholder: replaced by feat/reward-art
// A soft gradient per art key so profile v2 builds before the real backgrounds land. Same props as the real component.

const TINTS: Record<string, [string, string]> = {
  'bg:plain': ['#e2e8f0', '#cbd5e1'], 'bg:grid': ['#dbeafe', '#bfdbfe'], 'bg:dots': ['#e0e7ff', '#c7d2fe'],
  'bg:circuit': ['#064e3b', '#065f46'], 'bg:topo': ['#78350f', '#92400e'], 'bg:constellation': ['#1e1b4b', '#312e81'],
  'bg:aurora': ['#134e4a', '#4c1d95'], 'bg:blueprint': ['#1e3a8a', '#1d4ed8'], 'bg:pixel': ['#831843', '#9d174d'],
  'bg:contest-gold': ['#a16207', '#ca8a04'], 'bg:contest-silver': ['#475569', '#94a3b8'], 'bg:contest-bronze': ['#7c2d12', '#c2410c'],
}

export default function ProfileBackground({ artKey, className = '', imageUrl }: { artKey: string; className?: string; imageUrl?: string | null }) {
  const [from, to] = TINTS[artKey] ?? TINTS['bg:plain']
  return (
    <div aria-hidden="true" data-art-key={artKey} className={`overflow-hidden ${className}`}
      style={{ background: `linear-gradient(120deg, ${from}, ${to})` }}>
      {imageUrl && <img src={imageUrl} alt="" className="size-full object-cover" />}
    </div>
  )
}
