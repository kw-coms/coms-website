import { expect, test } from '@playwright/test'
import { expectLiteHome, forceLite, mockOptionalApis, trackPageErrors } from './visualSupport.js'
import { STUDIES } from '../../src/pages/study/studies.ts'
import { studyOutline } from '../../src/pages/study/studyOutline.ts'
import { ROADMAP_EDGES, ROADMAP_TRACKS } from '../../src/pages/study/roadmap/roadmapData.ts'

// The scroll home of the folio theme (folio + home layout "scenes"): its own page, one left edge, a code judge that
// really runs in the browser, and everything readable without motion.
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
      localStorage.setItem('kwcoms-appearance-theme:v1', 'folio')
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

// Text as a screen reader gets it: counted numbers repeat their value in a hidden sizer and a visible counter, so drop aria-hidden parts.
const spoken = (locator) => locator.evaluate((el) => { const walk = (n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 && n.getAttribute('aria-hidden') !== 'true' ? [...n.childNodes].map(walk).join('') : ''); return walk(el) })

test('folio + scenes renders its own scroll home; compact keeps the compact one', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  await expect(page.locator('.cine-root')).toHaveCount(0)
  await expect(page.locator('.folio-home')).toHaveCount(0)
  await page.getByRole('button', { name: /화면 설정/ }).first().click()
  await expect(page.locator('[data-home-layout]').first()).toBeVisible()

  const compact = await page.context().newPage()
  await setup(compact, { layout: 'compact' })
  await compact.goto('/')
  await expect(compact.locator('.folio-home h1')).toBeVisible()
  await expect(compact.locator('.fs-scroll')).toHaveCount(0)
})

test('header, every section and the footer share one left edge at 1440 and 1920', async ({ page }) => {
  await setup(page)
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.locator('.fs-scroll h1')).toBeVisible()
    const logo = await page.locator('.apple-global-nav-brand img').first().evaluate((el) => Math.round(el.getBoundingClientRect().left))
    const edges = await page.evaluate(() => {
      const left = (el) => Math.round(el.getBoundingClientRect().left)
      const sel = ['.fs-opening h1', '.fs-index ol', '.fs-section .fs-head', '.fs-section .fs-rule', '.fs-wordmark', 'footer .apple-footer-note']
      return sel.flatMap((s) => [...document.querySelectorAll(s)].map((el) => [s, left(el)]))
    })
    expect(edges.length).toBeGreaterThan(8)
    for (const [selector, x] of edges) expect(x, `${selector} at ${width}`).toBe(logo)
  }
})

test('no sideways overflow at 390, and nothing is hidden under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-scroll')).not.toHaveAttribute('data-motion', 'on')
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over).toBe(0)
  // Finished numbers and every heading are already there without scrolling.
  await expect(page.locator('#fs-club .fs-club__list .fs-rows > li')).toHaveCount(4)
  for (const name of ['지금', '활동과 작품', '직접 풀어 보기', '배울 것', '함께하려면']) await expect(page.getByRole('heading', { level: 2, name })).toBeAttached()
  // Phones get the read-only still with a link to the full feature.
  await expect(page.locator('.fs-judge[data-compact] a[href^="/study/algorithms"]').first()).toBeAttached()
  await expect(page.locator('.fs-judge .lj-src')).toHaveCount(0)
})

test('the judge panel loads on approach, waits for the visitor, then really judges', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-judge .lj-src')).toHaveCount(0)
  await page.locator('#fs-try').scrollIntoViewIfNeeded()
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  await expect(editor).toBeVisible()
  // Nothing runs on its own: no frame, no verdict.
  await expect(page.locator('.fs-judge__frame')).toHaveCount(0)
  await expect(page.locator('.fs-case[data-c="ok"]')).toHaveCount(0)
  await page.getByRole('button', { name: /^제출/ }).click()
  await expect(page.locator('.fs-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.fs-case[data-c="ok"]')).toHaveCount(10)
  // One changed character gives a real wrong answer.
  const code = await editor.inputValue()
  await editor.fill(code.replace('tails[mid] < x', 'tails[mid] <= x'))
  await editor.press('ControlOrMeta+Enter')
  await expect(page.locator('.fs-judge__verdict[data-v="wa"]')).toBeVisible({ timeout: 20000 })
})

test('judge panel: nothing clips or collides at 1440 and 1920, before and after a run', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [1100, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await page.locator('#fs-try').scrollIntoViewIfNeeded()
    await expect(page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })).toBeVisible()
    for (const phase of ['before', 'after']) {
      if (phase === 'after') {
        await page.getByRole('button', { name: /^제출/ }).click()
        await expect(page.locator('.fs-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 20000 })
      }
      const problems = await page.evaluate(() => {
        const out = []
        const ed = document.querySelector('.fs-judge .lj-ed')
        if (ed.scrollWidth > ed.clientWidth + 1) out.push(`editor scrolls sideways: ${ed.scrollWidth} > ${ed.clientWidth}`)
        for (const el of document.querySelectorAll('.fs-judge__panel *, .fs-judge__bar *')) {
          if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') out.push(`clipped: ${el.className || el.tagName} ${el.textContent.slice(0, 20)}`)
        }
        for (const row of document.querySelectorAll('.fs-case')) {
          const [no, label, bar, time] = [...row.children].map((c) => c.getBoundingClientRect())
          if (no.right > label.left + 0.5 || label.right > bar.left + 0.5 || bar.right > time.left + 0.5) out.push(`overlap in case row ${row.textContent}`)
        }
        return out
      })
      expect(problems, `${width} ${phase}`).toEqual([])
    }
  }
})

test('section 01 has no empty row, and the settings default sentence is not shown as the recruit period', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  const cells = page.locator('#fs-now .fs-board > li')
  expect(await cells.count()).toBeGreaterThan(0)
  for (const text of await cells.allInnerTexts()) expect(text.trim().length, 'empty board cell').toBeGreaterThan(0)
  await expect(page.locator('.fs-scroll', { hasText: '상세 일정은' }).locator('text=상세 일정은')).toHaveCount(1)
})

test('"틀리게 만들어 보기" edits the code in view but never submits by itself', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.locator('#fs-try').scrollIntoViewIfNeeded()
  const editor = page.getByRole('textbox', { name: /JavaScript 코드 편집기/ })
  await page.getByRole('button', { name: '틀리게 만들어 보기' }).click()
  await expect(editor).toHaveValue(/tails\[mid\] <= x/)
  await expect(page.locator('.fs-judge__change')).toContainText('번째 줄')
  await page.waitForTimeout(800)
  await expect(page.locator('.fs-judge__verdict[data-v]')).toHaveCount(0)
  await expect(page.locator('.fs-case[data-c="idle"]')).toHaveCount(10)
  await page.getByRole('button', { name: /^제출/ }).click()
  await expect(page.locator('.fs-judge__verdict[data-v="wa"]')).toBeVisible({ timeout: 20000 })
})

test('with a guest-shaped response (undated items, no notice) every block is drawn from the same data and nothing is empty or uneven', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  // 02: one row per timeline item with a status and a date label; the counts in the readout and the label agree with the rows.
  const rows = page.locator('#fs-club .fs-club__list .fs-rows > li')
  await expect(rows).toHaveCount(TIMELINE.length)
  for (const text of await rows.allInnerTexts()) expect(text, 'row text').toMatch(/진행 중|예정|마침/)
  await expect(page.locator('#fs-club .fs-club__list .fs-label')).toContainText(`활동 ${TIMELINE.length}개`)
  expect(await spoken(page.locator('.fs-readout'))).toContain(`활동 ${TIMELINE.length}건`)
  // 02: project mix bars are proportional to the real counts (2 websites, 1 game).
  const widths = await page.locator('#fs-club .fs-mix__bar i').evaluateAll((els) => els.map((el) => Number(el.style.flexGrow)))
  expect(widths).toEqual([2, 1])
  // 01 (B): the recruitment state is the one small cell next to the two large cards, and it has text.
  const cells = page.locator('#fs-now .fs-board > li')
  await expect(cells).toHaveCount(1)
  await expect(page.locator('#fs-now .fs-board')).toHaveAttribute('data-n', '1')
  for (const text of await cells.allInnerTexts()) expect(text.trim().length).toBeGreaterThan(5)
  // 02: every project is a card; cards in one row have equal height and their footers line up.
  const cards = await page.locator('#fs-club .fs-card').evaluateAll((els) => els.map((el) => { const b = el.getBoundingClientRect(); const m = el.querySelector('.fs-card__meta').getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height), Math.round(m.bottom)] }))
  expect(cards).toHaveLength(PROJECTS.length)
  const row = cards.filter((c) => c[0] === cards[0][0])
  expect(row.length).toBeGreaterThan(1)
  expect(new Set(row.map((c) => c[1])).size, 'card heights').toBe(1)
  expect(new Set(row.map((c) => c[2])).size, 'card footer rows').toBe(1)
  // 05: the recruit state is said once, large; the table does not repeat it.
  await expect(page.locator('#fs-join .fs-facts')).not.toContainText('모집 상태')
  await expect(page.locator('#fs-join .fs-facts')).not.toContainText('모집 기수')
})

test('a single cell in 01 keeps its own width', async ({ page }) => {
  await setup(page)
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: [] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('#fs-now .fs-board > li')).toHaveCount(1)
  const width = await page.locator('#fs-now .fs-board').evaluate((el) => el.getBoundingClientRect().width)
  expect(width).toBeLessThan(700)
})

test('the facts band shows exactly what its sources hold, and each number links to its page', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  const read = async (label) => {
    const item = page.locator('.fs-figures li', { hasText: label })
    return { n: (await spoken(item.locator('.fs-figures__n'))).replace(/,/g, ''), hint: await item.locator('small span').innerText(), href: await item.locator('a').getAttribute('href') }
  }
  const ctf = await read('CTF 문제')
  expect(ctf).toEqual({ n: String(CTF.length), hint: `${new Set(CTF.map((c) => c.category)).size}개 분야`, href: '/study/ctf' })
  const apps = await read('부원 앱')
  expect(apps).toEqual({ n: String(PROJECTS.length), hint: '2개 분야', href: '/apps' })
  const tracks = await read('스터디 트랙')
  expect(tracks).toEqual({ n: String(STUDIES.length), hint: `${STUDIES.reduce((n, t) => n + (studyOutline[t.id]?.length ?? 0), 0)}개 단원`, href: '/study' })
  // The problem count is a build-time constant: it is there with the first figures, not after a lazy load.
  expect((await read('알고리즘 문제')).n).toMatch(/^[1-9]\d*$/)
  // The track list in 04 has one link per study with its unit count.
  await expect(page.locator('#fs-learn .fs-tracks a')).toHaveCount(STUDIES.length)
  // The opening readout carries the founding year and the anniversary computed from it.
  expect(await spoken(page.locator('.fs-readout'))).toContain(`1969년 · ${new Date().getFullYear() - 1969}주년`)
})

test('a slow CTF answer joins the band without moving the other figures', async ({ page }) => {
  await setup(page)
  await page.route('**/api/ctf/challenges', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.fulfill({ json: CTF }) })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const tracks = page.locator('.fs-figures li', { hasText: '스터디 트랙' })
  await expect(tracks).toBeVisible()
  expect(await page.locator('.fs-figures li', { hasText: '알고리즘 문제' }).getAttribute('data-pending')).toBeNull()
  const measure = async () => ({ ...(await tracks.boundingBox()), page: await page.evaluate(() => document.documentElement.scrollHeight) })
  const before = await measure()
  await expect(page.locator('.fs-figures li', { hasText: 'CTF 문제' })).not.toHaveAttribute('data-pending', /.*/, { timeout: 8000 })
  const after = await measure()
  // y is left out: the entrance rise is still settling; the box and the page height must not change.
  expect({ ...after, y: 0 }).toEqual({ ...before, y: 0 })
})

test('a guest without CTF data gets no empty or invented figure', async ({ page }) => {
  await setup(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ status: 401, json: {} }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-figures li', { hasText: 'CTF 문제' })).toHaveCount(0)
})

test('with motion allowed the judge runs itself once per visit, and not under reduced motion', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll')).toHaveAttribute('data-motion', 'on')
  await page.locator('#fs-try').scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 200)
  // No click: the ten real cases execute and the verdict arrives.
  await expect(page.locator('.fs-judge__verdict[data-v="ac"]')).toBeVisible({ timeout: 25000 })
  await expect(page.locator('.fs-case[data-c="ok"]')).toHaveCount(10)
  // Same visit, page rebuilt: it does not run again by itself.
  await page.reload()
  await page.locator('#fs-try').scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 200)
  await page.waitForTimeout(2500)
  await expect(page.locator('.fs-judge__verdict[data-v]')).toHaveCount(0)
})

test('the opening wordmark is squeezed by scroll, exactly and reversibly, and leaves nothing hidden without motion', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll')).toHaveAttribute('data-motion', 'on')
  const mp = () => page.evaluate(() => Number(getComputedStyle(document.querySelector('.fs-scroll')).getPropertyValue('--mp') || 0))
  await page.evaluate(() => scrollTo(0, 0))
  await expect.poll(mp).toBe(0)
  await page.evaluate(() => scrollTo(0, 300))
  await expect.poll(mp).toBeGreaterThan(0.2)
  const mid = await mp()
  await page.evaluate(() => scrollTo(0, 420))
  await expect.poll(mp).toBeGreaterThan(mid)
  await page.evaluate(() => scrollTo(0, 300))
  await expect.poll(mp).toBeCloseTo(mid, 1)
  await page.evaluate(() => scrollTo(0, 0))
  await expect.poll(mp).toBe(0)
  // Reduced motion: the finished page, no pinning, nothing clipped.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await expect(page.locator('.fs-scroll')).not.toHaveAttribute('data-motion', 'on')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.fs-opening__mark')).position)).not.toBe('sticky')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#fs-club .fs-head h2')).clipPath)).toBe('none')
})

test('the intro line and both buttons are there from the first frame; headings are whole when scrolling stops', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.locator('.fs-scroll')).toHaveAttribute('data-motion', 'on')
  const first = await page.evaluate(() => [...document.querySelectorAll('.fs-opening h1 .fs-hline, .fs-opening__main .fs-actions')].map((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity, getComputedStyle(el).clipPath]))
  expect(first.length).toBeGreaterThan(1)
  for (const [name, opacity, clip] of first) { expect(name).toBe('none'); expect(opacity).toBe('1'); expect(clip).toBe('none') }
  for (const id of ['fs-now', 'fs-club', 'fs-try', 'fs-learn', 'fs-join']) {
    await page.evaluate((x) => scrollTo(0, document.getElementById(x).getBoundingClientRect().top + scrollY - 140), id)
    await expect.poll(() => page.evaluate((x) => { const h = document.querySelector(`#${x} .fs-head h2`); const cs = getComputedStyle(h); return `${cs.opacity}|${cs.transform}|${cs.clipPath}` }, id)).toBe('1|none|none')
  }
})

test('04 groups the tracks and draws only the roadmap order; there is no clock chip', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('#fs-learn .fs-gl')).toHaveCount(ROADMAP_TRACKS.length)
  await expect(page.locator('#fs-learn .fs-gl').getByText('알고리즘', { exact: true })).toBeVisible()
  await expect(page.locator('#fs-learn .fs-edge')).toHaveCount(ROADMAP_EDGES.length)
  const labelOverlaps = await page.locator('#fs-learn').evaluate(async (section) => {
    await document.fonts.ready
    const labels = [...section.querySelectorAll('.fs-tracks li > a > strong, .fs-tracks li > a > .fs-label, .fs-tracks li.fs-gl > .fs-label')]
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => ({ text: el.textContent.trim(), box: el.getBoundingClientRect() }))
    const dots = [...section.querySelectorAll('.fs-tracks .fs-star')]
      .map((el) => ({ text: el.parentElement.querySelector('strong').textContent.trim(), box: el.getBoundingClientRect() }))
    const intersects = (a, b) => Math.min(a.right, b.right) > Math.max(a.left, b.left)
      && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)
    const overlaps = []
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i]
        const b = labels[j]
        if (intersects(a.box, b.box)) {
          overlaps.push(`${a.text} / ${b.text}`)
        }
      }
    }
    const dotOverlaps = dots.flatMap((dot) => labels
      .filter((label) => intersects(dot.box, label.box))
      .map((label) => `${dot.text} dot / ${label.text}`))
    return { count: labels.length, dotCount: dots.length, overlaps, dotOverlaps }
  })
  // Course names, chapter counts and track names: a selector that finds nothing must not pass silently.
  expect(labelOverlaps.count).toBeGreaterThanOrEqual(STUDIES.length * 2)
  expect(labelOverlaps.dotCount).toBe(STUDIES.length)
  expect(labelOverlaps.overlaps).toEqual([])
  expect(labelOverlaps.dotOverlaps).toEqual([])
  await expect(page.locator('.fs-clock')).toHaveCount(0)
  await expect(page.locator('.fs-readout')).not.toContainText('오늘')
})

test('phone: two status chips, two works, and a short judge example with a way into the problem', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const visible = await page.locator('.fs-readout > div').evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').map((el) => el.querySelector('dt').textContent))
  expect(visible.sort()).toEqual(['동아리방', '모집'].filter((t) => visible.includes(t)).sort())
  expect(visible.length).toBeLessThanOrEqual(2)
  await expect(page.locator('.fs-card')).toHaveCount(2)
  await expect(page.locator('.fs-judge__open').getByRole('link', { name: '문제 열기' })).toBeVisible()
  await expect(page.locator('.fs-cases')).toHaveCount(0)
})

test('B: the first block after the opening shows the current activity and a member work large; the numbers are a quiet row', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const items = page.locator('.fs-feature__item')
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText(TIMELINE[1].title)
  await expect(items.nth(0)).toContainText('진행 중')
  await expect(items.nth(1)).toContainText('프로젝트')
  const sizes = await page.evaluate(() => ({ title: parseFloat(getComputedStyle(document.querySelector('.fs-feature__title')).fontSize), n: parseFloat(getComputedStyle(document.querySelector('.fs-figures__n')).fontSize) }))
  expect(sizes.title).toBeGreaterThan(sizes.n)
  expect(sizes.n).toBeLessThanOrEqual(64)
  // Feature comes before the numbers in reading order.
  const order = await page.evaluate(() => document.querySelector('.fs-feature').compareDocumentPosition(document.querySelector('.fs-figures')) & Node.DOCUMENT_POSITION_FOLLOWING)
  expect(order).toBeTruthy()
})

// Optional blocks (photos, record line, sponsors): present only with public data, and never an empty heading or gap.
const OPTIONAL = {
  '**/api/albums': [{ id: 7, title: '봄 MT', description: null, activityId: null, publicAlbum: true, photoCount: 12, coverPhotoId: 71, createdAt: '2026-04-01T00:00:00Z', groupId: null, groupName: null, eventDate: '2026-04-01' }],
  '**/api/records': { records: [{ id: 1, title: '교내 해커톤 대상', category: 'HACKATHON', awardedOn: '2026-05-01', award: '대상', medal: 'GOLD', members: [], status: 'APPROVED' }], stats: { total: 4, thisYear: 1, gold: 1, silver: 0, bronze: 0 } },
  '**/api/cohorts': [{ generation: '19기', year: 2019, members: 8, projects: 1, studyGroups: 0, events: null, awards: 0, hasCover: false, coverRev: null, summary: null }, { generation: '60기', year: 2026, members: 20, projects: 2, studyGroups: 1, events: 3, awards: 1, hasCover: false, coverRev: null, summary: null }],
  '**/api/hackathon/events': [{ id: 3, title: '2026 가을 해커톤', year: 2026, semester: 2, open: true, allowGuestReviews: false, startsAt: null, endsAt: null, status: 'IN_PROGRESS', resultsPublished: false, theme: 'x', projectCount: 2 }],
  '**/api/sponsors': [{ id: 1, name: '골드', color: null, description: null, sortOrder: 0, sponsors: [{ id: 9, name: 'ACME 후원', tierId: 1, logoUrl: null, linkUrl: 'https://acme.example', description: null, sinceDate: null, untilDate: null, anonymous: false }] }],
}

test('public photos, records line and sponsors appear when the API has them', async ({ page }) => {
  await setup(page)
  for (const [url, json] of Object.entries(OPTIONAL)) await page.route(url, (route) => route.fulfill({ json }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-band--photos a[href="/albums/7"]')).toBeVisible()
  const record = page.locator('.fs-record')
  await expect(record).toContainText('19기부터 60기까지')
  await expect(record).toContainText('4건')
  await expect(record.locator('a[href="/hackathon/3"]')).toContainText('2026 가을 해커톤')
  await expect(page.locator('.fs-sponsors a[href="https://acme.example"]')).toContainText('ACME 후원')
})

test('empty or failing sources leave no optional block, heading or gap', async ({ page }) => {
  await setup(page)
  for (const url of Object.keys(OPTIONAL)) await page.route(url, (route) => route.fulfill(url.includes('records') ? { json: { records: [], stats: { total: 0 } } } : url.includes('albums') ? { status: 500, json: {} } : { json: [] }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.fs-scroll h1')).toBeVisible()
  await expect(page.locator('.fs-band')).toHaveCount(0)
  await expect(page.locator('.fs-photos, .fs-record, .fs-sponsors')).toHaveCount(0)
  await expect(page.locator('.fs-scroll h2:empty')).toHaveCount(0)
})

// Lite look (effects off): the page must still be a finished composition at both sizes, with no page error.
for (const [size, view] of [['desktop', { width: 1440, height: 900 }], ['tablet', { width: 800, height: 1000 }], ['phone', { width: 390, height: 844 }]]) {
  test(`lite look keeps every section readable on folio (${size})`, async ({ page }) => {
    const errors = trackPageErrors(page)
    await setup(page)
    await forceLite(page)
    await page.setViewportSize(view)
    await page.goto('/')
    await expectLiteHome(page)
    // The sticky index sits over scrolling text: without the blur it must be solid.
    await page.evaluate(() => window.scrollTo(0, 1200))
    const alpha = await page.locator('.fs-index').evaluate((el) => { const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g); return m.length > 3 ? Number(m[3]) : 1 })
    expect(alpha).toBeGreaterThanOrEqual(0.9)
    expect(errors).toEqual([])
  })
}
