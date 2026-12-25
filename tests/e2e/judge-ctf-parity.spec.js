import { expect, test } from '@playwright/test'
import { asMember, expectMapFoldKeepsFocus, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

const app = { id: 'app-state-review', number: 2, title: '앱 상태 흐름', category: 'APP', difficulty: 'ADVANCED', points: 300, summary: '가상 앱 이벤트를 비교합니다.', solvedCount: 1, tier: 14 }

/** An in-memory 후기 store with the shape both the runner and the CTF backend return. */
function reviewStore() {
  const store = { solver: false, comments: [{ id: 'c-other', name: '다른 회원', content: '표를 먼저 정리했어요.', at: 1_765_000_000_000, mine: false }], posts: [], deletes: [] }
  store.list = () => store.solver
    ? { canView: true, canPost: true, total: store.comments.length, comments: store.comments }
    : { canView: false, canPost: false, total: store.comments.length, comments: [] }
  store.post = (content) => {
    store.posts.push(content)
    store.comments.push({ id: `c-${store.posts.length}`, name: '홍길동', content, at: 1_765_100_000_000 + store.posts.length, mine: true })
  }
  store.remove = (id) => { store.deletes.push(id); store.comments = store.comments.filter((item) => item.id !== id) }
  return store
}

async function exerciseReviews(page, store) {
  const tabs = page.getByRole('navigation', { name: '문제 메뉴' })
  await tabs.getByRole('link', { name: '후기', exact: true }).click()
  const reviews = page.getByRole('region', { name: '후기' })
  await expect(reviews.getByText('이 문제를 해결하면 후기 1개를 볼 수 있어요.')).toBeVisible()
  await expect(reviews.getByRole('listitem')).toHaveCount(0)
  await expect(reviews.getByRole('textbox')).toHaveCount(0)
  store.solver = true
  await page.reload()
  await expect(reviews.getByRole('listitem')).toHaveCount(1)
  await expect(reviews.getByRole('button', { name: '내 후기 삭제' })).toHaveCount(0)
  await reviews.getByRole('textbox', { name: '후기 쓰기' }).fill('함수를 나누니 쉬웠어요')
  await expect(reviews.getByText('12/1000')).toBeVisible()
  await reviews.getByRole('button', { name: '후기 남기기' }).click()
  await expect(reviews.getByRole('listitem')).toHaveCount(2)
  // Newest first, and only the author's own review has a delete button.
  await expect(reviews.getByRole('listitem').first()).toContainText('함수를 나누니 쉬웠어요')
  expect(store.posts).toEqual(['함수를 나누니 쉬웠어요'])
  await expect(reviews.getByRole('button', { name: '내 후기 삭제' })).toHaveCount(1)
  page.once('dialog', (dialog) => { expect(dialog.message()).toContain('삭제'); void dialog.dismiss() })
  await reviews.getByRole('button', { name: '내 후기 삭제' }).click()
  await expect(reviews.getByRole('listitem')).toHaveCount(2)
  expect(store.deletes).toEqual([])
  page.once('dialog', (dialog) => void dialog.accept())
  await reviews.getByRole('button', { name: '내 후기 삭제' }).click()
  await expect(reviews.getByRole('listitem')).toHaveCount(1)
  expect(store.deletes).toEqual(['c-1'])
}

async function exerciseReport(page, prefix, pathPattern) {
  let sent
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.route('**/api/ask', async (route) => { sent = route.request().postDataJSON(); await route.fulfill({ status: 204 }) })
  await page.getByRole('button', { name: '오류 신고' }).click()
  const dialog = page.getByRole('dialog', { name: '문제 오류 신고' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('textbox', { name: '어떤 오류인가요?' }).fill('짧')
  await dialog.getByRole('button', { name: '신고 보내기' }).click()
  await expect(dialog.getByRole('alert')).toContainText('5자 이상')
  expect(sent).toBeUndefined()
  await dialog.getByRole('textbox', { name: '어떤 오류인가요?' }).fill('예제 출력이 설명과 달라요.')
  await dialog.getByRole('button', { name: '신고 보내기' }).click()
  await expect(dialog.getByRole('status')).toContainText('신고를 보냈어요')
  expect(sent.topic).toBe('PROBLEM_REPORT')
  expect(sent.question).toBe(`${prefix} 예제 출력이 설명과 달라요.`)
  expect(sent.pagePath).toMatch(pathPattern)
  expect(sent.pagePath.length).toBeLessThanOrEqual(200)
  expect(sent.honeypot).toBe('')
  await dialog.getByRole('button', { name: '닫기' }).click()
  await expect(dialog).toBeHidden()
}

test('algorithm: 후기 is locked until solved, then posts and deletes, and 오류 신고 sends PROBLEM_REPORT', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const store = reviewStore()
  await page.route('**/study/api/club', (route) => {
    const body = route.request().postDataJSON()
    if (body.action === 'comment-list') return route.fulfill({ json: store.list() })
    if (body.action === 'comment-post') { store.post(body.content); return route.fulfill({ json: { id: 'x' } }) }
    if (body.action === 'comment-delete') { store.remove(body.id); return route.fulfill({ json: { ok: true } }) }
    if (body.action === 'vote-stats') return route.fulfill({ json: { stats: {} } })
    return route.fulfill({ json: {} })
  })
  await page.goto('/study/algorithms/1001')
  await exerciseReviews(page, store)
  await page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '문제', exact: true }).click()
  await expect(page.locator('#judge-statement')).toBeVisible()
  const title = await page.getByRole('heading', { level: 1 }).innerText()
  await exerciseReport(page, `[알고리즘 1001번 ${title}]`, /^\/study\/algorithms\/1001(\/|$)/)
})

test('CTF: 난이도 투표 refreshes the list tier, 후기 mirrors the algorithm, and 오류 신고 sends PROBLEM_REPORT', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const store = reviewStore()
  let challenge = { ...app }
  let listCalls = 0
  let vote = { count: 2, median: 14, ownVote: null, canVote: false }
  const puts = []
  await page.route('**/api/ctf/challenges', (route) => { listCalls += 1; return route.fulfill({ json: [challenge] }) })
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: store.solver ? [app.id] : [] } }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: {
    challenge, briefing: '가상 앱 상태를 확인하세요.', hint: '로그의 첫 행을 보세요.', flagFormat: 'COMS{...}', artifacts: [{ name: 'timeline.txt', content: '1. login' }],
  } }))
  await page.route('**/api/ctf/challenges/app-state-review/vote', (route) => {
    if (route.request().method() === 'PUT') {
      puts.push(route.request().postDataJSON())
      vote = { count: 3, median: 18, ownVote: puts.at(-1).tier, canVote: true }
      challenge = { ...app, votes: 3, votedTier: 18 }
    }
    return route.fulfill({ json: vote })
  })
  await page.route('**/api/ctf/challenges/app-state-review/comments', (route) => {
    if (route.request().method() === 'POST') { store.post(route.request().postDataJSON().content); return route.fulfill({ status: 201, json: { id: 'x' } }) }
    return route.fulfill({ json: store.list() })
  })
  await page.route('**/api/ctf/challenges/app-state-review/comments/*', (route) => { store.remove(route.request().url().split('/').pop()); return route.fulfill({ status: 204 }) })

  await page.goto('/study/ctf/2')
  const voting = page.getByRole('region', { name: '난이도 투표' })
  await expect(voting.getByText('이 문제를 해결하면 난이도에 투표할 수 있어요.')).toBeVisible()
  store.solver = true
  vote = { ...vote, canVote: true }
  await page.reload()
  await voting.getByRole('combobox', { name: '체감 난이도' }).selectOption('18')
  const before = listCalls
  await voting.getByRole('button', { name: '투표하기' }).click()
  await expect(voting.getByText('내 투표 플래티넘 III')).toBeVisible()
  expect(puts).toEqual([{ tier: 18 }])
  await expect(page.locator('.pj-head .judge-tier')).toContainText('플래티넘 III')
  await expect(page.locator('.pj-head .judge-tier')).toContainText('투표')
  await expect.poll(() => listCalls).toBeGreaterThan(before)

  store.solver = false
  await page.reload()
  await exerciseReviews(page, store)
  await expect(page).toHaveURL(/\/study\/ctf\/2\/reviews/)
  await page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link', { name: '문제', exact: true }).click()
  await expect(page.getByRole('region', { name: '첨부 파일' }).getByRole('button', { name: 'timeline.txt 내려받기' })).toBeVisible()
  await exerciseReport(page, '[CTF 2번 앱 상태 흐름]', /^\/study\/ctf\/2$/)
  await expect(page.getByRole('navigation', { name: '문제 메뉴' }).getByRole('link')).toHaveText(['문제', '질문', '풀이', '푼 사람', '후기'])
})

test('CTF: a tier picked before the solve record arrives survives the second vote read', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  let release
  const held = new Promise((resolve) => { release = resolve })
  let voteReads = 0
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [app] }))
  await page.route('**/api/ctf/progress', async (route) => { await held; return route.fulfill({ json: { solvedIds: [app.id] } }) })
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: {
    challenge: app, briefing: '가상 앱 상태를 확인하세요.', hint: '로그의 첫 행을 보세요.', flagFormat: 'COMS{...}', artifacts: [],
  } }))
  await page.route('**/api/ctf/challenges/app-state-review/vote', (route) => { voteReads += 1; return route.fulfill({ json: { count: 2, median: 14, ownVote: null, canVote: true } }) })
  await page.route('**/api/ctf/challenges/app-state-review/comments', (route) => route.fulfill({ json: [] }))

  await page.goto('/study/ctf/2')
  const pick = page.getByRole('region', { name: '난이도 투표' }).getByRole('combobox', { name: '체감 난이도' })
  await pick.selectOption('18')
  const before = voteReads
  release()
  await expect.poll(() => voteReads).toBeGreaterThan(before)
  await expect(page.getByRole('region', { name: '난이도 투표' }).getByRole('button', { name: '투표하기' })).toBeEnabled()
  await expect(pick).toHaveValue('18')
})

test('CTF catalog: the voted tier shows in the badge and drives the 난이도 filter', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [{ ...app, votes: 3, votedTier: 18 }] }))
  await page.goto('/study/ctf')
  const badge = page.locator('.judge-table-item .judge-tier')
  await expect(badge).toContainText('플래티넘 III')
  await expect(badge).toContainText('투표')
  await page.getByRole('combobox', { name: '난이도' }).selectOption('gold')
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: '앱 상태 흐름' })).toHaveCount(0)
  await page.getByRole('combobox', { name: '난이도' }).selectOption('platinum')
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: '앱 상태 흐름' })).toBeVisible()
})

test('CTF: an out-of-range voted tier lands in the top family and the vote offers only CTF tiers', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [{ ...app, votes: 3, votedTier: 27 }] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [app.id] } }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: {
    challenge: app, briefing: 'b', hint: 'h', flagFormat: 'COMS{...}', artifacts: [{ name: 'a.txt', content: 'x' }],
  } }))
  await page.route('**/api/ctf/challenges/app-state-review/vote', (route) => route.fulfill({ json: { count: 3, median: 18, ownVote: null, canVote: true } }))
  await page.goto('/study/ctf?tier=platinum')
  await expect(page.locator('.judge-catalog-list').getByRole('link', { name: '앱 상태 흐름' })).toBeVisible()
  await expect(page.locator('.judge-table-item .judge-tier')).toContainText('플래티넘 I')
  await page.locator('.judge-catalog-list').getByRole('link', { name: '앱 상태 흐름' }).click()
  await expect(page.getByRole('combobox', { name: '체감 난이도' }).locator('option')).toHaveCount(21)
})

const second = { ...app, id: 'web-session-order', number: 3, title: '세션 기록 읽기', category: 'WEB', tier: 3 }

test('CTF report: the draft does not follow to another problem, Escape returns focus, and the server message of a full review list shows', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [app, second] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [app.id, second.id] } }))
  await page.route(/\/api\/ctf\/challenges\/[a-z-]+$/, (route) => route.fulfill({ json: {
    challenge: app, briefing: 'b', hint: 'h', flagFormat: 'COMS{...}', artifacts: [{ name: 'a.txt', content: 'x' }],
  } }))
  await page.route(/\/api\/ctf\/challenges\/[a-z-]+\/(vote|solvers)$/, (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: true } }))
  await page.route(/\/comments$/, (route) => route.request().method() === 'POST'
    ? route.fulfill({ status: 409, json: { message: '이 문제에는 후기를 더 남길 수 없어요.' } })
    : route.fulfill({ json: { canView: true, canPost: true, total: 0, comments: [] } }))
  await page.goto('/study/ctf/2')
  const opener = page.getByRole('button', { name: '오류 신고' })
  await opener.click()
  await page.getByRole('dialog').getByRole('textbox').fill('이 문제의 오류 내용')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(opener).toBeFocused()
  // In-app navigation keeps the page mounted: only the key on the report resets the draft.
  await page.getByRole('navigation', { name: '이전·다음 문제' }).getByRole('link', { name: /다음 문제/ }).click()
  await expect(page).toHaveURL(/\/study\/ctf\/3/)
  await page.getByRole('button', { name: '오류 신고' }).click()
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue('')
  await page.keyboard.press('Escape')
  await page.goto('/study/ctf/3/reviews')
  await page.getByRole('textbox', { name: '후기 쓰기' }).fill('후기 내용입니다')
  await page.getByRole('button', { name: '후기 남기기' }).click()
  await expect(page.getByRole('alert')).toHaveText('이 문제에는 후기를 더 남길 수 없어요.')
})

test('report: off by the site setting shows the notice, and an expired session is renewed once', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [app] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/app-state-review', (route) => route.fulfill({ json: {
    challenge: app, briefing: 'b', hint: 'h', flagFormat: 'COMS{...}', artifacts: [{ name: 'a.txt', content: 'x' }],
  } }))
  await page.route('**/api/ctf/challenges/app-state-review/vote', (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } }))
  let enabled = false
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: enabled } }))
  await page.goto('/study/ctf/2')
  await page.getByRole('button', { name: '오류 신고' }).click()
  await expect(page.getByRole('dialog').getByText('지금은 오류 신고를 받을 수 없어요')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(0)
  await page.keyboard.press('Escape')
  enabled = true
  let asks = 0
  let refreshes = 0
  await page.route('**/api/ask', (route) => { asks += 1; return route.fulfill({ status: asks === 1 ? 400 : 204, json: asks === 1 ? { message: 'bad' } : undefined }) })
  await page.route('**/api/auth/refresh', (route) => { refreshes += 1; return route.fulfill({ status: 200, json: {} }) })
  await page.reload()
  await page.getByRole('button', { name: '오류 신고' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('만료된 세션에서 보내요')
  await page.getByRole('button', { name: '신고 보내기' }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('신고를 보냈어요')
  expect([asks, refreshes]).toEqual([2, 1])
})

test('CTF: solving from an unsolved + gold list keeps the gold filter for prev/next', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const gold = (id, number) => ({ ...app, id, number, title: `골드 ${number}`, tier: 14 })
  const silver = { ...app, id: 'silver-3', number: 3, title: '실버 3', tier: 8 }
  const items = [gold('g-2', 2), silver, gold('g-4', 4), gold('g-5', 5)]
  let solved = false
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: items }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: solved ? ['g-4'] : [] } }))
  await page.route(/\/api\/ctf\/challenges\/[a-z0-9-]+$/, (route) => route.fulfill({ json: {
    challenge: items[0], briefing: 'b', hint: 'h', flagFormat: 'COMS{...}', artifacts: [{ name: 'a.txt', content: 'x' }],
  } }))
  await page.route(/\/api\/ctf\/challenges\/[a-z0-9-]+\/(vote|solvers)$/, (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } }))
  await page.route('**/api/ctf/challenges/g-4/submissions', (route) => { solved = true; return route.fulfill({ json: { correct: true, firstSolve: true } }) })
  await page.goto('/study/ctf/4?status=unsolved&tier=gold')
  const step = page.getByRole('navigation', { name: '이전·다음 문제' })
  await expect(step.getByRole('link', { name: /이전 문제/ })).toHaveAttribute('href', /\/study\/ctf\/2\?.*tier=gold/)
  await page.getByLabel('찾은 플래그').fill('COMS{x}')
  await page.getByRole('button', { name: '제출하고 확인' }).click()
  await expect(page.getByRole('complementary', { name: '문제 정보' }).getByText('해결', { exact: true })).toBeVisible()
  // Neighbours stay inside gold (the silver 3 is skipped) while the status filter is gone.
  const prev = await step.getByRole('link', { name: /이전 문제/ }).getAttribute('href')
  const next = await step.getByRole('link', { name: /다음 문제/ }).getAttribute('href')
  expect(prev).toMatch(/^\/study\/ctf\/2\?/)
  expect(next).toMatch(/^\/study\/ctf\/5\?/)
  for (const href of [prev, next]) {
    expect(href).toContain('tier=gold')
    expect(href).not.toContain('status=')
  }
})

test('CTF catalog: the fold toggle keeps focus and its place while folding and unfolding', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [app] }))
  await page.goto('/study/ctf')
  await expectMapFoldKeepsFocus(page)
})
