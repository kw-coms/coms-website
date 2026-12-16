import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'
import { certificationTracks } from '../../src/pages/study/practice/certificationCatalog.ts'

// Counts come from the track data so adding questions or practical tasks
// never needs a second edit here; the UI must still show every one of them.
const tracks = Object.values(certificationTracks)

test('each certification has distinct study material, written practice and practical work', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/certifications')
  await expect(page.locator('.cert-catalog li')).toHaveCount(tracks.length)

  for (const { id, title, questions, practicals } of tracks) {
    await page.goto(`/study/certifications/${id}`)
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: '학습 자료' }).locator('.cert-sections article').first()).toBeVisible()
    await page.getByRole('button', { name: '필기 연습' }).click()
    await expect(page.locator('.study-practice-step')).toContainText(`1 / ${questions.length}`)
    await page.getByRole('button', { name: '실무 연습' }).click()
    await expect(page.locator('.cert-practical')).toHaveCount(practicals.length)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), id).toBe(0)
  }
})

test('spreadsheet work checks calculated values and formulas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/certifications/computer-2')
  await page.getByRole('button', { name: '실무 연습' }).click()
  const count = page.locator('.cert-practical').filter({ hasText: '조건에 맞는 값 세기' })
  await count.getByLabel('결과 입력').fill('2')
  await count.getByRole('button', { name: '결과 확인' }).click()
  await expect(count.getByRole('status')).toContainText('다시 확인해 보세요')
  await count.getByLabel('결과 입력').fill('3')
  await count.getByRole('button', { name: '결과 확인' }).click()
  await expect(count.getByRole('status')).toContainText('맞았습니다')
  const formula = page.locator('.cert-practical').filter({ hasText: '조건 함수 쓰기' })
  await formula.getByLabel('결과 입력').fill(' =if( B2 >= 80, "통과", "재학습" ) ')
  await formula.getByRole('button', { name: '결과 확인' }).click()
  await expect(formula.getByRole('status')).toContainText('맞았습니다')
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(scan.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact))).toEqual([])
})

test('visitors see the membership guide for certification materials', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/study/certifications/security-engineer')
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  await expect(page.getByText('시스템 보안', { exact: true })).toHaveCount(0)
})

const OWNER = '2023000002' // the studentId asMember signs in with
const sqld = certificationTracks.sqld
const openTrack = async (page, id = 'sqld', size = { width: 1280, height: 900 }) => {
  await page.setViewportSize(size)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto(`/study/certifications/${id}`)
}

test('hub groups certifications by field, with counts, progress and one link per card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await mockOptionalApis(page)
  await asMember(page)
  const done = sqld.questions.slice(0, 4)
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`coms-cert:v1:${OWNER}:sqld`, JSON.stringify({ q: Object.fromEntries(done.map((q) => [q.id, 1])), p: [sqld.practicals[0].id] })])
  await page.goto('/study/certifications')
  const groups = page.locator('.cert-group')
  await expect(groups.getByRole('heading', { level: 2 })).toHaveText(['개발·데이터', '보안', '네트워크·리눅스', '사무'])
  await expect(page.locator('.cert-catalog li')).toHaveCount(tracks.length)
  for (const card of await page.locator('.cert-card').all()) await expect(card.getByRole('link')).toHaveCount(1)
  const card = page.locator('.cert-card').filter({ hasText: 'SQLD' })
  await expect(card).toContainText(`필기 ${sqld.questions.length}문항`)
  await expect(card).toContainText(`실무 ${sqld.practicals.length}문항`)
  await expect(card).toContainText(`학습 주제 ${sqld.sections.length}`)
  await expect(card).toContainText(`필기 4/${sqld.questions.length} · 실무 1/${sqld.practicals.length}`)
  await expect(page.locator('.cert-card').filter({ hasText: '정보처리기사' })).toContainText('아직 시작 전')
  // The grid starts where the page title starts.
  const [title, grid] = await Promise.all([page.locator('h1').boundingBox(), page.locator('.cert-group').first().boundingBox()])
  expect(Math.abs(title.x - grid.x)).toBeLessThanOrEqual(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('a certification page has one h1 and one way back, and the exam facts fold into a table', async ({ page }) => {
  await openTrack(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('SQLD')
  await expect(page.getByRole('navigation', { name: '현재 위치' }).getByRole('link')).toHaveText(['스터디 자료', '자격증'])
  const exam = page.locator('details.cert-exam')
  await expect(exam).not.toHaveAttribute('open', '')
  await expect(exam.locator('ol')).toBeHidden()
  await exam.locator('summary').click()
  await expect(exam).toHaveAttribute('open', '')
  const rows = exam.locator('li')
  expect(await rows.count()).toBeGreaterThanOrEqual(2)
  // Every sentence of the exam note is still there, word for word.
  const text = (await exam.locator('li').allTextContents()).join(' ')
  expect(text).toBe(sqld.examNote.trim().replace(/\s+/g, ' '))
  await expect(page.getByRole('link', { name: '시행기관 안내 보기 ↗' })).toHaveAttribute('href', sqld.officialUrl)
  await exam.locator('summary').click()
  await expect(exam.locator('ol')).toBeHidden()
})

test('the topic list shows the current topic, moves with the keyboard and starts that topic\'s questions', async ({ page }) => {
  await openTrack(page)
  const nav = page.getByRole('navigation', { name: '주제 목차' })
  const buttons = nav.locator('ol button')
  await expect(buttons).toHaveCount(sqld.sections.length)
  await expect(buttons.nth(0)).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.cert-sections article h2')).toHaveText(sqld.sections[0].title)
  // The key points come before the long explanation.
  const order = await page.locator('.cert-sections article').evaluate((el) => [...el.children].map((child) => child.className))
  expect(order.findIndex((name) => name.includes('cert-summary'))).toBeLessThan(order.findIndex((name) => name.includes('cert-prose')))
  await buttons.nth(0).focus()
  await page.keyboard.press('ArrowDown')
  await expect(buttons.nth(1)).toBeFocused()
  await page.keyboard.press('End')
  await expect(buttons.last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(buttons.last()).toHaveAttribute('aria-current', 'true')
  await expect(buttons.nth(0)).not.toHaveAttribute('aria-current', 'true')
  const last = sqld.sections.at(-1)
  await expect(page.locator('.cert-sections article h2')).toHaveText(last.title)
  const own = sqld.questions.filter((question) => question.chapter === last.title)
  await page.getByRole('button', { name: new RegExp(`이 주제 문제 풀기 · ${own.length}문항`) }).click()
  await expect(page.locator('.study-practice-step')).toContainText(`1 / ${own.length} · ${last.title}`)
})

test('on a phone the first screen already shows study content', async ({ page }) => {
  await openTrack(page, 'engineer', { width: 390, height: 844 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('정보처리기사')
  const summary = page.getByRole('heading', { name: '핵심 정리' }).first()
  await expect(summary).toBeVisible()
  const box = await summary.boundingBox()
  expect(box.y + box.height).toBeLessThan(844)
  // Topics are a select on a phone, not a column of buttons.
  await expect(page.locator('.cert-topic-select select')).toBeVisible()
  await page.locator('.cert-topic-select select').selectOption({ index: 2 })
  await expect(page.locator('.cert-sections article h2')).toHaveText(certificationTracks.engineer.sections[2].title)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('a wrong answer lands in the 오답 노트 and leaves it once answered correctly, across reloads', async ({ page }) => {
  await openTrack(page)
  const [first] = sqld.questions
  const wrong = first.choices.findIndex((_, index) => index !== first.answer)
  await page.getByRole('button', { name: /필기 연습/ }).click()
  await page.getByRole('radio', { name: first.choices[wrong], exact: true }).check()
  await page.getByRole('button', { name: '답 확인' }).click()
  await expect(page.getByText('오답 노트에 담았어요.')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /필기 연습/ }).click()
  await page.getByLabel('범위').selectOption('wrong')
  await expect(page.getByLabel('범위').locator('option:checked')).toHaveText('오답 노트 (1)')
  await expect(page.locator('.study-practice-step')).toContainText(`1 / 1 · ${first.chapter}`)
  await page.getByRole('radio', { name: first.choices[first.answer], exact: true }).check()
  await page.getByRole('button', { name: '답 확인' }).click()
  await page.getByRole('button', { name: '결과 보기' }).click()
  await expect(page.locator('.study-practice-finish')).toContainText('1 / 1개 정답')
  await page.reload()
  await page.getByRole('button', { name: /필기 연습/ }).click()
  await expect(page.getByLabel('범위').locator('option[value="wrong"]')).toHaveText('오답 노트 (0)')
  // The per-topic score counts the one correct answer.
  await page.locator('.cert-score summary').click()
  await expect(page.locator('.cert-score tbody tr').filter({ hasText: new RegExp(`^${first.chapter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s`) })).toContainText(`1 / ${sqld.questions.filter((q) => q.chapter === first.chapter).length}`)
})

test('the timed mock exam scores unanswered questions as not solved when the clock runs out', async ({ page }) => {
  await page.clock.install()
  await openTrack(page)
  await page.getByRole('button', { name: /필기 연습/ }).click()
  await page.getByRole('button', { name: /모의고사 20문항/ }).click()
  await expect(page.getByRole('timer')).toHaveText('30:00')
  await expect(page.locator('.study-practice-step')).toContainText('모의고사 1 / 20')
  await page.locator('.cert-mock input[type="radio"]').first().check()
  await page.clock.fastForward('30:05')
  await expect(page.locator('.study-practice-finish')).toContainText(/모의고사 \d+ \/ 20개 정답 \(시간 종료\)/)
  await expect(page.locator('.study-practice-finish li')).toHaveCount(20)
  await expect(page.locator('.study-practice-finish li strong').filter({ hasText: '풀지 않음' })).toHaveCount(19)
})

for (const [scheme, perf] of [['light', 'full'], ['dark', 'full'], ['light', 'lite'], ['dark', 'lite']]) {
  test(`the redesigned certification screens have no serious accessibility violations (${scheme}, ${perf})`, async ({ page }) => {
    await page.addInitScript(([mode, look]) => { localStorage.setItem('kwcoms-theme-mode:v2', mode); localStorage.setItem('kwcoms-perf-mode:v1', look) }, [scheme, perf])
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`coms-cert:v1:${OWNER}:sqld`, JSON.stringify({ q: { [sqld.questions[0].id]: 0, [sqld.questions[1].id]: 1 }, p: [] })])
    await openTrack(page)
    const scan = async (label) => {
      // In the full look a tab's colours ease over: axe once read the old text colour on the new blue (3.58:1) mid-change
      // in CI. Measure the settled screen. Only transitions are awaited; they end, unlike looping decorations.
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))))
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(result.violations.filter((item) => ['serious', 'critical'].includes(item.impact)), label).toEqual([])
    }
    await scan('material')
    await page.locator('details.cert-exam summary').click()
    await scan('exam panel open')
    await page.getByRole('button', { name: /필기 연습/ }).click()
    await page.locator('.cert-score summary').click()
    await scan('written with scoreboard')
    await page.getByRole('button', { name: /모의고사 20문항/ }).click()
    await scan('mock')
    await page.getByRole('button', { name: /실무 연습/ }).click()
    await scan('practical')
    await page.goto('/study/certifications')
    await expect(page.locator('.cert-card').first()).toBeVisible()
    await scan('hub')
  })
}

const activeHeading = (page) => page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent }))

test('focus follows the content when the pressed control goes away', async ({ page }) => {
  await openTrack(page, 'sqld', { width: 390, height: 844 })
  // Topic select (phone) and, on desktop, the topic list: focus lands on the new topic heading.
  await page.locator('.cert-topic-select select').selectOption({ index: 3 })
  expect(await activeHeading(page)).toEqual({ tag: 'H2', text: sqld.sections[3].title })
  await page.setViewportSize({ width: 1280, height: 900 })
  // Not every topic has questions yet, so walk to the first one past the opening topic that does.
  const hasQuestions = (section) => sqld.questions.some((question) => question.chapter === section.title)
  const k = sqld.sections.findIndex((section, index) => index > 1 && hasQuestions(section))
  expect(k).toBeGreaterThan(1)
  await page.locator('.cert-toc ol button').nth(k - 1).click()
  expect(await activeHeading(page)).toEqual({ tag: 'H2', text: sqld.sections[k - 1].title })
  await page.getByRole('button', { name: '다음 주제 →' }).click()
  expect(await activeHeading(page)).toEqual({ tag: 'H2', text: sqld.sections[k].title })
  // 이 주제 문제 풀기 -> the first question of that topic.
  const own = sqld.questions.filter((question) => question.chapter === sqld.sections[k].title)
  expect(own.length).toBeGreaterThan(0)
  await page.getByRole('button', { name: /이 주제 문제 풀기/ }).click()
  expect(await activeHeading(page)).toEqual({ tag: 'H2', text: own[0].prompt })
  // 풀기 in the per-topic table -> the first question of that topic.
  await page.locator('.cert-score summary').click()
  const target = sqld.sections.find((section, index) => index !== k && hasQuestions(section)).title
  await page.getByRole('button', { name: `${target} 문제 풀기` }).click()
  expect(await activeHeading(page)).toEqual({ tag: 'H2', text: sqld.questions.find((question) => question.chapter === target).prompt })
  // 답 확인 -> 다음 문제, then the next question's heading.
  const [first] = sqld.questions.filter((question) => question.chapter === target)
  await page.getByRole('radio', { name: first.choices[first.answer], exact: true }).check()
  await page.getByRole('button', { name: '답 확인' }).click()
  await expect(page.getByRole('button', { name: '다음 문제' })).toBeFocused()
  await page.getByRole('button', { name: '다음 문제' }).click()
  const second = sqld.questions.filter((question) => question.chapter === target)[1]
  expect(await activeHeading(page)).toEqual({ tag: 'H2', text: second.prompt })
})

test('submitting or running out the mock exam puts focus on the result heading and announces only the score', async ({ page }) => {
  await page.clock.install()
  await openTrack(page)
  await page.getByRole('button', { name: /필기 연습/ }).click()
  await page.getByRole('button', { name: /모의고사 20문항/ }).click()
  await page.getByRole('button', { name: '지금 제출하기' }).click()
  const finish = page.locator('.study-practice-finish')
  await expect(finish.getByRole('heading', { level: 2 })).toBeFocused()
  await expect(finish.getByRole('status')).toHaveText(/^모의고사 \d+ \/ 20개 정답$/)
  expect(await finish.locator('[role="status"], [aria-live]').count()).toBe(1)
  // Run out of time instead.
  await page.getByRole('button', { name: '새 모의고사' }).click()
  await expect(page.locator('.cert-mock h2')).toBeFocused()
  await page.clock.fastForward('30:05')
  await expect(page.locator('.study-practice-finish').getByRole('heading', { level: 2 })).toBeFocused()
})

test('the mock exam clock announces 5 minutes and 1 minute left, once each', async ({ page }) => {
  await page.clock.install()
  await openTrack(page)
  await page.getByRole('button', { name: /필기 연습/ }).click()
  await page.getByRole('button', { name: /모의고사 20문항/ }).click()
  const note = page.locator('.cert-time-note')
  await expect(note).toHaveCount(0)
  await page.clock.runFor('25:01')
  await expect(note).toHaveText('남은 시간 5분')
  await expect(note).toHaveAttribute('role', 'status')
  await expect(page.getByRole('timer')).toHaveAttribute('aria-live', 'off')
  await page.clock.runFor('04:00')
  await expect(note).toHaveText('남은 시간 1분')
  await expect(page.locator('.cert-time-note')).toHaveCount(1)
})

test('every control on the certification screens is at least 44px high and wide at 390px', async ({ page }) => {
  await openTrack(page, 'sqld', { width: 390, height: 844 })
  const small = () => page.evaluate(() => [...document.querySelectorAll('.cert-course :is(a, button, select, summary, input:not([type="radio"]), label:has(input[type="radio"]))')]
    .filter((el) => el.getClientRects().length > 0 && !el.closest('[hidden]') && !el.closest('.cert-sr'))
    .map((el) => { const box = el.getBoundingClientRect(); return { label: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30), w: Math.round(box.width), h: Math.round(box.height) } })
    .filter((item) => item.h < 44 || item.w < 44))
  expect.soft(await small(), 'material').toEqual([])
  await page.locator('details.cert-exam summary').click()
  expect.soft(await small(), 'exam panel').toEqual([])
  await page.getByRole('button', { name: /필기 연습/ }).click()
  await page.locator('.cert-score summary').click()
  expect.soft(await small(), 'written + scoreboard').toEqual([])
  await page.getByRole('radio').first().check()
  await page.getByRole('button', { name: '답 확인' }).click()
  expect.soft(await small(), 'answered').toEqual([])
  await page.getByRole('button', { name: /모의고사 20문항/ }).click()
  expect.soft(await small(), 'mock').toEqual([])
  await page.getByRole('button', { name: /실무 연습/ }).click()
  expect.soft(await small(), 'practical').toEqual([])
})
