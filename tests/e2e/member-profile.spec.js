import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

const ME = '2023000002'
const OTHER = '2024000001'
const ME_PID = 'h3n8vw5r2c'
const OTHER_PID = 'k7m2xq9p4d'
const PID = { [ME]: ME_PID, [OTHER]: OTHER_PID }
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 19)

const emptyProfile = (studentId, name, mine) => ({
  profileId: PID[studentId], name, generation: null, mine, headline: '', bio: '', interests: [], links: [], color: 'blue',
  featuredBadges: [], badges: [], ctf: { solved: 0, byCategory: {}, recent: [] },
  study: { chaptersDone: 0, practicesDone: 0, coursesCompleted: 0, courses: [] },
})

const otherProfile = {
  ...emptyProfile(OTHER, '김보안', false),
  generation: '15',
  headline: '리버싱과 포렌식을 좋아해요',
  bio: '<b>굵게</b> 쓰려던 소개\n둘째 줄',
  interests: ['보안', '리버싱'],
  links: [{ type: 'GITHUB', url: 'https://github.com/example' }, { type: 'OTHER', url: 'javascript:alert(1)' }],
  color: 'violet',
  badges: [{ id: 'community:active', kind: 'COMMUNITY', label: '커뮤니티 활동' }, { id: 'ctf:1', kind: 'CTF', label: 'CTF 실버' }],
  featuredBadges: ['ctf:1'],
  ctf: { solved: 3, byCategory: { REVERSING: 2, WEB: 1 }, recent: [{ id: 'rev-one', number: 7, title: '거꾸로 읽는 바이트', category: 'REVERSING', solvedAt: day(-1) }] },
  study: { chaptersDone: 6, practicesDone: 2, coursesCompleted: 1, courses: [{ courseId: 'sql', chaptersDone: 6, chapterTotal: 6, practicesDone: 2, completed: true }] },
}

async function mockProfileApis(page, profiles, solves) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
  // An old /members/<student id> address asks the server for the profile id (members only).
  await page.route(/\/api\/member-profile-ids\/[^/]+$/, (route) => {
    const pid = PID[decodeURIComponent(route.request().url().split('/').at(-1))]
    return pid ? route.fulfill({ status: 200, json: { profileId: pid } }) : route.fulfill({ status: 404, json: { message: '회원을 찾을 수 없습니다.' } })
  })
  await page.route(/\/api\/members\/[^/]+\/profile$/, (route) => {
    const id = decodeURIComponent(route.request().url().split('/').at(-2))
    return profiles[id] ? route.fulfill({ status: 200, json: profiles[id] }) : route.fulfill({ status: 404, json: { message: '회원을 찾을 수 없습니다.' } })
  })
  await page.route(/\/api\/community\/members\/[^/]+\/reputation$/, (route) => route.fulfill({
    status: 200, json: { score: 12, tier: 'ACTIVE', tierLabel: '활동', generation: null, breakdown: { posts: 2, comments: 4, upvotes: 1 } },
  }))
  await page.route(/\/api\/community\/posts\/by-author\//, (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/study/api/club', (route) => route.fulfill({ status: 200, json: { problems: [] } }))
  await page.route(/\/api\/members\/[^/]+\/algorithm-solves$/, (route) => {
    const id = decodeURIComponent(route.request().url().split('/').at(-2))
    return route.fulfill({ status: 200, json: solves[id] ?? { solved: [], recent: [] } })
  })
}

// Production once answered the solves with a Jackson node's getters instead of the runner's JSON; the page crashed on
// solved.length and showed the route error. A malformed answer must fail the algorithm section only.
test('a malformed solves answer fails the algorithm section, not the profile page', async ({ page }) => {
  const jacksonBean = { array: false, containerNode: true, empty: false, nodeType: 'OBJECT', object: true, textual: false, valueNode: false }
  await mockProfileApis(page, { [OTHER_PID]: otherProfile }, { [OTHER_PID]: jacksonBean })
  await page.goto(`/members/${OTHER_PID}`)
  await expect(page.getByRole('heading', { name: '김보안', level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: '알고리즘' })).toContainText('풀이 기록을 불러오지 못했습니다.')
  await expect(page.getByRole('region', { name: 'CTF' })).toContainText('거꾸로 읽는 바이트')
  await expect(page.getByText('페이지를 표시할 수 없습니다.')).toHaveCount(0)
})

test('the community profile address opens the site-wide profile, with links, badges and every section', async ({ page }) => {
  await mockProfileApis(page, { [OTHER_PID]: otherProfile }, { [OTHER_PID]: { solved: [1001, 1002], recent: [{ number: 1002, at: Date.now() }, { number: 1001, at: Date.now() - 86400000 }] } })
  await page.goto(`/community/members/${OTHER}`)
  // The old student-id address is swapped for the random profile id.
  await expect(page).toHaveURL(new RegExp(`/members/${OTHER_PID}$`))
  await expect(page.getByRole('heading', { name: '김보안', level: 1 })).toBeVisible()
  await expect(page).toHaveTitle(/^김보안 \| 회원 프로필/)
  await expect(page.getByText('리버싱과 포렌식을 좋아해요')).toBeVisible()
  await expect(page.getByRole('list', { name: '대표 배지' })).toHaveText('CTF 실버')
  await expect(page.getByRole('list', { name: '관심 분야' }).getByRole('listitem')).toHaveText(['보안', '리버싱'])
  // Only the https link becomes a link; the bio's markup stays text.
  const links = page.getByRole('list', { name: '링크' }).getByRole('link')
  await expect(links).toHaveCount(1)
  await expect(links.first()).toHaveAttribute('href', 'https://github.com/example')
  await expect(links.first()).toHaveAttribute('rel', /noopener/)
  await expect(page.getByText('<b>굵게</b> 쓰려던 소개')).toBeVisible()
  await expect(page.locator('main b', { hasText: '굵게' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '프로필 꾸미기' })).toHaveCount(0)

  const algorithm = page.getByRole('region', { name: '알고리즘' })
  await expect(algorithm).toContainText('2 문제 해결')
  await expect(algorithm.getByRole('link').first()).toHaveAttribute('href', '/study/algorithms/1002')
  const ctf = page.getByRole('region', { name: 'CTF' })
  await expect(ctf).toContainText('3 문제 해결')
  await expect(ctf).toContainText('리버싱 2')
  await expect(ctf.getByRole('link', { name: /거꾸로 읽는 바이트/ })).toHaveAttribute('href', '/study/ctf/7')
  await expect(page.getByRole('region', { name: '스터디' }).getByRole('link', { name: /SQL/ })).toHaveAttribute('href', '/study/sql')
  await expect(page.getByRole('region', { name: '커뮤니티' })).toContainText('활동 · 12점')
  // Someone else's empty list offers no action that only its owner could take.
  await expect(page.getByRole('region', { name: '작성한 글' })).toContainText('아직 쓴 글이 없어요.')
  await expect(page.getByRole('link', { name: '커뮤니티에 글 쓰러 가기' })).toHaveCount(0)
})

test('an unknown member says so', async ({ page }) => {
  await mockProfileApis(page, {}, {})
  await page.goto('/members/z9z9z9z9z9')
  await expect(page.getByRole('heading', { name: '회원을 찾을 수 없습니다.' })).toBeVisible()
})

test('an old student-id address nobody holds says so, without leaking anything', async ({ page }) => {
  await mockProfileApis(page, {}, {})
  await page.goto('/members/2099999999')
  await expect(page.getByRole('heading', { name: '회원을 찾을 수 없습니다.' })).toBeVisible()
  await expect(page).toHaveURL(/\/members\/2099999999$/)
})

test('an old address whose lookup fails offers a retry instead of saying nobody has it', async ({ page }) => {
  await mockProfileApis(page, { [OTHER_PID]: otherProfile }, {})
  let calls = 0
  await page.route(/\/api\/member-profile-ids\/[^/]+$/, (route) => {
    calls += 1
    return calls === 1 ? route.fulfill({ status: 500, json: { message: 'boom' } }) : route.fulfill({ status: 200, json: { profileId: OTHER_PID } })
  })
  await page.goto(`/members/${OTHER}`)
  await expect(page.getByRole('heading', { name: '프로필을 불러오지 못했습니다.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '회원을 찾을 수 없습니다.' })).toHaveCount(0)
  await page.getByRole('button', { name: '다시 시도' }).click()
  await expect(page).toHaveURL(new RegExp(`/members/${OTHER_PID}$`))
})

test('my profile: 내 프로필 in the header, next actions when empty, and 프로필 꾸미기 saves through the editor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  let mine = emptyProfile(ME, '홍길동', true)
  mine.badges = [{ id: 'study:web', kind: 'STUDY', label: '강의 완주' }]
  const saved = []
  await mockProfileApis(page, { [ME_PID]: mine }, {})
  await page.route('**/api/members/me/profile', async (route) => {
    const body = route.request().postDataJSON()
    saved.push(body)
    mine = { ...mine, ...body }
    await route.fulfill({ status: 200, json: mine })
  })
  await page.route(new RegExp(`/api/members/${ME_PID}/profile$`), (route) => route.fulfill({ status: 200, json: mine }))

  await page.goto('/')
  await page.getByRole('button', { name: '내 프로필' }).click()
  await expect(page).toHaveURL(new RegExp(`/members/${ME_PID}$`))
  for (const action of ['알고리즘 문제 풀러 가기', 'CTF 문제 풀러 가기', '스터디 강의 보러 가기', '커뮤니티에 글 쓰러 가기']) {
    await expect(page.getByRole('link', { name: action })).toBeVisible()
  }

  await page.getByRole('link', { name: '프로필 꾸미기' }).click()
  await expect(page).toHaveURL(/\/settings#settings-customize$/)
  await expect(page.locator('details#settings-customize')).toHaveAttribute('open', '')
  const editor = page.getByRole('form', { name: '프로필 꾸미기' })
  await editor.getByLabel('한 줄 소개').fill('웹과 알고리즘을 공부해요')
  await editor.getByLabel('자기소개').fill('첫 줄\n둘째 줄')
  for (const interest of ['웹', '알고리즘', 'AI', '게임', '디자인']) await editor.getByRole('button', { name: interest, exact: true }).click()
  await expect(editor.getByRole('button', { name: '보안', exact: true })).toBeDisabled()
  await editor.getByRole('radio', { name: '보라' }).check({ force: true })
  await editor.getByRole('button', { name: '웹 기초 완주' }).click()

  // A non-https link is caught before anything is sent.
  await editor.getByRole('button', { name: '링크 추가' }).click()
  await editor.getByLabel('1번째 링크 주소').fill('http://github.com/hong')
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect(editor.getByRole('alert')).toContainText('https://')
  expect(saved).toHaveLength(0)

  await editor.getByLabel('1번째 링크 주소').fill('https://github.com/hong')
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect(page.getByText('프로필을 저장했어요.')).toBeVisible()
  expect(saved).toEqual([{
    headline: '웹과 알고리즘을 공부해요', bio: '첫 줄\n둘째 줄', interests: ['웹', '알고리즘', 'AI', '게임', '디자인'],
    links: [{ type: 'GITHUB', url: 'https://github.com/hong' }], color: 'violet', featuredBadges: ['study:web'],
  }])

  await editor.getByRole('link', { name: '내 프로필 보기' }).click()
  await expect(page.getByText('웹과 알고리즘을 공부해요')).toBeVisible()
  await expect(page.getByRole('list', { name: '대표 배지' })).toHaveText('웹 기초 완주')
})

test('settings: a section list beside the content on desktop, one column on phones', async ({ page }) => {
  await mockProfileApis(page, { [ME_PID]: emptyProfile(ME, '홍길동', true) }, {})
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings')
  const nav = page.getByRole('navigation', { name: '설정 바로가기' })
  await expect(nav).toBeVisible()
  await expect(nav.getByRole('link')).toHaveText(['회원 정보', '프로필 꾸미기', '알림', '이메일', '비밀번호', '미니앱 저장공간', '회비 현황', '회원 탈퇴'])
  const navBox = await nav.boundingBox()
  const sectionBox = await page.locator('details#settings-profile').boundingBox()
  expect(sectionBox.x).toBeGreaterThan(navBox.x + navBox.width)
  expect(sectionBox.width).toBeGreaterThan(700)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(nav).toBeHidden()
  const phoneBox = await page.locator('details#settings-profile').boundingBox()
  expect(phoneBox.width).toBeGreaterThan(300)
})
