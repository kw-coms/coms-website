import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// A member's name reads "기수 이름" and opens that member's profile, wherever other members are listed.
const OTHER = 'k7m2xq9p4d'
const SECOND = 'p4r6s8t2vx'
const profile = {
  profileId: OTHER, name: '김보안', generation: '58', mine: false, headline: '', bio: '', interests: [], links: [], color: 'blue',
  featuredBadges: [], badges: [], ctf: { solved: 0, byCategory: {}, recent: [] },
  study: { chaptersDone: 0, practicesDone: 0, coursesCompleted: 0, courses: [] },
}

async function mockProfile(page) {
  await page.route(/\/api\/members\/[^/]+\/profile$/, (route) => route.fulfill({ status: 200, json: profile }))
  await page.route(/\/api\/community\/members\/[^/]+\/reputation$/, (route) => route.fulfill({
    status: 200, json: { score: 0, tier: 'NEW', tierLabel: '새내기', generation: null, breakdown: { posts: 0, comments: 0, upvotes: 0 } },
  }))
  await page.route(/\/api\/community\/posts\/by-author\//, (route) => route.fulfill({ status: 200, json: [] }))
}

test('a solver of an algorithm problem opens that member\'s profile', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockProfile(page)
  await page.route('**/study/api/club', (route) => {
    const body = route.request().postDataJSON()
    if (body.action === 'progress-member') return route.fulfill({ json: { solved: [], recent: [] } })
    if (body.action !== 'progress-solvers') return route.fulfill({ json: { problems: [] } })
    return route.fulfill({ json: { total: 3, solvers: [
      { name: '김보안', generation: '58', profileId: OTHER, solvedAt: Date.UTC(2026, 10, 30, 15, 30) },
      // Two members with the same name: the generation tells them apart.
      { name: '김보안', generation: '61', profileId: SECOND, solvedAt: Date.UTC(2026, 11, 1, 15, 30) },
      // A record without a profile id or generation stays plain text, not a link to nowhere.
      { name: '옛 기록', solvedAt: Date.UTC(2026, 11, 2, 15, 30) },
    ] } })
  })
  await page.goto('/study/algorithms/1100/solvers')
  const rows = page.locator('.judge-solver-list li')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText('58기 김보안')
  await expect(rows.nth(1)).toContainText('61기 김보안')
  await expect(rows.nth(2).getByRole('link')).toHaveCount(0)
  await expect(rows.nth(2)).toContainText('옛 기록')
  await expect(rows.nth(2)).not.toContainText('null')
  const link = rows.nth(0).getByRole('link', { name: '58기 김보안' })
  await expect(link).toHaveAttribute('href', `/members/${OTHER}`)
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`/members/${OTHER}$`))
  await expect(page.getByRole('heading', { name: '김보안', level: 1 })).toBeVisible()
})

test('a solver of a CTF challenge opens that member\'s profile', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await mockProfile(page)
  const challenge = { id: 'web-name-links', number: 1, title: '가상 기록', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '가상 요약', tier: 3, solvedCount: 2 }
  await page.route('**/api/ctf/challenges', (route) => route.fulfill({ json: [challenge] }))
  await page.route('**/api/ctf/progress', (route) => route.fulfill({ json: { solvedIds: [] } }))
  await page.route('**/api/ctf/challenges/*/vote', (route) => route.fulfill({ json: { count: 0, median: null, ownVote: null, canVote: false } }))
  await page.route('**/api/ctf/challenges/web-name-links', (route) => route.fulfill({ json: {
    challenge, briefing: '가상', hint: '힌트', flagFormat: 'COMS{...}', artifacts: [], author: "COM's 운영진", recentSolvers: [],
  } }))
  await page.route('**/api/ctf/challenges/*/solvers', (route) => route.fulfill({ json: [
    { name: '김보안', generation: '58', profileId: OTHER, solvedAt: '2026-12-01T09:00:00' },
    { name: '운영진', solvedAt: '2026-12-02T09:00:00' },
  ] }))
  await page.route('**/study/api/club', (route) => route.fulfill({ json: { solved: [], recent: [] } }))
  await page.goto('/study/ctf/1/solvers')
  const solvers = page.getByRole('region', { name: /푼 사람/ })
  await expect(solvers.getByRole('listitem')).toHaveCount(2)
  // No generation: the name alone, never "null기" or "0기".
  await expect(solvers.getByRole('listitem').nth(1)).toContainText('운영진')
  await expect(solvers.getByRole('listitem').nth(1)).not.toContainText(/null|0기/)
  await solvers.getByRole('link', { name: '58기 김보안' }).click()
  await expect(page).toHaveURL(new RegExp(`/members/${OTHER}$`))
  await expect(page.getByRole('heading', { name: '김보안', level: 1 })).toBeVisible()
})
