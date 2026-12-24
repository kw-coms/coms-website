import { useLocation } from 'react-router-dom'
import { navGroups } from '../data/homeContent'
import MemberLock from './MemberLock'
import Tabs from './ui/Tabs'

const HUBS = navGroups.flatMap((group) => group.items).filter((item) => item.tabs)

/** Tabs between the pages that share one menu entry. Only on those pages themselves: a detail page has its own way back. */
export default function SectionTabs() {
  const pathname = useLocation().pathname.replace(/\/+$/, '')
  const hub = HUBS.find((item) => item.tabs?.some((tab) => tab.path === pathname))
  if (!hub?.tabs) return null
  return (
    <div className="section-tabs">
      <Tabs
        label={`${hub.label} 화면`}
        items={hub.tabs.map((tab) => ({ to: tab.path, label: tab.label, current: tab.path === pathname, mark: tab.auth && <MemberLock /> }))}
      />
    </div>
  )
}
