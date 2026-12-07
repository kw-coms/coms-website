import './ui.css'

export default function Chip({ children }: { children: React.ReactNode }) {
  return <span className="ui-chip">{children}</span>
}
