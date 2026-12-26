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
  await expect(welcome(page)).toContainText('먼저 들어올 채널 3곳')
  await welcome(page).getByRole('button', { name: '그만 보기' }).click()
  await expect(welcome(page)).toHaveCount(0)
  await page.reload()
  await expect(page.locator('main, #main-content').first()).toBeVisible()
  await expect(welcome(page)).toHaveCount(0)
})

test('the home card counts what is left and goes once all are opened', async ({ page }) => {
  await mockMember(page)
  await page.goto('/')
  await welcome(page).getByRole('link', { name: '보기', exact: true }).click()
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
  // A phone keyboard writes the first letter large; the server takes it, so the field must too.
  await added.getByLabel('주소').fill('HTTPS://discord.gg/example')
  await editor.getByRole('button', { name: '채널 저장' }).click()
  await expect.poll(() => saved.length).toBe(1)
  expect(saved[0].expectedRevision).toBe(4)
  expect(saved[0].channels.map((item) => [item.id, item.name])).toEqual([['a2', '사담방'], [null, '디스코드']])
})

const openEditor = async (page, respond) => {
  await mockAdminApis(page)
  let server = CHANNELS.slice(0, 3)
  await page.route('**/api/club-channels', (route) => route.fulfill({ json: { revision: 4, channels: server } }))
  await page.route('**/api/admin/club-channels', (route) => respond(route))
  await page.goto('/admin?tab=site-settings')
  const editor = page.getByRole('region', { name: '동아리 채널' })
  await expect(editor.getByRole('group', { name: '채널 3' })).toBeVisible()
  return { editor, change: (next) => { server = next } }
}

for (const status of [400, 409]) {
  test(`after a ${status}, loading again asks before it drops what was typed`, async ({ page }) => {
    const { editor, change } = await openEditor(page, (route) => route.fulfill({ status, json: { message: '저장하지 못했어요.' } }))
    const name = editor.getByRole('group', { name: '채널 1' }).getByLabel('이름')
    await name.fill('새 이름')
    await editor.getByRole('button', { name: '채널 저장' }).click()
    change([channel('a1', '서버의 이름', 'https://open.kakao.com/o/example', 'MUST')])
    const again = editor.getByRole('button', { name: '다시 불러오기' })
    await again.click()
    const dialog = page.getByRole('dialog').or(page.getByRole('alertdialog'))
    await dialog.getByRole('button', { name: '취소' }).click()
    await expect(name).toHaveValue('새 이름')
    await again.click()
    await dialog.getByRole('button', { name: '다시 불러오기' }).click()
    await expect(name).toHaveValue('서버의 이름')
  })
}

test('the focus stays in the list when a row is moved to an end or removed', async ({ page }) => {
  const { editor } = await openEditor(page, (route) => route.fulfill({ json: {} }))
  const button = (name) => editor.getByRole('button', { name })
  const nameOf = (number) => editor.getByRole('group', { name: `채널 ${number}` }).getByLabel('이름')
  await button('채널 2 위로').click()
  await expect(button('채널 1 아래로')).toBeFocused()
  await button('채널 1 아래로').click()
  await expect(button('채널 2 아래로')).toBeFocused()
  await button('채널 2 아래로').click()
  await expect(button('채널 3 위로')).toBeFocused()
  await button('채널 1 지우기').click()
  await expect(nameOf(1)).toBeFocused()
  await button('채널 2 지우기').click()
  await expect(nameOf(1)).toBeFocused()
  await button('채널 1 지우기').click()
  await expect(button('채널 더하기')).toBeFocused()
})

test('the card comes before the page for a keyboard, and the end of the page stays clear of it', async ({ page }) => {
  await mockMember(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(welcome(page)).toBeVisible()
  expect(await page.evaluate(() => Boolean(document.querySelector('.coms-channels-welcome').compareDocumentPosition(document.getElementById('main-content')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
  expect((await welcome(page).boundingBox()).height).toBeLessThan(70)
  // Scrolled to the very end, the last thing on the page (the footer) is above the card.
  await expect.poll(() => page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
    return document.querySelector('.apple-footer-surface').getBoundingClientRect().bottom - document.querySelector('.coms-channels-welcome').getBoundingClientRect().top
  })).toBeLessThanOrEqual(0)
})

test('the finished signup points to the channels without an address', async ({ page }) => {
  await mockOptionalApis(page)
  await page.addInitScript(() => window.sessionStorage.setItem('kwcoms-signup-attempt:v1', JSON.stringify({ studentId: '2026000001', email: 'new@example.com', token: 'made-up' })))
  await page.route('**/api/auth/email-verification/confirm-signup', (route) => route.fulfill({ json: {} }))
  await page.goto('/signup')
  await page.getByPlaceholder('000000').fill('123456')
  await page.getByRole('button', { name: '인증 완료' }).click()
  await expect(page.getByText('로그인하면 동아리 채널에서 카카오톡 방과 디스코드에 들어올 수 있어요.')).toBeVisible()
  await expect(page.getByRole('main').or(page.locator('#main-content')).first().getByRole('link', { name: '동아리 채널' })).toHaveAttribute('href', '/channels')
})

test('the channels of one account do not stay on screen after signing out or for the next account', async ({ page }) => {
  await mockMember(page)
  let current = { user: me(recently()), channels: [CHANNELS[0]] }
  let gate = Promise.resolve()
  let release = () => {}
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: current.user }))
  await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }))
  await page.route('**/api/auth/login', (route) => {
    current = { user: { ...me(recently()), id: 6, studentId: '2023000003', profileId: 'x7k2m9p4qa', name: '김둘째' }, channels: [CHANNELS[3]] }
    return route.fulfill({ json: current.user })
  })
  await page.route('**/api/club-channels', async (route) => { await gate; return route.fulfill({ json: { revision: 1, channels: current.channels } }) })
  const go = (path) => page.evaluate((to) => { window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')) }, path)

  await page.goto('/channels')
  await expect(page.getByRole('heading', { name: '공지방' })).toBeVisible()
  await page.getByTitle('로그아웃', { exact: true }).click()
  await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeVisible()
  await go('/channels')
  await expect(page.locator('[data-members-gate]')).toBeVisible()
  await expect(page.getByText('공지방')).toHaveCount(0)

  await go('/login')
  await page.getByLabel('학번 또는 이메일').fill('2023000003')
  await page.getByLabel('비밀번호', { exact: true }).fill('Passw0rd!x')
  await page.locator('#main-content').getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
  // The second account's answer is held: nothing of the first may show meanwhile.
  gate = new Promise((resolve) => { release = resolve })
  await go('/channels')
  await expect(page.getByRole('heading', { name: '동아리 채널' })).toBeVisible()
  await expect(page.getByText('공지방')).toHaveCount(0)
  release()
  await expect(page.getByRole('heading', { name: '알고리즘 스터디방' })).toBeVisible()
  await expect(page.getByText('공지방')).toHaveCount(0)
})
