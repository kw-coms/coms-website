import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis, signInHint } from './visualSupport.js'
import { defaultSiteSettings } from '../../src/services/siteSettingsApi'

test.use({ serviceWorkers: 'block' })

async function openFaq(page, enabled = true) {
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: enabled } }))
  await page.goto('/about')
  await page.getByRole('button', { name: '질문하기' }).click()
  return page.getByRole('dialog', { name: "COM's 질문하기" })
}

async function openAsk(page) {
  const dialog = await openFaq(page)
  await dialog.getByRole('button', { name: '다른 질문 보내기' }).click()
  return dialog
}

for (const enabled of [true, false]) {
  test(`three FAQ answers stay local with email contact ${enabled ? 'enabled' : 'disabled'}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    let posts = 0
    await page.route('**/api/ask', (route) => { posts += 1; return route.fulfill({ status: 204 }) })
    const dialog = await openFaq(page, enabled)
    const faqs = dialog.getByRole('group', { name: '자주 묻는 질문' }).getByRole('button')
    await expect(faqs).toHaveText(['어떻게 가입하나요?', '코딩을 처음 해도 괜찮나요?', '회비와 동아리방이 궁금해요'])
    const groupWidth = (await dialog.getByRole('group', { name: '자주 묻는 질문' }).boundingBox()).width
    for (const width of await faqs.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width))) expect(width).toBeGreaterThanOrEqual(groupWidth - 1)
    for (const [index, expected] of [[0, '로그인 없이'], [1, '코딩이 처음이어도 괜찮'], [2, `${defaultSiteSettings.recruitFee}, 동아리방은 ${defaultSiteSettings.recruitRoom}`]]) {
      await faqs.nth(index).click()
      await expect(dialog.locator('.coms-ask-bubble--club').last()).toContainText(expected)
      await expect(dialog.locator('.coms-ask-bubble--club').last()).toBeFocused()
      await expect(dialog.getByRole('link', { name: /안내 보기/ })).toHaveAttribute('href', '/recruit')
      await dialog.getByRole('button', { name: '자주 묻는 질문으로' }).click()
    }
    expect(posts).toBe(0)
    if (!enabled) {
      await expect(dialog.getByRole('button', { name: '다른 질문 보내기' })).toBeDisabled()
      await expect(dialog).toContainText('지금은 이메일 문의를 받지 않고 있어요.')
    }
  })
}

for (const [width, height] of [[390, 844], [640, 320]]) {
  test(`guided question preview shows all three real FAQ rows at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await mockOptionalApis(page)
    await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: false } }))
    let posts = 0
    await page.route('**/api/ask', (route) => { posts++; return route.fulfill({ status: 204 }) })
    await page.goto('/about')
    await expect(page.locator('.coms-ask-trigger')).toBeAttached()
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('coms:tour-surface', { detail: 'ask' })))
    const preview = page.locator('#coms-ask-panel')
    await expect(preview).toBeVisible()
    await expect(preview).toHaveAttribute('role', 'region')
    const body = await preview.locator('.coms-ask-body').boundingBox()
    const rows = preview.locator('.coms-ask-faq button')
    await expect(rows).toHaveCount(3)
    for (const row of await rows.all()) {
      const box = await row.boundingBox()
      expect(box.y).toBeGreaterThanOrEqual(body.y - 1)
      expect(box.y + box.height).toBeLessThanOrEqual(body.y + body.height + 1)
    }
    expect(await preview.evaluate((panel) => panel.contains(document.activeElement))).toBe(false)
    expect(posts).toBe(0)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('coms:tour-surface', { detail: null })))
    await expect(preview).toHaveCount(0)
  })
}

test('guest question and reply email reach the mail endpoint', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let sent
  await page.route('**/api/ask', async (route) => {
    sent = route.request().postDataJSON()
    await route.fulfill({ status: 204 })
  })
  const dialog = await openAsk(page)
  await expect(dialog).toContainText('사람이 직접 읽고 메일로 답해 드려요.')
  await dialog.getByRole('textbox', { name: '질문' }).fill('스터디는 언제 시작하나요?')
  await dialog.getByRole('button', { name: '다음' }).click()
  await expect(dialog).toContainText('스터디는 언제 시작하나요?')
  await dialog.getByRole('textbox', { name: '답장받을 이메일' }).fill('test@example.com')
  await dialog.getByRole('textbox', { name: '이름 (선택)' }).fill('Test Member')
  await expect(dialog.getByRole('textbox', { name: '답장받을 이메일' })).toHaveValue('test@example.com')
  await expect(dialog.getByRole('textbox', { name: '이름 (선택)' })).toHaveValue('Test Member')
  await dialog.getByRole('button', { name: '질문 보내기' }).click()
  await expect(dialog).toContainText('답변은 이메일로 도착할 거예요.')
  await expect(dialog.getByRole('button', { name: '질문 창 닫기' })).toBeFocused()
  expect(sent).toEqual({ question: '스터디는 언제 시작하나요?', replyEmail: 'test@example.com', name: 'Test Member', honeypot: '', pagePath: '/about' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('member email is prefilled and can be changed', async ({ page }) => {
  let sent
  await page.route('**/api/ask', async (route) => {
    sent = route.request().postDataJSON()
    await route.fulfill({ status: 204 })
  })
  await mockOptionalApis(page)
  await signInHint(page)
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 7, studentId: '2026000000', name: 'Test Member', email: 'test@example.com', role: 'USER', emailVerified: true } }))
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.goto('/about')
  const dialog = await page.getByRole('button', { name: '질문하기' }).click().then(() => page.getByRole('dialog', { name: "COM's 질문하기" }))
  await dialog.getByRole('button', { name: '다른 질문 보내기' }).click()
  await dialog.getByRole('textbox', { name: '질문' }).fill('부원도 참여할 수 있나요?')
  await dialog.getByRole('button', { name: '다음' }).click()
  await expect(dialog.getByRole('textbox', { name: '답장받을 이메일' })).toHaveValue('test@example.com')
  await dialog.getByRole('textbox', { name: '답장받을 이메일' }).fill('other@example.com')
  await dialog.getByRole('button', { name: '질문 보내기' }).click()
  await expect(dialog).toContainText('답변은 이메일로 도착할 거예요.')
  expect(sent.replyEmail).toBe('other@example.com')
  expect(sent.name).toBeUndefined()
  expect(sent.studentId).toBeUndefined()
})

test('rate-limit error appears as a bubble and retry succeeds', async ({ page }) => {
  let calls = 0
  await page.route('**/api/ask', async (route) => {
    calls += 1
    await route.fulfill(calls === 1 ? { status: 429, json: { message: '질문이 너무 많습니다.' } } : { status: 204 })
  })
  const dialog = await openAsk(page)
  await dialog.getByRole('textbox', { name: '질문' }).fill('답장을 받을 수 있나요?')
  await dialog.getByRole('button', { name: '다음' }).click()
  await dialog.getByRole('textbox', { name: '답장받을 이메일' }).fill('test@example.com')
  await dialog.getByRole('button', { name: '질문 보내기' }).click()
  await expect(dialog.locator('.coms-ask-bubble--error')).toContainText('잠시 동안 질문을 너무 많이 보내셨어요.')
  await expect(dialog.locator('.coms-ask-bubble--error')).toBeInViewport()
  await dialog.getByRole('button', { name: '다시 시도' }).click()
  await expect(dialog).toContainText('답변은 이메일로 도착할 거예요.')
  expect(calls).toBe(2)
})

test('question validation stays in the chat and can be corrected', async ({ page }) => {
  const dialog = await openAsk(page)
  await dialog.getByRole('textbox', { name: '질문' }).fill('짧음')
  await dialog.getByRole('button', { name: '다음' }).click()
  await expect(dialog.locator('.coms-ask-bubble--error')).toContainText('5자 이상')
  await dialog.getByRole('textbox', { name: '질문' }).fill('질문을 더 길게 씁니다.')
  await dialog.getByRole('button', { name: '다시 시도' }).click()
  await expect(dialog.getByRole('textbox', { name: '답장받을 이메일' })).toBeVisible()
})

test('disabled mail endpoint reports 503 and can retry', async ({ page }) => {
  let calls = 0
  await page.route('**/api/ask', async (route) => {
    calls += 1
    await route.fulfill(calls === 1 ? { status: 503, json: { message: '질문 기능을 사용할 수 없습니다.' } } : { status: 204 })
  })
  const dialog = await openAsk(page)
  await dialog.getByRole('textbox', { name: '질문' }).fill('운영 시간은 언제인가요?')
  await dialog.getByRole('button', { name: '다음' }).click()
  await dialog.getByRole('textbox', { name: '답장받을 이메일' }).fill('test@example.com')
  await dialog.getByRole('button', { name: '질문 보내기' }).click()
  await expect(dialog.locator('.coms-ask-bubble--error')).toContainText('지금은 질문을 받지 못하고 있어요.')
  await dialog.getByRole('button', { name: '다시 시도' }).click()
  await expect(dialog).toContainText('답변은 이메일로 도착할 거예요.')
})

test('network failure is announced and retry succeeds', async ({ page }) => {
  let calls = 0
  await page.route('**/api/ask', async (route) => {
    calls += 1
    if (calls === 1) await route.abort('failed')
    else await route.fulfill({ status: 204 })
  })
  const dialog = await openAsk(page)
  await dialog.getByRole('textbox', { name: '질문' }).fill('문의 접수 가능할까요?')
  await dialog.getByRole('button', { name: '다음' }).click()
  await dialog.getByRole('textbox', { name: '답장받을 이메일' }).fill('test@example.com')
  await dialog.getByRole('button', { name: '질문 보내기' }).click()
  await expect(dialog.locator('.coms-ask-bubble--error')).toContainText('연결을 확인하고 다시 시도해 주세요.')
  await dialog.getByRole('button', { name: '다시 시도' }).click()
  await expect(dialog).toContainText('답변은 이메일로 도착할 거예요.')
})

test('keyboard focus stays in the dialog and Escape restores the opener', async ({ page }) => {
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.goto('/about')
  await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeEnabled()
  const opener = page.getByRole('button', { name: '질문하기' })
  await opener.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: "COM's 질문하기" })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: '어떻게 가입하나요?' })).toBeFocused()
  await dialog.getByRole('button', { name: '다른 질문 보내기' }).click()
  await expect(dialog.getByRole('textbox', { name: '질문' })).toBeFocused()
  await expect(opener).toBeHidden()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: '다음' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: '질문 창 닫기' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('Escape restores the opener after sending on reduced-motion home', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    localStorage.setItem('coms.tour.guest.seen:v1', '1')
    sessionStorage.setItem('coms.intro.played:v1', '1')
  })
  await page.route('**/api/**', (route) => route.fulfill({ json: [] }))
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.route('**/api/ask', (route) => route.fulfill({ status: 204 }))
  await page.goto('/')
  const opener = page.getByRole('button', { name: '질문하기' })
  await opener.click()
  const dialog = page.getByRole('dialog', { name: "COM's 질문하기" })
  await dialog.getByRole('button', { name: '다른 질문 보내기' }).click()
  await dialog.getByRole('textbox', { name: '질문' }).fill('스터디에 참여할 수 있나요?')
  await dialog.getByRole('button', { name: '다음' }).click()
  await dialog.getByRole('textbox', { name: '답장받을 이메일' }).fill('reply@example.com')
  await dialog.getByRole('button', { name: '질문 보내기' }).click()
  await expect(dialog).toContainText('질문을 보냈어요.')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
})

test('new messages use one polite announcement region and controls meet touch size', async ({ page }) => {
  const dialog = await openAsk(page)
  const messages = dialog.locator('.coms-ask-messages')
  await expect(dialog.getByRole('banner')).toHaveCount(0)
  await expect(messages).toHaveAttribute('aria-live', 'polite')
  await dialog.getByRole('textbox', { name: '질문' }).fill('짧음')
  await dialog.getByRole('button', { name: '다음' }).click()
  await expect(dialog.locator('.coms-ask-bubble--error')).toBeVisible()
  expect(await messages.locator('[aria-live], [role="status"]').count()).toBe(0)
  const controls = dialog.locator('button, textarea, input:not([tabindex="-1"])')
  for (let i = 0; i < await controls.count(); i += 1) {
    const box = await controls.nth(i).boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(44)
    expect(box?.height).toBeGreaterThanOrEqual(44)
  }
})

test('floating button clears footer controls and stays focusable after late scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.goto('/about')
  const opener = page.getByRole('button', { name: '질문하기' })
  await expect(opener).toBeVisible()
  await opener.click()
  const dialog = page.getByRole('dialog', { name: "COM's 질문하기" })
  await page.locator('.appearance-actions').scrollIntoViewIfNeeded()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
  await expect(opener).toBeVisible()
  const button = await opener.boundingBox()
  const controls = await page.locator('.appearance-actions').boundingBox()
  expect(button.y + button.height <= controls.y || button.y >= controls.y + controls.height).toBe(true)
})

test('phone keyboard leaves the reply controls in the visible viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: Object.assign(new EventTarget(), { height: 420, offsetTop: 0 }),
    })
  })
  const dialog = await openAsk(page)
  await dialog.getByRole('textbox', { name: '질문' }).fill('답장받을 수 있나요?')
  await dialog.getByRole('button', { name: '다음' }).click()
  const box = await dialog.boundingBox()
  expect(box.y).toBeGreaterThanOrEqual(80)
  expect(box.y + box.height).toBeLessThanOrEqual(420)
  const title = await dialog.getByRole('heading', { name: "COM's 질문하기" }).boundingBox()
  const close = await dialog.getByRole('button', { name: '질문 창 닫기' }).boundingBox()
  expect(title.y).toBeGreaterThanOrEqual(box.y)
  expect(close.y).toBeGreaterThanOrEqual(box.y)
  await dialog.getByRole('button', { name: '질문 보내기' }).scrollIntoViewIfNeeded()
  const send = await dialog.getByRole('button', { name: '질문 보내기' }).boundingBox()
  expect(send.y).toBeGreaterThanOrEqual(box.y)
  expect(send.y + send.height).toBeLessThanOrEqual(420)
  await expect(dialog.getByRole('textbox', { name: '답장받을 이메일' })).toBeFocused()
})

test('blank inbox keeps FAQ available while direct mail is disabled', async ({ page }) => {
  const dialog = await openFaq(page, false)
  await expect(page.getByRole('button', { name: '질문하기' })).toBeHidden()
  await expect(dialog.getByRole('group', { name: '자주 묻는 질문' }).getByRole('button')).toHaveCount(3)
  await expect(dialog.getByRole('button', { name: '다른 질문 보내기' })).toBeDisabled()
})

for (const mode of ['lite', 'reduced motion']) {
  test(`ask controls do not animate in ${mode}`, async ({ page }) => {
    if (mode === 'lite') {
      await page.addInitScript(() => localStorage.setItem('kwcoms-perf-mode:v1', 'lite'))
    } else {
      await page.emulateMedia({ reducedMotion: 'reduce' })
    }
    const dialog = await openAsk(page)
    for (const control of [
      page.locator('.coms-ask-trigger'),
      dialog,
      dialog.getByRole('button', { name: '질문 창 닫기' }),
      dialog.getByRole('textbox', { name: '질문' }),
      dialog.getByRole('button', { name: '다음' }),
    ]) {
      const motion = await control.evaluate((element) => {
        const style = getComputedStyle(element)
        return [style.animationName, style.transitionProperty]
      })
      expect(motion).toEqual(['none', 'none'])
    }
  })
}


test('phone launcher stays above a keyboard opened in another form', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: Object.assign(new EventTarget(), { height: 844, offsetTop: 0 }),
    })
  })
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.goto('/about')
  const opener = page.getByRole('button', { name: '질문하기' })
  await expect(opener).toBeVisible()
  await page.evaluate(() => {
    window.visualViewport.height = 420
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(async () => {
    const box = await opener.boundingBox()
    return box.y + box.height
  }).toBeLessThanOrEqual(420)
  await expectInTopBar(page)
  await opener.click()
  await expect(page.getByRole('dialog', { name: "COM's 질문하기" })).toBeVisible()
})

// On a phone the question button is an icon in the top bar: it is inside the bar, 44px, and nothing floats for it.
async function expectInTopBar(page) {
  const opener = page.getByRole('button', { name: '질문하기' })
  await expect(opener).toHaveCount(1)
  await expect(opener).toBeVisible()
  await expect(page.locator('.coms-ask-trigger')).toBeHidden()
  const [button, bar] = [await opener.boundingBox(), await page.locator('.apple-global-nav').boundingBox()]
  expect([button.width, button.height]).toEqual([44, 44])
  expect(button.y).toBeGreaterThanOrEqual(bar.y - 1)
  expect(button.y + button.height).toBeLessThanOrEqual(bar.y + bar.height + 1)
  // What a finger hits there is the button itself.
  expect(await opener.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
  })).toBe(true)
}

async function expectClearRightCorner(page, width) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  if (width < 768) {
    await expectInTopBar(page)
    // The back-to-top button has the corner to itself and stays off the same page controls.
    await expect.poll(() => page.evaluate(() => {
      const shown = (element) => { const style = getComputedStyle(element); return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0 && element.getBoundingClientRect().width > 0 }
      const top = document.querySelector('.coms-to-top.is-visible')
      if (!top || !shown(top)) return []
      const box = top.getBoundingClientRect()
      return [...document.querySelectorAll('.scene-rail, .scene-opening__ticker, .section-tabs, .appearance-actions, .coms-toast, .coms-perf-notice')].filter(shown).filter((other) => {
        const rect = other.getBoundingClientRect()
        return box.left < rect.right && box.right > rect.left && box.top < rect.bottom && box.bottom > rect.top
      }).map((other) => other.className)
    })).toEqual([])
    return
  }
  const trigger = page.locator('.coms-ask-trigger')
  await expect(trigger).toBeVisible()
  await expect.poll(() => trigger.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return innerWidth - box.right
  })).toBeLessThanOrEqual(24)
  const overlaps = () => trigger.evaluate((element) => {
    const box = element.getBoundingClientRect()
    return [...document.querySelectorAll('.coms-to-top.is-visible, .scene-rail, .scene-opening__ticker, .section-tabs, .appearance-actions, .coms-toast, .coms-perf-notice')].filter((other) => {
      const style = getComputedStyle(other)
      const rect = other.getBoundingClientRect()
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0 && rect.width > 0 && rect.height > 0
        && box.left < rect.right && box.right > rect.left && box.top < rect.bottom && box.bottom > rect.top
    }).map((other) => other.className)
  })
  await expect.poll(overlaps).toEqual([])
  const box = await trigger.boundingBox()
  expect(box.x + box.width).toBeLessThanOrEqual(width)
  expect(box.y).toBeGreaterThanOrEqual(0)
}

for (const width of [1440, 390]) for (const theme of ['light', 'dark']) {
  test.describe(`${width} ${theme} layout`, () => {
    test.use({ isMobile: width === 390, hasTouch: width === 390 })
    test(`right corner clears page controls at ${width} in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await page.addInitScript(({ theme, width }) => {
        localStorage.setItem('kwcoms-theme-mode:v2', theme)
        localStorage.setItem('coms.tour.guest.seen:v1', '1')
        localStorage.setItem('coms.tour.member.seen:v1', '1')
        sessionStorage.setItem('coms.intro.played:v1', '1')
        if (width === 390) Object.defineProperty(window, 'visualViewport', {
          configurable: true,
          value: Object.assign(new EventTarget(), { height: 844, offsetTop: 0 }),
        })
      }, { theme, width })
      await page.route('**/api/**', (route) => route.fulfill({ json: [] }))
      await mockOptionalApis(page)
      await page.route('**/api/club-projects', (route) => route.fulfill({ json: [] }))
      await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
      for (const path of ['/', '/activities', '/community', '/admin']) {
        const role = path === '/admin' ? 'ADMIN' : 'USER'
        await signInHint(page)
        await page.route('**/api/auth/me', (route) => route.fulfill({ json: { id: 71, studentId: '2026000071', name: 'Test Account', role, emailVerified: true } }))
        await page.route('**/api/permissions/me', (route) => route.fulfill({ json: { role, permissions: role === 'ADMIN' ? ['operations.panel'] : [] } }))
        await page.goto(path)
        await expect(page.locator('html')).toHaveAttribute('data-theme-mode', theme)
        await expectClearRightCorner(page, width)
        for (const fraction of [0.5, 1]) {
          await page.evaluate((fraction) => window.scrollTo({ top: (document.documentElement.scrollHeight - innerHeight) * fraction, behavior: 'instant' }), fraction)
          await expectClearRightCorner(page, width)
        }
        await page.locator('.appearance-actions').scrollIntoViewIfNeeded()
        await expectClearRightCorner(page, width)
        await page.getByRole('button', { name: '질문하기' }).click()
        const dialog = page.getByRole('dialog', { name: "COM's 질문하기" })
        await expect(dialog).toBeVisible()
        const panel = await dialog.boundingBox()
        expect(width - panel.x - panel.width).toBeGreaterThanOrEqual(0)
        expect(width - panel.x - panel.width).toBeLessThanOrEqual(24)
        expect(panel.x).toBeGreaterThanOrEqual(0)
        expect(panel.y).toBeGreaterThanOrEqual(0)
        expect(panel.y + panel.height).toBeLessThanOrEqual(width === 390 ? 844 : 900)
        if (width === 390) {
          await dialog.getByRole('button', { name: '다른 질문 보내기' }).click()
          await dialog.getByRole('textbox', { name: '질문' }).fill('참여 방법을 알려 주세요.')
          await dialog.getByRole('button', { name: '다음' }).click()
          await page.evaluate(() => {
            window.visualViewport.height = 420
            window.visualViewport.dispatchEvent(new Event('resize'))
          })
          await expect.poll(async () => {
            const box = await dialog.boundingBox()
            return box.y + box.height
          }).toBeLessThanOrEqual(420)
          const box = await dialog.boundingBox()
          expect(box.y).toBeGreaterThanOrEqual(104)
          const email = await dialog.getByRole('textbox', { name: '답장받을 이메일' }).boundingBox()
          expect(email.y).toBeGreaterThanOrEqual(box.y)
          expect(email.y + email.height).toBeLessThanOrEqual(420)
          await dialog.getByRole('button', { name: '질문 보내기' }).scrollIntoViewIfNeeded()
          await expect(dialog.getByRole('button', { name: '질문 보내기' })).toBeInViewport()
          await page.evaluate(() => {
            window.visualViewport.height = 844
            window.visualViewport.dispatchEvent(new Event('resize'))
          })
        }
        await page.keyboard.press('Escape')
      }
      await page.evaluate(() => {
        localStorage.setItem('kwcoms-perf-mode:v1', 'auto')
        localStorage.removeItem('kwcoms-perf-notice:v1')
        sessionStorage.setItem('kwcoms-perf-probe:v1', JSON.stringify({ accelerated: false, renderer: '' }))
      })
      await page.reload()
      await expect(page.locator('.coms-perf-notice')).toBeVisible()
      await expectClearRightCorner(page, width)
      // Use the production toast styles without an auto-dismiss timer.
      await page.evaluate(() => {
        const host = document.createElement('div')
        host.className = 'coms-toast-host'
        const toast = document.createElement('div')
        toast.className = 'coms-toast'
        toast.setAttribute('role', 'status')
        toast.textContent = '확인했습니다.'
        host.append(toast)
        document.body.append(host)
        // A real toast announces itself (Toast.tsx useAskObstacle); a hand-made one must too.
        window.dispatchEvent(new Event('coms:ask-obstacles'))
      })
      await expect(page.locator('.coms-toast')).toBeVisible()
      await expectClearRightCorner(page, width)
    })
  })
}

test('a crowded phone keyboard leaves the question button in the top bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: Object.assign(new EventTarget(), { height: 844, offsetTop: 0 }),
  }))
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.goto('/activities')
  await expect(page.getByRole('button', { name: '질문하기' })).toBeVisible()
  await page.locator('.appearance-actions').scrollIntoViewIfNeeded()
  await page.evaluate(() => {
    document.body.style.paddingBottom = '500px'
    const controls = document.querySelector('.appearance-actions')
    window.scrollBy({ top: controls.getBoundingClientRect().top - 369, behavior: 'instant' })
    const host = document.createElement('div')
    host.className = 'coms-toast-host'
    for (let index = 0; index < 4; index += 1) {
      const toast = document.createElement('div')
      toast.className = 'coms-toast'
      toast.setAttribute('role', 'status')
      toast.textContent = '확인했습니다.'
      host.append(toast)
    }
    document.body.append(host)
    // A real toast announces itself (Toast.tsx useAskObstacle); a hand-made one must too.
    window.dispatchEvent(new Event('coms:ask-obstacles'))
    window.visualViewport.height = 420
    window.visualViewport.dispatchEvent(new Event('resize'))
  })
  await expectClearRightCorner(page, 390)
  await expect(page.getByRole('button', { name: '맨 위로' })).toBeHidden()
  await page.getByRole('button', { name: '질문하기' }).click()
  await expect(page.getByRole('dialog', { name: "COM's 질문하기" })).toBeVisible()
})

// The footer controls are in the page flow. Content above them can vanish (a filter, a late load)
// and pull them under the button with no scroll and no resize event: only the page height changes.
// (At 1440 the controls and the button never share a column, and on a phone the button is in the top bar: a small
// tablet is where they can overlap.)
test('launcher clears footer controls that move up without scroll or resize', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('coms.tour.guest.seen:v1', '1')
    sessionStorage.setItem('coms.intro.played:v1', '1')
  })
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
  await page.goto('/activities')
  await expect(page.locator('.coms-ask-trigger')).toBeVisible()
  // The footer may mount lazily: visit it once, go back to the top, and let the launcher settle.
  await page.locator('.appearance-actions').scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.evaluate(() => {
    // A negative margin pulls the footer up to just above the launcher, like content that vanished.
    const controls = document.querySelector('.appearance-actions')
    document.querySelector('.appearance-control').style.marginTop = `${innerHeight - 60 - controls.getBoundingClientRect().top}px`
  })
  expect(await page.evaluate(() => scrollY)).toBe(0)
  const controlsBox = await page.locator('.appearance-actions').boundingBox()
  expect(controlsBox.y, 'the footer controls are now on the first screen').toBeLessThan(844)
  const launcherBox = await page.locator('.coms-ask-trigger').boundingBox()
  expect(controlsBox.x + controlsBox.width, 'they share a column with the button').toBeGreaterThan(launcherBox.x)
  await expectClearRightCorner(page, 768)
})

// ---- Phone width: the question button never covers content (re-audit B1) ---------------------
// It is in the top bar there, so it is over no text or link at any scroll position, in any theme or home layout.
test.describe('ask button on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  const TAPPABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, label, summary, [role="button"], [tabindex]:not([tabindex="-1"])'

  async function prepareMobileAsk(page, theme = '', layout = '') {
    await page.addInitScript(([theme, layout]) => {
      localStorage.setItem('coms.tour.guest.seen:v1', '1')
      localStorage.setItem('coms.tour.member.seen:v1', '1')
      sessionStorage.setItem('coms.intro.played:v1', '1')
      if (theme) localStorage.setItem('kwcoms-appearance-theme:v1', theme)
      if (layout) localStorage.setItem('kwcoms-home-layout:v1', layout)
    }, [theme, layout])
    await mockOptionalApis(page)
    await page.route('**/api/site-settings', (route) => route.fulfill({ json: { askEnabled: true } }))
    await page.route('**/api/notifications**', (route) => route.fulfill({ json: [] }))
  }

  const settle = (page) => page.evaluate(() => new Promise((resolve) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(resolve)), 400)))

  // Tappable elements under a floating button, as seen by a real tap: the things found at points inside its box.
  const coveredBy = (page, name) => page.evaluate(([name, selector]) => {
    const button = document.querySelector(name)
    const box = button.getBoundingClientRect()
    const hits = new Set()
    for (const x of [box.left + 2, box.left + box.width / 2, box.right - 2]) {
      for (const y of [box.top + 2, box.top + box.height / 2, box.bottom - 2]) {
        for (const node of document.elementsFromPoint(x, y)) {
          if (button.contains(node)) continue
          if (node.closest(selector) && !node.closest('.coms-ask-root')) hits.add(node.closest(selector).outerHTML.slice(0, 80))
        }
      }
    }
    return [...hits]
  }, [name, TAPPABLE])

  const boardPost = (index) => ({
    id: index + 1, title: `모바일 게시글 ${index + 1}`, content: '본문', category: 'GENERAL', authorName: '작성자', authorDisplayName: '작성자',
    authorStudentId: '2025123456', authorAdmin: false, createdAt: '2026-06-21T12:00:00', updatedAt: '2026-06-21T12:00:00',
    viewCount: 3, upvoteCount: 0, downvoteCount: 0, commentCount: 0, pinned: false, imageInfos: [], videoInfos: [], fileInfos: [],
  })

  for (const [name, path, ready] of [
    ['community list', '/community', (page) => page.getByText('모바일 게시글 1', { exact: true }).first()],
    ['booking page', '/booking', (page) => page.getByRole('heading', { name: '예약·대여', level: 1 })],
  ]) {
    test(`the floating buttons cover nothing tappable at the bottom of the ${name}`, async ({ page }) => {
      await prepareMobileAsk(page)
      await asMember(page)
      await page.route('**/api/community/posts{,?*}', (route) => route.fulfill({ json: Array.from({ length: 30 }, (_, i) => boardPost(i)) }))
      await page.route('**/api/room-bookings?**', (route) => route.fulfill({ json: { bookings: [], blocks: [], canBook: true } }))
      await page.route('**/api/room-bookings/pending', (route) => route.fulfill({ json: [] }))
      await page.route('**/api/equipment**', (route) => route.fulfill({ json: [] }))
      await page.goto(path)
      await expect(ready(page)).toBeVisible()
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
      await settle(page)
      await expect(page.locator('.coms-to-top.is-visible')).toBeVisible()
      expect(await coveredBy(page, '.coms-to-top'), 'tappable things under the back-to-top button').toEqual([])
      await expectInTopBar(page)
    })
  }

  test('the back-to-top button hides while the visitor reads on, and returns on the way up and at the end', async ({ page }) => {
    await prepareMobileAsk(page)
    await page.goto('/about')
    await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight + 1200)
    const top = page.locator('.coms-to-top')
    const scrollBy = (by) => page.evaluate((by) => window.scrollBy({ top: by, behavior: 'instant' }), by)
    await scrollBy(900)
    await expect(top).toHaveClass(/is-visible/)
    await expect(top).toHaveCSS('opacity', '0')
    await expect(top).toHaveCSS('pointer-events', 'none')
    await scrollBy(-40)
    await expect(top).toHaveCSS('opacity', '1')
    await scrollBy(80)
    await expect(top).toHaveCSS('opacity', '0')
    // A keyboard still reaches it: it shows while focused.
    await top.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(top).toBeFocused()
    await expect(top).toHaveCSS('opacity', '1')
    await top.blur()
    await scrollBy(100000)
    await expect(top).toHaveCSS('opacity', '1')
    await top.click()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  })

  test('the back-to-top button returns after a long jump, a turned phone, and a page that folds up to its end', async ({ page }) => {
    await prepareMobileAsk(page)
    await page.goto('/about')
    await expect(page.locator('main h1').first()).toBeVisible()
    await page.evaluate(() => { const tall = document.createElement('div'); tall.id = 'tall'; tall.style.height = '6000px'; document.querySelector('main').append(tall) })
    const top = page.locator('.coms-to-top')
    const scrollBy = (by) => page.evaluate((by) => window.scrollBy({ top: by, behavior: 'instant' }), by)
    const size = page.viewportSize()
    // A link to a section far below, or going back to a place deep in the page.
    await scrollBy(size.height * 2 + 100)
    await expect(top).toHaveCSS('opacity', '1')
    await scrollBy(200)
    await expect(top).toHaveCSS('opacity', '0')
    // Still a phone's layout after the turn (767px and below).
    await page.setViewportSize({ width: 700, height: size.width })
    await expect(top).toHaveCSS('opacity', '1')
    // Below everything but the tall part, so that part can fold to exactly the end of the screen (still under two screens).
    await scrollBy(700)
    await expect(top).toHaveCSS('opacity', '0')
    // The rest of the page folds away: what is on the screen is now its end, without a scroll.
    const folded = await page.evaluate(() => {
      const tall = document.querySelector('#tall')
      const height = window.scrollY + window.innerHeight - (document.documentElement.scrollHeight - tall.offsetHeight)
      tall.style.height = `${height}px`
      return height
    })
    expect(folded, 'a negative height would be ignored and nothing would fold').toBeGreaterThan(0)
    await expect(top).toHaveCSS('opacity', '1')
  })

  for (const theme of ['', 'terminal', 'retro', 'blueprint', 'room403', 'folio']) for (const layout of ['compact', 'scenes']) {
    test(`the question button stays in the top bar of the ${theme || 'default'} home (${layout})`, async ({ page }) => {
      await prepareMobileAsk(page, theme, layout)
      await page.setViewportSize({ width: 320, height: 640 })
      await page.goto('/')
      await expect(page.locator('h1').first()).toBeVisible()
      await expectInTopBar(page)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
      const boxes = await page.locator('.apple-global-nav :is(.apple-global-nav-brand, .nav-preferences, .coms-quick-open, .apple-global-nav-menu)').filter({ visible: true }).evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()).map(({ left, right }) => ({ left, right })))
      expect(boxes).toHaveLength(5)
      for (let i = 1; i < boxes.length; i += 1) expect(boxes[i].left, 'nothing in the bar overlaps').toBeGreaterThanOrEqual(boxes[i - 1].right - 0.5)
      await page.evaluate(() => window.scrollBy({ top: 300, behavior: 'instant' }))
      await expectInTopBar(page)
      await page.getByRole('button', { name: '질문하기' }).click()
      await expect(page.getByRole('dialog', { name: "COM's 질문하기" })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('button', { name: '질문하기' })).toBeFocused()
    })
  }

  for (const [label, setup] of [
    ['reduced motion', (page) => page.emulateMedia({ reducedMotion: 'reduce' })],
    ['lite mode', (page) => page.addInitScript(() => localStorage.setItem('kwcoms-perf-mode:v1', 'lite'))],
  ]) {
    test(`the question button does not move or fade while the page scrolls in ${label}`, async ({ page }) => {
      await prepareMobileAsk(page)
      await setup(page)
      await page.goto('/about')
      const opener = page.getByRole('button', { name: '질문하기' })
      await expect(opener).toBeVisible()
      const before = await opener.boundingBox()
      await page.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight + 300)
      await page.evaluate(() => window.scrollBy({ top: 300, behavior: 'instant' }))
      await expect(opener).toHaveCSS('opacity', '1')
      expect(await opener.boundingBox()).toEqual(before)
    })
  }
})
