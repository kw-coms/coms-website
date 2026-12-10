import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis, trackRequests } from './visualSupport.js'

// The two foundation lessons: a member gets the lesson with its chapter stepper and 목차, a guest only the titles.
const LESSONS = [
  { id: 'cs-basics', title: '컴퓨터 기초', first: '1. 비트·바이트와 2진수', last: '9. 종합 연습과 다음 단계', chapters: 9 },
  { id: 'linux-basics', title: '리눅스 기초', first: '1. 실습 환경 만들기', last: '9. 패키지, SSH, 네트워크 기초와 다음 단계', chapters: 9 },
]
const skipIntro = (page) => page.addInitScript(() => window.sessionStorage.setItem('coms.intro.played:v1', '1'))

for (const lesson of LESSONS) {
  test(`member sees the ${lesson.id} lesson with its table of contents`, async ({ page }) => {
    await skipIntro(page)
    await mockOptionalApis(page)
    await asMember(page)
    await page.route('**/api/study-progress**', (route) => route.fulfill({ json: [] }))
    await page.goto(`/study/${lesson.id}`)
    // The side TOC is gone: one page per chapter, a stepper with one segment per chapter, and the chapter list in the 목차 sheet.
    await expect(page.locator('nav.toc')).toBeHidden()
    await expect(page.locator('#progress-label')).toHaveText(`진도 0 / ${lesson.chapters}`) // the markup's own (hidden) counter still follows the progress
    const stepper = page.locator('.study-stepper')
    await expect(stepper).toBeVisible()
    await expect(stepper).toContainText(`1장 / ${lesson.chapters}장`)
    const segments = stepper.getByRole('navigation', { name: '장 이동' }).getByRole('button')
    await expect(segments).toHaveCount(lesson.chapters)
    await expect(segments.first()).toHaveAttribute('title', lesson.first)
    await expect(segments.last()).toHaveAttribute('title', lesson.last)
    await page.getByRole('button', { name: '목차' }).click()
    const sheet = page.getByRole('dialog', { name: '읽기 도우미' })
    const chapters = sheet.locator('.reader-sheet-toc ol > li:not(.sub)')
    await expect(chapters).toHaveCount(lesson.chapters)
    await expect(chapters.first()).toHaveText(lesson.first)
    await expect(chapters.last()).toHaveText(lesson.last)
    await page.keyboard.press('Escape')
    await expect(page.locator('section.part')).toHaveCount(lesson.chapters)
    await expect(page.locator('section.part.is-current')).toHaveCount(1)
    await expect(page.locator('input[data-done]')).toHaveCount(lesson.chapters)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })

  test(`guest sees only the ${lesson.id} chapter titles`, async ({ page }) => {
    const lessonRequests = trackRequests(page, /\/api\/study-lessons\//)
    await skipIntro(page)
    await mockOptionalApis(page)
    await page.goto(`/study/${lesson.id}`)
    await expect(page.getByRole('heading', { name: lesson.title, exact: true })).toBeVisible()
    const chapters = page.getByRole('list', { name: '목차' }).getByRole('listitem')
    await expect(chapters).toHaveCount(lesson.chapters)
    await expect(chapters.first()).toHaveText(lesson.first)
    await expect(chapters.last()).toHaveText(lesson.last)
    await expect(page.getByRole('heading', { name: '강의 본문은 동아리원만 볼 수 있어요' })).toBeVisible()
    await expect(page.locator('section.part')).toHaveCount(0)
    expect(lessonRequests).toEqual([])
  })
}
