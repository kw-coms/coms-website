import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { asMember, mockAdminApis, mockOptionalApis } from './visualSupport.js'

test.use({ reducedMotion: 'reduce' })

const PHOTO = readFileSync(new URL('../../public/og-image.jpg', import.meta.url))
const field = (body, name) => body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`))?.[1]
const jpeg = (name) => ({ name, mimeType: 'image/jpeg', buffer: PHOTO })

const planned = { id: 5, kind: 'ACTIVITY', category: 'EVENT', categoryName: '행사', title: '종강총회', description: '', eventDate: null, endDate: null, timelineStatus: 'PLANNED', resolvedStatus: 'PLANNED', timelineTerm: '2026 2학기', dateLabel: '12월 중', showOnTimeline: true, imageInfos: [], fileInfos: [], createdByName: '관리자' }
const schedule = { ...planned, id: 6, kind: 'SCHEDULE', title: '정기 회의', description: '첫 줄\n둘째 줄', eventDate: '2026-12-10', endDate: '2026-12-10', timelineStatus: null, resolvedStatus: 'DONE', dateLabel: null, showOnTimeline: false }

/** A server small enough to read: activities, one album per activity, and photo uploads that can be made to fail. */
async function fakeServer(page) {
  const state = { activities: [planned, schedule], albums: [], saves: [], photos: [], failPhoto: null, hold: null }
  const save = async (route, id) => {
    const body = route.request().postDataBuffer()?.toString('utf8') ?? ''
    const sent = Object.fromEntries(['kind', 'title', 'description', 'eventDate', 'endDate', 'showOnTimeline', 'timelineStatus', 'timelineTerm', 'dateLabel', 'category']
      .map((name) => [name, field(body, name)]))
    state.saves.push([route.request().method(), id, sent])
    const before = state.activities.find((item) => item.id === id)
    const saved = { ...planned, ...before, ...sent, id, showOnTimeline: sent.showOnTimeline === 'true', resolvedStatus: 'DONE' }
    state.activities = [saved, ...state.activities.filter((item) => item.id !== id)]
    await state.holdSave
    return route.fulfill({ status: 200, json: saved })
  }
  await page.route('**/api/club-activities', (route) => route.request().method() === 'POST' ? save(route, 40) : route.fulfill({ json: state.activities }))
  await page.route(/\/api\/club-activities\/(\d+)$/, (route) => {
    const id = Number(route.request().url().split('/').at(-1))
    return route.request().method() === 'PATCH' ? save(route, id) : route.fulfill({ json: state.activities.find((item) => item.id === id) })
  })
  await page.route('**/api/club-activities/categories', (route) => route.fulfill({ json: [
    { id: 1, key: 'GENERAL', name: '일반' }, { id: 2, key: 'SEMINAR', name: '세미나' }, { id: 3, key: 'EVENT', name: '행사' },
  ] }))
  await page.route('**/api/albums/photos/*/*', (route) => route.fulfill({ contentType: 'image/jpeg', body: PHOTO }))
  await page.route(/\/api\/albums(\?.*)?$/, (route) => {
    if (route.request().method() === 'POST') {
      const { activityId } = route.request().postDataJSON()
      state.albums.push({ id: 9, title: '사진첩', activityId, publicAlbum: false, photoCount: 0, coverPhotoId: null })
      return route.fulfill({ json: state.albums.at(-1) })
    }
    const only = new URL(route.request().url()).searchParams.get('activityId')
    return route.fulfill({ json: state.albums.filter((album) => !only || String(album.activityId) === only) })
  })
  await page.route(/\/api\/albums\/9(\?.*)?$/, (route) => route.fulfill({ json: { album: state.albums[0], photos: state.photos.map((name, index) => ({ id: index + 1, uploaderName: name, width: 4, height: 3 })).reverse(), canUpload: true, canManage: true, canModeratePhotos: true, nextCursor: null } }))
  await page.route('**/api/albums/9/photos', async (route) => {
    await state.hold
    const name = route.request().postDataBuffer().toString('latin1').match(/filename="([^"]+)"/)[1]
    if (name === state.failPhoto) return route.fulfill({ status: 503, json: { message: '연결이 끊겼습니다.' } })
    state.photos.push(name)
    Object.assign(state.albums[0], { photoCount: state.photos.length, coverPhotoId: state.photos.length })
    return route.fulfill({ json: { uploaded: [{ id: state.photos.length }], rejected: [] } })
  })
  return state
}

test('a planned activity is written up in place, and a failed photo is sent again without a second post', async ({ page }) => {
  await mockAdminApis(page)
  const server = await fakeServer(page)
  await page.goto('/activity-log?write=1')
  const form = page.getByRole('form', { name: '활동 올리기' })
  await form.getByRole('group', { name: '예정된 활동에 이어 쓰기' }).getByRole('button', { name: '종강총회' }).click()
  await expect(form.getByLabel('제목')).toHaveValue('종강총회')

  // The day it was held is what turns a plan into a record, so it is asked for.
  await form.getByRole('button', { name: '올리기' }).click()
  await expect(form.getByRole('alert')).toContainText('날짜를 고르거나')
  expect(server.saves).toEqual([])

  await form.getByLabel('날짜', { exact: true }).fill('2026-12-22')
  await form.getByRole('textbox', { name: '내용' }).fill('한 학기를 마무리했어요.')
  await form.getByLabel('사진', { exact: true }).setInputFiles([jpeg('first.jpg'), jpeg('second.jpg'), { name: 'old.heic', mimeType: 'image/heic', buffer: Buffer.from('not a picture') }])
  await expect(form.getByRole('alert')).toContainText('old.heic: 이 브라우저에서 열 수 없는 사진이에요.')
  server.failPhoto = 'first.jpg'
  await form.getByRole('button', { name: '올리기' }).click()

  await expect(form.getByRole('alert')).toContainText('글은 저장됐어요.')
  await expect(form.getByRole('list', { name: '올릴 사진' }).getByRole('img')).toHaveCount(1)
  await expect(form.getByRole('list', { name: '올릴 사진' }).getByRole('img')).toHaveAttribute('aria-label', 'first.jpg')
  expect(server.saves).toHaveLength(1)
  expect(server.saves[0]).toMatchObject(['PATCH', 5, { eventDate: '2026-12-22', timelineStatus: '', dateLabel: '', timelineTerm: '2026 2학기', showOnTimeline: 'true' }])

  server.failPhoto = null
  await form.getByRole('button', { name: '올리기' }).click()
  await expect(page).toHaveURL(/\/activity-log$/)
  expect(server.photos).toEqual(['second.jpg', 'first.jpg'])
  expect(server.albums).toHaveLength(1)
  expect(server.saves.map(([method, id]) => [method, id])).toEqual([['PATCH', 5], ['PATCH', 5]])

  const row = page.locator('.activity-community-row').filter({ hasText: '종강총회' })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('사진 2장')
  await row.getByRole('button').click()
  await expect(page.getByRole('dialog').getByRole('link', { name: /사진첩 보기 \(2장\)/ })).toHaveAttribute('href', '/albums/9')
  await expect(page.getByRole('dialog').locator('.activity-album-strip img')).toHaveCount(2)
})

test('WEBP and GIF go up as JPEG, with white where there was nothing', async ({ page }) => {
  await mockAdminApis(page)
  const server = await fakeServer(page)
  const sent = []
  page.on('request', (request) => { if (request.url().endsWith('/api/albums/9/photos')) sent.push(request) })
  await page.goto('/activity-log?write=1')
  // Fully transparent, drawn here so no picture is committed.
  const webp = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).toDataURL('image/webp').split(',')[1])
  const gif = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
  const form = page.getByRole('form', { name: '활동 올리기' })
  await form.getByLabel('제목').fill('가을 세미나')
  await form.getByLabel('날짜', { exact: true }).fill('2026-11-20')
  await expect(form.getByText('GIF는 움직이지 않는')).toHaveCount(0)
  await form.getByLabel('사진', { exact: true }).setInputFiles([
    { name: 'clear.webp', mimeType: 'image/webp', buffer: Buffer.from(webp, 'base64') },
    { name: 'broken.webp', mimeType: 'image/webp', buffer: Buffer.from('not a picture') },
    { name: 'moving.gif', mimeType: 'image/gif', buffer: Buffer.from(gif, 'base64') },
  ])
  await expect(form.getByRole('alert')).toContainText('broken.webp: 이 브라우저에서 열 수 없는 사진이에요.')
  await expect(form.getByRole('list', { name: '올릴 사진' }).getByRole('img')).toHaveCount(2)
  await expect(form.getByText('GIF는 움직이지 않는 사진 한 장으로 올라가요.')).toBeVisible()
  await form.getByRole('button', { name: '올리기' }).click()
  await expect(page).toHaveURL(/\/activity-log$/)
  expect(server.photos).toEqual(['moving.jpg', 'clear.jpg'])

  const body = sent[1].postDataBuffer()
  const jpegBytes = body.subarray(body.indexOf(Buffer.from([0xff, 0xd8, 0xff])), body.lastIndexOf(Buffer.from([0xff, 0xd9])) + 2)
  const pixel = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${base64}`)).blob())
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    context.drawImage(bitmap, 0, 0)
    return [...context.getImageData(4, 4, 1, 1).data]
  }, jpegBytes.toString('base64'))
  expect(pixel).toEqual([255, 255, 255, 255])
})

test('a new post that loses its photo becomes an edit of the same post', async ({ page }) => {
  await mockAdminApis(page)
  const server = await fakeServer(page)
  await page.goto('/activity-log?write=1')
  const form = page.getByRole('form', { name: '활동 올리기' })
  await form.getByLabel('제목').fill('가을 세미나')
  await expect(form.getByText('자세히')).toContainText('세미나')
  await form.getByLabel('날짜', { exact: true }).fill('2026-11-20')
  await form.getByLabel('사진', { exact: true }).setInputFiles([jpeg('only.jpg')])
  server.failPhoto = 'only.jpg'
  await form.getByRole('button', { name: '올리기' }).click()
  await expect(form.getByRole('alert')).toContainText('글은 저장됐어요.')
  server.failPhoto = null
  await form.getByRole('button', { name: '올리기' }).click()
  await expect(page).toHaveURL(/\/activity-log$/)
  expect(server.saves.map(([method, id]) => [method, id])).toEqual([['POST', 40], ['PATCH', 40]])

  // The next post starts empty: what was just sent must not be waiting there to be sent again.
  await page.getByRole('button', { name: '활동 올리기' }).click()
  await expect(form.getByLabel('제목')).toHaveValue('')
})

test('an unfinished post survives a trip to the list', async ({ page }) => {
  await mockAdminApis(page)
  await fakeServer(page)
  await page.goto('/activity-log')
  await page.getByRole('button', { name: '활동 올리기' }).click()
  const form = page.getByRole('form', { name: '활동 올리기' })
  await form.getByLabel('제목').fill('쓰다 만 글')
  await form.getByLabel('사진', { exact: true }).setInputFiles([jpeg('kept.jpg')])
  await page.goBack()
  await expect(form).toHaveCount(0)
  await page.getByRole('button', { name: '활동 올리기' }).click()
  await expect(form.getByLabel('제목')).toHaveValue('쓰다 만 글')
  await expect(form.getByRole('list', { name: '올릴 사진' }).getByRole('img')).toHaveCount(1)
})

test('going back while a post is still being saved neither posts it twice nor wipes what is on screen', async ({ page }) => {
  await mockAdminApis(page)
  const server = await fakeServer(page)
  let saveNow
  let sendNow
  server.holdSave = new Promise((resolve) => { saveNow = resolve })
  server.hold = new Promise((resolve) => { sendNow = resolve })
  await page.goto('/activity-log')
  const open = page.getByRole('button', { name: '활동 올리기' })
  await open.click()
  const form = page.getByRole('form', { name: '활동 올리기' })
  await form.getByLabel('제목').fill('가을 세미나')
  await form.getByLabel('날짜', { exact: true }).fill('2026-11-20')
  await form.getByLabel('사진', { exact: true }).setInputFiles([jpeg('only.jpg')])
  await form.getByRole('button', { name: '올리기' }).click()
  await expect.poll(() => server.saves.length).toBe(1)

  // Back to the list and in again: it is the same form, still sending, and it cannot be sent once more.
  await page.goBack()
  await expect(form).toHaveCount(0)
  await open.click()
  await expect(form.locator('button[type=submit]')).toBeDisabled()
  await page.goBack()
  saveNow()
  server.failPhoto = 'only.jpg'
  sendNow()

  // It failed while nobody was looking, so the page says so, and the photo is still in the form.
  await expect(page.getByText(`'가을 세미나' 글은 저장됐지만 첨부 1개를 올리지 못했어요. "활동 올리기"를 다시 열면 남아 있어요.`)).toBeVisible()
  await expect(page.locator('.activity-community-row').filter({ hasText: '가을 세미나' })).toHaveCount(1)
  await open.click()
  await expect(form.getByRole('list', { name: '올릴 사진' }).getByRole('img')).toHaveCount(1)
  server.failPhoto = null
  await form.getByRole('button', { name: '올리기' }).click()
  await expect(form).toHaveCount(0)
  expect(server.photos).toEqual(['only.jpg'])
  expect(server.saves.map(([method, id]) => [method, id])).toEqual([['POST', 40], ['PATCH', 40]])
})

test('an upload that ends after the member left the page does not pull them back', async ({ page }) => {
  await mockAdminApis(page)
  const server = await fakeServer(page)
  let sendNow
  server.hold = new Promise((resolve) => { sendNow = resolve })
  await page.goto('/activity-log?write=1')
  const form = page.getByRole('form', { name: '활동 올리기' })
  await form.getByLabel('제목').fill('가을 세미나')
  await form.getByLabel('날짜', { exact: true }).fill('2026-11-20')
  await form.getByLabel('사진', { exact: true }).setInputFiles([jpeg('only.jpg')])
  const sending = page.waitForRequest('**/api/albums/9/photos')
  await form.getByRole('button', { name: '올리기' }).click()
  await sending
  await page.getByRole('contentinfo').getByRole('link', { name: '커뮤니티' }).click()
  await expect(page).toHaveURL(/\/community$/)
  sendNow()
  await expect(page.getByText('활동을 올렸어요.')).toBeVisible()
  await expect(page).toHaveURL(/\/community$/)
})

test('what is written for a planned activity survives the list, and starting over asks first', async ({ page }) => {
  await mockAdminApis(page)
  await fakeServer(page)
  await page.goto('/activity-log')
  const open = page.getByRole('button', { name: '활동 올리기' })
  await open.click()
  const form = page.getByRole('form', { name: '활동 올리기' })
  await form.getByRole('button', { name: '종강총회' }).click()
  await form.getByRole('textbox', { name: '내용' }).fill('길게 쓴 후기')
  await form.getByRole('button', { name: '취소' }).click()
  await open.click()
  await expect(form.getByRole('textbox', { name: '내용' })).toHaveText('길게 쓴 후기')
  await expect(form.getByText('예정된 활동에 이어 쓰고 있어요.')).toBeVisible()

  await form.getByRole('button', { name: '새로 쓰기' }).click()
  const ask = page.getByRole('alertdialog').or(page.getByRole('dialog'))
  await expect(ask).toContainText('지금까지 쓴 글을 지우고 새로 쓸까요?')
  await ask.getByRole('button', { name: '취소' }).click()
  await expect(form.getByRole('textbox', { name: '내용' })).toHaveText('길게 쓴 후기')
})

test('an edit opens on what the server has now, shows a pinned status, and says who sees old photos', async ({ page }) => {
  await mockAdminApis(page)
  const server = await fakeServer(page)
  const old = { ...planned, id: 7, title: '가을 MT', description: '첫 줄\n둘째 줄\n\n새 문단', eventDate: '2026-10-01', endDate: '2026-10-01', timelineStatus: 'PLANNED', dateLabel: null, imageInfos: [{ id: 3, url: '/api/club-activities/images/3', originalName: 'old.jpg' }] }
  server.activities = [old]
  await page.goto('/activity-log')
  await expect(page.locator('.activity-community-row')).toHaveCount(1)
  // Someone else renames it while this list is open.
  server.activities = [{ ...old, title: '가을 MT 후기' }]
  await page.locator('.activity-community-row').getByRole('button').click()
  await page.getByRole('dialog').getByRole('button', { name: '수정' }).click()
  const form = page.getByRole('form', { name: '활동 고치기' })
  await expect(form.getByLabel('제목')).toHaveValue('가을 MT 후기')
  await expect(form.getByText('전에 올린 사진은 로그인한 회원이면 볼 수 있어요.')).toBeVisible()

  // Tapped but not typed in: the old plain text must not come back rewritten.
  await form.getByRole('textbox', { name: '내용' }).click()
  await form.getByLabel('제목').click()
  await expect(form.getByText('자세히')).toContainText('상태 예정')
  await form.getByText('자세히').click()
  await form.getByLabel('상태').selectOption('')
  await form.getByRole('button', { name: '수정 저장' }).click()
  await expect(form).toHaveCount(0)
  expect(server.saves[0]).toMatchObject(['PATCH', 7, { title: '가을 MT 후기', timelineStatus: '' }])
  expect(server.saves[0][2].description).toBeUndefined()
})

test('a public album is never described as members only', async ({ page }) => {
  await mockAdminApis(page)
  const server = await fakeServer(page)
  server.albums = [{ id: 9, title: '사진첩', activityId: 5, publicAlbum: true, photoCount: 2, coverPhotoId: 2 }]
  await page.goto('/activity-log?edit=5')
  const form = page.getByRole('form', { name: '활동 고치기' })
  const reach = form.locator('.activity-form-public small')
  await expect(reach).toContainText('사진첩이 공개라서 사진은 누구나 볼 수 있어요.')
  await form.getByRole('switch', { name: '방문자에게도 공개' }).uncheck()
  await expect(reach).toHaveText('글은 로그인한 회원만 볼 수 있어요. 사진첩이 공개라서 사진은 누구나 볼 수 있어요.')
})

test('a schedule opened from the panel keeps its kind and its plain text', async ({ page }) => {
  await mockAdminApis(page)
  const server = await fakeServer(page)
  await page.goto('/admin?tab=activities')
  await page.locator('article').filter({ hasText: '정기 회의' }).getByRole('link', { name: '수정' }).click()
  const form = page.getByRole('form', { name: '활동 고치기' })
  await expect(form.getByLabel('내용')).toHaveValue('첫 줄\n둘째 줄')
  await expect(form.getByLabel('사진', { exact: true })).toHaveCount(0)
  await form.getByRole('switch', { name: '방문자에게도 공개' }).check()
  await form.getByLabel('내용').fill('첫 줄\n둘째 줄\n셋째 줄')
  await form.getByRole('button', { name: '수정 저장' }).click()
  await expect(page).toHaveURL(/\/admin\?tab=activities$/)
  const [, , sent] = server.saves[0]
  expect(sent).toMatchObject({ kind: 'SCHEDULE', showOnTimeline: 'true', eventDate: '2026-12-10', endDate: '2026-12-10' })
  expect(sent.description.replaceAll('\r', '')).toBe('첫 줄\n둘째 줄\n셋째 줄')
})

test('the list keeps a space between the paragraphs of a post', async ({ page }) => {
  await mockAdminApis(page)
  const state = await fakeServer(page)
  state.activities = [{ ...planned, description: '<p>종강총회를 열었어요.</p><p>305호에 <strong>모였</strong>어요.</p>' }]
  await page.goto('/activity-log')
  await expect(page.getByText('종강총회를 열었어요. 305호에 모였어요.', { exact: true })).toBeVisible()
})

test('a member without the permission gets the list, not the form', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await fakeServer(page)
  await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { permissions: [] } }))
  await page.goto('/activity-log?write=1')
  await expect(page.locator('.activity-community-row')).toHaveCount(1)
  await expect(page.getByRole('form', { name: /활동/ })).toHaveCount(0)
})

test('the timeline shows the album cover to a member and asks for no album as a guest', async ({ page }) => {
  await mockOptionalApis(page)
  const server = await fakeServer(page)
  server.albums = [{ id: 9, title: '사진첩', activityId: 5, publicAlbum: false, photoCount: 2, coverPhotoId: 2 }]
  await page.route('**/api/club-activities/timeline', (route) => route.fulfill({ json: [
    { id: 5, kind: 'ACTIVITY', kindLabel: '행사', title: '2학기 종강총회', resolvedStatus: 'DONE', eventDate: '2026-12-22', endDate: '2026-12-22', timelineTerm: '2026 2학기', description: '<p>한 학기를 마무리했어요.</p><p><br></p><p>해커톤 결과 발표</p>' },
  ] }))
  const albumRequests = []
  page.on('request', (request) => { if (request.url().includes('/api/albums')) albumRequests.push(request.url()) })

  await page.goto('/activities')
  const card = page.locator('#act-db-5')
  await expect(card.locator('.act-card-text')).toHaveText('한 학기를 마무리했어요.')
  await expect(card.locator('.act-facts li')).toHaveText(['해커톤 결과 발표'])
  await expect(card.getByRole('link')).toHaveCount(0)
  expect(albumRequests).toEqual([])

  await asMember(page)
  await page.reload()
  const cover = card.getByRole('link', { name: '2학기 종강총회 사진 2장 보기' })
  await expect(cover).toHaveAttribute('href', '/albums/9')
  await expect(cover.locator('img')).toHaveAttribute('src', /\/api\/albums\/photos\/2\/thumb/)
})

test('the form fits a phone and has no blocking accessibility problem', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockAdminApis(page)
  await fakeServer(page)
  await page.goto('/activity-log?write=1')
  const form = page.getByRole('form', { name: '활동 올리기' })
  await form.getByLabel('사진', { exact: true }).setInputFiles([jpeg('a.jpg'), jpeg('b.jpg')])
  await form.getByText('자세히').click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  // The previews are really drawn, at a size a phone can hold.
  await expect.poll(() => form.locator('.activity-form-photo canvas').evaluateAll((nodes) => nodes.map((node) => [node.width, node.getContext('2d').getImageData(node.width / 2, node.height / 2, 1, 1).data[3]])))
    .toEqual([[320, 255], [320, 255]])
  const small = await form.locator('button, summary, input:not([type=checkbox], .sr-only, [type=color]), select').evaluateAll((nodes) => nodes
    .filter((node) => !node.closest('.rich-composer') && node.getBoundingClientRect().height > 0 && node.getBoundingClientRect().height < 43.5).map((node) => node.outerHTML.slice(0, 80)))
  expect(small).toEqual([])
  const { violations } = await new AxeBuilder({ page }).include('.activity-form').analyze()
  expect(violations.filter((violation) => ['serious', 'critical'].includes(violation.impact)).map((violation) => [violation.id, violation.nodes[0].html])).toEqual([])
})
