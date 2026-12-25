import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Buffer } from 'node:buffer'

// Real-backend auth e2e.
//
// Unlike the other specs in this folder, this one does NOT mock the API. It
// runs against a live Spring Boot backend (booted on H2 by
// scripts/e2e-backend.mjs) reached through the Vite dev-server proxy
// (/api -> http://localhost:8080). Run it with:
//
//   npm run test:e2e:backend
//
// Origin enforcement
// ------------------
// The backend's OriginValidationFilter rejects unsafe (POST/PATCH/...) requests
// whose Origin/Referer is not in cors.allowed-origins. In the dev profile that
// allow-list is http://localhost:3000,http://localhost:5173 — note the host is
// `localhost`, not `127.0.0.1`. So this lane runs on http://localhost:3000 and
// every direct API POST below carries an explicit Origin header.
//
// The runner provides a local SMTP sink. The signup test receives a real mail,
// confirms its code, then logs in as the newly created member.

const ORIGIN = 'http://localhost:3000'
const MAILBOX_PATH = fileURLToPath(new URL('../../test-results/coms-e2e-mailbox.json', import.meta.url))

// Auto-seeded dev admin (see backend DevDataInitializer). Login-able without
// email verification because ADMINs bypass the gate.
const ADMIN = { identifier: 'admin', password: process.env.COMS_E2E_ADMIN_PASSWORD }

test.describe('real backend auth', () => {
  test('a numbered problem question is saved with its link and receives a community reply', async ({ page }) => {
    const login = await page.request.post('/api/auth/login', {
      headers: { Origin: ORIGIN },
      data: { identifier: ADMIN.identifier, password: ADMIN.password, rememberMe: false },
    })
    expect(login.status()).toBe(200)
    const title = `구간 합 질문 ${Date.now()}`
    // Questions live on the problem's 질문 tab.
    await page.goto('/study/algorithms/1100/help')
    await page.getByRole('button', { name: '질문 보기' }).click()
    await page.getByLabel('질문 제목').fill(title)
    await page.getByLabel('질문 내용').fill('앞 구간의 누적 합을 어디에서 빼야 할까요?')
    const creating = page.waitForResponse(response => new URL(response.url()).pathname === '/api/community/posts' && response.request().method() === 'POST')
    await page.getByRole('button', { name: '질문 등록', exact: true }).click()
    const created = await creating
    expect(created.ok()).toBe(true)
    const post = await created.json()
    expect(post.title).toBe(`[문제 1100번] ${title}`)
    expect(post.category).toBe('QUESTION')
    await expect(page).toHaveURL(`/community/${post.id}`)
    await expect(page.getByRole('link', { name: '문제 1100번으로 돌아가기' })).toHaveAttribute('href', `${ORIGIN}/study/algorithms/1100`)

    const reply = await page.request.post(`/api/community/posts/${post.id}/comments`, {
      headers: { Origin: ORIGIN },
      data: { content: 'L부터 R까지라면 L 바로 앞까지의 누적 값을 빼면 됩니다.' },
    })
    expect(reply.ok()).toBe(true)
    await page.reload()
    await expect(page.getByText('L부터 R까지라면 L 바로 앞까지의 누적 값을 빼면 됩니다.')).toBeVisible()
  })

  test('archive uploads one post with two attachments and downloads the original bytes', async ({ page }) => {
    const login = await page.request.post('/api/auth/login', {
      headers: { Origin: ORIGIN },
      data: { identifier: ADMIN.identifier, password: ADMIN.password, rememberMe: false },
    })
    expect(login.status()).toBe(200)
    const title = `다중 첨부 검증 ${Date.now()}`
    const files = [
      { name: 'first.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 first attachment') },
      { name: 'second.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 second attachment') },
    ]
    let postId
    try {
      await page.goto('/resources')
      await page.getByRole('button', { name: '자료 올리기' }).click()
      await page.getByPlaceholder('자료 제목').fill(title)
      await page.getByLabel('파일 선택', { exact: true }).setInputFiles(files)
      await expect(page.locator('[contenteditable="true"]').first()).toBeVisible()
      const creating = page.waitForResponse(response => new URL(response.url()).pathname === '/api/files' && response.request().method() === 'POST')
      await page.getByRole('button', { name: '등록', exact: true }).click()
      const created = await creating
      expect(created.status()).toBe(200)
      const saved = await created.json()
      postId = saved.id
      expect(saved.title).toBe(title)
      expect(saved.attachments.map(file => file.originalName)).toEqual(['first.pdf', 'second.pdf'])
      const listed = await page.request.get('/api/files')
      expect((await listed.json()).filter(post => post.title === title)).toHaveLength(1)
      await page.getByRole('button', { name: '첨부파일 2개', exact: true }).click()
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()

      for (const file of files) {
        const link = page.getByRole('link', { name: `${file.name} 다운로드`, exact: true })
        const download = await page.request.get(await link.getAttribute('href'))
        expect(download.status()).toBe(200)
        expect(await download.body()).toEqual(file.buffer)
        expect(download.headers()['content-disposition']).toContain('attachment')
        expect(download.headers()['cache-control']).toContain('no-store')
      }

      await page.getByRole('button', { name: '수정', exact: true }).click()
      await expect(page.getByText('2개 기존 파일 유지')).toBeVisible()
      await page.getByPlaceholder('자료 제목').fill(`${title} 수정`)
      await expect(page.locator('[contenteditable="true"]').first()).toBeVisible()
      const updating = page.waitForResponse(response => new URL(response.url()).pathname === `/api/files/${postId}` && response.request().method() === 'PUT')
      await page.getByRole('button', { name: '수정 저장' }).click()
      const updated = await updating
      expect(updated.status()).toBe(200)
      expect((await updated.json()).attachments.map(file => file.id)).toEqual(saved.attachments.map(file => file.id))
      await expect(page.getByRole('heading', { name: `${title} 수정`, exact: true })).toBeVisible()
      await expect(page.getByRole('link', { name: 'second.pdf 다운로드', exact: true })).toBeVisible()
    } finally {
      if (postId) {
        const removed = await page.request.delete(`/api/files/${postId}`, { headers: { Origin: ORIGIN } })
        expect(removed.status()).toBe(204)
      }
    }
  })

  test('one upload puts an activity on the public timeline and its photos in a members-only album', async ({ page, playwright }) => {
    const login = await page.request.post('/api/auth/login', {
      headers: { Origin: ORIGIN },
      data: { identifier: ADMIN.identifier, password: ADMIN.password, rememberMe: false },
    })
    expect(login.status()).toBe(200)
    const title = `한 번에 올리기 ${Date.now()}`
    // Two different pictures: the same one twice is kept once.
    const photo = (name) => ({ name, mimeType: 'image/jpeg', buffer: readFileSync(new URL(`../../public/${name}`, import.meta.url)) })
    const guest = await playwright.request.newContext({ baseURL: ORIGIN })
    let activityId
    let albumId
    try {
      await page.goto('/activity-log?write=1')
      const form = page.getByRole('form', { name: '활동 올리기' })
      await form.getByLabel('제목').fill(title)
      await form.getByLabel('날짜', { exact: true }).fill('2026-11-20')
      await form.getByRole('textbox', { name: '내용' }).fill('모두가 볼 수 있는 첫 문단')
      await form.getByLabel('사진', { exact: true }).setInputFiles([photo('og-image.jpg'), photo('site-layout-lab.jpg')])
      const creating = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/club-activities' && response.request().method() === 'POST')
      await form.getByRole('button', { name: '올리기' }).click()
      const created = await creating
      expect(created.ok(), await created.text()).toBe(true)
      activityId = (await created.json()).id
      await expect(page).toHaveURL(/\/activity-log$/)

      const albums = await (await page.request.get(`/api/albums?activityId=${activityId}`)).json()
      expect(albums).toHaveLength(1)
      albumId = albums[0].id
      expect(albums[0]).toMatchObject({ activityId, publicAlbum: false, photoCount: 2 })
      await expect(page.locator('.activity-community-row').filter({ hasText: title })).toContainText('사진 2장')

      // A visitor reads the activity, and neither the album list nor the photo gives anything away.
      const seen = (await (await guest.get('/api/club-activities/timeline')).json()).find((item) => item.id === activityId)
      expect(seen).toMatchObject({ title, resolvedStatus: 'DONE', timelineTerm: '2026 2학기', eventDate: '2026-11-20' })
      const guestAlbums = await guest.get('/api/albums')
      expect(guestAlbums.ok() ? (await guestAlbums.json()).filter((album) => album.id === albumId) : []).toEqual([])
      const cover = `/api/albums/photos/${albums[0].coverPhotoId}/thumb`
      expect((await page.request.get(cover)).status()).toBe(200)
      expect((await guest.get(cover)).status()).toBeGreaterThanOrEqual(400)
    } finally {
      if (albumId) expect((await page.request.delete(`/api/albums/${albumId}`, { headers: { Origin: ORIGIN } })).ok()).toBe(true)
      if (activityId) expect((await page.request.delete(`/api/club-activities/${activityId}`, { headers: { Origin: ORIGIN } })).ok()).toBe(true)
      await guest.dispose()
    }
  })

  test('dev admin logs in through the UI and reaches a gated page', async ({ page }) => {
    await page.goto('/login')

    await page.locator('#identifier').fill(ADMIN.identifier)
    await page.locator('#password').fill(ADMIN.password)
    // The header also has a "로그인" button; target the login form's submit.
    await page.locator('#main-content button[type="submit"]').click()

    // After a successful login the SPA leaves /login (onSuccess navigation).
    await expect(page).not.toHaveURL(/\/login$/, { timeout: 15_000 })
    await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible()

    // The httpOnly access-token cookie must be set by the real backend.
    const cookies = await page.context().cookies()
    const tokenCookie = cookies.find((c) => c.name === 'token')
    expect(tokenCookie, 'access-token cookie should be set after login').toBeTruthy()
    expect(tokenCookie.value.length).toBeGreaterThan(10)

    // /api/auth/me must return 200 with the admin identity. Use page.request so
    // the call shares the browser context's cookie jar (the standalone `request`
    // fixture has its own, cookie-less context).
    const meRes = await page.request.get('/api/auth/me')
    expect(meRes.status()).toBe(200)
    const me = await meRes.json()
    expect(me.studentId).toBe('admin')
    expect(me.role).toBe('ADMIN')
    const browserMeStatus = await page.evaluate(async () => {
      const response = await fetch('/api/auth/me', { credentials: 'include' })
      return response.status
    })
    expect(browserMeStatus, 'browser fetch must retain the session cookie').toBe(200)

    // A gated page renders for the authenticated session (the RequireAuth guard
    // would redirect to /login otherwise). Simulate a brief backend outage on
    // the first /me request after navigation: AuthProvider should retry it.
    let transientMeCount = 0
    await page.route('**/api/auth/me', async (route) => {
      if (transientMeCount++ === 0) {
        await route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"temporary outage"}' })
      } else {
        await route.continue()
      }
    })
    await page.goto('/community')
    await expect(page).toHaveURL(/\/community$/, { timeout: 15_000 })
    await expect(page).not.toHaveURL(/\/login$/)
    expect(transientMeCount).toBeGreaterThanOrEqual(2)
  })

  // A roster row with the applicant's own email: the code proves the person, so the account is made
  // at once. A different phone number from the roster still matches (학번 + 이름 decide).
  test('fresh UI signup on a roster row with the same email verifies and logs in', async ({ page, request }) => {
    const applicant = newApplicant()
    await loginAsAdmin(request)
    await seedRoster(request, applicant, { email: applicant.email })

    await submitSignup(page, applicant)
    await confirmMailedCode(page, applicant.email)
    await expect(page.getByText('인증이 완료되어 계정이 생성되었습니다.')).toBeVisible()

    await page.getByRole('button', { name: '로그인하러 가기' }).click()
    await logIn(page, applicant)
    await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible({ timeout: 15_000 })
    const me = await page.request.get('/api/auth/me')
    expect(me.status()).toBe(200)
    const profile = await me.json()
    expect(profile.studentId).toBe(applicant.studentId)
    // 가입 화면이 기수를 보내지 않아도 위에서 명부에 심은 60기가 계정에 들어가야 한다.
    expect(profile.generation).toBe('60')
  })

  // A roster row without an email: a verified inbox proves nothing about who this is, so the signup
  // waits for the 회장, who approves it through the admin API; only then can the person log in.
  test('fresh UI signup on a roster row without an email waits for approval, then logs in', async ({ page, request }) => {
    const applicant = newApplicant()
    await loginAsAdmin(request)
    await seedRoster(request, applicant, {})

    await submitSignup(page, applicant)
    await confirmMailedCode(page, applicant.email)
    await expect(page.getByText('이메일 인증이 끝났고, 운영진 확인을 기다리고 있습니다.')).toBeVisible()

    await page.goto('/login')
    await logIn(page, applicant)
    await expect(page.getByText('가입 신청이 운영진 확인을 기다리고 있습니다.', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: '로그아웃' })).toHaveCount(0)

    const waiting = await request.get('/api/admin/pending-signups')
    expect(waiting.status()).toBe(200)
    const row = (await waiting.json()).find((entry) => entry.studentId === applicant.studentId && entry.awaitingApproval)
    expect(row, 'the verified signup is listed as waiting').toBeTruthy()
    expect(row.email).toBe(applicant.email)
    const approved = await request.post(`/api/admin/pending-signups/${row.id}/approve`, { headers: { Origin: ORIGIN } })
    expect(approved.status(), `approve failed: ${await approved.text().catch(() => '')}`).toBe(204)

    await logIn(page, applicant)
    await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible({ timeout: 15_000 })
    const me = await page.request.get('/api/auth/me')
    expect(me.status()).toBe(200)
    expect((await me.json()).studentId).toBe(applicant.studentId)
    // A members-only request works.
    expect((await page.request.get('/api/club-room')).status()).toBe(200)
  })
})

let applicantCount = 0

function newApplicant() {
  applicantCount += 1
  const stamp = String((Date.now() + applicantCount) % 1_000_000).padStart(6, '0')
  return {
    studentId: `2026${stamp}`,
    name: '김철수',
    // No run of exactly six digits: the test SMTP sink takes the first one in the raw mail, headers
    // included, as the code.
    email: `e2e-${Date.now()}-${applicantCount}@example.com`,
    rosterPhone: `0101234${String(applicantCount).padStart(4, '0')}`,
    password: 'Member1234!@',
  }
}

async function loginAsAdmin(request) {
  const loginRes = await request.post('/api/auth/login', {
    headers: { Origin: ORIGIN },
    data: { identifier: ADMIN.identifier, password: ADMIN.password, rememberMe: false },
  })
  expect(loginRes.status()).toBe(200)
}

// Seeds the roster through the real admin API, in a separate API context so the signup page
// remains signed out.
async function seedRoster(request, applicant, { email }) {
  const seedRes = await request.post('/api/admin/eligible-members', {
    headers: { Origin: ORIGIN },
    data: { studentId: applicant.studentId, name: applicant.name, generation: '60', phone: applicant.rosterPhone, ...(email ? { email } : {}) },
  })
  expect(seedRes.status(), `add-eligible failed: ${await seedRes.text().catch(() => '')}`).toBe(204)
}

async function submitSignup(page, applicant) {
  await page.goto('/signup')
  await page.locator('#studentId').fill(applicant.studentId)
  await page.locator('#name').fill(applicant.name)
  await page.locator('#email').fill(applicant.email)
  await page.locator('#password').fill(applicant.password)
  await page.locator('#passwordConfirm').fill(applicant.password)
  await page.locator('#aspiration').fill('동아리 활동에 적극 참여하고 싶습니다.')
  // Current-student signup requires at least one interest selected.
  await page.getByRole('button', { name: '웹', exact: true }).click()
  // 명부 대조는 학번+이름만 본다. 명부와 다른 전화번호여도 가입이 진행돼야 한다.
  await page.locator('#phone').fill('01099998888')

  const signupResponse = page.waitForResponse(
    (res) => res.url().includes('/api/auth/signup') && res.request().method() === 'POST',
  )
  // The signup form's submit button ("회원가입" / "가입 처리 중...").
  await page.locator('#main-content button[type="submit"]').click()

  // The real backend must accept the signup and send the code over SMTP.
  const res = await signupResponse
  expect(res.status(), `signup failed: ${await res.text().catch(() => '')}`).toBeLessThan(400)
  await expect(page.getByText('이메일로 인증코드를 발송했습니다.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: '인증 완료' })).toBeVisible()
}

async function confirmMailedCode(page, email) {
  let receivedMail
  await expect.poll(() => {
    try {
      receivedMail = JSON.parse(readFileSync(MAILBOX_PATH, 'utf8'))
      return receivedMail.to
    } catch { return null }
  }, { timeout: 10_000 }).toBe(email)
  expect(receivedMail.code).toMatch(/^\d{6}$/)
  await page.locator('input[autocomplete="one-time-code"]').fill(receivedMail.code)
  await page.getByRole('button', { name: '인증 완료' }).click()
}

async function logIn(page, applicant) {
  await page.locator('#identifier').fill(applicant.studentId)
  await page.locator('#password').fill(applicant.password)
  await page.locator('#main-content button[type="submit"]').click()
}
