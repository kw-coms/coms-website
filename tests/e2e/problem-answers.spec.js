import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// Problem 1100 is dc-range-sum, a built-in exercise whose answer the build leaves to the runner.
const PROBLEM = '/study/algorithms/1100'
const ID = 'dc-range-sum'
const EXPLAIN = '누적합 배열로 각 구간 합을 한 번에 구합니다.'

async function mockClub(page, { canManage, published = [] }) {
  const state = { published: [...published], requests: [] }
  await page.route('**/study/api/club', (route) => {
    const body = route.request().postDataJSON()
    state.requests.push(body)
    if (body.action === 'answer-list') return route.fulfill({ json: { published: state.published, canManage } })
    if (body.action === 'answer-get') {
      if (!canManage && !state.published.includes(body.problem)) {
        return route.fulfill({ status: 403, json: { error: 'forbidden', messageKo: '관리자가 답을 공개하면 볼 수 있어요.' } })
      }
      return route.fulfill({ json: { problem: body.problem, solution: { c: 'int main(void) { return 0; }', java: 'class Main {}', python: 'print(0)' },
        explain: EXPLAIN, published: state.published.includes(body.problem) } })
    }
    if (body.action === 'answer-publish') {
      state.published = body.published ? [body.problem] : []
      return route.fulfill({ json: { problem: body.problem, published: body.published } })
    }
    if (body.action === 'vote-get') return route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } })
    if (body.action === 'vote-stats') return route.fulfill({ json: { stats: {} } })
    return route.fulfill({ json: { problems: [] } })
  })
  return state
}

test.beforeEach(async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
})

test('a member sees only a notice until an admin publishes the answer', async ({ page }) => {
  const state = await mockClub(page, { canManage: false })
  await page.goto(PROBLEM)
  await expect(page.getByText('참고 답안은 관리자가 공개하면 볼 수 있어요.')).toBeVisible()
  await expect(page.getByRole('button', { name: '답 보기' })).toHaveCount(0)
  expect(state.requests.some((body) => body.action === 'answer-get')).toBe(false)
  // Published while the page stays open: the member can recheck without reloading.
  state.published = [ID]
  await page.getByRole('button', { name: '공개됐는지 다시 확인' }).click()
  await expect(page.getByRole('button', { name: '답 보기' })).toBeVisible()
})

test('a member opens a published answer after confirming', async ({ page }) => {
  await mockClub(page, { canManage: false, published: [ID] })
  await page.goto(PROBLEM)
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: '답 보기' }).click()
  await expect(page.getByRole('heading', { name: '참고 답안' })).toBeVisible()
  await expect(page.getByText(EXPLAIN)).toBeVisible()
  await expect(page.getByRole('button', { name: '회원에게 공개' })).toHaveCount(0)
})

test('an admin previews an answer and publishes it to members', async ({ page }) => {
  const state = await mockClub(page, { canManage: true })
  await page.goto(PROBLEM)
  await expect(page.getByText('지금은 관리자만 볼 수 있어요.')).toBeVisible()
  await page.getByRole('button', { name: '회원에게 공개' }).click()
  await expect(page.getByText('회원에게 공개된 답이에요.')).toBeVisible()
  await expect(page.getByRole('button', { name: '공개 취소' })).toBeVisible()
  expect(state.requests).toContainEqual({ action: 'answer-publish', problem: ID, published: true })
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: '답 보기' }).click()
  await expect(page.getByText(EXPLAIN)).toBeVisible()
})

test('a malformed answer response shows a retry instead of breaking the page', async ({ page }) => {
  await page.route('**/study/api/club', (route) => route.fulfill({ json: { problems: [] } }))
  await page.goto(PROBLEM)
  await expect(page.getByText('답 공개 여부를 확인하지 못했어요.')).toBeVisible()
  await expect(page.locator('.ex-solution').getByRole('button', { name: '다시 시도' })).toBeVisible()
})
