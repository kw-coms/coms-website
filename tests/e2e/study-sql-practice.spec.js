import { expect, test } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { SQL_EXERCISES_BY_COURSE } from '../../src/pages/study/practice/sqlBank.ts'
import { SQL_INTERMEDIATE_RUNNER_CODE } from '../../src/pages/study/practice/sqlRunnerCode.ts'
import { asMember, mockOptionalApis } from './visualSupport.js'

test('SQL intermediate grades queries and restores completion alongside chapter quizzes', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const courseId = 'sql-intermediate'
  const exercise = SQL_EXERCISES_BY_COURSE[courseId][0]
  const progress = { courseId, chapters: [], practices: ['sql-intermediate-subq-corr-plan'] }
  await page.route('**/api/study-progress/sql-intermediate', (route) => route.fulfill({ json: progress }))
  await page.route(`**/api/study-progress/sql-intermediate/practices/${exercise.id}`, (route) => {
    expect(route.request().method()).toBe('PUT')
    expect(route.request().postDataJSON()).toEqual({ completed: true })
    progress.practices.push(exercise.id)
    return route.fulfill({ json: progress })
  })
  await page.route('**/study/api/run', (route) => {
    const { lang, code, tests } = route.request().postDataJSON()
    expect(lang).toBe('python')
    expect(code).toBe(SQL_INTERMEDIATE_RUNNER_CODE)
    expect(tests.map((input) => JSON.parse(input).variant)).toEqual([0, 1])
    const results = tests.map((input) => {
      const run = spawnSync('python3', ['-I', '-c', SQL_INTERMEDIATE_RUNNER_CODE], {
        input, encoding: 'utf8', timeout: 5000,
      })
      expect(run.status, run.stderr).toBe(0)
      return { stdout: run.stdout, stderr: run.stderr, exitCode: run.status }
    })
    return route.fulfill({ json: { ok: true, stage: 'run', results } })
  })

  await page.goto('/study/sql-intermediate#subq')
  await page.getByRole('link', { name: /이 장의 SQL 실습 1문제/ }).click()
  await expect(page).toHaveURL(/\/study\/sql-intermediate\/practice$/)
  await expect(page.getByRole('navigation', { name: 'SQL 실습 문제' }).getByRole('button')).toHaveCount(11)
  await expect(page.getByText('0 / 11개 통과')).toBeVisible()
  await expect(page.getByText('1 / 24문제 완료')).toBeVisible()

  const run = page.getByRole('button', { name: '실행하고 채점' })
  await run.click()
  await expect(page.getByText('결과를 다시 확인해 보세요.')).toBeVisible()
  await page.getByRole('textbox', { name: 'SQL 쿼리' }).fill(exercise.solution)
  await run.click()
  await expect(page.getByText('1 / 11개 통과')).toBeVisible()
  await expect(page.getByText('1 / 24문제 완료')).toBeVisible()
  const passed = page.getByText('통과했습니다.', { exact: true })
  await expect(passed).toBeVisible()

  if (process.env.SQLX_SCREENSHOT_DIR) {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => document.fonts.ready)
      await passed.evaluate((element) => {
        const bottom = element.getBoundingClientRect().bottom
        window.scrollTo({ top: window.scrollY + bottom - window.innerHeight + 72, behavior: 'instant' })
      })
      await expect(passed).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: join(process.env.SQLX_SCREENSHOT_DIR, `sql-intermediate-${width}x${height}.png`), animations: 'disabled' })
    }
  }

  await page.reload()
  await expect(page.getByRole('button', { name: `${exercise.title} ✓` })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'SQL 쿼리' })).toHaveValue(exercise.solution)
})
