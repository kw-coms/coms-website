import { expect, test } from '@playwright/test'
import { expectLiteHome, forceLite, mockOptionalApis, trackPageErrors } from './visualSupport.js'

// The scroll home of the retro theme (retro + home layout "scenes"): one desktop that stays on screen: icons, windows, a taskbar; scrolling is a guided tour, a judge that
// really runs, and everything readable and in place without motion.
const TIMELINE = [
  { id: 11, title: '종강총회 · 에버랜드', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'PLANNED', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 9, title: '아두이노 · 알고리즘 스터디', kind: 'ACTIVITY', categoryName: '스터디', kindLabel: '스터디', resolvedStatus: 'LIVE', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 10, title: '팀 프로젝트', kind: 'ACTIVITY', categoryName: '프로젝트', kindLabel: '프로젝트', resolvedStatus: 'LIVE', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 8, title: '해커톤 결과 · 시상 공지', kind: 'ACTIVITY', categoryName: '성과', kindLabel: '해커톤', resolvedStatus: 'DONE', dateLabel: '평가 완료 후', timelineTerm: '2026 2학기' },
]
const project = (id, category, description) => ({ id, category, categoryName: category === 'WEBSITE' ? '웹사이트' : '게임', title: `프로젝트 ${id}`, description, eyebrow: 'Tool', madeBy: '최준혁', linkUrl: `https://example.com/p${id}`, displayUrl: `example.com/p${id}`, images: [] })
const PROJECTS = [project(1, 'WEBSITE', '짧은 설명'), project(2, 'WEBSITE', '둘 중 하나를 고르며 개발 언어, 야식, 밈, 세미나 주제의 최종 우승자를 뽑는 COMS 미니게임입니다.'), project(3, 'GAME', '중간 길이의 설명 문장입니다.')]
const CTF = [
  { id: 'a', number: 1, title: 'A', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'c', number: 3, title: 'C', category: 'CRYPTO', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
]

const setup = async (page, { layout = 'scenes', theme = 'dark' } = {}) => {
  await page.addInitScript(([l, t]) => {
    try {
      localStorage.setItem('kwcoms-appearance-theme:v1', 'retro')
      localStorage.setItem('kwcoms-home-layout:v1', l)
      localStorage.setItem('kwcoms-theme-mode:v2', t)
      localStorage.setItem('kwcoms-intro-style:v1', 'off')
      sessionStorage.setItem('coms.intro.played:v1', '1')
    } catch { /* sandboxed judge frame has no storage */ }
  }, [layout, theme])
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: {} }))
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: TIMELINE }))
  await page.route('**/api/club-projects', (route) => route.fulfill({ json: PROJECTS }))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: CTF }))
}

test.use({ serviceWorkers: 'block' })

const tourTo = (page, step) => page.evaluate((k) => { const t = document.querySelector('.rs-track'); const range = t.offsetHeight - innerHeight; scrollTo(0, t.getBoundingClientRect().top + scrollY + ((k + 0.5) / 6) * range) }, step)
const state = (page, id) => page.locator(`#${id}`).getAttribute('data-state')

test('retro + scenes renders its own desktop home; compact keeps the compact one', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rs-scroll[data-mode="desk"] h1')).toBeVisible()
  await expect(page.locator('.cine-root')).toHaveCount(0)
  await expect(page.locator('.rs-icons a[data-icon]')).toHaveCount(6)
  const compact = await page.context().newPage()
  await setup(compact, { layout: 'compact' })
  await compact.goto('/')
  await expect(compact.locator('.rs-scroll')).toHaveCount(0)
})

test('the intro and both buttons are there from the first frame; the welcome window is open; the stage is pinned', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('.rs-scroll')).toHaveAttribute('data-motion', 'on')
  const first = await page.evaluate(() => [...document.querySelectorAll('.rs-welcome h1, .rs-welcome .rs-actions')].map((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity, getComputedStyle(el).clipPath]))
  expect(first.length).toBe(2)
  for (const [name, opacity, clip] of first) { expect(name).toBe('none'); expect(opacity).toBe('1'); expect(clip).toBe('none') }
  await expect(page.getByRole('link', { name: '지원하기' }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: '활동 둘러보기' })).toBeVisible()
  expect(await state(page, 'rs-welcome')).toBe('open')
  expect(await state(page, 'rs-now')).toBe('closed')
  // the stage stays on screen while the track scrolls
  await tourTo(page, 3)
  const top = await page.locator('.rs-stage').evaluate((el) => Math.round(el.getBoundingClientRect().top))
  expect(top).toBe(0)
})

test('scrolling is a guided tour: windows open one after another, older ones go to the taskbar, scrolling back closes them; the judge is not part of it', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rs-scroll[data-mode="desk"] h1')).toBeVisible()
  await tourTo(page, 1)
  await expect.poll(() => state(page, 'rs-now')).toBe('open')
  await tourTo(page, 4)
  await expect.poll(() => state(page, 'rs-learn')).toBe('open')
  expect(await state(page, 'rs-now')).toBe('min')
  expect(await state(page, 'rs-join')).toBe('closed')
  await expect(page.locator('.rs-tasks button', { hasText: '지금' })).toBeVisible()
  for (const step of [0, 1, 2, 3, 4, 5]) { await tourTo(page, step); await page.waitForTimeout(100); expect(await state(page, 'rs-try')).toBe('closed') }
  await expect(page.locator('.rs-judge .lj-src')).toHaveCount(0)
  await tourTo(page, 0)
  await expect.poll(() => state(page, 'rs-learn')).toBe('closed')
  // all window content stays in the page, in reading order, with its heading
  for (const name of ['지금', '활동', '부원 앱', '직접 풀어 보기', '배울 것', '함께하려면']) await expect(page.getByRole('heading', { level: 2, name })).toBeAttached()
})

test('JUDGE.EXE opens only from its icon, loads then, shows readable code, and really judges', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rs-scroll[data-mode="desk"] h1')).toBeVisible()
  expect(await state(page, 'rs-try')).toBe('closed')
  await page.locator('.rs-icons a[data-icon="rs-try"]').click()
  expect(await state(page, 'rs-try')).toBe('open')
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  await expect(editor).toBeVisible()
  expect(await page.locator('.rs-judge .lj-hl').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(13)
  expect((await page.locator('#rs-try').boundingBox()).width).toBeGreaterThan(900)
  await expect(page.locator('.rs-case[data-c="ok"]')).toHaveCount(0)
  await page.getByRole('button', { name: /^제출/ }).click()
  await expect(page.locator('.rs-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 25000 })
  await expect(page.locator('.rs-scroll')).toHaveAttribute('data-judge', 'ac')
  await expect(page.locator('.rs-tasks button', { hasText: '채점기' })).toBeVisible()
})

test('the study window is a two-pane help viewer: contents left, one topic right, one real link to the problems', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('.rs-icons a[data-icon="rs-learn"]').click()
  const buttons = page.locator('#rs-learn .rs-help__tree button')
  await expect(buttons.first()).toBeVisible()
  await buttons.nth(1).click()
  await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#rs-learn .rs-help__page .rs-help__k')).toHaveText(await buttons.nth(1).locator('strong').innerText())
  await expect(page.locator('#rs-learn a[href="/study/algorithms"]')).toBeVisible()
})

test('icons open windows; windows can be focused, minimised from the taskbar, closed with Escape, and focus returns to the icon', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('#rs-club .rs-files ol > li')).toHaveCount(TIMELINE.length)
  const icon = page.locator('.rs-icons a[data-icon="rs-club"]')
  await icon.click()
  expect(await state(page, 'rs-club')).toBe('open')
  await expect(page.locator('#rs-club')).toHaveAttribute('data-focus', 'true')
  await page.locator('.rs-icons a[data-icon="rs-apps"]').click()
  await expect(page.locator('#rs-apps')).toHaveAttribute('data-focus', 'true')
  const zClub = await page.locator('#rs-club').evaluate((el) => Number(getComputedStyle(el).zIndex))
  const zApps = await page.locator('#rs-apps').evaluate((el) => Number(getComputedStyle(el).zIndex))
  expect(zApps).toBeGreaterThan(zClub)
  // moving focus into the older window brings it to the front
  await page.locator('#rs-club h2').focus()
  await expect(page.locator('#rs-club')).toHaveAttribute('data-focus', 'true')
  // taskbar: pressing the focused window's button minimises it, pressing again restores it
  const task = page.locator('.rs-tasks button', { hasText: '활동' })
  await task.click()
  expect(await state(page, 'rs-club')).toBe('min')
  await task.click()
  expect(await state(page, 'rs-club')).toBe('open')
  // Escape closes the focused window and focus returns to its icon
  await page.locator('#rs-club h2').focus()
  await page.keyboard.press('Escape')
  expect(await state(page, 'rs-club')).toBe('closed')
  await expect(icon).toBeFocused()
  // moving focus into a closed window opens it
  await page.locator('#rs-club .rs-win__bar a').focus()
  expect(await state(page, 'rs-club')).toBe('open')
})

test('dragging a window by its title bar moves it for good, and never stops the page from scrolling', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('.rs-icons a[data-icon="rs-club"]').click()
  await expect(page.locator('#rs-club .rs-files ol > li')).toHaveCount(TIMELINE.length)
  const bar = page.locator('#rs-club .rs-win__bar')
  const win = page.locator('#rs-club')
  await expect.poll(async () => (await win.boundingBox()).width).toBeGreaterThan(300)
  const start = await win.boundingBox()
  const at = await bar.boundingBox()
  await page.mouse.move(at.x + 200, at.y + 15)
  await page.mouse.down()
  await page.mouse.move(at.x + 260, at.y + 75, { steps: 5 })
  await page.mouse.wheel(0, 300)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
  await page.mouse.up()
  const moved = await win.boundingBox()
  expect(Math.round(moved.x - start.x)).toBeGreaterThan(30)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await expect(page.locator('#rs-club .rs-win__bar a[href="/activities"]')).toBeVisible()
})

test('no sideways overflow at 390 and nothing is hidden under reduced motion; phones get the short judge example', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.rs-scroll h1')).toBeVisible()
  await expect(page.locator('.rs-scroll')).toHaveAttribute('data-mode', 'flow')
  await expect(page.locator('.rs-scroll')).not.toHaveAttribute('data-motion', 'on')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  for (const name of ['지금', '활동', '부원 앱', '직접 풀어 보기', '배울 것', '함께하려면']) await expect(page.getByRole('heading', { level: 2, name })).toBeAttached()
  await expect(page.locator('#rs-club .rs-files ol > li')).toHaveCount(TIMELINE.length)
  await expect(page.locator('.rs-judge[data-compact]').getByRole('link', { name: '문제 열기' })).toBeVisible()
  await expect(page.locator('.rs-cases')).toHaveCount(0)
  for (const o of await page.locator('.rs-win').evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity))) expect(o).toBe('1')
})

test('wide screens under reduced motion get the plain column, not the pinned desk, and the judge loads on approach', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rs-scroll')).toHaveAttribute('data-mode', 'flow')
  expect(await page.locator('.rs-stage').evaluate((el) => getComputedStyle(el).position)).not.toBe('sticky')
  await expect(page.locator('.rs-judge .lj-src')).toHaveCount(0)
  await page.locator('#rs-try').scrollIntoViewIfNeeded()
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  await expect(editor).toBeVisible()
  await expect(page.locator('.rs-case[data-c="ok"]')).toHaveCount(0)
  await page.getByRole('button', { name: /^제출/ }).click()
  await expect(page.locator('.rs-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.rs-case[data-c="ok"]')).toHaveCount(10)
  const code = await editor.inputValue()
  await editor.fill(code.replace('tails[mid] < x', 'tails[mid] <= x'))
  await editor.press('ControlOrMeta+Enter')
  await expect(page.locator('.rs-judge__verdict[data-v="wa"]')).toBeVisible({ timeout: 20000 })
})

test('the start menu holds real links and Escape closes it', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rs-scroll h1')).toBeVisible()
  await page.getByRole('button', { name: '시작', exact: true }).click()
  await expect(page.locator('.rs-startmenu a[href="/recruit"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.rs-startmenu')).toHaveCount(0)
})

test('every activity row and app icon is a real link; ', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('.rs-icons a[data-icon="rs-club"]').click()
  await expect(page.locator('#rs-club .rs-files ol > li')).toHaveCount(TIMELINE.length)
  const hrefs = await page.locator('#rs-club .rs-files ol a').evaluateAll((els) => els.map((el) => el.getAttribute('href')))
  expect(hrefs).toHaveLength(TIMELINE.length)
  for (const h of hrefs) expect(h).toMatch(/^\/activities/)
  await page.locator('.rs-icons a[data-icon="rs-apps"]').click()
  await expect(page.locator('#rs-apps .rs-grid a')).toHaveCount(PROJECTS.length)
  await page.locator('#rs-apps .rs-grid a').nth(1).hover()
  await expect(page.locator('#rs-apps .rs-props h3')).toHaveText('프로젝트 2')
  })

test('on a phone an icon opens its window full screen with a title bar and a close button; Escape and the button close it', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.rs-scroll[data-mode="flow"] h1')).toBeVisible()
  const icon = page.locator('.rs-icons a[data-icon="rs-club"]')
  await icon.click()
  const win = page.locator('#rs-club')
  await expect(win).toHaveAttribute('data-full', 'true')
  const box = await win.boundingBox()
  expect(Math.round(box.width)).toBe(390)
  expect(box.y).toBeLessThan(60)
  await expect(win.getByRole('heading', { level: 2, name: '활동' })).toBeVisible()
  await page.getByRole('button', { name: '활동 창 닫기' }).click()
  await expect(win).not.toHaveAttribute('data-full', 'true')
  await expect(icon).toBeFocused()
  await icon.click()
  await page.keyboard.press('Escape')
  await expect(win).not.toHaveAttribute('data-full', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})

// Optional data windows (HISTORY.TXT, PHOTOS, NOTICE.TXT, a sponsors line): present only with public data; otherwise no icon, window, task or gap.
const OPTIONAL = {
  '**/api/albums': [{ id: 7, title: '봄 MT', description: null, activityId: null, publicAlbum: true, photoCount: 12, coverPhotoId: 71, createdAt: '2026-04-01T00:00:00Z', groupId: null, groupName: null, eventDate: '2026-04-01' }],
  '**/api/records': { records: [{ id: 1, title: '교내 해커톤 대상', category: 'HACKATHON', awardedOn: '2026-05-01', award: '대상', medal: 'GOLD', members: [], status: 'APPROVED' }], stats: { total: 4, thisYear: 1, gold: 1, silver: 0, bronze: 0 } },
  '**/api/cohorts': [{ generation: '19기', year: 2019, members: 8, projects: 1, studyGroups: 0, events: null, awards: 0, hasCover: false, coverRev: null, summary: null }, { generation: '60기', year: 2026, members: 20, projects: 2, studyGroups: 1, events: 3, awards: 1, hasCover: false, coverRev: null, summary: null }],
  '**/api/hackathon/events': [{ id: 3, title: '2026 가을 해커톤', year: 2026, semester: 2, open: true, allowGuestReviews: false, startsAt: null, endsAt: null, status: 'IN_PROGRESS', resultsPublished: false, theme: 'x', projectCount: 2 }],
  '**/api/sponsors': [{ id: 1, name: '골드', color: null, description: null, sortOrder: 0, sponsors: [{ id: 9, name: 'ACME 후원', tierId: 1, logoUrl: null, linkUrl: 'https://acme.example', description: null, sinceDate: null, untilDate: null, anonymous: false }] }],
  '**/api/notices': [{ id: 5, title: '정기 모임 안내', createdAt: '2026-12-01T09:00:00' }],
}
const OPTIONAL_IDS = ['rs-hist', 'rs-photos', 'rs-msg']

test('the optional blocks become icons and windows when the API has data', async ({ page }) => {
  await setup(page)
  for (const [url, json] of Object.entries(OPTIONAL)) await page.route(url, (route) => route.fulfill({ json }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rs-icons a[data-icon]')).toHaveCount(9)
  await expect(page.locator('#rs-sys .rs-post__line a[href="/sponsors"]')).toContainText('ACME 후원')

  await page.locator('.rs-icons a[data-icon="rs-hist"]').click()
  const hist = page.locator('#rs-hist')
  await expect(hist).toHaveAttribute('data-state', 'open')
  await expect(hist).toContainText('19기 – 60기')
  await expect(hist).toContainText('4건')
  await expect(hist.locator('a[href="/hackathon/3"]')).toContainText('2026 가을 해커톤')
  await expect(hist).toContainText('교내 해커톤 대상')

  await page.locator('.rs-icons a[data-icon="rs-photos"]').click()
  const photos = page.locator('#rs-photos')
  await expect(photos).toHaveAttribute('data-state', 'open')
  await expect(photos.locator('a[href="/albums/7"] img')).toHaveAttribute('src', /\/api\/albums\/photos\/71\/thumb/)

  await page.locator('.rs-icons a[data-icon="rs-msg"]').click()
  await expect(page.locator('#rs-msg a[href="/notices/5"]')).toContainText('정기 모임 안내')
  for (const label of ['연혁', '사진', '공지']) await expect(page.locator('.rs-tasks button', { hasText: label })).toHaveCount(1)
})

for (const width of [1440, 1280]) {
  test(`the optional windows open beside the welcome window, never over its headline or buttons at ${width}`, async ({ page }) => {
    await setup(page)
    for (const [url, json] of Object.entries(OPTIONAL)) await page.route(url, (route) => route.fulfill({ json }))
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const covered = ['.rs-welcome h1', '.rs-welcome .rs-actions']
    for (const id of OPTIONAL_IDS) {
      await page.locator(`.rs-icons a[data-icon="${id}"]`).click()
      await expect(page.locator(`#${id}`)).toHaveAttribute('data-state', 'open')
      const hit = await page.evaluate(([win, targets]) => {
        const a = document.getElementById(win).getBoundingClientRect()
        return targets.some((sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top })
      }, [id, covered])
      expect(hit, `${id} at ${width}`).toBe(false)
    }
  })
}

test('on a phone the optional blocks add three icons and three taskbar entries, and none when empty', async ({ page }) => {
  await setup(page)
  for (const [url, json] of Object.entries(OPTIONAL)) await page.route(url, (route) => route.fulfill({ json }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.rs-icons a[data-icon]')).toHaveCount(9)
  await expect(page.locator('.rs-tasks a[data-task]')).toHaveCount(9)
  for (const id of OPTIONAL_IDS) {
    await expect(page.locator(`.rs-icons a[data-icon="${id}"]`)).toHaveCount(1)
    await expect(page.locator(`.rs-tasks a[data-task="${id}"]`)).toHaveCount(1)
  }
})

test('with no public data there is no icon, window, task or sponsors line for the optional blocks', async ({ page }) => {
  await setup(page)
  for (const url of Object.keys(OPTIONAL)) await page.route(url, (route) => route.fulfill(url.includes('records') ? { json: { records: [], stats: { total: 0 } } } : url.includes('albums') ? { status: 500, json: {} } : { json: [] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.rs-scroll[data-mode="desk"] h1')).toBeVisible()
  await expect(page.locator('.rs-icons a[data-icon]')).toHaveCount(6)
  for (const id of OPTIONAL_IDS) {
    await expect(page.locator(`#${id}, [data-icon="${id}"], [data-task="${id}"]`)).toHaveCount(0)
  }
  await expect(page.locator('#rs-sys .rs-post__line a[href="/sponsors"]')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.rs-icons a[data-icon]')).toHaveCount(6)
  await expect(page.locator('.rs-tasks a[data-task]')).toHaveCount(6)
  await expect(page.locator('#rs-hist, #rs-photos, #rs-msg, [data-task="rs-hist"], [data-task="rs-photos"], [data-task="rs-msg"]')).toHaveCount(0)
})

test('on a phone the ask button is in the top bar and the back-to-top button sits above the taskbar', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const bar = page.locator('.rs-taskbar')
  const ask = page.getByRole('button', { name: '질문하기' })
  const top = page.locator('.coms-to-top')
  await expect(bar).toBeVisible()
  await expect(ask).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.coms-ask-trigger')).toBeHidden()
  await page.evaluate(() => window.scrollTo({ top: 1200, behavior: 'instant' }))
  await expect(top).toHaveClass(/is-visible/)
  await expect.poll(async () => {
    const [a, b] = [await top.boundingBox(), await bar.boundingBox()]
    return Math.round(b.y - (a.y + a.height))
  }).toBeGreaterThanOrEqual(4)
  const size = await ask.boundingBox()
  expect(Math.round(size.width)).toBe(44)
  expect(Math.round(size.height)).toBe(44)
})

// Lite look (effects off): the page must still be a finished composition at both sizes, with no page error.
for (const [size, view] of [['desktop', { width: 1440, height: 900 }], ['tablet', { width: 800, height: 1000 }], ['phone', { width: 390, height: 844 }]]) {
  test(`lite look keeps every section readable on retro (${size})`, async ({ page }) => {
    const errors = trackPageErrors(page)
    await setup(page)
    await forceLite(page)
    await page.setViewportSize(view)
    await page.goto('/')
    await expectLiteHome(page)
    if (size !== 'phone') {
      // The welcome window's headline and buttons are on the first screen, not pushed below the wordmark.
      await expect(page.locator('.rs-welcome h1')).toBeInViewport({ ratio: 1 })
      await expect(page.locator('.rs-welcome .rs-btn--go')).toBeInViewport({ ratio: 1 })
    }
    expect(errors).toEqual([])
  })
}

// Reduced motion (full effects mode) takes the same compact flow at 700px and wider.
test('reduced motion keeps the welcome headline and apply button on the first screen', async ({ page }) => {
  const errors = trackPageErrors(page)
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-perf', 'full')
  await expect(page.locator('.rs-scroll')).toHaveAttribute('data-mode', 'flow')
  await expect(page.locator('.rs-welcome h1')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.rs-welcome .rs-btn--go')).toBeInViewport({ ratio: 1 })
  expect(errors).toEqual([])
})
