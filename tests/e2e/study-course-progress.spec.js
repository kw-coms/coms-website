import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

test('lesson progress restores from the account and imports browser progress only on request', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const legacyKey = 'coms-git-study-progress'
  await page.addInitScript((key) => localStorage.setItem(key, JSON.stringify({ branch: true })), legacyKey)
  const chapters = new Set(['start'])
  const state = () => ({ courseId: 'git', chapters: [...chapters], practices: [] })
  const imports = []
  await page.route('**/api/study-progress', (route) => route.fulfill({ json: [state()] }))
  await page.route('**/api/study-progress/git', (route) => route.fulfill({ json: state() }))
  await page.route('**/api/study-progress/git/merge', (route) => {
    const imported = route.request().postDataJSON().chapters
    imports.push(imported)
    imported.forEach((chapter) => chapters.add(chapter))
    return route.fulfill({ json: state() })
  })
  await page.route('**/api/study-progress/git/chapters/*', (route) => {
    const chapter = route.request().url().split('/').at(-1)
    if (route.request().postDataJSON().completed) chapters.add(chapter)
    else chapters.delete(chapter)
    return route.fulfill({ json: state() })
  })

  await page.goto('/study/git')
  const initial = page.locator('input[data-done=start]')
  const legacy = page.locator('input[data-done=branch]')
  await expect(initial).toBeChecked()
  await expect(legacy).not.toBeChecked()
  expect(imports).toEqual([])

  await page.getByRole('button', { name: /이 브라우저의 내 진도 1개 가져오기/ }).click()
  await expect(legacy).toBeChecked()
  expect(imports).toEqual([['branch']])
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), legacyKey)).toContain('branch')

  await initial.click()
  await expect.poll(() => chapters.has('start')).toBe(false)
  await page.reload()
  await expect(legacy).toBeChecked()
  await expect(initial).not.toBeChecked()
  await expect(page.getByRole('button', { name: /진도 .*가져오기/ })).toHaveCount(0)

  await page.goto('/study')
  await expect(page.getByRole('link', { name: /강의 이어가기.*Git/ })).toHaveAttribute('href', '/study/git#start')
})

test('a progress outage offers a retry without moving an open lesson', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  let failProgress
  const failure = new Promise((resolve) => { failProgress = resolve })
  let attempts = 0
  await page.route('**/api/study-progress/git', async (route) => {
    attempts += 1
    if (attempts === 1) {
      await failure
      return route.fulfill({ status: 403, json: { message: '테스트용 진도 조회 실패' } })
    }
    return route.fulfill({ json: { courseId: 'git', chapters: ['start'], practices: [] } })
  })

  await page.goto('/study/git')
  const heading = page.locator('#release h2')
  await heading.scrollIntoViewIfNeeded()
  await page.evaluate(() => document.fonts.ready)
  const position = () => heading.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)
  const before = await position()
  failProgress()
  const retry = page.getByRole('button', { name: '다시 불러오기', exact: true })
  await expect(retry).toBeVisible()
  expect(Math.abs((await position()) - before)).toBeLessThanOrEqual(1)
  await retry.click()
  await expect(page.locator('input[data-done=start]')).toBeChecked()
})
