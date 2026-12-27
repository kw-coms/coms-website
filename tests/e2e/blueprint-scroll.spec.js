import { expect, test } from '@playwright/test'
import { expectLiteHome, forceLite, mockOptionalApis, trackPageErrors } from './visualSupport.js'
import { STUDIES } from '../../src/pages/study/studies.ts'
import { studyOutline } from '../../src/pages/study/studyOutline.ts'
import { ROADMAP_EDGES } from '../../src/pages/study/roadmap/roadmapData.ts'

// The scroll home of the blueprint theme (blueprint + home layout "scenes"): the club as a set of drawings, a drawn test procedure, and everything readable without motion.
// Shape of the live guest response: a term and a status per item, no calendar date.
const TIMELINE = [
  { id: 11, title: '종강총회 · 에버랜드', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'PLANNED', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 9, title: '아두이노 · 알고리즘 스터디', kind: 'ACTIVITY', categoryName: '스터디', kindLabel: '스터디', resolvedStatus: 'LIVE', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 10, title: '팀 프로젝트', kind: 'ACTIVITY', categoryName: '프로젝트', kindLabel: '프로젝트', resolvedStatus: 'LIVE', dateLabel: '2026 2학기', timelineTerm: '2026 2학기' },
  { id: 8, title: '해커톤 결과 · 시상 공지', kind: 'ACTIVITY', categoryName: '성과', kindLabel: '해커톤', resolvedStatus: 'DONE', dateLabel: '평가 완료 후', timelineTerm: '2026 2학기' },
]
const project = (id, category, description) => ({ id, category, categoryName: category === 'WEBSITE' ? '웹사이트' : '게임', title: `프로젝트 ${id}`, description, eyebrow: 'Tool', madeBy: '최준혁', linkUrl: `https://example.com/p${id}`, displayUrl: `example.com/p${id}`, images: [] })
const PROJECTS = [project(1, 'WEBSITE', '짧은 설명'), project(2, 'WEBSITE', '둘 중 하나를 고르며 개발 언어, 야식, 밈, 세미나 주제의 최종 우승자를 뽑는 COMS 미니게임입니다. 설명이 훨씬 길어서 줄이 여러 개로 나뉩니다.'), project(3, 'GAME', '중간 길이의 설명 문장입니다.')]

const CTF = [
  { id: 'a', number: 1, title: 'A', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'b', number: 2, title: 'B', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'c', number: 3, title: 'C', category: 'CRYPTO', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'd', number: 4, title: 'D', category: 'STEGO', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
  { id: 'e', number: 5, title: 'E', category: 'STEGO', difficulty: 'BEGINNER', points: 100, summary: '', solvedCount: 0, tier: 1 },
]


const setup = async (page, { layout = 'scenes', theme = 'dark' } = {}) => {
  await page.addInitScript(([l, t]) => {
    try {
      localStorage.setItem('kwcoms-appearance-theme:v1', 'blueprint')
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

const spoken = (locator) => locator.evaluate((el) => { const walk = (n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 && n.getAttribute('aria-hidden') !== 'true' ? [...n.childNodes].map(walk).join('') : ''); return walk(el) })

test('blueprint + scenes renders its own scroll home; the other theme homes are untouched', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-scroll')).toHaveCount(0)
  // Wide screen with motion: the key plan replaces the sheet index; one button per region plus the whole sheet.
  await expect(page.getByRole('complementary', { name: '도면 위치' }).getByRole('button')).toHaveCount(8)
  for (const name of ['지금', '활동 일정', '부원 작품', '시험 절차', '배울 것', '함께하려면']) await expect(page.getByRole('heading', { level: 2, name })).toBeAttached()
})

test('the introduction and both buttons are readable on the first frame, before the drawing is finished', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'commit' })
  const h1 = page.locator('.bp-scroll h1')
  await expect(h1).toBeVisible()
  await expect(page.getByRole('link', { name: /지원하기|모집 알림 받기/ }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: '활동 둘러보기' }).first()).toBeVisible()
  // Not hidden or faded by the opening: full opacity while the construction lines are still being drawn.
  const opacity = await page.evaluate(() => {
    const out = []
    for (const el of [document.querySelector('.bp-scroll h1'), document.querySelector('.bp-cover .bp-actions')]) for (let n = el; n && !n.classList.contains('bp-scroll'); n = n.parentElement) out.push(Number(getComputedStyle(n).opacity))
    return Math.min(...out)
  })
  expect(opacity).toBe(1)
})

test('no sideways overflow at 390, and nothing is hidden under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.bp-scroll h1')).toBeVisible()
  await expect(page.locator('.bp-scroll')).not.toHaveAttribute('data-motion', 'on')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await expect(page.locator('#bp-club .bp-rows > li')).toHaveCount(TIMELINE.length)
  // Under reduced motion every stroke is complete: no dash offset left on a drawn path.
  const hidden = await page.evaluate(() => [...document.querySelectorAll('.bp-scroll .bp-d, .bp-glyph__line')].filter((el) => getComputedStyle(el).strokeDashoffset !== '0px' && getComputedStyle(el).strokeDasharray !== 'none').length)
  expect(hidden).toBe(0)
  await expect(page.locator('#bp-try a[href="/study/algorithms"]')).toBeAttached()
})

test('the test-procedure region is drawn, not an app: three steps and one real link, no editor', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('#bp-try').scrollIntoViewIfNeeded()
  await expect(page.getByRole('heading', { level: 2, name: '시험 절차' })).toBeVisible()
  await expect(page.getByRole('list', { name: '시험 절차' }).getByRole('listitem')).toHaveText([/제출/, /격리 실행/, /케이스 판정/])
  await expect(page.locator('#bp-try').getByRole('link', { name: /알고리즘 문제/ })).toHaveAttribute('href', '/study/algorithms')
  await expect(page.locator('.bp-scroll textarea, .bp-scroll [role="textbox"], .bp-scroll iframe')).toHaveCount(0)
})

test('every region heading is complete once the camera rests on it, light and dark', async ({ page }) => {
  for (const theme of ['dark', 'light']) {
    await setup(page, { theme })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.locator('.bp-scroll')).toHaveAttribute('data-motion', 'on')
    await expect(page.locator('.bp-runway')).toBeVisible()
    for (const [no, id] of [['A-01', 'bp-now'], ['A-02', 'bp-club'], ['A-03', 'bp-apps'], ['A-04', 'bp-try'], ['A-05', 'bp-learn'], ['A-06', 'bp-join']]) {
      await page.getByRole('button', { name: new RegExp(`${no} .* 영역으로 이동`) }).click()
      await expect(page.locator(`#${id}[data-cur]`)).toHaveCount(1, { timeout: 8000 })
      await page.waitForTimeout(900)
      const state = await page.evaluate((i) => {
        const h = document.querySelector(`#${i} h2`)
        const paper = document.getElementById(i).querySelector('.bp-region__paper')
        const hb = h.getBoundingClientRect()
        const pb = paper.getBoundingClientRect()
        return { clipped: h.scrollWidth > h.clientWidth + 1, inside: hb.left >= pb.left && hb.right <= pb.right, onScreen: hb.top >= 0 && hb.bottom <= window.innerHeight && hb.left >= 0 && hb.right <= window.innerWidth }
      }, id)
      expect(state.clipped, `${theme} ${id} heading clipped`).toBe(false)
      expect(state.inside, `${theme} ${id} heading outside the region`).toBe(true)
      expect(state.onScreen, `${theme} ${id} heading not in view`).toBe(true)
    }
  }
})

test('the home is one master sheet: cover first, the camera follows scroll and focus, the stamp lands at the end', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-runway')).toBeVisible()
  // Start close enough to read and interact with the cover. The overview is still the last stop.
  await expect(page.locator('#bp-cover[data-cur]')).toHaveCount(1)
  await expect(page.locator('.bp-hud__ref')).toContainText('A-00')
  await expect(page.locator('.bp-cover__identity')).toBeInViewport()
  await expect(page.getByRole('link', { name: /지원하기|모집 알림 받기/ }).first()).toBeInViewport()
  // Every region is in the DOM in reading order, each with a heading.
  const ids = await page.locator('.bp-region').evaluateAll((els) => els.map((e) => e.id))
  expect(ids).toEqual(['bp-cover', 'bp-now', 'bp-club', 'bp-apps', 'bp-try', 'bp-learn', 'bp-join'])
  // Keyboard focus moving into a region brings the camera there.
  await page.locator('#bp-apps a').first().focus()
  await expect(page.locator('#bp-apps[data-cur]')).toHaveCount(1, { timeout: 8000 })
  await expect(page.locator('.bp-hud__ref')).toContainText('A-03')
  // The key plan jumps; the route's end is the whole sheet again with the approval stamp.
  await page.getByRole('button', { name: /A-06 .* 영역으로 이동/ }).click()
  await expect(page.locator('#bp-join[data-cur]')).toHaveCount(1, { timeout: 8000 })
  await page.evaluate(() => { const rw = document.querySelector('.bp-runway'); const st = document.querySelector('.bp-stage'); window.scrollTo(0, window.scrollY + rw.getBoundingClientRect().bottom - st.offsetHeight - parseFloat(getComputedStyle(st).top) - 4) })
  await expect(page.locator('.bp-board[data-stamp]')).toHaveCount(1, { timeout: 8000 })
  await expect(page.locator('.bp-hud__ref')).toContainText('전체 도면')
  // The HUD updates halfway through the pan. Wait for the full sheet to settle.
  await expect.poll(async () => {
    const board = await page.locator('.bp-board').boundingBox()
    return Math.max(-board.x - 1, board.x + board.width - 1442, board.y + board.height - 902)
  }).toBeLessThanOrEqual(0)
})

test('without the camera (phone, reduced motion) the regions are separate sheets, each with a grid reference and a key plan', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.bp-runway')).toHaveCount(0)
  await expect(page.locator('.bp-sheet')).toHaveCount(7)
  await expect(page.locator('.bp-sheet .bp-keyplan')).toHaveCount(7)
  await expect(page.locator('.bp-sheet .bp-ref')).toHaveCount(7)
  await expect(page.locator('#bp-now .bp-ref')).toHaveText(/^[A-H]\d/)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-runway')).toHaveCount(0)
  await expect(page.locator('.bp-sheet')).toHaveCount(7)
})

test('with a guest-shaped response every sheet is drawn from the same data', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-scroll h1')).toBeVisible()
  // A-02: one row per item; undated items put the status on the axis rather than inventing dates.
  await expect(page.locator('#bp-club .bp-rows > li')).toHaveCount(TIMELINE.length)
  await expect(page.locator('#bp-club .bp-sched')).toHaveAttribute('data-mode', 'lane')
  for (const text of await page.locator('#bp-club .bp-rows > li').allInnerTexts()) expect(text).toMatch(/진행 중|예정|마침/)
  // A-03: one stack per kind (web, game), one plate per app in it, one list entry per app.
  await expect(page.locator('#bp-apps g.bp-plate')).toHaveCount(2)
  await expect(page.locator('#bp-apps .bp-plate__top')).toHaveCount(PROJECTS.length)
  await expect(page.locator('#bp-apps .bp-parts > li')).toHaveCount(PROJECTS.length)
  // A-05: the wiring has exactly the roadmap's edges and one link per study.
  await expect(page.locator('#bp-learn .bp-wire__edge')).toHaveCount(ROADMAP_EDGES.length)
  await expect(page.locator('#bp-learn .bp-tracks a')).toHaveCount(STUDIES.length)
  // The facts band shows what its sources hold.
  const item = (label) => page.locator('.bp-figures li', { hasText: label })
  expect((await spoken(item('CTF 문제').locator('.bp-figures__n'))).replace(/,/g, '')).toBe(String(CTF.length))
  expect((await spoken(item('부원 앱').locator('.bp-figures__n'))).replace(/,/g, '')).toBe(String(PROJECTS.length))
  expect((await spoken(item('스터디 트랙').locator('.bp-figures__n'))).replace(/,/g, '')).toBe(String(STUDIES.length))
  await expect(item('스터디 트랙').locator('small')).toHaveText(`${STUDIES.reduce((n, t) => n + (studyOutline[t.id]?.length ?? 0), 0)}개 단원`)
  // The cover says the founding year and the anniversary computed from it, and its printed dimensions are the drawing's own.
  await expect(page.locator('.bp-mark__notes')).toContainText(`1969년 · ${new Date().getFullYear() - 1969}주년`)
  await expect(page.locator('.bp-mark__dims')).toContainText('높이 200')
})

test('with dated items the schedule is drawn to scale on a real date axis', async ({ page }) => {
  await setup(page)
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: [
    { id: 1, title: '개강 총회', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'DONE', eventDate: '2026-09-01', timelineTerm: '2026 2학기' },
    { id: 2, title: '중간 발표', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'DONE', eventDate: '2026-10-31', timelineTerm: '2026 2학기' },
    { id: 3, title: '종강총회', kind: 'ACTIVITY', categoryName: '행사', kindLabel: '행사', resolvedStatus: 'PLANNED', eventDate: '2026-12-21', timelineTerm: '2026 2학기' },
  ] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('#bp-club .bp-sched')).toHaveAttribute('data-mode', 'date')
  const left = await page.locator('#bp-club .bp-track__pt').evaluateAll((els) => els.map((el) => parseFloat(el.style.left))).then((v) => v.sort((a, b) => a - b))
  const span = Date.parse('2026-12-21') - Date.parse('2026-09-01')
  expect(left[0]).toBeCloseTo(0, 1)
  expect(left[1]).toBeCloseTo(((Date.parse('2026-10-31') - Date.parse('2026-09-01')) / span) * 100, 1)
  expect(left[2]).toBeCloseTo(100, 1)
})

// The kit's optional blocks: present -> one more region (A-07, revision history, notes, reference photos) and sponsors in the title block;
// absent -> nothing of them in the DOM and the key plan keeps its seven cells.
const BLOCKS = {
  '**/api/albums': [{ id: 7, title: '봄 MT', description: null, activityId: null, publicAlbum: true, photoCount: 12, coverPhotoId: 71, createdAt: '2026-04-01T00:00:00Z', groupId: null, groupName: null, eventDate: '2026-04-01' }],
  '**/api/records': { records: [{ id: 1, title: '교내 해커톤 대상', category: 'HACKATHON', awardedOn: '2026-05-01', award: '대상', medal: 'GOLD', members: [], status: 'APPROVED' }], stats: { total: 4, thisYear: 1, gold: 1, silver: 0, bronze: 0 } },
  '**/api/cohorts': [{ generation: '19기', year: 2019, members: 8, projects: 1, studyGroups: 0, events: null, awards: 0, hasCover: false, coverRev: null, summary: null }, { generation: '60기', year: 2026, members: 20, projects: 2, studyGroups: 1, events: 3, awards: 1, hasCover: false, coverRev: null, summary: null }],
  '**/api/hackathon/events': [{ id: 3, title: '2026 가을 해커톤', year: 2026, semester: 2, open: true, allowGuestReviews: false, startsAt: null, endsAt: null, status: 'IN_PROGRESS', resultsPublished: false, theme: 'x', projectCount: 2 }],
  '**/api/sponsors': [{ id: 1, name: '골드', color: null, description: null, sortOrder: 0, sponsors: [{ id: 9, name: 'ACME 후원', tierId: 1, logoUrl: null, linkUrl: 'https://acme.example', description: null, sinceDate: null, untilDate: null, anonymous: false }] }],
  '**/api/notices': [{ id: 5, title: '정기 모임 안내', content: 'x', createdAt: '2026-12-01T09:00:00', pinned: true }],
}

test('with the optional blocks present the sheet gains a revision-history region, notes, photos and sponsors', async ({ page }) => {
  await setup(page)
  for (const [url, json] of Object.entries(BLOCKS)) await page.route(url, (route) => route.fulfill({ json }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-region')).toHaveCount(8)
  await expect(page.locator('#bp-notes')).toBeAttached()
  await expect(page.locator('.bp-keymap button:not(.bp-keymap__all)')).toHaveCount(8)
  await expect(page.locator('#bp-notes .bp-revs tbody tr')).toHaveCount(3)
  await expect(page.locator('#bp-notes .bp-revs')).toContainText('19기부터 60기까지')
  await expect(page.locator('#bp-notes .bp-revs')).toContainText('2026 가을 해커톤')
  await expect(page.locator('#bp-notes .bp-gnotes li')).toHaveCount(1)
  await expect(page.locator('#bp-notes .bp-refphotos img')).toHaveAttribute('src', /\/api\/albums\/photos\/71\/thumb/)
  await expect(page.locator('.bp-tb__approved')).toContainText('ACME 후원')
})

test('with every optional block empty none of them is in the DOM and the key plan keeps seven cells', async ({ page }) => {
  await setup(page)
  for (const url of Object.keys(BLOCKS)) await page.route(url, (route) => route.fulfill({ json: url.includes('records') ? { records: [], stats: { total: 0, thisYear: 0, gold: 0, silver: 0, bronze: 0 } } : [] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.bp-scroll h1')).toBeVisible()
  await expect(page.locator('.bp-region')).toHaveCount(7)
  await expect(page.locator('#bp-notes, .bp-revs, .bp-gnotes, .bp-refphotos, .bp-tb__approved')).toHaveCount(0)
  await expect(page.locator('.bp-keymap button:not(.bp-keymap__all)')).toHaveCount(7)
})

const notice = (id) => ({ id, title: `공지 ${id}`, content: 'x', createdAt: `2026-12-0${id}T09:00:00`, pinned: true })
const album = (id) => ({ ...BLOCKS['**/api/albums'][0], id, title: `앨범 ${id}`, coverPhotoId: 70 + id })
const withBlocks = async (page, over) => {
  await setup(page)
  for (const [url, json] of Object.entries({ ...BLOCKS, ...over })) await page.route(url, (route) => route.fulfill({ json }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('#bp-notes')).toBeAttached()
}

test('the notes are numbered from 1 in order, for however many notices are shown', async ({ page }) => {
  // The block shows at most two notices, so four supplied still number 1, 2.
  for (const [supplied, count] of [[1, 1], [4, 2]]) {
    await withBlocks(page, { '**/api/notices': Array.from({ length: supplied }, (_, k) => notice(k + 1)) })
    const items = page.locator('#bp-notes .bp-gnotes li')
    await expect(items).toHaveCount(count)
    // The numbers are a CSS counter: one list, every item counting once and shown, so n items read 1. .. n. whatever their ids.
    const counted = await items.evaluateAll((els) => ({
      reset: getComputedStyle(els[0].parentElement).counterReset,
      one: els.every((el) => getComputedStyle(el).counterIncrement === 'bp-note 1' && getComputedStyle(el).display !== 'none' && getComputedStyle(el, '::before').content.includes('counter(bp-note)')),
      siblings: els.every((el) => el.parentElement === els[0].parentElement),
    }))
    expect(counted).toEqual({ reset: 'bp-note 0', one: true, siblings: true })
    await page.unroute('**/api/notices')
  }
})

test('exactly one reference photo keeps its title as a caption; two photos have none', async ({ page }) => {
  await withBlocks(page, {})
  await expect(page.locator('#bp-notes .bp-refphotos--one')).toHaveCount(1)
  await expect(page.locator('#bp-notes .bp-refphotos li')).toHaveCount(1)
  await expect(page.locator('#bp-notes .bp-refphotos__t')).toHaveText('봄 MT')
  await page.unroute('**/api/albums')
  await page.route('**/api/albums', (route) => route.fulfill({ json: [album(1), album(2)] }))
  await page.reload()
  await expect(page.locator('#bp-notes .bp-refphotos li')).toHaveCount(2)
  await expect(page.locator('#bp-notes .bp-refphotos--one, #bp-notes .bp-refphotos__t')).toHaveCount(0)
})

test('the key plan keeps clear of the reference photos', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 840 })
  await setup(page)
  for (const [url, json] of Object.entries({ ...BLOCKS, '**/api/albums': [1, 2, 3, 4, 5, 6].map(album), '**/api/notices': [1, 2, 3, 4].map(notice) })) await page.route(url, (route) => route.fulfill({ json }))
  await page.goto('/')
  await page.getByRole('button', { name: /A-07 .* 영역으로 이동/ }).click()
  await expect(page.locator('#bp-notes[data-cur]')).toHaveCount(1, { timeout: 8000 })
  await page.waitForTimeout(900)
  const gap = await page.evaluate(() => {
    const k = document.querySelector('.bp-keymap').getBoundingClientRect()
    return Math.min(...[...document.querySelectorAll('#bp-notes .bp-refphotos li a')].map((a) => { const r = a.getBoundingClientRect(); return r.left < k.right && r.right > k.left ? k.top - r.bottom : Infinity }))
  })
  expect(gap).toBeGreaterThan(0)
})

test('on a phone the ask button is the 44px icon in the top bar, as in the default theme', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.coms-ask-trigger')).toBeHidden()
  const [ask, search] = [await page.getByRole('button', { name: '질문하기' }).boundingBox(), await page.getByRole('button', { name: '빠른 이동 열기' }).boundingBox()]
  expect([ask.width, ask.height]).toEqual([44, 44])
  expect([ask.x + ask.width, ask.y]).toEqual([search.x, search.y])
})

// Lite look (effects off): the page must still be a finished composition at both sizes, with no page error.
for (const [size, view] of [['desktop', { width: 1440, height: 900 }], ['tablet', { width: 800, height: 1000 }], ['phone', { width: 390, height: 844 }]]) {
  test(`lite look keeps every section readable on blueprint (${size})`, async ({ page }) => {
    const errors = trackPageErrors(page)
    await setup(page)
    await forceLite(page)
    await page.setViewportSize(view)
    await page.goto('/')
    await expectLiteHome(page)

    expect(errors).toEqual([])
  })
}
