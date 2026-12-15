import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

// A theme restyles windows that open over the page (colours, frames, shadows) but must not move them.
// 403호 once forced every [role=dialog] to position: relative, which dropped the fixed 질문하기 panel
// into the page flow at the top left. Each window here must keep the box the standard theme gives it.
const themes = ['standard', 'room403', 'folio', 'terminal', 'retro', 'blueprint']

const overlays = [
  { name: '질문하기', open: (page) => page.getByRole('button', { name: '질문하기' }).click(), dialog: (page) => page.getByRole('dialog', { name: "COM's 질문하기" }) },
  { name: '빠른 이동', open: (page) => page.getByRole('button', { name: '빠른 이동 열기' }).click(), dialog: (page) => page.getByRole('dialog', { name: '빠른 이동' }) },
  { name: '메뉴', mobileOnly: true, open: (page) => page.getByRole('button', { name: '메뉴 열기' }).click(), dialog: (page) => page.getByRole('dialog', { name: '메뉴' }) },
]

// Windows slide or fade in: measure once every animation and transition that ends has finished (looping
// decorations never finish, so they are left out).
const box = (locator) => locator.evaluate(async (el) => {
  const finite = document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
  await Promise.all(finite.map((animation) => animation.finished.catch(() => {})))
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const r = el.getBoundingClientRect()
  return { position: getComputedStyle(el).position, left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: innerWidth, height: innerHeight }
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
        const where = `${overlay.name} in ${theme} (${label})`
        expect(measured.left, `${where} left edge`).toBeGreaterThanOrEqual(0)
        expect(measured.top, `${where} top edge`).toBeGreaterThanOrEqual(0)
        expect(measured.right, `${where} right edge`).toBeLessThanOrEqual(measured.width)
        expect(measured.bottom, `${where} bottom edge`).toBeLessThanOrEqual(measured.height)
        if (theme === 'standard') reference[overlay.name] = measured
        else {
          const base = reference[overlay.name]
          expect(measured.position, `${where} position vs standard`).toBe(base.position)
          // Frames and paddings differ by a few pixels between themes; the window must stay in the same place.
          for (const edge of ['left', 'right', 'bottom']) expect(Math.abs(measured[edge] - base[edge]), `${where} ${edge} vs standard`).toBeLessThanOrEqual(48)
        }
      }
    }
  })
}
