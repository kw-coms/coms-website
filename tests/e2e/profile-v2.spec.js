import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { asMember, mockAdminApis, mockOptionalApis, signInHint } from './visualSupport.js'

// Profile v2: photo, link icons, rewards and the equipped background. Every person and number below is made up.
// PROFILE_V2_SHOTS=<dir> also saves the screens a reviewer looks at.

const ME = '2023000002'
const OTHER = '2024000001'
const ME_PID = 'h3n8vw5r2c'
const OTHER_PID = 'k7m2xq9p4d'
const PID = { [ME]: ME_PID, [OTHER]: OTHER_PID }
const SHOTS = process.env.PROFILE_V2_SHOTS
async function shot(target, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  // A whole page, or just one part of it (a locator) where the page around it is not the point.
  // The fixed site bar would sit over the top of a part, so it is hidden there.
  await target.screenshot({ path: join(SHOTS, `${name}.png`), ...('goto' in target ? { fullPage: true } : { style: '.apple-global-nav { visibility: hidden }' }) })
}

const profile = (studentId, name, mine, over = {}) => ({
  profileId: PID[studentId], name, generation: '15', mine, headline: '', bio: '', interests: [], links: [], color: 'blue',
  featuredBadges: [], badges: [], ctf: { solved: 0, byCategory: {}, recent: [] },
  study: { chaptersDone: 0, practicesDone: 0, coursesCompleted: 0, courses: [] },
  avatar: null, background: { id: 'bg:plain', artKey: 'bg:plain', imageUrl: null }, ...over,
})

const otherProfile = profile(OTHER, '김보안', false, {
  headline: '리버싱과 포렌식을 좋아해요',
  bio: 'CTF 팀에서 포렌식을 맡고 있어요.',
  interests: ['보안', '리버싱'],
  color: 'violet',
  links: [
    { type: 'GITHUB', url: 'https://github.com/example' },
    { type: 'EMAIL', url: 'mailto:kim@example.com' },
    { type: 'TISTORY', url: 'https://example.tistory.com' },
    { type: 'BOJ', url: 'https://solved.ac/profile/example' },
    { type: 'OTHER', url: 'javascript:alert(1)' },
    { type: 'EMAIL', url: 'mailto:a@b.com?bcc=c@d.com' },
  ],
  badges: [
    { id: 'ctf:2', kind: 'CTF', label: 'CTF 골드', artKey: 'badge:ctf:gold', rarity: 'EPIC', imageUrl: null },
    { id: 'streak:7', kind: 'STREAK', label: '연속 학습 7일', artKey: 'badge:streak:7', rarity: 'COMMON', imageUrl: null },
    { id: 'custom:3', kind: 'CONTEST', label: '교내 해킹대회 금상', artKey: 'badge:contest:gold', rarity: 'LEGENDARY', imageUrl: null },
  ],
  featuredBadges: ['custom:3', 'ctf:2'],
  avatar: { small: `/api/members/${OTHER_PID}/avatar?v=1&size=96`, large: `/api/members/${OTHER_PID}/avatar?v=1&size=400` },
  background: { id: 'bg:aurora', artKey: 'bg:aurora', imageUrl: null },
  ctf: { solved: 9, byCategory: { REVERSING: 6, FORENSICS: 3 }, recent: [] },
  study: { chaptersDone: 12, practicesDone: 4, coursesCompleted: 2, courses: [] },
})

// A 600x400 gradient with a light circle, drawn by the page itself, so no fixture file is needed.
async function photo(page) {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 600
    canvas.height = 400
    const context = canvas.getContext('2d')
    const gradient = context.createLinearGradient(0, 0, 600, 400)
    gradient.addColorStop(0, '#2563eb')
    gradient.addColorStop(1, '#f59e0b')
    context.fillStyle = gradient
    context.fillRect(0, 0, 600, 400)
    context.fillStyle = '#f8fafc'
    context.beginPath()
    context.arc(300, 170, 90, 0, Math.PI * 2)
    context.fill()
    return canvas.toDataURL('image/png')
  })
  return Buffer.from(dataUrl.split(',')[1], 'base64')
}

async function mockProfile(page, profiles) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route(/\/api\/members\/[^/]+\/profile$/, (route) => {
    const id = decodeURIComponent(route.request().url().split('/').at(-2))
    return profiles[id] ? route.fulfill({ status: 200, json: profiles[id]() }) : route.fulfill({ status: 404, json: { message: '회원을 찾을 수 없습니다.' } })
  })
  await page.route(/\/api\/community\/members\/[^/]+\/reputation$/, (route) => route.fulfill({
    status: 200, json: { score: 57, tier: 'EXCELLENT', tierLabel: '우수', generation: null, breakdown: { posts: 6, comments: 20, upvotes: 9 } },
  }))
  await page.route(/\/api\/community\/posts\/by-author\//, (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/study/api/club', (route) => route.fulfill({ status: 200, json: { problems: [] } }))
  await page.route(/\/api\/members\/[^/]+\/algorithm-solves$/, (route) => route.fulfill({ status: 200, json: { solved: [1001, 1002, 1003, 1004], recent: [] } }))
}

test('another member: cover from the equipped background, photo, link icons, featured badge art and the stats strip', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockProfile(page, { [OTHER_PID]: () => otherProfile })
  const image = await photo(page)
  const photoSizes = []
  await page.route(/\/api\/members\/[^/]+\/avatar/, (route) => {
    photoSizes.push(new URL(route.request().url()).searchParams.get('size'))
    return route.fulfill({ status: 200, contentType: 'image/png', body: image })
  })
  await page.goto(`/members/${OTHER_PID}`)

  const header = page.locator('header[data-background]')
  await expect(header).toHaveAttribute('data-background', 'bg:aurora')
  await expect(header.locator('[data-art-key="bg:aurora"]')).toBeVisible()
  // The art is served by the server at /reward-art/ (members only); here it is not there, so only the gradient stays.
  await expect(header.locator('[data-art-key="bg:aurora"] img')).toHaveCount(0)
  const cover = await header.locator('[data-art-key="bg:aurora"]').boundingBox()
  // A ratio box capped at 260px: 9:2 of the 1200px content would be 267.
  expect(cover.height).toBe(260)
  await expect(header.locator('img[src*="/avatar?v=1&size=400"]')).toBeVisible()
  expect(photoSizes).toContain('400')

  // Unsafe links (javascript:, a mailto with extra headers) never become anchors.
  const links = page.getByRole('list', { name: '링크' }).getByRole('link')
  await expect(links).toHaveCount(4)
  await expect(page.getByRole('link', { name: 'GitHub: github.com/example' })).toHaveAttribute('target', '_blank')
  const email = page.getByRole('link', { name: '이메일: kim@example.com' })
  await expect(email).toHaveAttribute('href', 'mailto:kim@example.com')
  await expect(email).not.toHaveAttribute('target', /.+/)
  await expect(page.getByRole('link', { name: '티스토리: example.tistory.com' })).toBeVisible()
  await expect(page.getByRole('link', { name: '백준/solved.ac: solved.ac/profile/example' })).toBeVisible()
  for (const link of await links.all()) await expect(link.locator('svg')).toHaveCount(1)
  // Each icon link is a 44px target.
  const target = await links.first().boundingBox()
  expect([target.width, target.height]).toEqual([44, 44])

  const featured = page.getByRole('list', { name: '대표 배지' })
  // Each emblem names its rarity to a screen reader and on hover.
  await expect(featured.getByRole('listitem')).toHaveText(['전설 등급교내 해킹대회 금상', '영웅 등급CTF 골드'])
  const gold = featured.locator('[data-art-key="badge:contest:gold"]')
  await expect(gold).toBeVisible()
  await expect(gold).toHaveAttribute('title', '전설 등급')
  // Rarity is carried by text now, not ring weight: the shelf shows each featured badge large with its name and rarity word.
  const shelf = page.getByRole('list', { name: '걸어 둔 배지' })
  await expect(shelf.getByRole('listitem')).toHaveCount(2)
  await expect(shelf.getByRole('listitem').first()).toContainText('교내 해킹대회 금상')
  await expect(shelf.getByRole('listitem').first().locator('span:not(.sr-only)').filter({ hasText: /^전설$/ })).toBeVisible()
  await expect(shelf.getByRole('listitem').nth(1).locator('span:not(.sr-only)').filter({ hasText: /^영웅$/ })).toBeVisible()

  const stats = page.getByRole('definition')
  await expect(page.getByLabel('활동 요약')).toContainText('알고리즘 해결')
  await expect(stats).toHaveText(['4', '9', '2', '57'])
  // Two are on the shelf above; the rest follow at the smaller size.
  await expect(page.getByRole('list', { name: '받은 배지' }).locator('[data-art-key]')).toHaveCount(1)
  // Someone else's profile has no way to the rewards page.
  await expect(page.getByRole('link', { name: '보상 보기' })).toHaveCount(0)
  await shot(page, 'profile-desktop-1440')
})

test('on a phone the profile is one tight column with no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockProfile(page, { [OTHER_PID]: () => otherProfile })
  const image = await photo(page)
  await page.route(/\/api\/members\/[^/]+\/avatar/, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: image }))
  await page.goto(`/members/${OTHER_PID}`)
  await expect(page.getByRole('heading', { name: '김보안' })).toBeVisible()
  const cover = await page.locator('header[data-background] [data-art-key="bg:aurora"]').boundingBox()
  // 5:2 of the column, so most of the 3:1 picture shows on a phone.
  expect(cover.height).toBeCloseTo(cover.width * 0.4, 0)
  await expect(page.getByRole('definition')).toHaveCount(4)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await shot(page, 'profile-phone-390')
})

test('editor: frame and upload a photo, then save eight kinds of links in the order chosen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  let mine = profile(ME, '홍길동', true, {
    links: [{ type: 'OTHER', url: 'https://hong.example.com' }],
    badges: [{ id: 'ctf:2', kind: 'CTF', label: 'CTF 골드', artKey: 'badge:ctf:gold', rarity: 'EPIC', imageUrl: null }],
  })
  const saved = []
  const uploads = []
  await mockProfile(page, { [ME_PID]: () => mine })
  const image = await photo(page)
  await page.route(new RegExp(`/api/members/${ME_PID}/avatar`), (route) => route.fulfill({ status: 200, contentType: 'image/png', body: image }))
  await page.route('**/api/members/me/avatar', async (route) => {
    uploads.push(route.request().postDataBuffer())
    mine = { ...mine, avatar: { small: `/api/members/${ME_PID}/avatar?v=2&size=96`, large: `/api/members/${ME_PID}/avatar?v=2&size=400` } }
    await route.fulfill({ status: 200, json: mine.avatar })
  })
  await page.route('**/api/members/me/profile', async (route) => {
    const body = route.request().postDataJSON()
    saved.push(body)
    mine = { ...mine, ...body }
    await route.fulfill({ status: 200, json: mine })
  })

  await page.goto('/settings#settings-customize')
  const editor = page.getByRole('form', { name: '프로필 꾸미기' })
  await expect(editor.getByRole('button', { name: '사진 올리기' })).toBeVisible()
  await editor.getByLabel('프로필 사진 고르기').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: image })
  const crop = editor.getByRole('group', { name: '사진 자르기' })
  await expect(crop.getByRole('img', { name: /자를 위치 미리보기/ })).toBeVisible()
  await crop.getByLabel('사진 확대').fill('2')
  await expect(crop).toHaveAccessibleDescription(/화살표 키/)
  await crop.getByRole('img', { name: /자를 위치 미리보기/ }).press('ArrowLeft')
  // The same moves as buttons, for anyone who cannot drag or reach the arrow keys.
  for (const name of ['자를 위치 왼쪽으로', '자를 위치 위로', '자를 위치 아래로', '자를 위치 오른쪽으로']) {
    const nudge = crop.getByRole('button', { name })
    await expect(nudge).toBeVisible()
    expect((await nudge.boundingBox()).width).toBe(44)
  }
  await crop.getByRole('button', { name: '자를 위치 왼쪽으로' }).click()
  await shot(editor, 'editor')
  await crop.getByRole('button', { name: '이 사진으로 저장' }).click()
  await expect(page.getByText('프로필 사진을 바꿨어요.')).toBeVisible()
  expect(uploads).toHaveLength(1)
  // The browser sends one JPEG it drew itself, whatever was picked.
  expect(uploads[0].includes(Buffer.from('Content-Type: image/jpeg'))).toBe(true)
  expect(uploads[0].includes(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true)
  await expect(crop).toHaveCount(0)
  await expect(editor.locator('img[src*="avatar?v=2&size=96"]')).toBeVisible()
  await expect(editor.getByRole('button', { name: '사진 바꾸기' })).toBeVisible()

  // The first version's 기타 shows as a website. An email is typed bare and saved as mailto:.
  await expect(editor.getByLabel('1번째 링크 종류')).toHaveValue('WEBSITE')
  await editor.getByRole('button', { name: '링크 추가' }).click()
  await editor.getByLabel('2번째 링크 종류').selectOption('EMAIL')
  await editor.getByLabel('2번째 링크 주소').fill('not-an-email')
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect(editor.getByRole('alert')).toContainText('2번째 링크의 이메일 주소가 올바르지 않습니다.')
  expect(saved).toHaveLength(0)
  await editor.getByLabel('2번째 링크 주소').fill('hong@example.com')
  const more = [['INSTAGRAM', 'https://instagram.com/hong'], ['TISTORY', 'https://hong.tistory.com'], ['VELOG', 'https://velog.io/@hong'],
    ['LINKEDIN', 'https://linkedin.com/in/hong'], ['YOUTUBE', 'https://youtube.com/@hong'], ['NOTION', 'https://hong.notion.site']]
  for (const [index, [type, url]] of more.entries()) {
    await editor.getByRole('button', { name: '링크 추가' }).click()
    await editor.getByLabel(`${index + 3}번째 링크 종류`).selectOption(type)
    await editor.getByLabel(`${index + 3}번째 링크 주소`).fill(url)
  }
  await expect(editor.getByRole('button', { name: '링크 추가' })).toHaveCount(0)
  await expect(editor.getByRole('button', { name: '1번째 링크 위로' })).toBeDisabled()
  await expect(editor.getByRole('button', { name: '8번째 링크 아래로' })).toBeDisabled()
  await editor.getByRole('button', { name: '2번째 링크 위로' }).click()
  await editor.getByRole('button', { name: '8번째 링크 지우기' }).click()
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect(page.getByText('프로필을 저장했어요.')).toBeVisible()
  expect(saved.at(-1).links).toEqual([
    { type: 'EMAIL', url: 'mailto:hong@example.com' }, { type: 'WEBSITE', url: 'https://hong.example.com' },
    ['INSTAGRAM', 'https://instagram.com/hong'], ['TISTORY', 'https://hong.tistory.com'], ['VELOG', 'https://velog.io/@hong'],
    ['LINKEDIN', 'https://linkedin.com/in/hong'], ['YOUTUBE', 'https://youtube.com/@hong'],
  ].map((link) => Array.isArray(link) ? { type: link[0], url: link[1] } : link))
  // The badges were not touched here, so the save leaves them out and the server keeps what the rewards page chose.
  expect(saved.at(-1)).not.toHaveProperty('featuredBadges')
  // Touching a badge sends the choice.
  await editor.getByRole('button', { name: 'CTF 골드' }).click()
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect.poll(() => saved.length).toBe(2)
  expect(saved.at(-1).featuredBadges).toEqual(['ctf:2'])
})

const reward = (over) => ({
  type: 'BADGE', kind: 'CTF', description: '', rarity: 'COMMON', imageUrl: null, unlock: 'AUTO', unlocked: false,
  unlockedAt: null, source: null, progress: null, ...over,
})

test('rewards: unlocked with date and source, locked with progress, and the equipped background on the profile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const state = { featuredBadges: ['ctf:0'], background: 'bg:plain' }
  const rewards = [
    reward({ id: 'ctf:0', name: 'CTF 브론즈', artKey: 'badge:ctf:bronze', unlocked: true, unlockedAt: '2026-03-01T21:00:00', progress: { current: 1, target: 1 } }),
    reward({ id: 'ctf:1', name: 'CTF 실버', artKey: 'badge:ctf:silver', rarity: 'RARE', description: '실버 난이도 이상의 CTF 문제를 하나 풀면 받아요.', progress: { current: 0, target: 1 } }),
    reward({ id: 'attendance:10', kind: 'ATTENDANCE', name: '출석 10회', artKey: 'badge:attendance:10', description: '동아리 활동에 10번 출석하면 받아요.', progress: { current: 7, target: 10 } }),
    reward({ id: 'custom:3', kind: 'CONTEST', name: '교내 해킹대회 금상', artKey: 'badge:contest:gold', rarity: 'LEGENDARY', unlock: 'GRANT', unlocked: true, unlockedAt: '2026-05-20T18:00:00', source: '2026 교내 CTF 1위' }),
    reward({ id: 'bg:plain', type: 'BACKGROUND', kind: 'FREE', name: '기본', artKey: 'bg:plain', unlock: 'FREE', unlocked: true }),
    reward({ id: 'bg:aurora', type: 'BACKGROUND', kind: 'STREAK', name: '오로라', artKey: 'bg:aurora', rarity: 'EPIC', unlocked: true, unlockedAt: '2026-04-02T00:00:00', progress: { current: 30, target: 30 } }),
    reward({ id: 'bg:topo', type: 'BACKGROUND', kind: 'ATTENDANCE', name: '등고선', artKey: 'bg:topo', rarity: 'RARE', description: '동아리 활동에 10번 출석하면 받아요.', progress: { current: 7, target: 10 } }),
  ]
  const equips = []
  await mockProfile(page, { [ME_PID]: () => profile(ME, '홍길동', true, { background: { id: state.background, artKey: state.background, imageUrl: null } }) })
  await page.route('**/api/members/me/rewards', (route) => route.fulfill({ status: 200, json: { rewards, ...state } }))
  await page.route('**/api/members/me/rewards/equip', async (route) => {
    const body = route.request().postDataJSON()
    equips.push(body)
    Object.assign(state, body)
    await route.fulfill({ status: 200, json: { rewards, ...state } })
  })

  await page.goto('/rewards')
  await expect(page).toHaveTitle(/보상/)
  // The cards, not the equipped strip at the top that names the same badges.
  const badges = page.getByRole('region', { name: '배지', exact: true })
  const bronze = badges.getByRole('listitem', { name: 'CTF 브론즈' })
  await expect(bronze).toContainText('2026. 3. 1. 받음')
  await expect(bronze.getByRole('button', { name: 'CTF 브론즈 대표 배지로 걸기' })).toHaveAttribute('aria-pressed', 'true')
  const contest = badges.getByRole('listitem', { name: '교내 해킹대회 금상' })
  await expect(contest).toContainText('2026. 5. 20. 받음 · 2026 교내 CTF 1위')
  await expect(contest).toContainText('전설 · 운영진 지급')
  const attendance = badges.getByRole('listitem', { name: '출석 10회' })
  await expect(attendance).toContainText('잠김')
  await expect(attendance).toContainText('동아리 활동에 10번 출석하면 받아요.')
  await expect(attendance.getByRole('progressbar', { name: '출석 10회 진행도' })).toHaveAttribute('aria-valuenow', '7')
  await expect(attendance).toContainText('7/10')
  await expect(attendance.getByRole('button')).toHaveCount(0)
  await expect(badges.getByRole('heading')).toContainText('2/4')

  await page.getByRole('button', { name: '받은 것' }).click()
  await expect(badges.getByRole('listitem', { name: '출석 10회' })).toHaveCount(0)
  await page.getByRole('button', { name: '전체', exact: true }).click()

  await contest.getByRole('button', { name: '교내 해킹대회 금상 대표 배지로 걸기' }).click()
  await expect(contest.getByRole('button', { name: /대표 배지로 걸기/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '오로라 배경으로 쓰기' }).click()
  await expect(page.getByRole('button', { name: '오로라 배경으로 쓰기' })).toHaveText('쓰는 중')
  // Each control sends only its own field; the server keeps the other.
  await expect.poll(() => equips).toEqual([{ featuredBadges: ['ctf:0', 'custom:3'] }, { background: 'bg:aurora' }])
  await expect(page.getByRole('region', { name: '프로필에 건 보상' })).toContainText('오로라')
  await shot(page, 'rewards')

  await page.getByRole('link', { name: '내 프로필 보기' }).click()
  await expect(page.locator('header[data-background]')).toHaveAttribute('data-background', 'bg:aurora')
  await expect(page.getByRole('link', { name: '보상 보기' })).toBeVisible()
})

test('operators make a contest reward and grant it by student id; members cannot open the tab', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockAdminApis(page)
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 2, name: '임원', studentId: '2022000001', role: 'OFFICER', emailVerified: true } }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'OFFICER', permissions: ['activity.write'] } }))
  const list = [{ id: 3, rewardId: 'custom:3', type: 'BADGE', name: '교내 해킹대회 금상', description: '2026 교내 CTF 1위', rarity: 'LEGENDARY', artKey: 'badge:contest:gold', imageUrl: null, holders: 1, createdAt: '2026-05-20T18:00:00' }]
  const holders = [{ studentId: '2023000002', name: '홍길동', reason: '2026 교내 CTF 1위', grantedAt: '2026-05-20T18:00:00' }]
  const created = []
  const granted = []
  await page.route('**/api/admin/rewards', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      created.push(body)
      const made = { ...body, id: 4, rewardId: 'custom:4', imageUrl: null, holders: 0, createdAt: '2026-06-01T10:00:00' }
      list.unshift(made)
      return route.fulfill({ status: 200, json: made })
    }
    return route.fulfill({ status: 200, json: list })
  })
  await page.route(/\/api\/admin\/rewards\/\d+\/grants$/, async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      granted.push(body)
      return route.fulfill({ status: 200, json: { granted: ['2024000001'], alreadyHeld: ['2023000002'], unknown: ['2099999999'] } })
    }
    return route.fulfill({ status: 200, json: holders })
  })

  await page.goto('/admin?tab=rewards')
  await expect(page.getByRole('heading', { name: '보상 관리' })).toBeVisible()
  const form = page.getByRole('form', { name: '보상 만들기' })
  await form.getByRole('radio', { name: '프로필 배경' }).check()
  await form.getByLabel('이름').fill('2026 교내 대회 금상 배경')
  await form.getByLabel('희귀도').selectOption('EPIC')
  await expect(form.getByLabel('그림')).toHaveValue('bg:contest-gold')
  await form.getByRole('button', { name: '보상 만들기' }).click()
  await expect.poll(() => created).toEqual([{ type: 'BACKGROUND', name: '2026 교내 대회 금상 배경', description: '', rarity: 'EPIC', artKey: 'bg:contest-gold' }])

  const contest = page.getByRole('listitem', { name: '교내 해킹대회 금상' })
  await contest.getByRole('button', { name: '지급·회수' }).click()
  await expect(contest.getByText('홍길동')).toBeVisible()
  const grant = contest.getByRole('form', { name: '교내 해킹대회 금상 지급' })
  await grant.getByLabel(/학번/).fill('2024000001, 2023000002\n2099999999 2024000001')
  await grant.getByLabel(/지급 사유/).fill('2026 교내 CTF 2위')
  await grant.getByRole('button', { name: '3명에게 지급' }).click()
  await expect.poll(() => granted).toEqual([{ studentIds: ['2024000001', '2023000002', '2099999999'], reason: '2026 교내 CTF 2위' }])
  await expect(contest.getByRole('status')).toContainText('1명에게 지급했어요. 이미 받은 회원: 2023000002.')
  await expect(contest.getByRole('status')).toContainText('없는 학번: 2099999999.')
  await expect(grant.getByLabel(/학번/)).toHaveValue('2099999999')
  await shot(page.getByRole('region', { name: '보상 관리' }), 'admin-grant')
})

test('a member without activity.write has no rewards tab', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role: 'USER', permissions: [] } }))
  await page.goto('/admin?tab=rewards')
  await expect(page.getByRole('heading', { name: '보상 관리' })).toHaveCount(0)
})
