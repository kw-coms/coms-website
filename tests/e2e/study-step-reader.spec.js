import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis, openChapterOf } from './visualSupport.js'

// The lesson as pages: one chapter on screen, a slim stepper, and a finish block (확인 문제, 실습 카드, 다 읽었어요) at the end of each chapter.

const current = (page) => page.locator('section.part.is-current')
const segments = (page) => page.locator('.step-nav .step-seg')
const next = (page) => current(page).getByRole('button', { name: '다 읽었어요 · 다음 장' })
/** Opens a lesson and waits until it is on screen (the lesson itself is fetched after the page loads). */
const visit = async (page, path) => { await page.goto(path); await expect(current(page)).toBeVisible() }

/** An in-memory copy of one course's account progress, with every write recorded. */
async function mockProgress(page, courseId, { chapters = [], practices = [] } = {}) {
  const state = { chapters: new Set(chapters), practices: new Set(practices), puts: [] }
  const body = () => ({ courseId, chapters: [...state.chapters], practices: [...state.practices] })
  await page.route('**/api/study-progress', (route) => route.fulfill({ json: [body()] }))
  await page.route(`**/api/study-progress/${courseId}`, (route) => route.fulfill({ json: body() }))
  await page.route(`**/api/study-progress/${courseId}/*/*`, (route) => {
    const [, , , , kind, id] = new URL(route.request().url()).pathname.split('/').map(decodeURIComponent)
    const { completed } = route.request().postDataJSON()
    state.puts.push([kind, id, completed])
    const set = kind === 'chapters' ? state.chapters : state.practices
    if (completed) set.add(id)
    else set.delete(id)
    return route.fulfill({ json: body() })
  })
  return state
}

async function member(page, courseId, progress) {
  await mockOptionalApis(page)
  await asMember(page)
  return mockProgress(page, courseId, progress)
}

test('only one chapter is on screen, with one stepper segment per chapter', async ({ page }) => {
  await member(page, 'git')
  await visit(page, '/study/git')
  await expect(page.locator('section.part')).toHaveCount(12)
  await expect(page.locator('section.part:visible')).toHaveCount(1)
  await expect(current(page)).toHaveAttribute('id', 'start')
  await expect(segments(page)).toHaveCount(12)
  await expect(segments(page).first()).toHaveAttribute('aria-current', 'step')
  await expect(page.locator('.study-stepper')).toContainText('1장 / 12장')
  await expect(page.locator('nav.toc')).toBeHidden()
  await expect(page.locator('label.done-check:visible')).toHaveCount(0)
  // The column is 1040px by default.
  await page.setViewportSize({ width: 1440, height: 900 })
  expect(await page.locator('.study-main').evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(1040)
})

test('"다 읽었어요" marks the chapter, shows the achievement, then moves to the next chapter', async ({ page }) => {
  const progress = await member(page, 'git')
  await visit(page, '/study/git')
  await next(page).click()
  await expect(page.locator('.step-achieve')).toContainText('1장 완료 · 진도 1 / 12')
  await expect(page.locator('.step-live')).toHaveText('1장 완료. 진도 1 / 12')
  expect(progress.puts).toEqual([['chapters', 'start', true]])
  await expect(current(page)).toHaveAttribute('id', 'branch')
  await expect(page.locator('.step-achieve')).toHaveCount(0)
  await expect(segments(page).first()).toHaveAttribute('data-done', 'true')
  await expect(segments(page).nth(1)).toHaveAttribute('aria-current', 'step')
  await expect(page).toHaveURL(/\/study\/git#branch$/)
  await expect(page.locator('#branch h2')).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(400)
})

test('the achievement can be skipped', async ({ page }) => {
  await member(page, 'git')
  await visit(page, '/study/git')
  await next(page).click()
  await expect(page.locator('.step-achieve')).toBeVisible()
  const began = Date.now()
  await page.keyboard.press('Escape')
  await expect(current(page)).toHaveAttribute('id', 'branch')
  expect(Date.now() - began).toBeLessThan(1000)
})

test('a reader who pages on while the achievement shows is left where they went', async ({ page }) => {
  await member(page, 'git')
  await visit(page, '/study/git')
  await next(page).click()
  await expect(page.locator('.step-achieve')).toBeVisible()
  await page.keyboard.press(']')
  await page.keyboard.press(']')
  await expect(segments(page).nth(2)).toHaveAttribute('aria-current', 'step')
  await expect(page.locator('.step-achieve')).toHaveCount(0, { timeout: 4000 })
  // Not pulled back to the chapter after the one that was marked.
  await expect(segments(page).nth(2)).toHaveAttribute('aria-current', 'step')
  await expect(segments(page).first()).toHaveAttribute('data-done', 'true')
})

test('"아직이에요, 다음 장만 보기" moves on without marking, and a finished chapter can be undone', async ({ page }) => {
  const progress = await member(page, 'git')
  await visit(page, '/study/git')
  await current(page).getByRole('button', { name: '아직이에요, 다음 장만 보기' }).click()
  await expect(current(page)).toHaveAttribute('id', 'branch')
  expect(progress.puts).toEqual([])
  await expect(segments(page).first()).not.toHaveAttribute('data-done', 'true')
  // Problems are an invitation, not a gate: the way forward never waits for them.
  await current(page).getByRole('button', { name: '이전 장' }).click()
  await expect(current(page)).toHaveAttribute('id', 'start')

  await next(page).click()
  await expect(current(page)).toHaveAttribute('id', 'branch')
  await current(page).getByRole('button', { name: '이전 장' }).click()
  const finish = page.locator('section#start .step-finish')
  await expect(finish).toContainText('이 장은 완료했어요')
  await finish.getByRole('button', { name: '완료 취소' }).click()
  await expect(segments(page).first()).not.toHaveAttribute('data-done', 'true')
  expect(progress.puts.at(-1)).toEqual(['chapters', 'start', false])
})

test('a stepper segment jumps to its chapter and names it', async ({ page }) => {
  await member(page, 'git')
  await visit(page, '/study/git')
  const fourth = segments(page).nth(3)
  await expect(fourth).not.toHaveAttribute('title')
  await expect(fourth).toHaveAccessibleName('4. 실수에서 돌아오기')
  await fourth.focus()
  await expect.poll(() => fourth.evaluate((el) => getComputedStyle(el, '::after').opacity)).toBe('1')
  expect(await fourth.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('"4. 실수에서 돌아오기"')
  await fourth.click()
  await expect(current(page)).toHaveAttribute('id', 'recover')
  await expect(fourth).toHaveAttribute('aria-current', 'step')
  await expect(page.locator('.study-stepper')).toContainText('4장 / 12장')
  await expect(page).toHaveURL(/#recover$/)
})

test('deep links open the right chapter: a chapter, a section inside another chapter, and a code block', async ({ page }) => {
  await member(page, 'sql')
  await visit(page, '/study/sql#join')
  await expect(current(page)).toHaveAttribute('id', 'join')
  await expect(page.locator('#join h2')).toBeVisible()
  await visit(page, '/study/sql#jn-basic')
  await expect(current(page)).toHaveAttribute('id', 'join')
  await expect(page.locator('#jn-basic')).toBeVisible()
  await expect.poll(() => page.evaluate(() => Math.round(document.getElementById('jn-basic').getBoundingClientRect().top))).toBeLessThan(250)
  await visit(page, '/study/java#code-5')
  await expect(page.locator('#code-5')).toBeVisible()
  const chapter = await page.evaluate(() => document.getElementById('code-5').closest('section.part').id)
  await expect(current(page)).toHaveAttribute('id', chapter)
})

test('a link to a section of another chapter inside the lesson opens that chapter', async ({ page }) => {
  await member(page, 'sql')
  await visit(page, '/study/sql')
  await page.evaluate(() => {
    const link = document.createElement('a')
    link.href = '#jn-basic'
    link.textContent = '시험용 링크'
    document.querySelector('section#start').append(link)
  })
  await page.getByRole('link', { name: '시험용 링크' }).click()
  await expect(current(page)).toHaveAttribute('id', 'join')
  await expect(page.locator('#jn-basic')).toBeInViewport()
})

test('the place is kept: reloading a chapter stays on it, and a later visit offers to continue', async ({ page }) => {
  await member(page, 'sql')
  await visit(page, '/study/sql')
  await segments(page).nth(2).click()
  await expect(current(page)).toHaveAttribute('id', 'join')
  await page.reload()
  await expect(current(page)).toHaveAttribute('id', 'join')
  await visit(page, '/study/sql')
  await expect(current(page)).toHaveAttribute('id', 'start')
  await page.getByRole('region', { name: '이어서 읽기' }).getByRole('button', { name: '이어서 읽기', exact: true }).click()
  await expect(current(page)).toHaveAttribute('id', 'join')
})

test('keys change chapters, but not while typing in a playground editor or on a scrolling code block', async ({ page }) => {
  await member(page, 'java')
  await visit(page, '/study/java')
  await page.keyboard.press('ArrowRight')
  await expect(current(page)).toHaveAttribute('id', 'anatomy')
  await page.keyboard.press(']')
  await expect(current(page)).toHaveAttribute('id', 'vars')
  await page.keyboard.press('[')
  await page.keyboard.press('ArrowLeft')
  await expect(current(page)).toHaveAttribute('id', 'start')
  await page.keyboard.press('ArrowLeft')
  await expect(current(page)).toHaveAttribute('id', 'start')

  await openChapterOf(page, page.locator('#code-5'))
  const chapter = await current(page).getAttribute('id')
  await page.locator('#code-5').getByRole('button', { name: /직접 해보기/ }).click()
  const editor = page.locator('#code-5 .cm-content')
  await editor.click()
  for (const key of [']', '[', 'ArrowRight', 'ArrowLeft']) await page.keyboard.press(key)
  await expect(current(page)).toHaveAttribute('id', chapter)
  await expect(editor).toBeFocused()
})

test('a swipe turns the page, unless it starts on something that scrolls sideways', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await member(page, 'java')
  await visit(page, '/study/java')
  const swipe = (selector, dx) => page.evaluate(({ selector, dx }) => {
    const el = document.querySelector(selector)
    const box = el.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = Math.max(box.top, 0) + 30
    const touch = (px) => new Touch({ identifier: 1, target: el, clientX: px, clientY: y })
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch(x)], changedTouches: [touch(x)] }))
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [touch(x + dx)] }))
  }, { selector, dx })
  await swipe('section.is-current .hero', -140)
  await expect(current(page)).toHaveAttribute('id', 'anatomy')
  await swipe('section.is-current h2', 140)
  await expect(current(page)).toHaveAttribute('id', 'start')
  // Code scrolls sideways: a swipe that starts there is the reader's, not the page's.
  const code = page.locator('section.is-current pre.code').first()
  await code.scrollIntoViewIfNeeded()
  await code.evaluate((el) => el.classList.add('swipe-probe'))
  await swipe('section.is-current pre.swipe-probe', -140)
  await page.waitForTimeout(300)
  await expect(current(page)).toHaveAttribute('id', 'start')
  await context.close()
})

test('inline 확인 문제 are answered at the end of the chapter and saved as practice', async ({ page }) => {
  const progress = await member(page, 'git')
  await visit(page, '/study/git')
  const questions = page.locator('section#start .step-questions')
  await questions.scrollIntoViewIfNeeded()
  await expect(questions).toContainText('0 / 2문제 완료')
  await questions.getByRole('radio', { name: 'git diff --cached' }).check()
  await questions.getByRole('button', { name: '답 확인' }).first().click()
  await expect(questions).toContainText('정답이에요.')
  await expect.poll(() => progress.puts).toContainEqual(['practices', 'git-start-staged-review', true])
  await expect(questions).toContainText('1 / 2문제 완료')
  // A course without a question bank keeps just its own quiz.
  await visit(page, '/study/c')
  await expect(page.locator('.step-questions')).toHaveCount(0)
})

test('a chapter shows up to 4 related algorithm problems in its finish block', async ({ page }) => {
  await member(page, 'c')
  await visit(page, '/study/c#loop')
  const cards = page.locator('section#loop .step-slot-problems .ex-inline-row')
  await expect(cards.first()).toBeVisible()
  expect(await cards.count()).toBeLessThanOrEqual(4)
  await expect(page.locator('section#loop .step-slot-problems .ex-inline-more')).toBeVisible()
  await expect(cards.first()).toHaveAttribute('href', /\/study\/algorithms\/\d+/)
})

test('the last chapter ends the course: a panel with practice and the next course', async ({ page }) => {
  const progress = await member(page, 'sql', { chapters: ['start', 'read', 'join', 'practice', 'analysis'] })
  await visit(page, '/study/sql#integrity')
  await expect(current(page)).toHaveAttribute('id', 'integrity')
  await expect(page.locator('#step-complete')).toHaveCount(0)
  await page.getByRole('button', { name: '과정 마치기' }).click()
  await expect(page.locator('.step-achieve')).toContainText('6장 완료 · 진도 6 / 6')
  expect(progress.puts).toEqual([['chapters', 'integrity', true]])
  const panel = page.locator('#step-complete')
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('과정을 마쳤어요')
  await expect(panel).toContainText('6개 장을 모두 읽었어요.')
  await expect(panel.getByRole('link', { name: /실습 문제 풀기/ })).toHaveAttribute('href', '/study/sql/practice')
  await expect(panel.getByRole('link').nth(1)).toHaveAttribute('href', /\/study\/units\/[\w-]+$/)
})

test('a finish block stays out of the way when progress cannot be loaded', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/study-progress**', (route) => route.fulfill({ status: 500, json: { message: '실패' } }))
  await visit(page, '/study/git')
  await expect(page.locator('section#start .step-finish')).toContainText('완료 표시는 잠시 쉬어요')
  await page.locator('section#start .step-finish').getByRole('button', { name: '다음 장' }).click()
  await expect(current(page)).toHaveAttribute('id', 'branch')
})

test('"학습 시작하기" and "이어서 학습하기" on the unit page land on the right chapter', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/study-groups**', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/**', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ratings/UNIT', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/ratings/UNIT/*', (route) => route.fulfill({ json: { average: null, count: 0, mine: null } }))
  const state = await mockProgress(page, 'sql')
  await page.goto('/study/units/sql')
  await page.getByRole('link', { name: '학습 시작하기' }).click()
  await expect(page).toHaveURL(/\/study\/sql#start$/)
  await expect(current(page)).toHaveAttribute('id', 'start')
  state.chapters.add('start')
  await page.goto('/study/units/sql')
  await page.getByRole('link', { name: '이어서 학습하기' }).click()
  await expect(current(page)).toHaveAttribute('id', 'read')
  await expect(page.locator('#read h2')).toBeVisible()
})

for (const width of [320, 390, 768, 1100, 1440]) {
  test(`no chapter of the web lesson overflows sideways at ${width}px`, async ({ page }) => {
    await member(page, 'web')
    await page.setViewportSize({ width, height: 900 })
    await visit(page, '/study/web')
    const total = await segments(page).count()
    for (let i = 0; i < total; i++) {
      await segments(page).nth(i).click()
      await expect(segments(page).nth(i)).toHaveAttribute('aria-current', 'step')
      await page.waitForTimeout(320)
      const overflow = await page.evaluate(() => ({ page: document.documentElement.scrollWidth - innerWidth, wide: [...document.querySelectorAll('.study-main > section.is-current *')].filter((el) => !el.closest('pre, .table-wrap, .cm-editor, [data-scroll-region]') && el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.tagName + '.' + el.className).slice(0, 3) }))
      expect(overflow, `chapter ${i} at ${width}px`).toEqual({ page: 0, wide: [] })
    }
  })
}

test('the arduino lesson (circuits, tables) fits a phone in every chapter', async ({ page }) => {
  await member(page, 'arduino')
  await page.setViewportSize({ width: 390, height: 844 })
  await visit(page, '/study/arduino')
  const total = await segments(page).count()
  for (let i = 0; i < total; i++) {
    await segments(page).nth(i).click()
    await page.waitForTimeout(320)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `chapter ${i}`).toBeLessThanOrEqual(0)
  }
})

test('on a phone a wide drawing keeps readable labels and scrolls inside its figure', async ({ page }) => {
  await member(page, 'forensics')
  await page.setViewportSize({ width: 390, height: 844 })
  await visit(page, '/study/forensics')
  const figure = current(page).locator('figure.figure').first()
  await expect(figure).toHaveAttribute('data-scroll-region', '')
  await expect(figure).toHaveAttribute('tabindex', '0')
  await expect(figure).toHaveAttribute('aria-label', /그림/)
  const m = await figure.evaluate((el) => {
    const svg = el.querySelector('svg')
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width
    const sizes = [...svg.querySelectorAll('text')].map((t) => parseFloat(getComputedStyle(t).fontSize) * scale)
    return { labels: sizes.length, drawn: svg.getBoundingClientRect().width, smallest: Math.min(...sizes), scrolls: el.scrollWidth > el.clientWidth, page: document.documentElement.scrollWidth - innerWidth }
  })
  expect(m.labels).toBeGreaterThan(0)
  expect(m.drawn).toBeGreaterThanOrEqual(419)
  expect(m.smallest).toBeGreaterThanOrEqual(9)
  expect(m.scrolls).toBe(true)
  expect(m.page).toBeLessThanOrEqual(0)
})

test.describe('calm: no slide', () => {
  test.use({ reducedMotion: 'reduce' })
  test('under reduced motion the page changes at once and the achievement is still', async ({ page }) => {
    await member(page, 'git')
    await visit(page, '/study/git')
    await expect(page.locator('.study-main')).toHaveAttribute('data-calm', '')
    await next(page).click()
    await expect(page.locator('.step-achieve-card')).toHaveAttribute('data-calm', 'true')
    expect(await page.locator('.step-achieve-check').evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
    await expect(current(page)).toHaveAttribute('id', 'branch')
    await expect(page.locator('.study-main')).toHaveAttribute('data-settled', '')
    expect(await page.locator('section#start').evaluate((el) => el.classList.contains('is-leaving'))).toBe(false)
    expect(await current(page).evaluate((el) => getComputedStyle(el).transitionDuration)).toBe('0s')
  })
})

test('in lite mode there is no slide either, and the normal look slides sideways', async ({ page, browser }) => {
  await member(page, 'git')
  await visit(page, '/study/git')
  // The click handler lays both chapters out in the same tick: the old one is on its way out, with a transform transition.
  const slide = await page.evaluate(() => {
    ;[...document.querySelectorAll('section#start .step-skip')].at(-1).click()
    const out = document.getElementById('start')
    return { leaving: out.classList.contains('is-leaving'), settled: document.querySelector('.study-main').hasAttribute('data-settled'), duration: getComputedStyle(out).transitionDuration, property: getComputedStyle(out).transitionProperty }
  })
  expect(slide).toEqual({ leaving: true, settled: false, duration: '0.26s', property: 'transform' })
  await expect(current(page)).toHaveAttribute('id', 'branch')
  await expect(page.locator('.study-main')).toHaveAttribute('data-settled', '')
  const lite = await browser.newContext()
  const litePage = await lite.newPage()
  await litePage.addInitScript(() => localStorage.setItem('kwcoms-perf-mode:v1', 'lite'))
  await member(litePage, 'git')
  await visit(litePage, '/study/git')
  await expect(litePage.locator('.study-main')).toHaveAttribute('data-calm', '')
  await current(litePage).getByRole('button', { name: '아직이에요, 다음 장만 보기' }).click()
  await expect(current(litePage)).toHaveAttribute('id', 'branch')
  expect(await litePage.locator('section#start').evaluate((el) => el.classList.contains('is-leaving'))).toBe(false)
  await lite.close()
})

test('nothing heavy runs on first load: no sandbox frame has a document and no editor exists', async ({ page }) => {
  await member(page, 'web')
  await visit(page, '/study/web')
  await expect(current(page)).toHaveAttribute('id', 'start')
  await page.waitForTimeout(800)
  expect(await page.evaluate(() => ({ running: [...document.querySelectorAll('.demo iframe')].filter((f) => f.getAttribute('src')).length, editors: document.querySelectorAll('.cm-editor').length }))).toEqual({ running: 0, editors: 0 })
})

for (const theme of ['light', 'dark']) {
  test(`the reader (stepper, finish block, 목차 sheet) has no serious accessibility violations (${theme})`, async ({ page }) => {
    await page.addInitScript((mode) => localStorage.setItem('kwcoms-theme-mode:v2', mode), theme)
    await member(page, 'git', { chapters: ['start'] })
    await visit(page, '/study/git#branch')
    await expect(current(page)).toHaveAttribute('id', 'branch')
    await page.locator('section#branch .step-end').scrollIntoViewIfNeeded()
    const serious = async (include) => (await new AxeBuilder({ page }).include(include).analyze()).violations.filter((v) => ['serious', 'critical'].includes(v.impact))
    expect(await serious('.study-stepper')).toEqual([])
    expect(await serious('section.is-current .step-end')).toEqual([])
    await page.getByRole('button', { name: '목차' }).click()
    expect(await serious('dialog')).toEqual([])
  })
}
