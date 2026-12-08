import { expect, test } from '@playwright/test'
import { asMember, mockAdminApis, mockOptionalApis } from './visualSupport.js'

test.use({ serviceWorkers: 'block' })

test('visitors can find separate public events on the same date from a filtered list', async ({ page }) => {
  await mockOptionalApis(page)
  const base = { category: 'CONTEST', sourceName: '예시 기관', sourceUrl: 'https://example.com/contest' }
  await page.route('**/api/opportunities', (route) => route.fulfill({ json: [
    { ...base, id: 10, title: '토요일 알고리즘 대회', eventStart: '2026-12-12', eventEnd: '2026-12-13' },
    { ...base, id: 20, title: '일요일 보안 세미나', category: 'CONFERENCE', eventStart: '2026-12-13T19:00' },
    { ...base, id: 30, title: '월요일 행사', eventStart: '2026-12-14' },
  ] }))

  await page.goto('/opportunities?category=CONTEST')
  const compare = page.getByRole('button', { name: '토요일 알고리즘 대회 같은 날짜 비교' })
  await compare.click()
  await expect(compare).toHaveAttribute('aria-expanded', 'true')
  const card = page.locator('#opportunity-10')
  await expect(card.getByText('행사일이 같은 일정 1건')).toBeVisible()
  await expect(card.getByRole('link', { name: '월요일 행사' })).toHaveCount(0)
  await card.getByRole('link', { name: '일요일 보안 세미나' }).click()
  await expect(page).toHaveURL(/\/opportunities#opportunity-20$/)
  await expect(page.getByRole('heading', { name: '일요일 보안 세미나' })).toBeVisible()
})

test('a member opens an external event recruiting group and finds it from the event', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  const opportunity = {
    id: 41, title: '가상 코딩 대회', category: 'CONTEST', sourceName: '예시 기관',
    sourceUrl: 'https://example.com/contest', applicationStart: null, applicationEnd: '2099-12-20',
    eventStart: '2099-12-22', eventEnd: '2099-12-23', publishedAt: '2026-11-23T02:00:00Z',
  }
  let gathering = null
  let created = null
  await page.route('**/api/opportunities', route => route.fulfill({ json: [opportunity] }))
  await page.route('**/api/gatherings/opportunities', route => route.fulfill({ json: gathering ? [gathering] : [] }))
  await page.route('**/api/gatherings', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: gathering ? [gathering] : [] })
    created = route.request().postDataJSON()
    gathering = {
      ...created, id: 77, creatorName: '홍길동', mine: true, canManage: true,
      open: true, full: false, participantCount: 0, joined: false,
      createdAt: '2026-11-24T03:00:00',
    }
    return route.fulfill({ status: 201, json: { gathering, participants: [] } })
  })
  await page.route('**/api/gatherings/77', route => route.fulfill({ json: { gathering, participants: [] } }))

  await page.goto('/opportunities')
  await page.getByRole('link', { name: '함께 갈 사람 모집하기' }).click()
  await expect(page).toHaveURL(/\/gatherings\?opportunity=41&create=1$/)
  const form = page.getByRole('form', { name: '새 모임 열기' })
  await expect(form.getByLabel('제목')).toHaveValue('가상 코딩 대회 함께 가요')
  await expect(form.getByLabel(/설명/)).toHaveValue(/https:\/\/example.com\/contest/)
  await form.getByLabel(/정원/).fill('4')
  await form.getByRole('button', { name: '모임 열기' }).click()
  await expect(page).toHaveURL(/\/gatherings\/77$/)
  await expect(page.getByRole('link', { name: '연결된 외부 일정 보기' })).toHaveAttribute('href', '/opportunities#opportunity-41')
  expect(created).toMatchObject({ opportunityId: 41, capacity: 4, title: '가상 코딩 대회 함께 가요' })

  await page.goto('/opportunities')
  await expect(page.getByRole('link', { name: /가상 코딩 대회 함께 가요/ })).toHaveAttribute('href', '/gatherings/77')
})

test('an ended external event does not offer a new group to visitors', async ({ page }) => {
  await mockOptionalApis(page)
  let privateRequests = 0
  await page.route('**/api/gatherings/opportunities', route => { privateRequests++; return route.abort() })
  await page.route('**/api/opportunities', route => route.fulfill({ json: [{
    id: 42, title: '지난 코딩 대회', category: 'CONTEST', sourceName: '예시 기관',
    sourceUrl: 'https://example.com/past', applicationStart: '2025-01-01', applicationEnd: '2025-01-02',
    eventStart: '2025-01-03', eventEnd: '2025-01-04', publishedAt: '2025-01-01T03:00:00Z',
  }] }))
  await page.goto('/opportunities?phase=ended')
  await expect(page.getByRole('heading', { name: '지난 코딩 대회' })).toBeVisible()
  await expect(page.getByRole('link', { name: /함께 갈 사람 모집하기/ })).toHaveCount(0)
  expect(privateRequests).toBe(0)
})

test('a merged external event keeps links and recruiting groups from its other source', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/opportunities', route => route.fulfill({ json: [{
    id: 41, title: '가상 보안 대회', category: 'SECURITY', sourceName: 'K-CTF',
    sourceUrl: 'https://example.com/contest', applicationStart: null, applicationEnd: '2099-12-20',
    eventStart: '2099-12-22', eventEnd: '2099-12-23', publishedAt: '2026-11-23T02:00:00Z',
    relatedSources: [{ id: 42, name: 'Dev-Event', url: 'https://example.org/contest' }],
  }] }))
  await page.route('**/api/gatherings/opportunities', route => route.fulfill({ json: [{
    id: 77, title: '기존 보안 대회 모집', opportunityId: 42, participantCount: 1,
  }] }))
  await page.route('**/api/gatherings', route => route.fulfill({ json: [] }))

  await page.goto('/opportunities?category=SECURITY&recruiting=1#opportunity-42')
  await expect(page.getByRole('heading', { name: '가상 보안 대회' })).toHaveCount(1)
  await expect(page.locator('#opportunity-41 #opportunity-42')).toHaveCount(1)
  await expect(page.getByRole('link', { name: /Dev-Event 공고/ })).toHaveAttribute('href', 'https://example.org/contest')
  await expect(page.getByRole('link', { name: /기존 보안 대회 모집/ })).toHaveAttribute('href', '/gatherings/77')

  await page.goto('/gatherings?opportunity=42&create=1')
  await expect(page.getByRole('form', { name: '새 모임 열기' }).getByLabel('제목')).toHaveValue('가상 보안 대회 함께 가요')
})

test('operators can turn on automatic approval and the setting survives reload', async ({ page }) => {
  await mockAdminApis(page)
  let autoApproval = false
  const status = () => ({ enabled: true, running: false, autoApproval, lastRunAt: null, sources: [] })
  await page.route('**/api/admin/opportunities/collection', route => route.fulfill({ json: status() }))
  await page.route('**/api/admin/opportunities/collection/auto-approval', async route => {
    expect(route.request().method()).toBe('PUT')
    autoApproval = route.request().postDataJSON().enabled
    await route.fulfill({ json: status() })
  })
  await page.route('**/api/admin/opportunities?**', route => route.fulfill({ json: { items: [], total: 0, page: 0, size: 30 } }))

  await page.goto('/admin?tab=external-opportunities')
  const toggle = page.getByRole('checkbox', { name: '검토 대상 공고 자동 승인' })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  await page.reload()
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
})

test('review queues can exclude duplicates and approve eligible pending notices separately', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockAdminApis(page)
  const base = {
    category: 'CONTEST', sourceName: '위비티', sourceUrl: 'https://example.com/contest',
    applicationEnd: '2099-12-20', collectedAt: '2026-12-03T02:00:00Z', status: 'PENDING', version: 0,
  }
  let pending = [{ ...base, id: 41, title: '중복된 예제 공고' }, { ...base, id: 42, title: '승인할 예제 공고' }]
  const actions = []
  await page.route('**/api/admin/opportunities/collection', route => route.fulfill({
    json: { enabled: true, running: false, autoApproval: false, lastRunAt: null, sources: [] },
  }))
  await page.route('**/api/admin/opportunities?**', route => route.fulfill({
    json: { items: pending, total: pending.length, page: 0, size: 30 },
  }))
  await page.route('**/api/admin/opportunities/review-queue', route => {
    expect(route.request().method()).toBe('POST')
    actions.push(route.request().postDataJSON().action)
    pending = pending.slice(1)
    return route.fulfill({ json: { changed: 1 } })
  })

  await page.goto('/admin?tab=external-opportunities')
  await page.getByRole('button', { name: '공개본과 중복 제외' }).click()
  await expect(page.getByRole('status').filter({ hasText: '중복 공고 1건을 제외했습니다.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '중복된 예제 공고' })).toHaveCount(0)
  await page.getByRole('button', { name: '대기 공고 자동 승인' }).click()
  await expect(page.getByRole('status').filter({ hasText: '대기 공고 1건을 자동 승인했습니다.' })).toBeVisible()
  await expect(page.getByText('이 상태의 공고가 없습니다.')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: '검토 대상 공고 자동 승인' })).not.toBeChecked()
  expect(actions).toEqual(['EXCLUDE_DUPLICATES', 'AUTO_APPROVE'])
})

test.describe('ended external events are hidden by default', () => {
  const base = { category: 'CONTEST', sourceName: '예시 기관', sourceUrl: 'https://example.com/contest' }
  const items = [
    { ...base, id: 1, title: '다가오는 대회', eventStart: '2099-12-22', eventEnd: '2099-12-23' },
    { ...base, id: 2, title: '지난 대회', eventStart: '2020-01-01', eventEnd: '2020-01-02' },
    { ...base, id: 3, category: 'CONFERENCE', title: '지난 세미나', eventStart: '2020-02-01', eventEnd: '2020-02-02' },
  ]

  test('the default list leaves ended events out and the button turns the 종료 filter on', async ({ page }) => {
    await mockOptionalApis(page)
    await page.route('**/api/opportunities', (route) => route.fulfill({ json: items }))
    await page.goto('/opportunities')
    await expect(page.getByRole('heading', { name: '다가오는 대회' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '지난 대회' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '종료된 일정 2개 보기' })).toBeVisible()
    // The count follows the other filters.
    await page.goto('/opportunities?category=CONTEST')
    await expect(page.getByRole('button', { name: '종료된 일정 1개 보기' })).toBeVisible()
    await page.getByRole('button', { name: '종료된 일정 1개 보기' }).click()
    await expect(page).toHaveURL(/phase=ended/)
    await expect(page.getByRole('heading', { name: '지난 대회' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '다가오는 대회' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /종료된 일정 .*개 보기/ })).toHaveCount(0)
  })

  test('only ended events: the empty message and the button; no button when nothing ended', async ({ page }) => {
    await mockOptionalApis(page)
    await page.route('**/api/opportunities', (route) => route.fulfill({ json: items.slice(1) }))
    await page.goto('/opportunities')
    await expect(page.getByText('지금 진행 중이거나 예정된 외부 일정이 없어요')).toBeVisible()
    await page.getByRole('button', { name: '종료된 일정 2개 보기' }).click()
    await expect(page.getByRole('heading', { name: '지난 세미나' })).toBeVisible()
    await page.unroute('**/api/opportunities')
    await page.route('**/api/opportunities', (route) => route.fulfill({ json: items.slice(0, 1) }))
    await page.goto('/opportunities')
    await expect(page.getByRole('button', { name: /종료된 일정 .*개 보기/ })).toHaveCount(0)
  })

  test('a deep link to an ended event turns the filter on and shows it', async ({ page }) => {
    await mockOptionalApis(page)
    await page.route('**/api/opportunities', (route) => route.fulfill({ json: items }))
    await page.goto('/opportunities#opportunity-2')
    await expect(page).toHaveURL(/phase=ended/)
    await expect(page.locator('#opportunity-2')).toBeVisible()
    await expect(page.getByRole('heading', { name: '지난 대회' })).toBeInViewport()
    // The user can still leave the ended filter: the hash is handled once and does not pull it back.
    await page.getByLabel('진행 상태').selectOption('')
    await expect(page).not.toHaveURL(/phase=ended/)
    await expect(page.getByRole('heading', { name: '다가오는 대회' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '지난 대회' })).toHaveCount(0)
  })

  test('with another filter the empty list uses the generic message and keeps the ended button', async ({ page }) => {
    await mockOptionalApis(page)
    await page.route('**/api/opportunities', (route) => route.fulfill({ json: items.slice(1) }))
    await page.goto('/opportunities?q=대회')
    await expect(page.getByText('조건에 맞는 공개 일정이 없습니다.')).toBeVisible()
    await expect(page.getByText('지금 진행 중이거나 예정된 외부 일정이 없어요')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '종료된 일정 1개 보기' })).toBeVisible()
  })
})
