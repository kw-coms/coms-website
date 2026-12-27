import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

// A theme restyles windows that open over the page (colours, frames, shadows) but must not move them.
// 403호 once forced every [role=dialog] to position: relative, which dropped the fixed 질문하기 panel
// into the page flow at the top left. Each window here must keep the box the standard theme gives it.
const themes = ['standard', 'room403', 'folio', 'terminal', 'retro', 'blueprint', 'cms']

const overlays = [
  { name: '질문하기', open: (page) => page.getByRole('button', { name: '질문하기' }).click(), dialog: (page) => page.getByRole('dialog', { name: "COM's 질문하기" }) },
  { name: '빠른 이동', open: (page) => page.getByRole('button', { name: '빠른 이동 열기' }).click(), dialog: (page) => page.getByRole('dialog', { name: '빠른 이동' }) },
  // On desktops the popover opens next to its button, and themes place that footer button differently: compare it against
  // the button. On phones it is a sheet at the bottom of the screen, wherever the button happens to be.
  { name: '화면 설정', anchor: (page) => page.getByRole('button', { name: '화면 설정', exact: true }), open: async (page) => { const button = page.getByRole('button', { name: '화면 설정', exact: true }); await button.scrollIntoViewIfNeeded(); await button.click() }, dialog: (page) => page.getByRole('dialog', { name: '화면 설정' }) },
  { name: '메뉴', mobileOnly: true, open: (page) => page.getByRole('button', { name: '메뉴 열기' }).click(), dialog: (page) => page.getByRole('dialog', { name: '메뉴' }) },
]

// Windows slide or fade in, sometimes a frame or two after they mount. Wait for every animation that ends
// (looping decorations never do), then until the box holds still for two frames.
const box = (locator) => locator.evaluate(async (el) => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  const read = () => {
    const r = el.getBoundingClientRect()
    return { position: getComputedStyle(el).position, left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: innerWidth, height: innerHeight }
  }
  let last = null
  for (let i = 0; i < 180; i++) {
    await frame()
    const finite = document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime) && animation.playState === 'running')
    if (finite.length) { await Promise.all(finite.map((animation) => animation.finished.catch(() => {}))); last = null; continue }
    const next = read()
    if (last && JSON.stringify(next) === JSON.stringify(last)) return next
    last = next
  }
  return read()
})

for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
  test(`windows that open over the page keep their place in every theme (${label})`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(viewport)
    await mockOptionalApis(page)
    await page.addInitScript(() => {
      window.sessionStorage.setItem('coms.intro.played:v1', '1')
      const theme = new URL(location.href).searchParams.get('theme-under-test')
      if (theme) localStorage.setItem('kwcoms-appearance-theme:v1', theme)
    })
    const reference = {}
    for (const theme of themes) {
      for (const overlay of overlays) {
        if (overlay.mobileOnly && label !== 'mobile') continue
        await page.goto(`/?theme-under-test=${theme}`)
        await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
        await overlay.open(page)
        const dialog = overlay.dialog(page)
        await expect(dialog).toBeVisible()
        const measured = await box(dialog)
        const anchor = overlay.anchor && label === 'desktop' ? await overlay.anchor(page).boundingBox() : { x: 0, y: 0 }
        const shift = { left: Math.round(anchor.x), right: Math.round(anchor.x), bottom: Math.round(anchor.y) }
        const where = `${overlay.name} in ${theme} (${label})`
        expect(measured.left, `${where} left edge`).toBeGreaterThanOrEqual(0)
        expect(measured.top, `${where} top edge`).toBeGreaterThanOrEqual(0)
        expect(measured.right, `${where} right edge`).toBeLessThanOrEqual(measured.width)
        expect(measured.bottom, `${where} bottom edge`).toBeLessThanOrEqual(measured.height)
        if (theme === 'standard') reference[overlay.name] = { ...measured, shift }
        else {
          const base = reference[overlay.name]
          expect(base, `${overlay.name} baseline from the standard theme`).toBeTruthy()
          expect(measured.position, `${where} position vs standard`).toBe(base.position)
          // Frames and paddings differ by a few pixels between themes; the window must stay in the same place.
          for (const edge of ['left', 'right', 'bottom']) expect(Math.abs((measured[edge] - shift[edge]) - (base[edge] - base.shift[edge])), `${where} ${edge} vs standard`).toBeLessThanOrEqual(48)
        }
      }
    }
  })
}
