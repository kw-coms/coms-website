import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

const web = ['start', 'html', 'css', 'js', 'project', 'next'] // every chapter of the web course (studyOutline.ts)

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/study-groups**', (route) => route.fulfill({ json: [] }))
})

const node = (page, name) => page.locator('.rm-node').filter({ has: page.locator('text', { hasText: new RegExp(`^${name}$`) }) })
const transformOf = (page) => page.locator('.rm-vp').evaluate((el) => el.style.transform)
/** { x, y, k } parsed from translate(Xpx, Ypx) scale(K). */
const viewOf = async (page) => {
  const m = (await transformOf(page)).match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/)
  return { x: Number(m[1]), y: Number(m[2]), k: Number(m[3]) }
}
const walkedEdges = (page) => page.locator('.rm-edge--walked').evaluateAll((paths) => paths.map((p) => p.getAttribute('data-edge')).sort())
/** The first-sight reveal is over: no hidden class left and no running animation inside the stage. */
const revealSettled = async (page) => {
  await expect(page.locator('.rm-pre')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.querySelector('.rm-stage')?.getAnimations({ subtree: true }).length ?? 0)).toBe(0)
}
const progressRoute = (page, rows) => page.route('**/api/study-progress', (route) => route.fulfill({ json: rows }))

test.describe('desktop map', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('the first view is centred on the nodes inside the stage', async ({ page }) => {
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await revealSettled(page)
    const { stage, nodes, vStage, vNodes } = await page.evaluate(() => {
      const box = document.querySelector('.rm-stage').getBoundingClientRect()
      const rects = [...document.querySelectorAll('.rm-node')].map((n) => n.getBoundingClientRect())
      return { stage: [box.left, box.right], nodes: [Math.min(...rects.map((r) => r.left)), Math.max(...rects.map((r) => r.right))], vStage: [box.top, box.bottom - 52], vNodes: [Math.min(...rects.map((r) => r.top)), Math.max(...rects.map((r) => r.bottom))] }
    })
    expect(Math.abs((nodes[0] + nodes[1]) / 2 - (stage[0] + stage[1]) / 2)).toBeLessThanOrEqual(8)
    // Vertically the nodes are centred above the legend plate (INFO_H = 52 in StudyRoadmap.tsx), which the view keeps free.
    expect(Math.abs((vNodes[0] + vNodes[1]) / 2 - (vStage[0] + vStage[1]) / 2)).toBeLessThanOrEqual(8)
    await expect(page.getByRole('group', { name: '지도 크기' })).toBeVisible()
    const underZoom = await page.locator('.rm-node').evaluateAll((nodes) => {
      const controls = document.querySelector('.rm-zoom').getBoundingClientRect()
      return nodes.filter((node) => {
        const box = node.getBoundingClientRect()
        return box.left < controls.right && box.right > controls.left
          && box.top < controls.bottom && box.bottom > controls.top
      }).map((node) => node.getAttribute('data-rm-key'))
    })
    expect(underZoom).toEqual([])
  })

  test('a guest gets the map without progress, focus on a track, and a course panel that opens a study', async ({ page }) => {
    await page.goto('/study')
    await expect(page.getByRole('tab', { name: '지도', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await expect(page.locator('.rm-next, .rm-finished, .rm-rg, .rm-done-dot, .rm-center-prog')).toHaveCount(0)
    await expect(page.getByText('로그인하면 내 진도가 표시돼요')).toBeVisible()
    // The course list is the other tab: one at a time.
    await expect(page.locator('#main-content .study-card').first()).toBeHidden()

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
    await expect(panel.getByRole('link', { name: /HTTP 심화/ })).toHaveAttribute('href', '/study/web-hacking#wh_http')
    await expect(panel.getByRole('button', { name: '보안 기초' })).toBeVisible()
    await expect(panel.getByRole('button', { name: '웹 기초' })).toBeVisible()
    // Study courses only: nothing on the map or in the panel leads to the CTF or problem rooms.
    const hrefs = await page.locator('.rm a').evaluateAll((links) => links.map((a) => a.getAttribute('href')))
    expect(hrefs.filter((href) => /ctf|algorithms/.test(href))).toEqual([])
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
  })

  test('the map is operable from the keyboard: Tab goes track by track, Enter opens, Esc gives focus back', async ({ page }) => {
    await page.goto('/study')
    const security = page.getByRole('button', { name: /^보안 분야/ })
    await security.focus()
    await page.keyboard.press('Tab')
    // After a track come its own courses, in order; the course name carries the track and what it needs first.
    await expect(page.getByRole('button', { name: /^보안 기초, 보안 분야.*먼저 컴퓨터 기초·리눅스 기초/ })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /^네트워크와 보안, 보안 분야.*먼저 보안 기초/ })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /^시큐어 코딩, 보안 분야.*먼저 보안 기초/ })).toBeFocused()
    for (let i = 0; i < 11; i++) await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /^개발 분야/ })).toBeFocused() // the next track starts only after the last security course
    for (let i = 0; i < 20; i++) await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /^Java 심화, 개발 분야/ })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /^알고리즘 분야/ })).toBeFocused()
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /^수학으로 증명하는 알고리즘, 알고리즘 분야/ })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: /^하드웨어 분야/ })).toBeFocused()
    const reversing = page.getByRole('button', { name: /^리버싱, 보안 분야.*먼저 C 기초/ })
    await reversing.focus()
    await expect(reversing).toHaveAttribute('aria-haspopup', 'dialog')
    await expect(reversing).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: '리버싱' })).toBeVisible()
    await expect(reversing).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('button', { name: /^보안 분야/ })).toHaveAttribute('aria-pressed', 'false') // a course is selected, not the track
    await expect(page.getByRole('status').filter({ hasText: '리버싱 상세를 열었습니다' })).toBeAttached()
    await page.keyboard.press('Escape')
    await expect(reversing).toBeFocused()
    await expect(reversing).toHaveAttribute('aria-expanded', 'false')
  })

  test('a screen reader can open a course with a plain click', async ({ page }) => {
    await page.goto('/study')
    await page.getByRole('button', { name: /^웹 기초, 개발 분야/ }).dispatchEvent('click')
    await expect(page.getByRole('dialog', { name: '웹 기초' })).toBeVisible()
  })

  test('the map has no serious accessibility violations, with and without a panel', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    const scan = () => new AxeBuilder({ page }).include('.rm-section').analyze()
    const blocking = (results) => results.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes[0]?.target}`)
    expect(blocking(await scan())).toEqual([])
    await page.getByRole('button', { name: /^웹 해킹/ }).click()
    await expect(page.getByRole('dialog', { name: '웹 해킹' })).toBeVisible()
    expect(blocking(await scan())).toEqual([])
  })

  test('the plain wheel scrolls the page; only Ctrl+wheel zooms the map (up = in); the buttons zoom in and out', async ({ page }) => {
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await revealSettled(page)
    const kInitial = (await viewOf(page)).k
    const before = await transformOf(page)
    const box = await page.locator('.rm-svg').boundingBox()
    await page.mouse.move(box.x + 60, box.y + 120)
    const y0 = await page.evaluate(() => window.scrollY)
    await page.mouse.wheel(0, 300)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y0)
    expect(await transformOf(page)).toBe(before)

    const k0 = (await viewOf(page)).k
    const box2 = await page.locator('.rm-svg').boundingBox()
    await page.mouse.move(box2.x + 60, box2.y + Math.min(120, box2.height / 2))
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -60)
    await page.keyboard.up('Control')
    await expect.poll(async () => (await viewOf(page)).k).toBeGreaterThan(k0)

    const k1 = (await viewOf(page)).k
    await page.getByRole('button', { name: '확대' }).click()
    await expect.poll(async () => (await viewOf(page)).k).toBeGreaterThan(k1)
    const k2 = (await viewOf(page)).k
    await page.getByRole('button', { name: '축소' }).click()
    await expect.poll(async () => (await viewOf(page)).k).toBeLessThan(k2)
    await page.getByRole('button', { name: '전체 보기', exact: true }).click()
    // Fit-all frames every node. The initial home view uses a separate readable-scale floor.
    const insideStage = () => page.evaluate(() => {
      const r = document.querySelector('.rm-svg').getBoundingClientRect()
      return [...document.querySelectorAll('.rm-node')].every((el) => { const b = el.getBoundingClientRect(); return b.left >= r.left - 1 && b.right <= r.right + 1 && b.top >= r.top - 1 && b.bottom <= r.bottom + 1 })
    })
    await expect.poll(insideStage).toBe(true)
    const kAll = (await viewOf(page)).k
    expect(kAll).toBeGreaterThanOrEqual(0.2)
    // 전체 never ends up closer than the first view: with 43 courses the first view keeps its readable floor and 전체 zooms out past it.
    expect(kAll).toBeLessThanOrEqual(kInitial + 0.02)
  })

  test('a drag pans the map in the drag direction but does not open the node it ends on', async ({ page }) => {
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await page.locator('.rm-stage').scrollIntoViewIfNeeded()
    const before = await viewOf(page)
    // '개발' (not '웹 기초'): the first view now keeps clear of the legend plate, which moved the web course node near the bottom edge.
    const target = await node(page, '개발').boundingBox()
    await page.mouse.move(target.x + 20, target.y + 20)
    await page.mouse.down()
    await page.mouse.move(target.x + 140, target.y + 80, { steps: 6 })
    await page.mouse.up()
    await expect.poll(async () => (await viewOf(page)).x).toBeCloseTo(before.x + 120, 0)
    const after = await viewOf(page)
    expect(after.y).toBeCloseTo(before.y + 60, 0)
    expect(after.k).toBeCloseTo(before.k, 5)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('a press that leaves the map before it becomes a drag does not keep panning after the button is released outside', async ({ page }) => {
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await page.locator('.rm-stage').scrollIntoViewIfNeeded()
    const box = await page.locator('.rm-svg').boundingBox()
    const before = await transformOf(page)
    await page.mouse.move(box.x + 3, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x - 4, box.y + box.height / 2) // 7px, but the pointer left the svg after only a tiny move
    await page.mouse.up()
    await page.mouse.move(box.x + 200, box.y + 200, { steps: 4 })
    await page.mouse.move(box.x + 320, box.y + 260, { steps: 4 })
    expect(await transformOf(page)).toBe(before)
  })

  test('a member sees exact progress, the walked lines, finished courses and the next recommendation; the list toggle sticks across a reload', async ({ page }) => {
    await asMember(page)
    await progressRoute(page, [{ courseId: 'web', chapters: web, practices: [] }, { courseId: 'web-hacking', chapters: ['wh_scope'], practices: [] }])
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-finished')).toHaveCount(1)
    // 6 + 1 chapters of 367, rounded.
    await expect(page.getByRole('button', { name: /^전체 보기 2% 7\/367장/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^앱 기초.*다음 추천/ })).toHaveCount(0) // app no longer needs web
    await expect(page.getByRole('button', { name: /^시스템 해킹.*다음 추천/ })).toHaveCount(0) // security is not done
    // Walked: the dev track's hub and web's root line, and web (finished) to web hacking (started). Nothing else.
    expect(await walkedEdges(page)).toEqual(['hub:dev', 'hub:security', 'root:web', 'web>web-hacking'])
    await expect(page.getByText('로그인하면 내 진도가 표시돼요')).toHaveCount(0)

    await page.getByRole('tab', { name: '과목 목록', exact: true }).click()
    await expect(page.locator('.rm-stage')).toHaveCount(0)
    await expect(page.locator('#main-content .study-card').first()).toBeVisible()
    await page.reload()
    await expect(page.locator('.rm-stage')).toHaveCount(0)
    await expect(page.getByRole('tab', { name: '과목 목록', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: '지도', exact: true }).click()
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
  })

  test('the next recommendation shows once every prerequisite is finished, and a selected path differs from a walked one', async ({ page }) => {
    await asMember(page)
    const security = ['scope', 'web', 'access', 'operate', 'account', 'incident', 'web_hacking', 'app_hacking', 'log_analysis', 'network_records', 'forensics', 'crypto_basics', 'misc']
    await progressRoute(page, [{ courseId: 'security', chapters: security, practices: [] }, { courseId: 'web', chapters: web, practices: [] }])
    await page.goto('/study')
    await expect(page.getByRole('button', { name: /^웹 해킹.*다음 추천/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^시스템 해킹.*다음 추천/ })).toBeVisible()
    await expect(page.locator('.rm-legend')).toContainText('다음 추천')
    // Lines are walked only where the target has been started: none of these courses is, so only hubs/roots of started courses glow.
    expect(await walkedEdges(page)).toEqual(['hub:dev', 'hub:security', 'root:security', 'root:web'])
    await page.getByRole('button', { name: /^웹 해킹/ }).click()
    await expect(page.locator('.rm-edge--hot').first()).toBeAttached()
    const walkedColour = await page.locator('.rm-edge--walked').first().evaluate((el) => getComputedStyle(el).stroke)
    const hotColour = await page.locator('.rm-edge--hot').first().evaluate((el) => getComputedStyle(el).stroke)
    expect(hotColour).not.toBe(walkedColour)
    // Cross-track lines stay dashed even when selected.
    await expect(page.locator('.rm-edge--cross.rm-edge--hot').first()).toHaveCSS('stroke-dasharray', /\d/)
  })

  test('without any recommendation the legend does not mention one', async ({ page }) => {
    await asMember(page)
    await progressRoute(page, [])
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await expect(page.locator('.rm-legend')).not.toContainText('다음 추천')
    await expect(page.locator('.rm-legend')).not.toContainText('들은 길')
  })

  test('a failed progress request keeps the map and the list, says so, and retries', async ({ page }) => {
    await asMember(page)
    let healthy = false
    await page.route('**/api/study-progress', (route) => (healthy ? route.fulfill({ json: [{ courseId: 'web', chapters: web, practices: [] }] }) : route.fulfill({ status: 500, json: { message: 'boom' } })))
    await page.goto('/study')
    const alert = page.getByRole('alert').filter({ hasText: '내 진도를 불러오지 못했어요' })
    await expect(alert).toBeVisible({ timeout: 20000 }) // the query retries a few times first
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await expect(page.locator('.rm-rg, .rm-done-dot, .rm-center-prog')).toHaveCount(0)
    await expect(page.getByText('로그인하면 내 진도가 표시돼요')).toHaveCount(0)
    await expect(page.locator('#main-content .study-card').first()).toBeHidden()
    healthy = true
    await alert.getByRole('button', { name: '다시 시도' }).click()
    await expect(page.locator('.rm-node.rm-finished')).toHaveCount(1)
    await expect(alert).toHaveCount(0)
  })

  test('a progress reply that is not a list is treated as a failed load, not a crash', async ({ page }) => {
    await asMember(page)
    await progressRoute(page, { rows: 'nope' })
    await page.goto('/study')
    await expect(page.getByRole('alert').filter({ hasText: '내 진도를 불러오지 못했어요' })).toBeVisible()
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await expect(page.locator('#main-content .study-card').first()).toBeHidden()
  })

  test('a progress list with null rows or rows without chapters does not break the page', async ({ page }) => {
    await asMember(page)
    await progressRoute(page, [null, { courseId: 'web' }, { courseId: 'git', chapters: null }, { courseId: 'web', chapters: web, practices: [] }])
    await page.goto('/study')
    await expect(page.getByRole('tab', { name: '지도', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await expect(page.locator('#main-content .study-card').first()).toBeHidden()
    await expect(page.locator('.rm-node.rm-finished')).toHaveCount(1)
  })

  test('while progress is still loading nothing claims 0%', async ({ page }) => {
    await asMember(page)
    await page.route('**/api/study-progress', async (route) => { await new Promise((resolve) => setTimeout(resolve, 1500)); await route.fulfill({ json: [] }) })
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await expect(page.getByText('진도를 불러오는 중이에요')).toBeVisible()
    await expect(page.locator('.rm-center-prog, .rm-rg-bg')).toHaveCount(0)
    await expect(page.getByText('로그인하면 내 진도가 표시돼요')).toHaveCount(0)
    await expect(page.getByText('진도를 불러오는 중이에요')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^전체 보기 0% 0\/367장/ })).toBeVisible()
  })

  test('a map chunk that fails to load leaves the list and the toggle, with a way back', async ({ page }) => {
    await page.route('**/assets/StudyRoadmap-*.js', (route) => route.abort())
    await page.goto('/study')
    await expect(page.getByRole('alert').filter({ hasText: '지도를 불러오지 못했습니다' })).toBeVisible()
    await expect(page.getByRole('button', { name: '새로고침' })).toBeVisible()
    await expect(page.getByRole('tab', { name: '과목 목록', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '목록으로 보기' }).click()
    await expect(page.locator('#main-content .study-card').first()).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: '지도를 불러오지 못했습니다' })).toHaveCount(0)
  })
})

test.describe('narrow desktop', () => {
  test.use({ viewport: { width: 900, height: 800 }, reducedMotion: 'reduce' })

  test('the panel is a modal sheet that traps focus and returns it, and the map text stays readable', async ({ page }) => {
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    const size = await node(page, '웹 기초').locator('text').first().evaluate((el) => el.getBoundingClientRect().height)
    expect(size).toBeGreaterThan(9)
    const course = page.getByRole('button', { name: /^웹 해킹/ })
    await expect(course).toBeInViewport({ ratio: 1 })
    await course.click()
    const sheet = page.getByRole('dialog', { name: '웹 해킹' })
    await expect(sheet).toBeVisible()
    expect(await sheet.evaluate((el) => el.matches(':modal'))).toBe(true)
    for (let i = 0; i < 40; i++) await page.keyboard.press('Tab')
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('dialog')))).toBe(true)
    // Moving to a prerequisite inside the sheet keeps focus in the sheet, on the new course.
    await sheet.getByRole('button', { name: '웹 기초' }).click()
    await expect(page.getByRole('dialog', { name: '웹 기초' })).toBeVisible()
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('dialog')))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(course).toBeFocused() // the node that opened it, not the one the sheet moved to
  })

  test('Escape clears a track highlight when no sheet is open', async ({ page }) => {
    await page.goto('/study')
    await page.getByRole('button', { name: /^보안 분야/ }).click()
    await expect(page.locator('.rm-node.rm-dim').first()).toBeAttached()
    await page.keyboard.press('Escape')
    await expect(page.locator('.rm-node.rm-dim')).toHaveCount(0)
  })
})

for (const [width, height] of [[768, 600], [1024, 768]]) test.describe(`${width}px`, () => {
  test.use({ viewport: { width, height }, reducedMotion: 'reduce' })

  test('"전체" fits the whole map in the container, no node is cut off', async ({ page }) => {
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await page.getByRole('button', { name: '전체 보기', exact: true }).click()
    await page.waitForTimeout(200)
    const svg = await page.locator('.rm-svg').boundingBox()
    for (const b of await page.locator('.rm-node').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom } }))) {
      expect(b.l).toBeGreaterThanOrEqual(svg.x - 1)
      expect(b.r).toBeLessThanOrEqual(svg.x + svg.width + 1)
      expect(b.t).toBeGreaterThanOrEqual(svg.y - 1)
      expect(b.b).toBeLessThanOrEqual(svg.y + svg.height + 1)
    }
  })
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

  test('the map tab (the tree on a phone) is the default, and the list is the other tab instead of a repeat', async ({ page }) => {
    await page.goto('/study')
    await expect(page.getByTestId('roadmap-tree')).toBeVisible()
    await expect(page.locator('#main-content .study-card').first()).toBeHidden()
    await page.getByRole('tab', { name: '과목 목록', exact: true }).click()
    await expect(page.locator('#main-content .study-card').first()).toBeVisible()
    await expect(page.getByTestId('roadmap-tree')).toHaveCount(0)
    await page.getByRole('tab', { name: '지도', exact: true }).click()
    await expect(page.getByTestId('roadmap-tree')).toBeVisible()
    await expect(page.locator('.study-hub-track[aria-labelledby="study-track-security-deep"]')).toBeHidden()
    await expect(page.locator('#main-content .study-card').first()).toBeHidden()
    await expect(page.getByText('로그인하면 내 진도가 표시돼요')).toBeVisible()
    await expect(page.locator('.rm-svg')).toHaveCount(0)
    await expect(page.locator('.rm-row-ring, .rm-rg-bg')).toHaveCount(0) // a guest has no progress to draw
  })

  test('a link to one track opens the list tab even when the map tab is saved', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('coms-study-hub-view', 'map'))
    await page.goto('/study#study-track-security-deep')
    await expect(page.locator('#study-track-security-deep')).toBeVisible()
    await expect(page.getByRole('tab', { name: '과목 목록', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => page.evaluate(() => { const r = document.getElementById('study-track-security-deep').getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight })).toBe(true)
  })

  test('the tree opens a bottom sheet that traps focus, returns it, and nothing scrolls sideways', async ({ page }) => {
    await page.goto('/study')
    await expect(page.getByTestId('roadmap-tree')).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    const rows = page.locator('.rm-row')
    expect(await rows.count()).toBe(43)
    for (const box of await rows.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right } }))) {
      expect(box.h).toBeGreaterThanOrEqual(44)
      expect(box.right).toBeLessThanOrEqual(391)
    }
    const row = rows.filter({ hasText: '웹 해킹' })
    await row.click()
    const sheet = page.getByRole('dialog', { name: '웹 해킹' })
    await expect(sheet).toBeVisible()
    expect(await sheet.evaluate((el) => el.matches(':modal'))).toBe(true)
    await expect(sheet.getByRole('link', { name: '시작하기' })).toBeVisible()
    for (let i = 0; i < 30; i++) await page.keyboard.press('Tab')
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('dialog')))).toBe(true)
    // The ask button never covers the sheet: the dialog is in the top layer.
    const top = await page.evaluate(() => { const r = document.querySelector('dialog').getBoundingClientRect(); return Boolean(document.elementFromPoint(r.right - 20, r.bottom - 20)?.closest('dialog')) })
    expect(top).toBe(true)
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(row).toBeFocused()
  })

  test('the skip link jumps to the course list', async ({ page }) => {
    await page.goto('/study')
    await page.getByRole('link', { name: '강의 목록으로 이동' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main-content .study-card').first()).toBeVisible()
  })
})

test.describe('first-sight reveal', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('reduced motion shows every node at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await expect(page.locator('.rm-vp.rm-pre')).toHaveCount(0)
    await expect.poll(() => page.locator('.rm-node').evaluateAll((els) => els.every((el) => el.getAnimations().length === 0 && getComputedStyle(el).opacity === '1'))).toBe(true)
  })

  test('with motion every node ends visible and clickable, and a reload in the same session does not replay it', async ({ page }) => {
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await revealSettled(page)
    await expect.poll(() => page.locator('.rm-node').evaluateAll((els) => els.every((el) => getComputedStyle(el).opacity === '1'))).toBe(true)
    await page.getByRole('button', { name: /^보안 분야/ }).click()
    await expect(page.locator('.rm-node.rm-dim').first()).toBeAttached()
    expect(await page.evaluate(() => sessionStorage.getItem('coms.studymap.revealed:v1'))).toBe('1')
    await page.reload()
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    expect(await page.locator('.rm-node').first().evaluate((el) => el.getAnimations().length)).toBe(0)
    expect(await page.locator('.rm-vp.rm-pre').count()).toBe(0)
  })
})

test.describe('study tabs', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('arrow keys move between the tabs, the choice is remembered, and the map stage ends inside the first screen', async ({ page }) => {
    await page.goto('/study')
    const map = page.getByRole('tab', { name: '지도', exact: true })
    await expect(page.locator('.rm-stage')).toBeVisible()
    await revealSettled(page)
    const box = await page.locator('.rm-stage').boundingBox()
    expect(box.y + box.height).toBeLessThanOrEqual(900)
    await map.focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('tab', { name: '과목 목록', exact: true })).toBeFocused()
    await expect(page.locator('#main-content .study-card').first()).toBeVisible()
    await expect(page.locator('.rm-stage')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('tab', { name: '과목 목록', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: '과목 목록', exact: true }).focus()
    await page.keyboard.press('Home')
    await expect(map).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByRole('tab', { name: '과목 목록', exact: true })).toBeFocused()
    await page.keyboard.press('End')
    await expect(page.getByRole('tab', { name: '과목 목록', exact: true })).toBeFocused()
  })

  test('leaving the map mid-reveal and coming back leaves every node fully visible', async ({ page }) => {
    await page.goto('/study')
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await page.waitForTimeout(200) // inside the 1.6s reveal
    await page.getByRole('tab', { name: '과목 목록', exact: true }).click()
    await expect(page.locator('.rm-stage')).toHaveCount(0)
    await page.getByRole('tab', { name: '지도', exact: true }).click()
    await expect(page.locator('.rm-node.rm-course')).toHaveCount(43)
    await revealSettled(page)
    await expect.poll(() => page.locator('.rm-node').evaluateAll((els) => els.every((el) => getComputedStyle(el).opacity === '1'))).toBe(true)
  })
})

test.describe('first screen', () => {
  for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720]]) {
    test(`the whole map stage ends inside a ${width}x${height} first screen`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/study')
      await expect(page.locator('.rm-stage')).toBeVisible()
      await revealSettled(page)
      const box = await page.locator('.rm-stage').boundingBox()
      expect(box.y + box.height).toBeLessThanOrEqual(height)
      expect(box.height).toBeGreaterThanOrEqual(360)
      // The controls moved onto the stage and still work.
      await page.getByRole('button', { name: '확대', exact: true }).click()
      await expect(page.locator('#main-content').getByRole('link', { name: '알고리즘 문제' })).toBeVisible()
    })
  }
})
