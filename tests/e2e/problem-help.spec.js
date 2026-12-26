import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

test('numbered problem hints open in order and discussion stays on the same problem', async ({ page }, info) => {
  await mockOptionalApis(page)
  await asMember(page)
  let listCalls = 0
  await page.route('**/api/community/posts?page=0&size=200', (route) => {
    listCalls++
    return route.fulfill({ json: [
      { id: 10, category: 'QUESTION', title: '[문제 11001번] 입력이 안 읽혀요', commentCount: 2 },
      { id: 11, category: 'QUESTION', title: '[문제 110012번] 다른 번호 질문' },
      { id: 12, category: 'GENERAL', title: '[문제 11001번] 일반 게시판 글' },
    ] })
  })
  await page.goto('/study/algorithms/11001/help')
  const help = page.locator('#judge-help')
  await expect(help).toBeVisible()
  expect(listCalls).toBe(0)
  await expect(help.getByRole('button').first()).toHaveText('질문 보기·쓰기')
  await expect(help.getByRole('button', { name: '힌트 1 보기' })).toBeVisible()
  await help.getByRole('button', { name: '힌트 1 보기' }).click()
  await expect(help.getByText('힌트 1', { exact: true })).toBeVisible()
  await help.getByRole('button', { name: '질문 보기' }).click()
  await expect(help.getByRole('link', { name: /입력이 안 읽혀요/ })).toHaveAttribute('href', '/community/10')
  await expect(help.getByRole('link', { name: /다른 번호 질문/ })).toHaveCount(0)
  await expect(help.getByRole('link', { name: /일반 게시판 글/ })).toHaveCount(0)
  expect(listCalls).toBe(1)
  await help.screenshot({ path: info.outputPath('problem-help-desktop.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await help.screenshot({ path: info.outputPath('problem-help-mobile.png') })
})

test('a written question uses the existing QUESTION board and escapes its content', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/community/posts?page=0&size=200', (route) => route.fulfill({ json: [] }))
  let created
  await page.route('**/api/community/posts', async (route) => {
    created = route.request().postDataJSON()
    await route.fulfill({ status: 201, json: { id: 777, title: created.title, category: 'QUESTION' } })
  })
  await page.route('**/api/community/posts/777', (route) => route.fulfill({ json: { id: 777, title: '[문제 11001번] 입력 질문', category: 'QUESTION' } }))
  await page.goto('/study/algorithms/11001/help')
  const help = page.locator('#judge-help')
  await help.getByRole('button', { name: '질문 보기' }).click()
  await expect(help.getByText('아직 이 문제의 질문이 없어요.')).toBeVisible()
  await help.getByRole('textbox', { name: '질문 제목' }).fill('입력 질문')
  await help.getByRole('textbox', { name: '질문 내용' }).fill('입력을 어떻게 읽나요? <script>alert(1)</script>')
  await help.getByRole('button', { name: '질문 등록' }).click()
  await expect(page).toHaveURL(/\/community\/777$/)
  expect(created.title).toBe('[문제 11001번] 입력 질문')
  expect(created.category).toBe('QUESTION')
  const blocks = JSON.parse(created.content)
  expect(blocks).toHaveLength(1)
  expect(blocks[0].content).toContain('&lt;script&gt;')
  expect(blocks[0].content).toMatch(/href="https?:\/\/(?:localhost|127\.0\.0\.1):\d+\/study\/algorithms\/11001"/)
  expect(blocks[0].content).toContain('/study/algorithms/11001')
})

test('members can find questions without comments from both catalogs', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/ctf/challenges', route => route.fulfill({ json: [] }))
  await page.route('**/api/ctf/progress', route => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/community/posts?*', route => route.fulfill({ json: [
    { id: 10, category: 'QUESTION', title: '[문제 11001번] 입력이 안 읽혀요', commentCount: 0 },
    { id: 11, category: 'QUESTION', title: '[CTF 3번] 이미 댓글이 있어요', commentCount: 2 },
    { id: 12, category: 'GENERAL', title: '일반 글입니다', commentCount: 0 },
  ] }))
  for (const path of ['/study/algorithms', '/study/ctf']) {
    await page.goto(path)
    await page.getByRole('link', { name: '댓글 없는 질문' }).click()
    await expect(page.getByRole('button', { name: '댓글 없는 질문', pressed: true })).toBeVisible()
    await expect(page.getByText(/입력이 안 읽혀요/).first()).toBeVisible()
    await expect(page.getByText(/이미 댓글이 있어요|일반 글입니다/)).toHaveCount(0)
    await page.getByRole('button', { name: '질문', exact: true }).click()
    await expect(page.getByText(/이미 댓글이 있어요/).first()).toBeVisible()
  }
  await page.goto('/study/algorithms/11001/help')
  await page.getByRole('button', { name: '질문 보기·쓰기' }).click()
  await expect(page.getByRole('link', { name: /첫 댓글 남기기/ })).toHaveAttribute('href', '/community/10')
})

test('the first comment removes a question from the waiting list but keeps it on the question board', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const post = {
    id: 31, title: '[CTF 3번] 순서가 궁금해요', content: '어떤 순서로 읽나요?', category: 'QUESTION',
    authorName: '질문자', authorDisplayName: '질문자', createdAt: '2026-12-26T09:00:00', commentCount: 0,
  }
  await page.route('**/api/community/posts?*', route => route.fulfill({ json: [post] }))
  await page.route('**/api/community/posts/31', route => route.fulfill({ json: post }))
  await page.route('**/api/community/posts/31/comments', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [] })
    post.commentCount++
    return route.fulfill({ json: { id: 45, authorName: '답변자', content: '시간순으로 살펴보세요.', createdAt: '2026-12-26T09:01:00' } })
  })
  await page.goto('/community?cat=NO_REPLY')
  await page.getByText(post.title, { exact: true }).filter({ visible: true }).click()
  await page.getByRole('textbox', { name: '댓글', exact: true }).fill('시간순으로 살펴보세요.')
  await page.getByRole('button', { name: '등록', exact: true }).click()
  await expect(page.getByText('시간순으로 살펴보세요.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '목록', exact: true }).first().click()
  await expect(page).toHaveURL(/community\?cat=NO_REPLY$/)
  await expect(page.getByText('지금은 댓글 없는 질문이 없습니다.').filter({ visible: true })).toBeVisible()
  await page.getByRole('button', { name: '질문', exact: true }).click()
  await expect(page.getByText(post.title, { exact: true }).filter({ visible: true })).toBeVisible()
})
