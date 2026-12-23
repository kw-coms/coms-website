import { expect, test } from '@playwright/test'
import { mockOptionalApis } from './visualSupport.js'

// Widths between a phone and a big monitor: tablets (upright and on their side) and small laptops.

test.use({ serviceWorkers: 'block' })

const setup = async (page, theme, layout = 'compact') => {
  await page.addInitScript(([t, l]) => {
    try {
      localStorage.setItem('kwcoms-appearance-theme:v1', t)
      localStorage.setItem('kwcoms-home-layout:v1', l)
      localStorage.setItem('kwcoms-intro-style:v1', 'off')
      sessionStorage.setItem('coms.intro.played:v1', '1')
    } catch { /* sandboxed judge frame has no storage */ }
  }, [theme, layout])
  await mockOptionalApis(page)
}

for (const theme of ['standard', 'retro', 'folio']) {
  for (const [width, height] of [[768, 1024], [1024, 768], [1280, 720]]) {
    test(`the privacy link at the end of the page is not under a floating button (${theme}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await setup(page, theme)
      await page.goto('/about')
      const link = page.locator('footer').getByRole('link', { name: '개인정보처리방침' })
      await expect(link).toBeVisible()
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
      await expect.poll(() => link.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const points = [box.left + 2, (box.left + box.right) / 2, box.right - 2]
        return points.every((x) => el.contains(document.elementFromPoint(x, (box.top + box.bottom) / 2)))
      })).toBe(true)
    })
  }
}

for (const [theme, stage] of [['retro', '.rs-scroll[data-mode="desk"]'], ['room403', '.rm-scroll[data-stage="on"]']]) {
  for (const [width, height] of [[768, 1024], [1024, 768]]) {
    test(`the scroll home is a plain column on a tablet, with nothing past the edge (${theme}, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await setup(page, theme, 'scenes')
      await page.goto('/')
      await expect(page.locator('main.theme-home')).toBeVisible()
      await expect(page.locator(stage)).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    })
  }
}

for (const [width, height] of [[1200, 800], [1280, 720], [1366, 768]]) {
  test(`the apply button of the last retro window is above the taskbar at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await setup(page, 'retro', 'scenes')
    await page.goto('/')
    await expect(page.locator('.rs-scroll')).toHaveAttribute('data-mode', 'desk')
    await page.evaluate(() => { const t = document.querySelector('.rs-track'); scrollTo({ top: t.getBoundingClientRect().top + scrollY + (5.5 / 6) * (t.offsetHeight - innerHeight), behavior: 'instant' }) })
    await expect(page.locator('#rs-join')).toHaveAttribute('data-state', 'open')
    const apply = page.locator('#rs-join').getByRole('link', { name: '지원하기' })
    await expect.poll(async () => {
      const bar = await page.locator('.rs-taskbar').boundingBox()
      const box = await apply.boundingBox()
      return box.y + box.height <= bar.y
    }).toBe(true)
  })
}

for (const theme of ['standard', 'retro', 'room403']) {
  for (const [width, height] of [[1024, 768], [1280, 720]]) {
    test(`the first view of the study map holds every node (${theme}, ${width}x${height})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.setViewportSize({ width, height })
      await setup(page, theme)
      await page.goto('/study')
      await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
      await expect.poll(() => page.evaluate(() => {
        const stage = document.querySelector('.rm-svg').getBoundingClientRect()
        return [...document.querySelectorAll('.rm-node')].filter((el) => { const r = el.getBoundingClientRect(); return r.left < stage.left - 1 || r.right > stage.right + 1 || r.top < stage.top - 1 || r.bottom > stage.bottom + 1 }).length
      })).toBe(0)
    })
  }
}

test('an upright tablet gets the study tree in two columns instead of the small map; turning it brings the map', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await setup(page, 'standard')
  await page.goto('/study')
  await expect(page.getByTestId('roadmap-tree')).toBeVisible()
  const lefts = await page.locator('.rm-trk-h').evaluateAll((els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().left))).size)
  expect(lefts).toBe(2)
  await page.setViewportSize({ width: 1180, height: 820 })
  await expect(page.locator('.rm-stage')).toBeVisible()
})
