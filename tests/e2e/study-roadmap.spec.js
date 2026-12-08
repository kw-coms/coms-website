import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

const web = ['start', 'html', 'css', 'js', 'project', 'next'] // every chapter of the web course (studyOutline.ts)

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/study-groups**', (route) => route.fulfill({ json: [] }))
})

const node = (page, name) => page.locator('.rm-node').filter({ has: page.locator('text', { hasText: new RegExp(`^${name}$`) }) })

test.describe('desktop map', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('a guest gets the map without progress, focus on a track, and a course panel that opens a study', async ({ page }) => {
    await page.goto('/study')
    await expect(page.getByRole('heading', { name: '스터디 지도' })).toBeVisible()
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(18)
    await expect(page.locator('.rm-next, .rm-finished')).toHaveCount(0)
    await expect(page.getByText('로그인하면 내 진도가 표시돼요')).toBeVisible()
    // The page list stays under the map.
    await expect(page.locator('#main-content .study-card').first()).toBeVisible()

    await page.getByRole('button', { name: /^보안 분야/ }).click()
    await expect(page.locator('.rm-node.rm-dim').first()).toBeAttached()
    await expect(node(page, '웹 해킹')).not.toHaveClass(/rm-dim/)
    await expect(node(page, '아두이노 기초')).toHaveClass(/rm-dim/)
    await page.keyboard.press('Escape')
    await expect(page.locator('.rm-node.rm-dim')).toHaveCount(0)

    await page.getByRole('button', { name: /^웹 해킹/ }).click()
    const panel = page.getByRole('dialog', { name: '웹 해킹' })
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('link', { name: '시작하기' })).toHaveAttribute('href', '/study/web-hacking')
    await expect(panel.getByRole('button', { name: '보안 기초' })).toBeVisible()
    await expect(panel.getByRole('button', { name: '웹 기초' })).toBeVisible()
    // Study courses only: nothing on the map or in the panel leads to the CTF or algorithm rooms.
    const hrefs = await page.locator('.rm a').evaluateAll((links) => links.map((a) => a.getAttribute('href')))
    expect(hrefs.filter((href) => /ctf|algorithms/.test(href))).toEqual([])
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
  })

  test('the map is operable from the keyboard', async ({ page }) => {
    await page.goto('/study')
    const reversing = page.getByRole('button', { name: /^리버싱/ })
    await reversing.focus()
    await expect(reversing).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: '리버싱' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(reversing).toBeFocused()
  })

  test('the wheel zooms and a drag pans the map', async ({ page }) => {
    await page.goto('/study')
    const vp = page.locator('.rm-vp')
    const before = await vp.evaluate((el) => el.style.transform)
    const box = await page.locator('.rm-svg').boundingBox()
    await page.mouse.move(box.x + 40, box.y + 120)
    await page.mouse.wheel(0, -400)
    await expect.poll(() => vp.evaluate((el) => el.style.transform)).not.toBe(before)
    const zoomed = await vp.evaluate((el) => el.style.transform)
    await page.mouse.down()
    await page.mouse.move(box.x + 160, box.y + 180, { steps: 5 })
    await page.mouse.up()
    await expect.poll(() => vp.evaluate((el) => el.style.transform)).not.toBe(zoomed)
  })

  test('a member sees progress, finished courses and the next recommendation; the list toggle hides the map only', async ({ page }) => {
    await asMember(page)
    await page.route('**/api/study-progress', (route) => route.fulfill({ json: [{ courseId: 'web', chapters: web, practices: [] }] }))
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-finished')).toHaveCount(1)
    await expect(page.getByRole('button', { name: /^앱 기초.*다음 추천/ })).toBeVisible()
    await expect(page.locator('.rm-edge--walked').first()).toBeAttached()
    await expect(page.getByRole('button', { name: /^COM's 스터디 시작하기, 전체 \d+퍼센트/ })).toBeVisible()
    await expect(page.getByText('로그인하면 내 진도가 표시돼요')).toHaveCount(0)

    await page.getByRole('button', { name: '목록', exact: true }).click()
    await expect(page.locator('.rm')).toHaveCount(0)
    await expect(page.locator('#main-content .study-card').first()).toBeVisible()
    await page.getByRole('button', { name: '지도', exact: true }).click()
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(18)
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

  test('the map becomes a vertical tree with a bottom sheet, and nothing scrolls sideways', async ({ page }) => {
    await page.goto('/study')
    await expect(page.getByTestId('roadmap-tree')).toBeVisible()
    await expect(page.locator('.rm-svg')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    const row = page.locator('.rm-row').filter({ hasText: '웹 해킹' })
    const box = await row.boundingBox()
    expect(box.height).toBeGreaterThanOrEqual(44)
    await row.click()
    const sheet = page.getByRole('dialog', { name: '웹 해킹' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('link', { name: '시작하기' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(row).toBeFocused()
  })
})
