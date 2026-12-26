import { expect, test } from '@playwright/test'
import { asMember, expectMembersGate, mockAdminApis, mockOptionalApis } from './visualSupport.js'

// /channels, the newcomer card on the home and the admin editor. Every address is made up.

const channel = (id, name, url, group, description = '') => ({ id, name, url, group, description })
const CHANNELS = [
  channel('a1', '공지방', 'https://open.kakao.com/o/example', 'MUST', '모임과 일정 소식이 올라와요'),
  channel('a2', '사담방', 'https://open.kakao.com/o/example2', 'MUST', '편하게 이야기해요'),
  channel('a3', '디스코드', 'https://discord.gg/example', 'MUST', '스터디와 질문은 여기서 해요'),
  channel('b1', '알고리즘 스터디방', 'https://open.kakao.com/o/example3', 'ACTIVITY'),
  channel('c1', '인스타그램', 'https://www.instagram.com/example', 'OTHER', '행사 사진을 올려요'),
]
const me = (joinedAt, role = 'ASSOCIATE') => ({ id: 5, studentId: '2023000002', profileId: 'h3n8vw5r2c', name: '홍길동', role, emailVerified: true, joinedAt })
const recently = () => new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 19)

async function mockMember(page, { channels = CHANNELS, joinedAt = recently(), role } = {}) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: me(joinedAt, role) }))
  await page.route('**/api/notifications**', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/club-channels', (route) => route.fulfill({ json: { revision: 1, channels } }))
  // Nothing outside the page is loaded: a clicked channel opens an empty tab.
  await page.context().route(/^https:\/\/(open\.kakao\.com|discord\.gg|www\.instagram\.com)\//, (route) => route.fulfill({ body: 'ok' }))
}

const welcome = (page) => page.getByRole('complementary', { name: '처음 온 부원 안내' })

test('a guest sees the members gate and no address is asked for', async ({ page }) => {
  await mockOptionalApis(page)
  let asked = 0
  await page.route('**/api/club-channels', (route) => { asked += 1; return route.fulfill({ status: 401, json: {} }) })
  await page.goto('/channels')
  await expectMembersGate(page, '/channels')
  expect(asked).toBe(0)
})

test('an associate joins from the numbered list, and the opened channel is remembered', async ({ page }) => {
  await mockMember(page)
  await page.goto('/channels')
  await expect(page).toHaveTitle(/^동아리 채널 \|/)
  const must = page.getByRole('region', { name: '여기부터 들어와 주세요' })
  await expect(must.getByRole('listitem')).toHaveCount(3)
  await expect(page.getByRole('region', { name: '활동별 방' }).getByRole('listitem')).toHaveCount(1)
  await expect(page.getByRole('region', { name: '처음이라면 알아 두세요' })).toContainText('활동에 3번 참여')

  const link = must.getByRole('link', { name: '공지방 들어가기, 새 탭' })
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(link).toHaveAttribute('target', '_blank')
  const popup = page.waitForEvent('popup')
  await link.click()
  await (await popup).close()
  await expect(must.getByRole('link', { name: '공지방 열어 봤어요, 새 탭' })).toBeVisible()
  await page.reload()
  await expect(must.getByRole('link', { name: '공지방 열어 봤어요, 새 탭' })).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify(window.localStorage))).not.toContain('kakao')
})

test('empty groups are not drawn; with nothing at all only an editor gets the way to add', async ({ page }) => {
  await mockMember(page, { channels: [] })
  await page.goto('/channels')
  await expect(page.getByText('아직 등록된 채널이 없어요.')).toBeVisible()
  await expect(page.getByRole('region', { name: '활동별 방' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '채널 등록하러 가기' })).toHaveCount(0)
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { permissions: ['site_settings.edit'] } }))
  await page.reload()
  await expect(page.getByRole('link', { name: '채널 등록하러 가기' })).toHaveAttribute('href', '/admin?tab=site-settings#club-channels')
})

test('the home card shows to a newcomer until it is put away', async ({ page }) => {
  await mockMember(page)
  await page.goto('/')
  await expect(welcome(page)).toContainText('먼저 들어올 채널이 3곳 있어요')
  await welcome(page).getByRole('button', { name: '그만 보기' }).click()
  await expect(welcome(page)).toHaveCount(0)
  await page.reload()
  await expect(page.locator('main, #main-content').first()).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
})

test('the home card counts what is left and goes once all are opened', async ({ page }) => {
  await mockMember(page)
  await page.goto('/')
  await welcome(page).getByRole('link', { name: '채널 보기' }).click()
  for (const name of ['공지방', '사담방', '디스코드']) {
    const popup = page.waitForEvent('popup')
    await page.getByRole('link', { name: `${name} 들어가기, 새 탭` }).click()
    await (await popup).close()
  }
  await page.goto('/')
  await expect(page.locator('#main-content')).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
})

test('a member of more than 30 days is not asked about channels on the home', async ({ page }) => {
  await mockMember(page, { joinedAt: '2020-03-02T10:00:00' })
  let asked = 0
  await page.route('**/api/club-channels', (route) => { asked += 1; return route.fulfill({ json: { revision: 1, channels: CHANNELS } }) })
  await page.goto('/')
  await expect(page.locator('#main-content')).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(asked).toBe(0)
  await expect(welcome(page)).toHaveCount(0)
})

test('the editor adds, reorders and removes channels and saves them in one request', async ({ page }) => {
  await mockAdminApis(page)
  const saved = []
  await page.route('**/api/club-channels', (route) => route.fulfill({ json: { revision: 4, channels: CHANNELS.slice(0, 2) } }))
  await page.route('**/api/admin/club-channels', (route) => {
    const body = route.request().postDataJSON()
    saved.push(body)
    return route.fulfill({ json: { revision: 5, channels: body.channels.map((item, index) => ({ ...item, id: item.id ?? `n${index}` })) } })
  })
  await page.goto('/admin?tab=site-settings')
  const editor = page.getByRole('region', { name: '동아리 채널' })
  await editor.getByRole('button', { name: '채널 2 위로' }).click()
  await editor.getByRole('button', { name: '채널 2 지우기' }).click()
  await editor.getByRole('button', { name: '채널 더하기' }).click()
  const added = editor.getByRole('group', { name: '채널 2' })
  await added.getByLabel('이름').fill('디스코드')
  await added.getByLabel('주소').fill('https://discord.gg/example')
  await expect(added).toContainText('만료 없음으로 만든 링크인지 확인해 주세요.')
  await editor.getByRole('button', { name: '채널 저장' }).click()
  await expect.poll(() => saved.length).toBe(1)
  expect(saved[0].expectedRevision).toBe(4)
  expect(saved[0].channels.map((item) => [item.id, item.name])).toEqual([['a2', '사담방'], [null, '디스코드']])
})
