import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

const studentId = '2023000002'
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')
const group = { id: 55, name: '보드게임 소모임', topicTags: ['보드게임'], status: 'ACTIVE', kind: 'CLUB', schedule: '매주 금', leaderName: '리더', description: '같이 놀아요', term: '2026 2학기', manager: false, interestSummary: { total: 0, levels: {}, slots: {} }, version: 1, myMembership: { studentId, name: '홍길동', role: 'MEMBER', status: 'APPROVED', joinedAt: '2026-12-01T10:00:00' } }
const groupAlbum = { id: 21, title: '겨울 보드게임 데이', description: null, activityId: null, publicAlbum: false, photoCount: 2, coverPhotoId: 1, createdAt: '2026-12-02T09:00:00', groupId: 55, groupName: '보드게임 소모임', eventDate: '2026-12-05' }
const photo = (id) => ({ id, uploaderName: '홍길동', createdAt: '2026-12-05T10:00:00', width: 400, height: 300, mine: true })

async function setup(page, albums) {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/albums/photos/*/*', (route) => route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }))
  await page.route('**/api/study-groups?kind=CLUB', (route) => route.fulfill({ json: [group] }))
  await page.route('**/api/study-groups/55', (route) => route.fulfill({ json: group }))
  await page.route('**/api/study-groups/55/notices', (route) => route.fulfill({ json: { pinned: [], notices: [], hasMore: false } }))
  await page.route('**/api/permissions/me', (route) => route.fulfill({ status: 200, json: { permissions: [] } }))
  const created = []
  const listRequests = []
  await page.route(/\/api\/albums(\?.*)?$/, (route) => {
    if (route.request().method() === 'POST') {
      created.push(route.request().postDataJSON())
      albums.push({ ...groupAlbum, id: 22, title: created.at(-1).title, photoCount: 0, coverPhotoId: null })
      return route.fulfill({ json: albums.at(-1) })
    }
    const groupId = new URL(route.request().url()).searchParams.get('groupId')
    listRequests.push(groupId)
    // The club list must never carry a group album; only ?groupId=55 does.
    return route.fulfill({ json: groupId === '55' ? albums : [{ ...groupAlbum, id: 90, title: '동아리 행사', groupId: null, groupName: null }] })
  })
  await page.route(/\/api\/albums\/21(\?.*)?$/, (route) => route.fulfill({
    json: { album: groupAlbum, photos: [photo(1), photo(2)], canUpload: true, canManage: true, canModeratePhotos: false, nextCursor: null },
  }))
  return { created, listRequests }
}

test('a member sees the group albums on the 사진첩 tab and creates one', async ({ page }) => {
  const { created, listRequests } = await setup(page, [groupAlbum])
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: '사진첩' }).click()
  const card = page.getByRole('link', { name: /겨울 보드게임 데이/ })
  await expect(card).toContainText('사진 2장')
  await expect(card).toContainText('2026-12-05')
  await expect(page.getByText('이 모임 회원만 볼 수 있어요.')).toBeVisible()
  await page.getByRole('button', { name: '새 사진첩' }).click()
  await expect(page.getByLabel(/공개/)).toHaveCount(0)
  await page.getByLabel('제목').fill('신년 모임')
  await page.getByLabel('날짜 (선택)').fill('2027-01-03')
  await page.getByRole('button', { name: '만들기' }).click()
  await expect(page.getByRole('link', { name: /신년 모임/ })).toBeVisible()
  expect(listRequests).toContain('55')
  expect(listRequests).not.toContain(null)
  await expect(page.getByText('동아리 행사')).toHaveCount(0)
  expect(created).toEqual([{ title: '신년 모임', groupId: 55, eventDate: '2027-01-03' }])
})

test('the group album page says who can see it, links back and has no public toggle', async ({ page }) => {
  await setup(page, [groupAlbum])
  await page.goto('/albums/21')
  await expect(page.getByRole('heading', { name: '겨울 보드게임 데이' })).toBeVisible()
  await expect(page.getByText('보드게임 소모임 사진첩 · 모임 회원만 볼 수 있어요')).toBeVisible()
  await expect(page.getByRole('button', { name: /공개하기|회원 전용으로 바꾸기/ })).toHaveCount(0)
  await expect(page.getByText('사진 올리기')).toBeVisible()
  await expect(page.getByText('모임장에게 알려 주세요')).toBeVisible()
  await expect(page.getByRole('link', { name: /보드게임 소모임 모임으로 돌아가기/ })).toHaveAttribute('href', '/groups/55')
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact))).toEqual([])
})

test('the 사진첩 tab fits a 390px screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await setup(page, [groupAlbum])
  await page.goto('/groups/55')
  await page.getByRole('tab', { name: '사진첩' }).click()
  await expect(page.getByRole('link', { name: /겨울 보드게임 데이/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})
