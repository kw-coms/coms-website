import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis, trackRequests } from './visualSupport.js'

// The two foundation lessons: a member gets the lesson with its table of contents, a guest only the titles.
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
    const toc = page.locator('nav.toc')
    await expect(toc).toBeVisible()
    await expect(toc.locator('#progress-label')).toHaveText(`진도 0 / ${lesson.chapters}`)
    await expect(toc.locator('ol > li:not(.sub)')).toHaveCount(lesson.chapters)
    await expect(toc.locator('ol > li:not(.sub)').first()).toHaveText(lesson.first)
    await expect(toc.locator('ol > li:not(.sub)').last()).toHaveText(lesson.last)
    await expect(page.locator('section.part')).toHaveCount(lesson.chapters)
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
