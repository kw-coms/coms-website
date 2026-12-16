import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const lessonIds = new Set(['web', 'arduino', 'c', 'java', 'python', 'sql', 'app', 'git', 'prompt', 'security', 'web-hacking', 'app-hacking', 'system-hacking', 'pwnable', 'reversing', 'log-analysis', 'forensics', 'misc', 'cs-basics', 'linux-basics', 'web-intermediate', 'c-intermediate', 'python-intermediate', 'sql-intermediate', 'crypto', 'java-intermediate', 'git-intermediate', 'app-intermediate', 'network', 'secure-coding', 'android', 'cpp', 'crypto-math', 'algo-basics', 'algo-intermediate', 'algo-math', 'python-advanced', 'java-advanced', 'web-advanced', 'sql-advanced', 'algo-advanced', 'cpp-modern', 'linux-systems'])

/** The members-only guide a guest gets on a RequireAuth route: shown in place (no redirect), with the login link and the recruit link. */
export async function expectMembersGate(page, path) {
  await expect(page).toHaveURL(new RegExp(`${path}$`))
  const gate = page.locator('[data-members-gate]')
  await expect(gate.getByRole('heading', { name: '동아리원 전용 공간이에요' })).toBeVisible()
  await expect(gate.getByRole('link', { name: '로그인', exact: true })).toHaveAttribute('href', '/login')
  await expect(gate.getByRole('link', { name: '가입 안내 보기' })).toHaveAttribute('href', '/recruit')
  return gate
}

/** Records every request whose URL matches `pattern`; the page behind a gate must never have asked for its data. */
export function trackRequests(page, pattern) {
  const urls = []
  page.on('request', (request) => { if (pattern.test(request.url())) urls.push(request.url()) })
  return urls
}

export async function mockOptionalApis(page) {
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 401, json: { message: 'Unauthorized' } }))
  await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 401, json: { message: 'Unauthorized' } }))
  await page.route('**/api/fonts', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/api/notices', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/api/club-projects/categories', (route) => route.fulfill({
    status: 200,
    json: [
      { id: 1, key: 'WEBSITE', name: '웹사이트', position: 1 },
      { id: 2, key: 'APP', name: '앱', position: 2 },
      { id: 3, key: 'GAME', name: '게임', position: 3 },
    ],
  }))
  await page.route('**/api/club-projects', (route) => route.fulfill({
    status: 200,
    json: [
      { id: 1, category: 'WEBSITE', categoryName: '웹사이트', title: 'Food Club', description: '식사 모임 허브', eyebrow: 'Meal loop', madeBy: '최준혁', linkUrl: 'https://coms.kw.ac.kr/foodclub/', displayUrl: 'coms.kw.ac.kr/foodclub', files: [] },
      { id: 2, category: 'WEBSITE', categoryName: '웹사이트', title: 'TeamMate', description: '팀 편성 도구', eyebrow: 'Team randomizer', madeBy: '최준혁', linkUrl: 'https://coms.kw.ac.kr/team-randomizer/', displayUrl: 'coms.kw.ac.kr/team-randomizer', files: [] },
      { id: 3, category: 'GAME', categoryName: '게임', title: 'Game Club', description: '게임 이벤트 공간', eyebrow: 'Playground', madeBy: '최준혁', linkUrl: 'https://coms.kw.ac.kr/gameclub/', displayUrl: 'coms.kw.ac.kr/gameclub', files: [] },
      { id: 4, category: 'WEBSITE', categoryName: '웹사이트', title: 'KW Mate', description: '광운대 생활 연결 서비스', eyebrow: 'Campus utility', madeBy: '최준혁', linkUrl: 'http://kwmate.com/', displayUrl: 'kwmate.com', files: [] },
      { id: 5, category: 'WEBSITE', categoryName: '웹사이트', title: 'Daily Coding', description: '매일 코딩 연습 공간', eyebrow: 'Practice', madeBy: '최준혁', linkUrl: 'https://dailycoding-final.com/', displayUrl: 'dailycoding-final.com', files: [] },
      { id: 6, category: 'WEBSITE', categoryName: '웹사이트', title: 'PRDoctor', description: 'PR 리뷰 보조 도구', eyebrow: 'PR review', madeBy: '최준혁', linkUrl: 'https://coms.kw.ac.kr/PRDoctor', displayUrl: 'coms.kw.ac.kr/PRDoctor', files: [] },
    ],
  }))
}

/** The non-secret `comsSession=1` hint the real login sets (path /); the app skips /api/auth/me and refresh without it. */
export async function signInHint(pageOrContext) {
  const url = test.info().project.use.baseURL
  const context = pageOrContext.context ? pageOrContext.context() : pageOrContext
  await context.addCookies([{ name: 'comsSession', value: '1', url }])
  if (pageOrContext.route) {
    await pageOrContext.route('**/api/study-lessons/*', (route) => {
      const id = new URL(route.request().url()).pathname.split('/').at(-1)
      if (!lessonIds.has(id)) return route.fulfill({ status: 404, json: { message: 'Not found' } })
      const html = readFileSync(new URL(`../../backend/src/main/resources/study-lessons/${id}.html`, import.meta.url), 'utf8')
      return route.fulfill({ status: 200, json: { html }, headers: { 'Cache-Control': 'private, no-store' } })
    })
  }
}

export async function mockAdminMembers(page, members) {
  await page.route((url) => url.pathname === '/api/admin/members', (route) => {
    const request = route.request()
    if (request.method() !== 'GET') return route.fallback()
    const params = new URL(request.url()).searchParams
    if (!['page', 'size', 'search', 'role', 'status'].some((key) => params.has(key))) {
      return route.fulfill({ json: members })
    }

    const rawSearch = (params.get('search') ?? '').trim()
    const search = rawSearch.toLowerCase().replace(/^([0-9]+)기$/, '$1')
    const phoneSearch = /^[+()0-9.\s-]+$/.test(rawSearch) ? rawSearch.replace(/[^0-9]/g, '') : ''
    const role = params.get('role')
    const status = params.get('status')
    const matches = members.filter((member) => {
      if (role?.trim() && member.role !== role) return false
      if (status && status !== 'ALL' && member.emailVerified !== (status === 'VERIFIED')) return false
      return !search
        || [member.name, member.email, member.department].some((field) => field?.toLowerCase().includes(search))
        || [member.studentId, member.phone, member.generation].some((field) => String(field ?? '').includes(search))
        || Boolean(phoneSearch && member.phone?.replace(/[^0-9]/g, '').includes(phoneSearch))
    }).sort((a, b) => a.id - b.id)

    const size = Math.min(Number(params.get('size') ?? 20), 200)
    const offset = Number(params.get('page') ?? 0) * size
    return route.fulfill({
      json: matches.slice(offset, offset + size),
      headers: { 'X-Total-Count': String(matches.length) },
    })
  })
}

export async function mockAdminApis(page) {
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 200,
    json: {
      id: 1,
      name: '관리자',
      studentId: '2020123456',
      profileId: 'a1d5n9m2qw',
      role: 'ADMIN',
      emailVerified: true,
    },
  }))
  await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 204 }))
  await page.route('**/api/fonts', (route) => route.fulfill({ status: 200, json: [] }))
  await mockAdminMembers(page, [])
  await page.route('**/api/admin/recruit-applications', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/api/admin/community/deleted-posts**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/api/notifications', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/api/notifications/summary', (route) => route.fulfill({ status: 200, json: { unreadCount: 0 } }))
  await page.route('**/api/club-activities/categories', (route) => route.fulfill({
    status: 200,
    json: [
      { id: 1, key: 'GENERAL', name: '일반', position: 0, activityCount: 0 },
      { id: 2, key: 'SEMINAR', name: '세미나', position: 1, activityCount: 0 },
      { id: 3, key: 'STUDY', name: '스터디', position: 2, activityCount: 0 },
      { id: 4, key: 'PROJECT', name: '프로젝트', position: 3, activityCount: 0 },
      { id: 5, key: 'MEETING', name: '회의', position: 4, activityCount: 0 },
    ],
  }))
  await page.route('**/api/club-activities/schedule**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/api/admin/recurring-schedules**', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/api/club-activities', (route) => route.fulfill({ status: 200, json: [] }))
  await page.route('**/api/club-events', (route) => route.fulfill({
    status: 200,
    json: [
      {
        id: 1,
        title: '회지 인기투표',
        description: '가장 좋았던 회지를 골라주세요.',
        startsAt: '2026-06-21T00:00:00',
        endsAt: '2026-06-30T23:59:00',
        votingOpen: true,
        totalVotes: 7,
        myEntryId: 2,
        entryCount: 2,
        createdByName: '관리자',
        createdAt: '2026-06-21T12:00:00',
        updatedAt: '2026-06-21T12:10:00',
        entries: [
          {
            id: 2,
            title: '여름호',
            authorName: '운영팀',
            description: '여름 활동 회지',
            workType: 'MAGAZINE',
            summary: '여름 활동 사진과 후기를 묶은 정기 회지입니다.',
            tags: '여름호, 활동기록, PDF',
            externalUrl: 'https://coms.kw.ac.kr/archive/summer',
            downloadUrl: '/api/club-events/1/entries/2/download',
            originalName: 'summer.pdf',
            mimeType: 'application/pdf',
            fileSize: 1200,
            files: [
              { id: 201, downloadUrl: '/api/club-events/1/entries/2/files/201/download', originalName: 'summer.pdf', mimeType: 'application/pdf', fileSize: 1200 },
              { id: 202, downloadUrl: '/api/club-events/1/entries/2/files/202/download', originalName: 'summer-source.zip', mimeType: 'application/zip', fileSize: 2400 },
            ],
            voteCount: 5,
            myVote: true,
            rank: 1,
            createdAt: '2026-06-21T12:10:00',
          },
          {
            id: 1,
            title: '봄호',
            authorName: '편집팀',
            description: '봄 활동 회지',
            workType: 'WEBZINE',
            summary: '신입생 활동을 웹진 형식으로 정리했습니다.',
            tags: '봄호, 웹진',
            externalUrl: '',
            downloadUrl: '/api/club-events/1/entries/1/download',
            originalName: 'spring.pdf',
            mimeType: 'application/pdf',
            fileSize: 1100,
            files: [
              { id: 101, downloadUrl: '/api/club-events/1/entries/1/files/101/download', originalName: 'spring.pdf', mimeType: 'application/pdf', fileSize: 1100 },
            ],
            voteCount: 2,
            myVote: false,
            rank: 2,
            createdAt: '2026-06-21T12:05:00',
          },
        ],
      },
    ],
  }))
  await page.route('**/api/club-events/1', (route) => route.fulfill({
    status: 200,
    json: {
      id: 1,
      title: '회지 인기투표',
      description: '가장 좋았던 회지를 골라주세요.',
      startsAt: '2026-06-21T00:00:00',
      endsAt: '2026-06-30T23:59:00',
      votingOpen: true,
      totalVotes: 7,
      myEntryId: 2,
      entryCount: 2,
      createdByName: '관리자',
      createdAt: '2026-06-21T12:00:00',
      updatedAt: '2026-06-21T12:10:00',
      entries: [
        {
          id: 2,
          title: '여름호',
          authorName: '운영팀',
          description: '여름 활동 회지',
          workType: 'MAGAZINE',
          summary: '여름 활동 사진과 후기를 묶은 정기 회지입니다.',
          tags: '여름호, 활동기록, PDF',
          externalUrl: 'https://coms.kw.ac.kr/archive/summer',
          downloadUrl: '/api/club-events/1/entries/2/download',
          originalName: 'summer.pdf',
          mimeType: 'application/pdf',
          fileSize: 1200,
          files: [
            { id: 201, downloadUrl: '/api/club-events/1/entries/2/files/201/download', originalName: 'summer.pdf', mimeType: 'application/pdf', fileSize: 1200 },
            { id: 202, downloadUrl: '/api/club-events/1/entries/2/files/202/download', originalName: 'summer-source.zip', mimeType: 'application/zip', fileSize: 2400 },
          ],
          voteCount: 5,
          myVote: true,
          rank: 1,
          createdAt: '2026-06-21T12:10:00',
        },
        {
          id: 1,
          title: '봄호',
          authorName: '편집팀',
          description: '봄 활동 회지',
          workType: 'WEBZINE',
          summary: '신입생 활동을 웹진 형식으로 정리했습니다.',
          tags: '봄호, 웹진',
          externalUrl: '',
          downloadUrl: '/api/club-events/1/entries/1/download',
          originalName: 'spring.pdf',
          mimeType: 'application/pdf',
          fileSize: 1100,
          files: [
            { id: 101, downloadUrl: '/api/club-events/1/entries/1/files/101/download', originalName: 'spring.pdf', mimeType: 'application/pdf', fileSize: 1100 },
          ],
          voteCount: 2,
          myVote: false,
          rank: 2,
          createdAt: '2026-06-21T12:05:00',
        },
      ],
    },
  }))

  // 권한 매트릭스 — 라우트는 LIFO 라 나중에 등록한 구체 경로가 먼저 매칭된다.
  // 회장(ADMIN) 세션이므로 /api/permissions/me 는 모든 키를 돌려준다.
  const PERMISSION_DESCRIPTORS = [
    { key: 'club_room.view', label: '동방 비밀번호 보기', description: '동방 출입 비밀번호를 조회할 수 있습니다.' },
    { key: 'community.anonymous_board', label: '익명게시판 이용', description: '익명 커뮤니티 게시판을 이용할 수 있습니다.' },
    { key: 'community.moderate', label: '커뮤니티 중재', description: '글 고정, 신고 처리, 삭제 보관함, 익명 작성자 확인을 수행할 수 있습니다.' },
    { key: 'notice.write', label: '공지 작성·수정·삭제·고정', description: '공지사항을 작성, 수정, 삭제, 고정할 수 있습니다.' },
    { key: 'activity.write', label: '활동·일정·이벤트·정기일정·카테고리 관리', description: '활동, 일정, 이벤트, 정기일정, 활동 카테고리를 관리할 수 있습니다.' },
    { key: 'project.write', label: "COM's 프로젝트 관리", description: "COM's 프로젝트와 프로젝트 카테고리를 관리할 수 있습니다." },
    { key: 'archive.delete', label: '자료실 삭제', description: '다른 회원의 자료실 파일을 삭제할 수 있습니다.' },
    { key: 'archive.author_change', label: '자료실 작성자 변경', description: '자료실 파일의 작성자를 변경할 수 있습니다.' },
    { key: 'archive.edit_any', label: '자료실 타인 자료 수정', description: '다른 회원의 자료실 파일을 수정할 수 있습니다.' },
    { key: 'archive.visibility', label: '자료실 공개 범위 관리', description: '임원 또는 지정 회원에게 공개할 수 있습니다.' },
    { key: 'site_settings.edit', label: '사이트 문구·동방 비번 편집', description: '사이트 공개 문구와 동방 비밀번호를 편집할 수 있습니다.' },
    { key: 'operations.panel', label: '운영 패널 접근', description: '운영 패널과 권한이 허용된 운영 탭에 접근할 수 있습니다.' },
  ]
  const permissionMatrix = {
    roles: ['ASSOCIATE', 'USER', 'OFFICER', 'VICE_PRESIDENT'],
    permissions: PERMISSION_DESCRIPTORS,
    allowed: {
      ASSOCIATE: [],
      USER: ['club_room.view', 'community.anonymous_board'],
      OFFICER: ['club_room.view', 'community.anonymous_board', 'notice.write', 'activity.write', 'project.write', 'site_settings.edit', 'operations.panel'],
      VICE_PRESIDENT: PERMISSION_DESCRIPTORS.map((item) => item.key),
    },
    updatedAt: '2026-09-01T09:00:00',
    updatedBy: '2020123456',
  }
  await page.route('**/api/admin/permissions', async (route) => {
    if (route.request().method() === 'PUT') {
      const body = JSON.parse(route.request().postData() || '{}')
      route.fulfill({ status: 200, json: { ...permissionMatrix, allowed: body.allowed || permissionMatrix.allowed } })
      return
    }
    route.fulfill({ status: 200, json: permissionMatrix })
  })
  await page.route('**/api/permissions/me', (route) => route.fulfill({
    status: 200,
    json: { role: 'ADMIN', permissions: PERMISSION_DESCRIPTORS.map((item) => item.key) },
  }))
}

// Auto-drive the app's confirm/prompt modal (ConfirmDialog.tsx) in e2e flows:
// when a modal appears, capture its message, fill the input (for prompts) with
// `promptValue`, and click the confirm button. Replaces window.confirm/prompt
// overrides now that the app uses an in-DOM modal. Captured messages are exposed
// on window.__modalPromptMessages.
export async function autoDriveModals(page, { promptValue = '' } = {}) {
  await page.addInitScript((value) => {
    window.__modalPromptMessages = []
    const setNativeValue = (el, v) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const driven = new WeakSet()
    const drive = () => {
      const card = document.querySelector('.coms-confirm-card')
      // Wait until the confirm button has actually rendered before acting — the
      // card and its contents can mount across separate mutations.
      const ok = card && card.querySelector('.coms-confirm-ok')
      if (!card || !ok || driven.has(card)) return
      driven.add(card)
      window.__modalPromptMessages.push(card.querySelector('.coms-confirm-message')?.textContent || '')
      const input = card.querySelector('.coms-confirm-input')
      if (input) {
        setNativeValue(input, value)
        setTimeout(() => ok.click(), 0)
      } else {
        ok.click()
      }
    }
    const start = () => {
      new MutationObserver(drive).observe(document.body, { childList: true, subtree: true })
      // Interval fallback in case the relevant mutation is missed.
      setInterval(drive, 30)
      drive()
    }
    if (document.body) start()
    else window.addEventListener('DOMContentLoaded', start)
  }, promptValue)
}

/** A signed-in member on top of mockOptionalApis (routes are LIFO, so call it after): study content and exercises are members-only. */
export async function asMember(page) {
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 5, studentId: '2023000002', profileId: 'h3n8vw5r2c', name: '홍길동', role: 'USER', emailVerified: true } }))
}

const timelineItems = [
  ['고급 C 프로그래밍 스터디', 'CONFIRMED', '스터디'],
  ['해커톤 결과 · 시상 공지', 'DONE', '해커톤'],
  ['아두이노 · 알고리즘 스터디', 'PLANNED', '스터디'],
  ['팀 프로젝트', 'PLANNED', '프로젝트'],
  ['종강총회 · 에버랜드', 'PLANNED', '행사'],
].map(([title, resolvedStatus, kindLabel], index) => ({
  id: index + 1, title, resolvedStatus, kindLabel, kind: 'ACTIVITY',
  timelineTerm: '2026 2학기', dateLabel: '2026 2학기', description: title,
}))
/** Seeded /activities timeline rows (V124), for pages that render the DB-backed timeline. */
export const mockActivityTimeline = (page) => page.route('**/api/club-activities/timeline', (route) => route.fulfill({ status: 200, json: timelineItems }))

/** Folding and unfolding the problem map keeps the same toggle in the same place: focus stays on it, aria-expanded flips (by mouse and by Enter), and it sits at the same right edge. */
export async function expectMapFoldKeepsFocus(page) {
  const fold = page.locator('#problem-map .pm-fold')
  const focused = () => fold.evaluate((el) => el === document.activeElement)
  // boundingBox() does not wait: under CI load it once read null while the map re-rendered. Wait for a box, then measure.
  const right = async () => {
    let box = null
    await expect.poll(async () => (box = await fold.boundingBox())).not.toBeNull()
    return box.x + box.width
  }
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  const openRight = await right()
  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  expect(await focused()).toBe(true)
  expect(Math.abs((await right()) - openRight)).toBeLessThanOrEqual(2)
  await fold.press('Enter')
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  expect(await focused()).toBe(true)
  await fold.press('Enter')
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  expect(await focused()).toBe(true)
}

/** Shows the step-reader page (chapter) that holds `locator`'s element by pressing its segment in the stepper. */
export async function openChapterOf(page, locator) {
  const index = await locator.first().evaluate((el) => [...document.querySelectorAll('.study-main > section.part')].indexOf(el.closest('section.part')))
  if (index < 0) throw new Error('the element is not inside a lesson chapter')
  if (await page.locator('.study-main > section.part').nth(index).evaluate((el) => el.classList.contains('is-current'))) return
  await page.locator('.step-nav .step-seg').nth(index).click()
  await page.waitForFunction((i) => document.querySelectorAll('.study-main > section.part')[i]?.classList.contains('is-current'), index)
}

/** Pin the lite look (effects off) before the page loads. */
export const forceLite = (page) => page.addInitScript(() => {
  try { localStorage.setItem('kwcoms-perf-mode:v1', 'lite') } catch { /* sandboxed judge frame has no storage */ }
})

/** Page errors from now on (call before goto). */
export function trackPageErrors(page) {
  const errors = []
  page.on('pageerror', (error) => errors.push(`${error.message}\n${error.stack ?? ''}`))
  return errors
}

/**
 * What the lite look must hold on a themed home, from the first paint to the bottom of the page:
 * every h1/h2 is rendered inside the viewport width, no text sits at opacity < 0.5 (a muted label is not stuck), hidden, or in a layer that is moved off the
 * page, and nothing overflows sideways. The page is scrolled through first so lazy sections have mounted.
 */
export async function expectLiteHome(page, { root = 'main' } = {}) {
  await expect(page.locator('html')).toHaveAttribute('data-perf', 'lite')
  await expect(page.locator(`${root} h1`).first()).toBeVisible()
  await page.evaluate(async () => {
    for (let y = 0; y <= document.documentElement.scrollHeight; y += 500) {
      window.scrollTo(0, y)
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }
    window.scrollTo(0, 0)
  })
  const measure = () => page.evaluate((sel) => {
    const stuck = []
    const headings = []
    const seen = (el) => {
      const rects = el.getClientRects()
      if (!rects.length) return null
      return el.getBoundingClientRect()
    }
    for (const el of document.querySelectorAll(`${sel} *`)) {
      if (el.closest('.sr-only, [hidden], [aria-hidden="true"], [inert], :disabled, [aria-disabled="true"]')) continue
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim())
      const isHeading = /^H[12]$/.test(el.tagName)
      if (!own && !isHeading) continue
      const rect = seen(el)
      const label = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} "${el.textContent.trim().slice(0, 24)}"`
      if (!rect) { if (isHeading) headings.push(`${label} is not rendered`); continue }
      let opacity = 1
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        const cs = getComputedStyle(node)
        opacity *= Number(cs.opacity)
        if (cs.visibility === 'hidden') opacity = 0
      }
      if (opacity < 0.5) stuck.push(`${label} opacity=${opacity.toFixed(2)}`)
      // A heading is the page's own text: it must sit inside the viewport's width, not in a layer moved aside.
      if (isHeading && (rect.right <= 0 || rect.left >= document.documentElement.clientWidth)) headings.push(`${label} is off the page at x=${Math.round(rect.left)}`)
    }
    return { stuck, headings, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, h2: document.querySelectorAll(`${sel} h2`).length }
  }, root)
  // A fade that is still finishing is not stuck: poll until the list is empty.
  await expect.poll(async () => (await measure()).stuck, { message: 'text stuck in a pre-animation state', timeout: 3000 }).toEqual([])
  const found = await measure()
  expect(found.headings, 'headings missing or moved off the page').toEqual([])
  expect(found.h2, 'the page has its section headings').toBeGreaterThanOrEqual(3)
  expect(found.overflow, 'sideways overflow').toBeLessThanOrEqual(0)
}
