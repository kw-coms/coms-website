import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'
import { certificationTracks } from '../../src/pages/study/practice/certificationCatalog.ts'

test('course practice checks answers and restores completed questions from account progress', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockOptionalApis(page)
  await asMember(page)
  const practices = new Set()
  let writes = 0
  await page.route('**/api/study-progress/app', (route) => route.fulfill({ json: {
    courseId: 'app', chapters: [], practices: [...practices],
  } }))
  await page.route('**/api/study-progress/app/practices/*', (route) => {
    practices.add(route.request().url().split('/').at(-1))
    writes += 1
    return route.fulfill({ json: { courseId: 'app', chapters: [], practices: [...practices] } })
  })

  await page.goto('/study/app/practice')
  await expect(page.getByRole('heading', { name: '앱 기초 실습' })).toBeVisible()
  await expect(page.getByRole('region', { name: '장별 실습' })).toBeVisible()
  await expect(page.locator('.study-practice-question').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const first = page.locator('.study-practice-question').first()
  await first.getByRole('radio', { name: '모든 설정 항목' }).check()
  await first.getByRole('button', { name: '답 확인' }).click()
  await expect(first.getByRole('status')).toContainText('다시 생각해 보세요')
  expect(writes).toBe(0)
  await first.getByRole('radio', { name: '오늘 모임과 내 출석 상태' }).check()
  await first.getByRole('button', { name: '답 확인' }).click()
  await expect(first.getByRole('status')).toContainText('정답이에요')
  await expect.poll(() => writes).toBe(1)
  expect([...practices]).toEqual(['app-flow-attendee-route'])

  await page.reload()
  await expect(page.getByText('1 / 12문제 완료')).toBeVisible()
  await expect(page.locator('.study-practice-question').first().getByText('완료한 문제')).toBeVisible()
})

test('certification practice reveals an explanation, scores the session and retries', async ({ page }) => {
  const total = certificationTracks.sqld.questions.length
  // The session walks every SQLD question with three actions each, so its time budget grows with the bank.
  // CI: 97 questions fit in the 30 s default and 141 overran it, so a question takes about 0.21–0.31 s there;
  // 0.6 s a question leaves roughly three times that.
  test.setTimeout(30_000 + total * 600)
  // Like the count, the first question's chapter and explanation come from the track data.
  const [first] = certificationTracks.sqld.questions
  const chapterOf = (index) => certificationTracks.sqld.questions[index].chapter
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/certifications')
  await expect(page.getByRole('heading', { name: '자격증 스터디' })).toBeVisible()
  await expect(page.locator('.cert-catalog li')).toHaveCount(10)
  await page.getByRole('link', { name: /SQLD/ }).click()
  await page.getByRole('button', { name: '필기 연습' }).click()
  await expect(page.getByText(`1 / ${total} · ${chapterOf(0)}`)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('radio', { name: first.choices[first.answer], exact: true }).check()
  await page.getByRole('button', { name: '답 확인' }).click()
  await expect(page.getByRole('status').filter({ hasText: '정답이에요' })).toContainText(first.explanation.slice(0, 20))
  await page.getByRole('button', { name: '다음 문제' }).click()
  await expect(page.getByText(`2 / ${total} · ${chapterOf(1)}`)).toBeVisible()
  for (let question = 2; question <= total; question++) {
    await page.locator('.study-practice-question input[type="radio"]').first().check()
    await page.getByRole('button', { name: '답 확인' }).click()
    await page.getByRole('button', { name: question === total ? '결과 보기' : '다음 문제' }).click()
  }
  await expect(page.locator('.study-practice-finish')).toContainText(new RegExp(`\\d+ / ${total}개 정답`))
  await expect(page.locator('.study-practice-finish li')).toHaveCount(total)
  await page.getByRole('button', { name: '다시 풀기' }).click()
  await expect(page.getByText(`1 / ${total} · ${chapterOf(0)}`)).toBeVisible()
})

test('guest sees member access guidance for course and certification practice', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/study/app/practice')
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  await page.goto('/study/certifications')
  await expect(page.locator('[data-members-gate]')).toBeVisible()
})

test('course and certification practice have no serious accessibility violations', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/study-progress/app', (route) => route.fulfill({ json: {
    courseId: 'app', chapters: [], practices: [],
  } }))
  for (const path of ['/study/app/practice', '/study/certifications/sqld']) {
    await page.goto(path)
    if (path.includes('certifications')) await page.getByRole('button', { name: '필기 연습' }).click()
    await expect(page.locator('.study-practice-question').first()).toBeVisible()
    // The pressed tab fades to its color; a scan halfway reads a mix that is never shown for long.
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((each) => each instanceof CSSTransition).map((each) => each.finished)))
    const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(scan.violations.filter((item) => ['serious', 'critical'].includes(item.impact)), path).toEqual([])
  }
})
