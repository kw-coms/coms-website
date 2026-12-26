import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// /members: the members who wrote a line, with the own card as its editor. All names are made up.

const PID = 'h3n8vw5r2c'
const card = (profileId, name, generation, headline, extra = {}) => ({
  profileId, name, generation, headline, interests: [], color: 'blue', avatar: null,
  background: { id: 'bg:plain', artKey: 'bg:plain', imageUrl: null }, mine: false, ...extra,
})
const OTHERS = [
  card('k7m2xq9p4d', '김하늘', '60', '턴제 전투가 있는 작은 게임을 만들고 있어요', { interests: ['게임', '디자인'], color: 'violet' }),
  card('m4p8rs2tv6', '이도윤', '60', '매일 백준 한 문제, 같이 풀 사람 찾아요', { interests: ['알고리즘'], color: 'teal', background: { id: 'bg:wave', artKey: 'bg:wave', imageUrl: null } }),
  card('p9q3tu5wx7', '최민재', '59', 'CTF 웹 문제를 좋아해요', { interests: ['CTF', '보안'], color: 'amber' }),
]
const reward = (id, name, unlock = 'FREE') => ({ id, type: 'BACKGROUND', kind: 'FREE', name, description: '', rarity: 'COMMON', artKey: id, imageUrl: null, unlock, unlocked: true, unlockedAt: null, source: null, progress: null })

async function mockMembers(page, { others = OTHERS, headline = '', role } = {}) {
  await mockOptionalApis(page)
  await asMember(page)
  if (role) await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 5, studentId: '2023000002', profileId: PID, name: '홍길동', role, emailVerified: true } }))
  await page.route('**/api/notifications**', (route) => route.fulfill({ status: 200, json: [] }))
  const state = { saved: [], equipped: 'bg:plain', listFails: false, profile: {
    profileId: PID, name: '홍길동', generation: '60', mine: true, headline, bio: '긴 자기소개', interests: [], color: 'blue',
    links: [{ type: 'GITHUB', url: 'https://github.com/example' }], featuredBadges: [], badges: [], avatar: null,
    ctf: { solved: 0, byCategory: {}, recent: [] }, study: { chaptersDone: 0, practicesDone: 0, coursesCompleted: 0, courses: [] },
  } }
  await page.route('**/api/members/introductions', (route) => {
    if (state.listFails) return route.fulfill({ status: 500, json: { message: '잠시 뒤에 다시 시도해 주세요.' } })
    const me = state.profile
    const mine = me.headline ? [card(PID, me.name, me.generation, me.headline, { interests: me.interests, color: me.color, mine: true })] : []
    return route.fulfill({ json: [...mine, ...others] })
  })
  await page.route(/\/api\/members\/[^/]+\/profile$/, (route) => route.fulfill({ json: state.profile }))
  await page.route('**/api/members/me/profile', (route) => {
    const body = route.request().postDataJSON()
    state.saved.push(body)
    Object.assign(state.profile, body)
    return route.fulfill({ json: state.profile })
  })
  const rewards = () => ({ rewards: [reward('bg:plain', '기본'), reward('bg:wave', '물결'), reward('bg:topo', '등고선', 'AUTO')], featuredBadges: [], background: state.equipped })
  await page.route('**/api/members/me/rewards', (route) => route.fulfill({ json: rewards() }))
  await page.route('**/api/members/me/rewards/equip', (route) => {
    state.equipped = route.request().postDataJSON().background
    return route.fulfill({ json: rewards() })
  })
  return state
}

const mine = (page) => page.getByRole('region', { name: '내 소개' })

test('one line puts the own card in its generation, keeping the bio and links; it can be taken down again', async ({ page }) => {
  const state = await mockMembers(page)
  await page.goto('/members')
  await expect(page).toHaveTitle(/^멤버 소개 \|/)
  await expect(page.getByRole('region', { name: '60기' }).getByRole('listitem')).toHaveCount(2)

  const submit = mine(page).getByRole('button', { name: '소개 올리기' })
  await expect(submit).toBeDisabled()
  await mine(page).getByLabel('홍길동님, 요즘 뭐 하고 있어요?').fill('작은 게임을 만들고 있어요')
  await mine(page).getByRole('button', { name: '게임', exact: true }).click()
  await mine(page).getByRole('button', { name: '청록' }).click()
  await expect(mine(page).locator('.mi-preview')).toContainText('작은 게임을 만들고 있어요')
  // Only backgrounds the card can show are offered: not the attendance one.
  await expect(mine(page).getByRole('button', { name: '등고선' })).toHaveCount(0)
  await mine(page).getByRole('button', { name: '물결' }).click()
  await expect(mine(page).getByRole('button', { name: '물결' })).toHaveAttribute('aria-pressed', 'true')
  await expect(mine(page).locator('.mi-preview [data-art-key="bg:wave"]')).toHaveCount(1)
  await submit.click()

  await expect(mine(page)).toHaveCount(0)
  const edit = page.getByRole('region', { name: '60기' }).getByRole('button', { name: '고치기' })
  await expect(edit).toBeFocused()
  expect(state.saved[0]).toEqual({ headline: '작은 게임을 만들고 있어요', bio: '긴 자기소개', interests: ['게임'], color: 'teal', links: [{ type: 'GITHUB', url: 'https://github.com/example' }] })
  await expect(page.getByRole('link', { name: '홍길동' })).toHaveAttribute('href', `/members/${PID}`)

  await edit.click()
  await mine(page).getByRole('button', { name: '목록에서 내리기' }).click()
  await page.getByRole('button', { name: '내리기', exact: true }).click()
  await expect(page.getByText('카드를 목록에서 내렸어요.')).toBeVisible()
  await expect(page.getByRole('link', { name: '홍길동' })).toHaveCount(0)
  expect(state.saved[1]).toMatchObject({ headline: '', bio: '긴 자기소개', interests: ['게임'], color: 'teal' })
})

test('after taking the card down the editor starts again from what is saved', async ({ page }) => {
  await mockMembers(page, { headline: '처음 한 줄' })
  await page.goto('/members')
  await page.getByRole('button', { name: '고치기' }).click()
  await mine(page).getByRole('button', { name: '게임', exact: true }).click()
  await mine(page).getByRole('button', { name: '청록' }).click()
  await mine(page).getByRole('button', { name: '목록에서 내리기' }).click()
  await page.getByRole('button', { name: '내리기', exact: true }).click()
  await expect(page.getByText('카드를 목록에서 내렸어요.')).toBeVisible()
  await expect(mine(page).getByLabel('홍길동님, 요즘 뭐 하고 있어요?')).toHaveValue('')
  await expect(mine(page).getByRole('button', { name: '게임', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(mine(page).getByRole('button', { name: '청록' })).toHaveAttribute('aria-pressed', 'false')
})

// Another tab saves while this editor is open: what the member did not touch here is sent as it is there now.
const ELSEWHERE = {
  headline: '다른 탭에서 쓴 한 줄', bio: '다른 탭에서 쓴 자기소개', interests: ['보안'], color: 'rose',
  links: [{ type: 'GITHUB', url: 'https://github.com/elsewhere' }],
}

test('saving from the members page keeps what another tab changed meanwhile', async ({ page }) => {
  const state = await mockMembers(page, { headline: '처음 한 줄' })
  await page.goto('/members')
  await page.getByRole('button', { name: '고치기' }).click()
  await expect(mine(page).getByLabel('홍길동님, 요즘 뭐 하고 있어요?')).toHaveValue('처음 한 줄')
  Object.assign(state.profile, ELSEWHERE)
  await mine(page).getByRole('button', { name: '청록' }).click()
  await mine(page).getByRole('button', { name: '저장' }).click()
  await expect.poll(() => state.saved.length).toBe(1)
  expect(state.saved[0]).toEqual({ ...ELSEWHERE, color: 'teal' })
})

test('saving from settings keeps what another tab changed meanwhile, on a second save too', async ({ page }) => {
  const state = await mockMembers(page)
  await page.goto('/settings#settings-customize')
  const editor = page.getByRole('form', { name: '프로필 꾸미기' })
  await expect(editor.getByLabel('한 줄 소개')).toHaveValue('')
  Object.assign(state.profile, ELSEWHERE)
  await editor.getByLabel('자기소개').fill('설정에서 고친 자기소개')
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect.poll(() => state.saved.length).toBe(1)
  expect(state.saved[0]).toEqual({ ...ELSEWHERE, bio: '설정에서 고친 자기소개' })
  // The form shows what was saved, and a line taken down elsewhere after that is not brought back.
  await expect(editor.getByLabel('한 줄 소개')).toHaveValue(ELSEWHERE.headline)
  state.profile.headline = ''
  await editor.getByLabel('자기소개').fill('한 번 더 고친 자기소개')
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect.poll(() => state.saved.length).toBe(2)
  expect(state.saved[1]).toEqual({ ...ELSEWHERE, headline: '', bio: '한 번 더 고친 자기소개' })
})

test('a badge choice already saved here is not sent again over what another tab chose since', async ({ page }) => {
  const badge = (id, label) => ({ id, kind: 'CTF', label, artKey: null, rarity: 'COMMON', imageUrl: null })
  const state = await mockMembers(page)
  state.profile.badges = [badge('one', '첫 배지'), badge('two', '둘째 배지')]
  await page.goto('/settings#settings-customize')
  const editor = page.getByRole('form', { name: '프로필 꾸미기' })
  await editor.getByRole('button', { name: '첫 배지' }).click()
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect.poll(() => state.saved.length).toBe(1)
  expect(state.saved[0].featuredBadges).toEqual(['one'])
  state.profile.featuredBadges = ['two']
  await editor.getByLabel('자기소개').fill('배지는 그대로')
  await editor.getByRole('button', { name: '프로필 저장' }).click()
  await expect.poll(() => state.saved.length).toBe(2)
  expect(state.saved[1]).not.toHaveProperty('featuredBadges')
})

test('search and interest narrow the cards, and a miss offers the whole list back', async ({ page }) => {
  await mockMembers(page, { headline: '서버 일이 재미있어요' })
  await page.goto('/members')
  const cards = page.locator('.mi-grid .mi-card')
  await expect(cards).toHaveCount(4)
  await expect(mine(page)).toHaveCount(0)
  await page.getByRole('group', { name: '관심 분야로 거르기' }).getByRole('button', { name: '알고리즘' }).click()
  await expect(cards).toHaveCount(1)
  await page.getByRole('searchbox', { name: '이름이나 소개로 찾기' }).fill('없는 사람')
  await expect(page.getByText('찾는 부원이 없어요.')).toBeVisible()
  await page.getByRole('button', { name: '전체 보기' }).click()
  await expect(cards).toHaveCount(4)
})

test('nobody yet invites the first line, and a failed list can be asked again', async ({ page }) => {
  const state = await mockMembers(page, { others: [] })
  state.listFails = true
  await page.goto('/members')
  await expect(page.getByRole('alert')).toContainText('멤버 소개를 불러오지 못했어요.')
  state.listFails = false
  await page.getByRole('button', { name: '다시 불러오기' }).click()
  await expect(page.getByRole('heading', { name: '첫 소개를 남겨 보세요' })).toBeVisible()
  await expect(mine(page)).toBeVisible()
})

test('a guest and an associate get the members-only screen and no list is asked for', async ({ page }) => {
  let asked = 0
  page.on('request', (request) => { if (request.url().includes('/api/members/introductions')) asked += 1 })
  await mockOptionalApis(page)
  await page.goto('/members')
  await expect(page.locator('[data-members-gate]')).toContainText('한 줄 소개를 모아 두었어요.')

  await mockMembers(page, { role: 'ASSOCIATE' })
  await page.reload()
  await expect(page.locator('[data-members-gate]')).toContainText('정회원이 되면 볼 수 있어요.')
  await expect(page.locator('[data-members-gate]').getByRole('link', { name: '로그인' })).toHaveCount(0)
  expect(asked).toBe(0)
})

test('the page fits a 360px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await mockMembers(page)
  await page.goto('/members')
  await expect(mine(page).getByRole('button', { name: '물결' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})
