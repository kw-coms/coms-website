import { useEffect, useRef, useState } from 'react'
import { groupVisibleTabs, type AdminGroupId } from './adminTabs'

type Tab = { id: string; label: string; group: AdminGroupId | null }

/**
 * Side menu on a desktop; on a phone a row of the headings and then the chosen heading's tabs.
 * One set of tabs in the page: the phone only hides the other headings' tabs.
 */
export default function AdminTabNav({ visibleTabs, activeId, onSelect }: {
  visibleTabs: Tab[]
  activeId: string
  onSelect: (id: string) => void
}) {
  const groups = groupVisibleTabs(visibleTabs)
  const overview = visibleTabs.find((tab) => tab.group === null)
  const activeGroup = visibleTabs.find((tab) => tab.id === activeId)?.group ?? null
  // A heading picked on a phone holds only until the active tab changes.
  const [picked, setPicked] = useState<{ group: AdminGroupId; forTab: string } | null>(null)
  const shownGroup = (picked && picked.forTab === activeId ? picked.group : activeGroup) ?? groups[0]?.id

  // The desktop menu scrolls inside itself: a tab opened from a link can sit below the fold or under the bottom fade.
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const menu = nav.current
    const tab = menu?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    if (!menu || !tab || menu.scrollHeight <= menu.clientHeight) return
    const box = menu.getBoundingClientRect()
    const at = tab.getBoundingClientRect()
    const fade = 72
    // 처음 열면 메뉴가 제목 아래에 있어 아랫부분이 화면 밖이다. 보이는 끝을 기준으로 맞춘다.
    const bottom = Math.min(box.bottom, window.innerHeight)
    if (at.bottom > bottom - fade) menu.scrollTop += at.bottom - (bottom - fade)
    else if (at.top < box.top) menu.scrollTop -= box.top - at.top + 8
  }, [activeId])

  const tabClass = (id: string) => `shape-cut-sm flex min-h-11 items-center px-4 py-2 text-left text-sm font-semibold transition lg:min-h-10 ${
    activeId === id
      ? 'bg-[var(--theme-text)] text-[var(--theme-bg)]'
      : 'border border-[var(--app-hairline)] bg-white/60 text-[var(--theme-body-dark)] hover:bg-white/80'
  }`

  const renderTab = (tab: Tab) => (
    <button
      id={`admin-tab-${tab.id}`}
      key={tab.id}
      type="button"
      role="tab"
      aria-selected={activeId === tab.id}
      aria-controls={`admin-panel-${tab.id}`}
      onClick={() => onSelect(tab.id)}
      className={tabClass(tab.id)}
    >
      {tab.label}
    </button>
  )

  return (
    <nav ref={nav} aria-label="운영 패널 메뉴" data-testid="admin-nav" className="space-y-3 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto lg:p-1 lg:pb-16 lg:[scrollbar-width:thin] lg:[mask-image:linear-gradient(to_bottom,#000_calc(100%-4rem),transparent)]">
      {overview && <div role="tablist" aria-label="요약" className="flex flex-col">{renderTab(overview)}</div>}

      <div role="group" aria-label="운영 메뉴 분류" className="flex flex-wrap gap-2 lg:hidden">
        {groups.map((group) => (
          <button
            key={group.id}
            type="button"
            aria-pressed={shownGroup === group.id}
            onClick={() => setPicked({ group: group.id, forTab: activeId })}
            className={`shape-cut-sm min-h-11 px-4 text-sm font-semibold transition ${
              shownGroup === group.id
                ? 'bg-[var(--theme-text)] text-[var(--theme-bg)]'
                : 'border border-[var(--app-hairline)] bg-white/60 text-[var(--theme-body-dark)]'
            }`}
          >
            {group.label}
          </button>
        ))}
      </div>

      {groups.map((group) => (
        <div key={group.id} className={shownGroup === group.id ? 'block' : 'hidden lg:block'}>
          <p aria-hidden="true" className="mb-2 hidden text-xs font-bold uppercase tracking-[0.2em] text-[var(--theme-body-muted)] lg:block">{group.label}</p>
          <div role="tablist" aria-label={group.label} className="flex flex-wrap gap-2 lg:flex-col lg:flex-nowrap">
            {group.tabs.map(renderTab)}
          </div>
        </div>
      ))}
    </nav>
  )
}
