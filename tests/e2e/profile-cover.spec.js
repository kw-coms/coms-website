import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// The profile cover crops a 3:1 picture into a wider strip; the subject (a "face" rectangle in a made-up 1200x400 picture)
// must stay inside the visible part at every width. The real art lives on the server, so a drawn fixture stands in for it.

// In the 1200x400 picture, where each picture's subjects sit (one face, and a wide group of three).
const CASES = [
  { key: 'bg:mascot-c-library', face: { x: 790, y: 60, w: 120, h: 100 } },
  { key: 'bg:mascot-group-clubroom', face: { x: 480, y: 30, w: 660, h: 150 } },
]

async function fixture(page, FACE) {
  const url = await page.evaluate(({ x, y, w, h }) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 400
    const context = canvas.getContext('2d')
    context.fillStyle = '#334155'
    context.fillRect(0, 0, 1200, 400)
    context.fillStyle = '#f59e0b'
    context.fillRect(x, y, w, h)
    return canvas.toDataURL('image/png')
  }, FACE)
  return Buffer.from(url.split(',')[1], 'base64')
}

for (const { key: KEY, face: FACE } of CASES) for (const width of [390, 768, 1440, 1920]) {
  test(`cover keeps the subject of ${KEY} inside the strip at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    const art = await fixture(page, FACE)
    await mockOptionalApis(page)
    await asMember(page)
    await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
    await page.route(/\/api\/members\/[^/]+\/profile$/, (route) => route.fulfill({
      status: 200,
      json: {
        profileId: 'k7m2xq9p4d', name: '김보안', generation: '15', mine: false, headline: '', bio: '', interests: [], links: [], color: 'violet',
        featuredBadges: [], badges: [], ctf: { solved: 0, byCategory: {}, recent: [] },
        study: { chaptersDone: 0, practicesDone: 0, coursesCompleted: 0, courses: [] },
        avatar: null, background: { id: KEY, artKey: KEY, imageUrl: null },
      },
    }))
    await page.route(/\/api\/community\/members\/[^/]+\/reputation$/, (route) => route.fulfill({ status: 200, json: { score: 0, tier: 'NEW', tierLabel: '새내기', generation: null, breakdown: { posts: 0, comments: 0, upvotes: 0 } } }))
    await page.route(/\/api\/community\/posts\/by-author\//, (route) => route.fulfill({ status: 200, json: [] }))
    await page.route('**/study/api/club', (route) => route.fulfill({ status: 200, json: { problems: [], solved: [], recent: [] } }))
    await page.route(`**/reward-art/bg/${KEY.slice(3)}.webp`, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: art }))

    await page.goto('/members/k7m2xq9p4d')
    const cover = page.locator('header[data-background] [data-art-key]')
    const image = cover.locator('img')
    await expect(image).toBeVisible()
    await page.waitForFunction(() => document.querySelector('header[data-background] [data-art-key] img')?.complete)

    // Where object-fit: cover puts the picture inside the box, from the box and the object-position alone.
    const { box, position } = await cover.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return { box: { w: rect.width, h: rect.height }, position: getComputedStyle(el.querySelector('img')).objectPosition }
    })
    const [fx, fy] = position.split(' ').map((value) => parseFloat(value) / 100)
    const scale = Math.max(box.w / 1200, box.h / 400)
    const left = (box.w - 1200 * scale) * fx + FACE.x * scale
    const top = (box.h - 400 * scale) * fy + FACE.y * scale
    expect(left).toBeGreaterThanOrEqual(0)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(left + FACE.w * scale).toBeLessThanOrEqual(box.w)
    expect(top + FACE.h * scale).toBeLessThanOrEqual(box.h)

    // The first lines of the profile are on screen without scrolling.
    await expect(page.getByRole('heading', { name: '김보안' })).toBeInViewport()
    await expect(page.getByRole('definition').first()).toBeInViewport()
  })
}
