import { expect, test } from '@playwright/test'
import { mockAdminApis, mockOptionalApis, signInHint } from './visualSupport.js'
import { futureEvent } from '../hackathonFixture.mjs'

test.use({ serviceWorkers: 'block' })

test('a team member writes and previews a private hackathon draft on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await signInHint(page)
  await page.route('**/api/auth/me', route => route.fulfill({ json: { id: 7, name: '테스트 회원', studentId: '2099000007', role: 'USER', emailVerified: true } }))
  await page.route('**/api/hackathon/events/2', route => route.fulfill({ json: { ...futureEvent, projects: [] } }))
  const teamPath = '**/api/hackathon/team-work/2'
  const project = { projectId: 'draft-work', teamName: '테스트 팀', title: '', author: '', description: '', github: null, live: null, position: 0, materials: [], published: false, version: 0 }
  await page.route(teamPath, route => route.fulfill({ json: { editable: true, projects: [project] } }))
  const requests = []
  await page.route(teamPath + '/draft-work', route => {
    requests.push(route.request().postDataJSON())
    return route.fulfill({ json: { ...project, ...requests.at(-1), version: 1 } })
  })
  await page.goto('/hackathon/2')
  const panel = page.getByRole('region', { name: '내 팀 작품' })
  await panel.locator('summary').click()
  await panel.getByLabel('작품 이름').fill('회로를 보여 주는 앱')
  await panel.getByLabel('작성자').fill('테스트 대표')
  await panel.getByRole('button', { name: '소개 양식 넣기' }).click()
  await expect(panel.getByLabel('작품 소개')).toHaveValue(/만든 이유/)
  await panel.getByRole('button', { name: '미리보기', exact: true }).click()
  await expect(panel.getByRole('region', { name: '작품 미리보기' })).toContainText('회로를 보여 주는 앱')
  await panel.getByRole('button', { name: '작품 저장' }).click()
  await expect(panel.getByRole('status')).toHaveText('팀 초안을 저장했습니다.')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ title: '회로를 보여 주는 앱', author: '테스트 대표', version: 0 })
  expect(requests[0]).not.toHaveProperty('published')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('the chair builds a reusable form and a member can submit its required answers', async ({ page }) => {
  await mockAdminApis(page)
  let active
  let response = null
  await page.route('**/api/admin/club-forms', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: active ? [active] : [] })
    active = { ...route.request().postDataJSON(), id: 11, open: true, version: 0 }
    return route.fulfill({ json: active })
  })
  await page.route('**/api/admin/club-forms/11/responses?*', route => route.fulfill({ json: { items: [], page: 0, total: 0 } }))
  await page.route('**/api/club-forms/11', route => route.fulfill({ json: { form: active, response } }))
  await page.route('**/api/club-forms/11/response', route => {
    expect(route.request().postDataJSON().formVersion).toBe(0)
    response = { answers: route.request().postDataJSON().answers, submittedAt: '2026-11-23T02:00:00Z' }
    return route.fulfill({ json: response })
  })
  await page.goto('/admin?tab=club-forms&category=TEAM_PROJECT')
  const admin = page.getByRole('region', { name: '신청·수요조사 관리' })
  await expect(admin.getByLabel('제목')).toHaveValue('팀 프로젝트 수요조사')
  await admin.getByRole('button', { name: '질문 추가' }).click()
  await admin.getByLabel('질문 내용').last().fill('희망하는 스터디 요일')
  await admin.getByLabel('답변 형식').last().selectOption('MULTIPLE')
  await admin.getByLabel('보기 (한 줄에 하나)').last().fill('월요일\n수요일')
  await admin.getByLabel('응답 받기').check()
  await admin.getByRole('button', { name: '양식 저장' }).click()
  await expect(admin.getByRole('status').filter({ hasText: '양식을 저장했습니다.' })).toBeVisible()
  await signInHint(page)
  await page.route('**/api/auth/me', route => route.fulfill({ json: { id: 8, name: '응답 테스트', studentId: '2099000008', role: 'USER', emailVerified: true } }))
  await page.goto('/forms/11')
  await page.getByRole('radio', { name: '참여 희망', exact: true }).check()
  await page.getByLabel('관심 있는 분야나 해 보고 싶은 프로젝트').fill('로봇 제어')
  await page.getByRole('button', { name: '응답 제출' }).click()
  await expect(page.getByRole('alert')).toContainText('희망하는 스터디 요일')
  await page.getByRole('checkbox', { name: '수요일' }).check()
  await page.getByRole('button', { name: '응답 제출' }).click()
  await expect(page.getByRole('status').filter({ hasText: '응답을 저장했습니다.' })).toBeVisible()
  await expect(page.getByRole('button', { name: '응답 수정' })).toBeVisible()
  expect(Object.values(response.answers)).toContainEqual(['수요일'])
})

test('a visitor can send a collaboration proposal through the existing mailbox endpoint', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', route => route.fulfill({ json: { askEnabled: true } }))
  const requests = []
  await page.route('**/api/ask', route => { requests.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }) })
  await page.goto('/contact')
  const form = page.getByRole('form', { name: '협업 제안 보내기' })
  await form.getByLabel('제안 제목').fill('연합 세미나')
  await form.getByLabel('이름', { exact: true }).fill('테스트 제안자')
  await form.getByLabel('소속·팀').fill('테스트 동아리')
  await form.getByLabel('답장받을 이메일').fill('collab@example.com')
  await form.getByLabel('제안 내용').fill('다음 학기에 아두이노 세미나를 같이 열고 싶습니다.')
  await form.getByRole('button', { name: '협업 제안 보내기' }).click()
  await expect(page.getByRole('status').filter({ hasText: '협업 제안을 보냈습니다.' })).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ topic: 'COLLABORATION', pagePath: '/contact' })
  expect(requests[0].question).toContain('테스트 동아리')
})

test('an operator reviews a collected notice before it appears in the public schedule', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockAdminApis(page)
  let collection = { enabled: true, running: false, lastRunAt: null, sources: [] }
  const notice = {
    id: 41, title: '가상 교육 과정 모집', category: 'TRAINING', sourceName: '예시 교육 기관',
    sourceUrl: 'https://example.com/example-training', applicationStart: null, applicationEnd: '2099-12-20',
    eventStart: null, eventEnd: null, publishedAt: null, published: false, status: 'PENDING',
    version: 0, collectedAt: '2099-12-05T02:00:00Z', aiAssisted: true,
  }
  let collected = false
  let published = null
  const updates = []
  await page.route('**/api/admin/opportunities/collection', route => route.fulfill({ json: collection }))
  await page.route('**/api/admin/opportunities/collect', route => {
    expect(route.request().method()).toBe('POST')
    collected = true
    collection = {
      ...collection, lastRunAt: notice.collectedAt,
      sources: [{ key: 'example', name: notice.sourceName, result: 'SUCCESS', found: 1, changed: 1 }],
    }
    return route.fulfill({ status: 202, json: collection })
  })
  await page.route('**/api/admin/opportunities?*', route => {
    const status = new URL(route.request().url()).searchParams.get('status')
    const items = status === 'PENDING' && collected && !published ? [notice] : []
    return route.fulfill({ json: { items, total: items.length, page: 0, size: 20 } })
  })
  await page.route('**/api/admin/opportunities/41', route => {
    expect(route.request().method()).toBe('PUT')
    const body = route.request().postDataJSON()
    updates.push(body)
    published = {
      id: notice.id, category: body.category, title: body.title, sourceName: notice.sourceName, sourceUrl: notice.sourceUrl,
      applicationStart: body.applicationStart, applicationEnd: body.applicationEnd, eventStart: body.eventStart,
      eventEnd: body.eventEnd, publishedAt: '2099-12-05T03:00:00Z',
    }
    return route.fulfill({ json: { ...notice, ...published, version: 1, published: true, status: 'PUBLISHED' } })
  })
  await page.route('**/api/opportunities', route => route.fulfill({ json: published ? [published] : [] }))

  await page.goto('/admin?tab=external-opportunities')
  const panel = page.getByRole('region', { name: '외부 일정 관리' })
  await panel.getByRole('button', { name: '지금 수집' }).click()
  await expect(panel.getByText('확인 1건 · 변경 1건')).toBeVisible()
  await panel.getByRole('button', { name: notice.title + ' 검토' }).click()
  const editor = panel.getByRole('form', { name: '공고 검토' })
  await expect(editor.getByRole('button', { name: '공개하기' })).toBeDisabled()
  await expect(editor.getByText('행사 날짜가 수집되지 않았습니다.', { exact: false })).toBeVisible()
  await editor.getByLabel('공고 제목').fill('가상 교육 일정')
  await editor.getByLabel('신청 마감 시각 (선택)').fill('18:00')
  await editor.getByRole('checkbox', { name: /공식 공고와 비교해/ }).check()
  await editor.getByRole('button', { name: '공개하기' }).click()
  await expect(panel.getByText('외부 일정을 공개했습니다.')).toBeVisible()
  expect(updates).toEqual([{
    version: 0, action: 'PUBLISH', title: '가상 교육 일정', category: 'TRAINING', region: null, mode: null,
    applicationStart: null, applicationEnd: '2099-12-20T18:00', eventStart: null, eventEnd: null,
  }])

  await mockOptionalApis(page)
  await page.goto('/opportunities')
  await expect(page.getByRole('heading', { name: '가상 교육 일정' })).toBeVisible()
  await expect(page.getByText('2099-12-20 18:00', { exact: true })).toBeVisible()
  await expect(page.getByLabel('일정 상태').getByText('신청 중 · D-', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: /^조건/ }).click()
  await page.getByRole('combobox', { name: '신청 상태' }).selectOption('open')
  await expect(page.getByRole('heading', { name: '가상 교육 일정' })).toBeVisible()
  await page.getByRole('combobox', { name: '신청 상태' }).selectOption('planned')
  await expect(page.getByText('조건에 맞는 공개 일정이 없습니다.')).toBeVisible()
  await page.getByRole('combobox', { name: '신청 상태' }).selectOption('')
  await page.getByRole('searchbox', { name: '일정 검색' }).fill('예시 교육 기관')
  await expect(page.getByRole('heading', { name: '가상 교육 일정' })).toBeVisible()
  await page.getByRole('searchbox', { name: '일정 검색' }).fill('없는 일정')
  await expect(page.getByText('조건에 맞는 공개 일정이 없습니다.')).toBeVisible()
  await page.getByRole('searchbox', { name: '일정 검색' }).fill('')
  await page.getByRole('combobox', { name: '정렬' }).selectOption('newest')
  await expect(page.getByRole('heading', { name: '가상 교육 일정' })).toBeVisible()
  await expect(page.getByRole('link', { name: '가상 교육 일정 공식 공고 (새 탭)' })).toHaveAttribute('href', notice.sourceUrl)
  await page.getByRole('group', { name: '일정 종류' }).getByRole('button', { name: '코딩 대회' }).click()
  await expect(page.getByRole('heading', { name: '가상 교육 일정' })).toHaveCount(0)
  await expect(page.getByText('이 종류에 참가 가능한 일정이 없습니다.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('public opportunities stay ordered by time across different categories', async ({ page }) => {
  await mockOptionalApis(page)
  const common = { applicationStart: null, applicationEnd: null, publishedAt: '2026-11-20T00:00:00Z' }
  await page.route('**/api/opportunities', route => route.fulfill({ json: [
    { ...common, id: 1, category: 'HACKATHON', title: '내년 해커톤', sourceName: '주최 A', sourceUrl: 'https://example.com/one', applicationEnd: '2099-12-01', eventStart: '2099-12-10', eventEnd: '2099-12-11' },
    { ...common, id: 2, category: 'CONTEST', title: '먼저 열리는 대회', sourceName: '주최 B', sourceUrl: 'https://example.com/two', applicationEnd: '2099-11-01', eventStart: '2099-11-10', eventEnd: '2099-11-11' },
    { ...common, id: 3, category: 'TRAINING', title: '진행 중인 교육', sourceName: '주최 C', sourceUrl: 'https://example.com/three', eventStart: '2020-01-01', eventEnd: '2100-01-01' },
  ] }))
  await page.goto('/opportunities')
  await expect(page.locator('main ul > li > h3')).toHaveText(['먼저 열리는 대회', '내년 해커톤'])
  await page.getByRole('group', { name: '일정 종류' }).getByRole('button', { name: '해커톤' }).click()
  await expect(page.locator('main ul > li > h3')).toHaveText(['내년 해커톤'])
  await page.getByRole('group', { name: '일정 종류' }).getByRole('button', { name: '전체', exact: true }).click()
  await page.getByRole('combobox', { name: '신청 상태' }).selectOption('running')
  await expect(page.locator('main ul > li > h3')).toHaveText(['진행 중인 교육'])
})

test('recent publication sort uses the first public date and keeps search filters in the URL', async ({ page }) => {
  await mockOptionalApis(page)
  const common = { category: 'CONTEST', sourceName: '주최 기관', applicationStart: null, applicationEnd: null,
    eventStart: '2099-12-10', eventEnd: '2099-12-11' }
  await page.route('**/api/opportunities', route => route.fulfill({ json: [
    { ...common, id: 30, title: '먼저 공개한 대회', sourceUrl: 'https://example.com/old', publishedAt: '2026-11-20T00:00:00Z' },
    { ...common, id: 10, title: '나중에 공개한 대회', sourceUrl: 'https://example.com/new', publishedAt: '2026-11-25T00:00:00Z', region: 'DOMESTIC' },
    { ...common, id: 40, title: '공개 시각 없는 대회', sourceUrl: 'https://example.com/legacy', publishedAt: null },
  ] }))
  await page.goto('/opportunities?sort=newest')
  await expect(page.locator('main ul > li > h3')).toHaveText(['나중에 공개한 대회', '먼저 공개한 대회', '공개 시각 없는 대회'])
  await expect(page.locator('main ul > li').first()).toContainText('사이트 공개 2026. 11. 25.')
  await expect(page.locator('main ul > li').last()).toContainText('사이트 공개일 미상')
  await page.getByRole('searchbox', { name: '일정 검색' }).fill('대회')
  await expect(page).toHaveURL(/sort=newest.*q=/)
  await expect(page.locator('main ul > li > h3')).toHaveCount(3)
  const region = page.getByRole('combobox', { name: '지역', exact: true })
  await expect(region).toBeHidden()
  await page.getByText('추가 필터', { exact: true }).click()
  await region.selectOption('DOMESTIC')
  await expect(page).toHaveURL(/sort=newest.*region=DOMESTIC/)
  await expect(page.locator('main ul > li > h3')).toHaveText(['나중에 공개한 대회'])
  await page.reload()
  await expect(page.getByText('추가 필터 · 국내', { exact: true })).toBeVisible()
  await expect(region).toBeHidden()
  await expect(page.locator('main ul > li > h3')).toHaveText(['나중에 공개한 대회'])
})

test('application deadlines combine with filters and refresh while the tab stays open', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-24T14:59:30Z') })
  await mockOptionalApis(page)
  const common = { sourceName: '주최 기관', publishedAt: '2026-11-20T00:00:00Z',
    applicationStart: null, eventStart: '2099-12-10', eventEnd: '2099-12-11', region: 'DOMESTIC' }
  const notice = (id, title, applicationEnd, extras = {}) => ({
    ...common, id, title, category: 'CONTEST', sourceUrl: `https://example.com/${id}`, applicationEnd, ...extras,
  })
  await page.route('**/api/opportunities', route => route.fulfill({ json: [
    notice(1, '내일 마감 대회', '2026-11-25'),
    notice(2, '정확히 7일 대회', '2026-12-01T12:00'),
    notice(3, '신청 전 대회', '2026-11-26', { applicationStart: '2026-11-26' }),
    notice(4, '마감 지난 대회', '2026-11-23'),
    notice(5, '마감 미정 대회', null),
    notice(6, '내일 마감 교육', '2026-11-25', { category: 'TRAINING' }),
    notice(7, '오늘 마감 대회', '2026-11-24'),
  ] }))

  await page.goto('/opportunities?sort=deadline')
  await expect(page.locator('main ul > li > h3')).toHaveText([
    '오늘 마감 대회', '내일 마감 대회', '내일 마감 교육', '신청 전 대회',
    '정확히 7일 대회', '마감 미정 대회',
  ])
  await page.goto('/opportunities?sort=deadline&deadline=week&category=CONTEST')
  const week = page.getByRole('button', { name: /7일 내 신청 마감/ })
  await expect(week).toHaveAttribute('aria-pressed', 'true')
  await expect(week).toHaveText('7일 내 신청 마감 3건')
  await expect(page.locator('main ul > li > h3')).toHaveText(['오늘 마감 대회', '내일 마감 대회', '정확히 7일 대회'])
  await page.reload()
  await expect(page.getByRole('combobox', { name: '정렬' })).toHaveValue('deadline')
  await expect(week).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('searchbox', { name: '일정 검색' }).fill('정확히')
  await expect(week).toHaveText('7일 내 신청 마감 1건')
  await page.getByRole('searchbox', { name: '일정 검색' }).fill('')

  await page.clock.runFor(61_000)
  await expect(week).toHaveText('7일 내 신청 마감 2건')
  await expect(page.locator('main ul > li > h3')).toHaveText(['내일 마감 대회', '정확히 7일 대회'])
  await page.goto('/about')
  await page.goBack()
  await expect(page.getByRole('combobox', { name: '정렬' })).toHaveValue('deadline')
  await expect(week).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('group', { name: '일정 종류' }).getByRole('button', { name: '해커톤' }).click()
  await expect(page).toHaveURL(/sort=deadline.*deadline=week.*category=HACKATHON/)
  await expect(page.getByText('조건에 맞는 공개 일정이 없습니다.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
