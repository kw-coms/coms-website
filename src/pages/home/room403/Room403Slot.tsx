import { Suspense, lazy } from 'react'
import type { SiteSettings } from '../../../services/siteSettingsApi'

// The hero code and its stylesheet load only when the 403호 theme asks for them. The section
// stays mounted while the chunk loads, so the scene anchor and the space under it do not move.
const Room403Hero = lazy(() => import('./Room403Hero'))

type Props = {
  settings: SiteSettings
  settingsLoaded: boolean
  activity: { title: string; days: number; live: boolean } | null
  recentActivity: { title: string; date: string } | null
  recruitAnchor?: boolean
  member?: boolean
}

export default function Room403Slot({ settings, recruitAnchor, ...rest }: Props) {
  return (
    <section id="opening" data-scene="opening" className="room403-hero" aria-label={settings.homeHeroTitle}>
      {/* Mounted at once, so /#recruit scrolls even while the hero chunk is still loading. */}
      {recruitAnchor && <span id="recruit" className="r4-anchor" />}
      <Suspense fallback={<div className="room403-hero-fallback" aria-hidden="true" />}>
        <Room403Hero settings={settings} {...rest} />
      </Suspense>
    </section>
  )
}
