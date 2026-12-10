import { expect, test } from '@playwright/test'
import { asMember, mockActivityTimeline, mockAdminApis, mockOptionalApis } from './visualSupport.js'

const routes = ['/', '/activities', '/study', '/recruit', '/login', '/admin?tab=files']
const themes = ['standard', 'terminal', 'retro', 'blueprint', 'room403', 'folio']
const modes = ['light', 'dark']

// Resolve semantic tokens in the browser, so color-mix() and user accents are measured after cascading.
async function contrastRatios(page) {
  return page.evaluate(() => {
    const probe = document.createElement('span')
    document.body.append(probe)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const pixel = canvas.getContext('2d', { willReadFrequently: true })
    const color = (token) => {
      probe.style.color = `var(${token})`
      return getComputedStyle(probe).color
    }
    const luminance = (cssColor) => {
      pixel.clearRect(0, 0, 1, 1)
      pixel.fillStyle = cssColor
      pixel.fillRect(0, 0, 1, 1)
      const rgb = pixel.getImageData(0, 0, 1, 1).data
      const [red, green, blue] = Array.from(rgb, (channel) => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return red * 0.2126 + green * 0.7152 + blue * 0.0722
    }
    const ratio = (foreground, background) => {
      const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
      return (values[0] + 0.05) / (values[1] + 0.05)
    }
    const tokenRatio = (foreground, background) => ratio(color(foreground), color(background))
    const body = getComputedStyle(document.body)
    const primary = document.querySelector('#main-content .apple-action-primary')
    const measured = {
      body: ratio(body.color, body.backgroundColor),
      bodyOnCard: tokenRatio('--app-text', '--app-surface'),
      muted: tokenRatio('--app-muted', '--app-bg'),
      mutedOnCard: tokenRatio('--app-muted', '--app-surface'),
      link: tokenRatio('--app-accent-text', '--app-bg'),
      primaryButton: tokenRatio('--app-accent-on', '--app-accent'),
      badge: tokenRatio('--app-accent-text', '--app-accent-soft'),
    }
    if (primary) {
      const button = getComputedStyle(primary)
      // App-specific hero links can be transparent and use a separate artwork palette.
      if (button.backgroundColor !== 'rgba(0, 0, 0, 0)') measured.paintedPrimary = ratio(button.color, button.backgroundColor)
    }
    probe.remove()
    return measured
  })
}

for (const theme of themes) {
  for (const mode of modes) {
    for (const route of routes) {
    test(`${theme} ${mode} styles shared controls on ${route}`, async ({ page }) => {
      test.setTimeout(60_000)
      await page.addInitScript(({ appearance, brightness }) => {
        localStorage.setItem('kwcoms-appearance-theme:v1', appearance)
        localStorage.setItem('kwcoms-theme-mode:v2', brightness)
        localStorage.setItem('kwcoms-intro-style:v1', 'off')
        sessionStorage.setItem('coms.intro.played:v1', '1')
      }, { appearance: theme, brightness: mode })
      await mockOptionalApis(page)
      await mockActivityTimeline(page)
      await page.route('**/api/site-settings', (request) => request.fulfill({ json: {} }))
      await page.route('**/api/files', (request) => request.fulfill({ json: [] }))

      {
        if (route.startsWith('/admin')) await mockAdminApis(page)
        await page.goto(route)
        await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
        await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode)
        // The structural layer is a second switch: only a theme that opts in carries it.
        if (theme === 'folio') await expect(page.locator('html')).toHaveAttribute('data-appearance-layout', 'aligned')
        else await expect(page.locator('html')).not.toHaveAttribute('data-appearance-layout', /.*/)

        const heading = page.locator('#main-content h1').first()
        await expect(heading).toBeVisible()
        const styles = await page.evaluate(() => {
          const body = getComputedStyle(document.body)
          const heading = getComputedStyle(document.querySelector('#main-content h1'))
          const button = getComputedStyle(document.querySelector('header button'))
          return {
            backgroundImage: body.backgroundImage,
            headingFont: heading.fontFamily,
            buttonFont: button.fontFamily,
          }
        })
        const cardSelector = {
          '/activities': '.act-card',
          '/study': '.study-card',
          '/recruit': '.apple-board-shell',
          '/login': '.appearance-auth-panel',
        }[route]
        if (cardSelector && theme !== 'standard' && theme !== 'folio') {
          const card = page.locator(`#main-content ${cardSelector}`).first()
          await expect(card).toHaveCSS('border-top-left-radius', { terminal: '0px', retro: '4px', blueprint: '2px', room403: '2px' }[theme])
          await expect(card).toHaveCSS('box-shadow', theme === 'retro' ? /0px 0px 0px 2px inset.*3px 3px 0px/ : /0px 0px 0px 1px inset/)
        }

        if (theme === 'terminal') {
          expect(styles.headingFont, route).toMatch(/mono/i)
          expect(styles.buttonFont, route).toMatch(/mono/i)
          if (route === '/login') {
            const field = page.locator('#main-content input[type="password"]').first()
            await field.focus()
            await expect(field).toHaveCSS('outline-style', 'solid')
            await expect(field).toHaveCSS('animation-name', 'appearance-caret')
            await page.emulateMedia({ reducedMotion: 'reduce' })
            await expect(field).toHaveCSS('animation-name', 'none')
            await page.emulateMedia({ reducedMotion: 'no-preference' })
            await field.blur()
          }
        }
        if (theme === 'folio') {
          // Folio paints no dot grid and sets one page radius on cards; the head is a ruled block, not a card.
          expect(styles.backgroundImage, route).toBe('none')
          if (route !== '/') await expect(page.locator('#main-content .page-heading').first()).not.toHaveCSS('background-image', /gradient/)
          const surface = await page.evaluate(() => {
            const probe = document.createElement('span')
            document.body.append(probe)
            const read = (token) => { probe.style.color = `var(${token})`; return getComputedStyle(probe).color }
            const channels = (value) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
            const lum = (value) => channels(value).map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
            const [a, b] = [lum(read('--app-surface')), lum(read('--app-bg'))].sort((x, y) => y - x)
            probe.remove()
            return (a + 0.05) / (b + 0.05)
          })
          // Surface against page: dark needs a clear step (>= 1.25); light at least a visible one.
          expect(surface, `${mode} ${route} surface step`).toBeGreaterThanOrEqual(mode === 'dark' ? 1.25 : 1.2)
        }
        if (theme === 'blueprint') {
          expect(styles.backgroundImage, route).toContain('linear-gradient')
          expect(styles.headingFont, route).toMatch(/Arial Narrow|Aptos Narrow|Roboto Condensed/i)
          if (route !== '/') await expect(page.locator('.page-crumb').first()).toHaveCSS('text-transform', 'uppercase')
          if (route === '/recruit') {
            const buttonBackground = await page.locator('.apple-action-primary').first().evaluate((element) => getComputedStyle(element).backgroundColor)
            const surfaceBackground = await page.evaluate(() => {
              const probe = document.createElement('span')
              probe.style.backgroundColor = 'var(--app-surface)'
              document.body.append(probe)
              const value = getComputedStyle(probe).backgroundColor
              probe.remove()
              return value
            })
            expect(buttonBackground, route).toBe(surfaceBackground)
          }
        }

        if (route === '/activities' && theme !== 'standard' && theme !== 'folio') {
          const badge = page.locator('.act-status').first()
          await expect(badge).toBeAttached()
          await expect(badge).toHaveCSS('border-top-left-radius', theme === 'terminal' ? '0px' : theme === 'retro' ? '3px' : '2px')
        }

        if (theme === 'standard') {
          // Baseline measured on origin/main (3d4cc2af) with the same probe. Only the dark act-card surface moved, with the --app-surface token (#1c1d22 -> #1a1b1f); the radii, shadows and button stay put.
          const baseline = { '/activities': ['.act-card', { radius: '18px', shadow: 'none', background: { light: 'color(srgb 1 1 1 / 0.78)', dark: 'color(srgb 0.101961 0.105882 0.121569 / 0.78)' } }],
            '/recruit': ['.apple-action-primary', { radius: '9999px', shadow: 'none', background: 'rgb(0, 113, 227)' }] }[route]
          if (baseline) {
            const [selector, expected] = baseline
            const target = page.locator(`#main-content ${selector}`).first()
            await expect(target).toHaveCSS('border-top-left-radius', expected.radius)
            await expect(target).toHaveCSS('box-shadow', expected.shadow)
            await expect(target).toHaveCSS('background-color', expected.background[mode] ?? expected.background)
            await expect(target).toHaveCSS('background-image', 'none')
            await expect(target).toHaveCSS('font-family', /^"Pretendard Variable", "Pretendard Fallback Latin"/)
          }
        }

        if (theme === 'retro' && route === '/activities') {
          // Window title bar painted on the card heading, and a hard (blur-free) offset shadow on the card.
          await expect(page.locator('#main-content .act-card-title').first()).not.toHaveCSS('background-image', 'none')
          const shadow = await page.locator('#main-content .act-card').first().evaluate((element) => getComputedStyle(element).boxShadow)
          // offset-x offset-y blur spread: the outer shadow has zero blur.
          expect(shadow).toMatch(/ 3px 3px 0px 0px$/)
        }

        if ((theme === 'blueprint' || theme === 'retro') && route === '/login') {
          const field = page.locator('#main-content input[type="password"]').first()
          await field.focus()
          await expect(field).toHaveCSS('outline-style', 'solid')
          await expect(field).toHaveCSS('outline-width', '2px')
          await field.blur()
        }

        const contrast = await contrastRatios(page)
        for (const [name, value] of Object.entries(contrast)) {
          expect(value, `${theme} ${mode} ${route} ${name} contrast`).toBeGreaterThanOrEqual(4.5)
        }
      }
    })
    }
  }
}

// The dark "no accent haze" override is for the standard look only: a preset in dark mode keeps
// painting its own board backdrop (appearance-themes.css), not the standard dot grid.
test('dark presets keep their own board backdrop', async ({ page }) => {
  test.setTimeout(90_000)
  const paint = async (theme) => {
    await page.addInitScript(({ appearance }) => {
      localStorage.setItem('kwcoms-appearance-theme:v1', appearance)
      localStorage.setItem('kwcoms-theme-mode:v2', 'dark')
      localStorage.setItem('kwcoms-intro-style:v1', 'off')
      sessionStorage.setItem('coms.intro.played:v1', '1')
    }, { appearance: theme })
    await mockOptionalApis(page)
    await page.route('**/api/site-settings', (request) => request.fulfill({ json: {} }))
    await page.route('**/api/files', (request) => request.fulfill({ json: [] }))
    await page.goto('/recruit')
    await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
    await expect(page.locator('.apple-board-shell').first()).toBeVisible()
    return page.evaluate(() => ({
      shell: getComputedStyle(document.querySelector('.coms-page-backdrop')).backgroundImage,
      hero: getComputedStyle(document.querySelector('.apple-board-hero')).backgroundImage,
    }))
  }
  const standard = await paint('standard')
  for (const theme of ['terminal', 'retro', 'blueprint', 'room403']) {
    await page.context().clearCookies()
    const preset = await paint(theme)
    expect(standard.shell, 'standard dark backdrop is the dot grid').toContain('circle')
    expect(preset.shell, `${theme} page backdrop`).not.toContain('circle')
  }
})

// Folio puts header logo, page head, body and footer on one left edge, and never scrolls sideways.
const folioEdgeRoutes = ['/', '/login', '/about', '/notices', '/study/ctf', '/apps', '/opportunities', '/contact', '/signup', '/recruit']
for (const route of folioEdgeRoutes) {
  test(`folio keeps one left edge on ${route} at 1920 and no overflow at 390`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.addInitScript(() => {
      localStorage.setItem('kwcoms-appearance-theme:v1', 'folio')
      localStorage.setItem('kwcoms-theme-mode:v2', 'dark')
      localStorage.setItem('kwcoms-intro-style:v1', 'off')
      sessionStorage.setItem('coms.intro.played:v1', '1')
    })
    await mockOptionalApis(page)
    await page.route('**/api/site-settings', (request) => request.fulfill({ json: {} }))
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.goto(route)
    await expect(page.locator('#main-content h1').first()).toBeVisible()
    const left = (selector) => page.locator(selector).first().evaluate((element) => Math.round(element.getBoundingClientRect().left))
    const logo = await left('.apple-global-nav-brand img')
    expect(await left('#main-content h1'), 'page title').toBe(logo)
    expect(await left('footer .apple-footer-note'), 'footer').toBe(logo)
    // The page's first text starts on the same edge as the logo (a card's own padding aside, no text is further left).
    const firstText = await page.evaluate(() => {
      let min = Infinity
      for (const element of document.querySelectorAll('#main-content *')) {
        const box = element.getBoundingClientRect()
        if (!box.width || !box.height || box.right < 0) continue
        if ([...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) min = Math.min(min, box.left)
      }
      return Math.round(min)
    })
    // 1px: a text-bearing mark may sit on its own hairline.
    expect(Math.abs(firstText - logo), 'leftmost text').toBeLessThanOrEqual(1)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await expect(page.locator('#main-content h1').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    // Phones keep the same single gutter: logo, title, leftmost text and footer share one left edge.
    const phoneLogo = await left('.apple-global-nav-brand img')
    expect(await left('#main-content h1'), 'page title at 390').toBe(phoneLogo)
    expect(await left('footer .apple-footer-note'), 'footer at 390').toBe(phoneLogo)
    const phoneFirstText = await page.evaluate(() => {
      let min = Infinity
      for (const element of document.querySelectorAll('#main-content *')) {
        if (element.closest('.overflow-x-auto')) continue
        const box = element.getBoundingClientRect()
        if (!box.width || !box.height || box.right < 0 || box.left < -50) continue
        if ([...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) min = Math.min(min, box.left)
      }
      return Math.round(min)
    })
    expect(Math.abs(phoneFirstText - phoneLogo), 'leftmost text at 390').toBeLessThanOrEqual(1)
  })
}

// Wide pages (problem workspaces) start on the shared left edge and take the room to the right: never centred.
const ctfChallenge = { id: 'c-0', number: 1, title: '세션 기록 읽기', category: 'WEB', difficulty: 'BEGINNER', points: 100, summary: '요약', solvedCount: 0, tier: 3 }
for (const route of ['/study/algorithms/1001', '/study/ctf/c-0']) {
  for (const width of [1920, 1440, 390]) {
    test(`folio wide page ${route} keeps the shared left edge at ${width}`, async ({ page }) => {
      test.setTimeout(60_000)
      await page.addInitScript(() => {
        localStorage.setItem('kwcoms-appearance-theme:v1', 'folio')
        localStorage.setItem('kwcoms-theme-mode:v2', 'dark')
        localStorage.setItem('kwcoms-intro-style:v1', 'off')
        sessionStorage.setItem('coms.intro.played:v1', '1')
      })
      await mockOptionalApis(page)
      await asMember(page)
      await page.route('**/api/site-settings', (request) => request.fulfill({ json: {} }))
      await page.route('**/api/ctf/challenges', (request) => request.fulfill({ json: [ctfChallenge] }))
      await page.route('**/api/ctf/progress', (request) => request.fulfill({ json: { solvedIds: [] } }))
      await page.route('**/api/ctf/challenges/c-0', (request) => request.fulfill({ json: { challenge: ctfChallenge, briefing: '단서를 찾으세요.', hint: '', flagFormat: 'COMS{...}', artifacts: [] } }))
      await page.setViewportSize({ width, height: 900 })
      await page.goto(route)
      await expect(page.locator('#main-content h1').first()).toBeVisible()
      const left = (selector) => page.locator(selector).first().evaluate((element) => Math.round(element.getBoundingClientRect().left))
      const logo = await left('.apple-global-nav-brand img')
      // The title row carries the problem number first, so the back link and the head box stand for the edge.
      expect(await left('.pj-back, .ex-back, .page-back'), 'back link').toBe(logo)
      expect(await left('footer .apple-footer-note'), 'footer').toBe(logo)
      const edges = await page.evaluate(() => {
        const box = document.querySelector('.pj-head, .judge-problem > .ex-head').getBoundingClientRect()
        return { right: Math.round(box.right), over: document.documentElement.scrollWidth - document.documentElement.clientWidth, vw: innerWidth }
      })
      expect(edges.over, 'sideways scroll').toBe(0)
      // The wide box ends at the viewport edge or at 1440 + gutters from the shared left edge, whichever is nearer.
      if (width === 1920) expect(edges.right, 'wide right edge').toBeGreaterThan(1700)
      if (width === 1440) expect(edges.right, 'wide right edge').toBeGreaterThanOrEqual(1400)
    })
  }
}

// The folio full pass: on every fixed route the page head shares the header's left edge, and the page is flat
// (no outer shadow, no radius above 8px except round dots and avatars). Both widths, dark and light.
const folioFlatRoutes = {
  guest: ['/', '/login', '/signup', '/about', '/contact', '/activities', '/projects', '/study', '/study/groups', '/study/ctf', '/albums', '/records', '/notices', '/apps', '/recruit', '/study/web', '/nope-404'],
  member: ['/weekly', '/activity-log', '/monthly-calendar', '/community', '/study/algorithms'],
}
for (const [who, list] of Object.entries(folioFlatRoutes)) {
  for (const route of list) {
    for (const width of [1440, 1920]) {
      test(`folio is flat and on the shared edge: ${who} ${route} at ${width}`, async ({ page }) => {
        test.setTimeout(60_000)
        await page.addInitScript(() => {
          localStorage.setItem('kwcoms-appearance-theme:v1', 'folio')
          localStorage.setItem('kwcoms-theme-mode:v2', 'dark')
          localStorage.setItem('kwcoms-intro-style:v1', 'off')
          sessionStorage.setItem('coms.intro.played:v1', '1')
        })
        await page.route('**/api/**', (r) => r.fulfill({ status: 200, json: r.request().method() === 'GET' ? [] : {} }))
        await mockOptionalApis(page)
        if (who === 'member') await asMember(page)
        await page.route('**/api/site-settings', (request) => request.fulfill({ json: {} }))
        await page.route('**/api/weekly', (request) => request.fulfill({ json: { weekStart: '2026-12-07', weekEnd: '2026-12-13', sections: [{ key: 'schedule', title: '이번 주 일정', items: [{ title: '정기 회의', when: '12월 9일 (수) 18:00', detail: null, path: '/monthly-calendar' }] }] } }))
        await page.setViewportSize({ width, height: 900 })
        await page.goto(route)
        await expect(page.locator('#main-content h1').first()).toBeVisible()
        await page.waitForTimeout(400)
        const result = await page.evaluate(() => {
          const logo = Math.round(document.querySelector('.apple-global-nav-brand img').getBoundingClientRect().left)
          const h1 = Math.round(document.querySelector('#main-content h1').getBoundingClientRect().left)
          const bad = []
          for (const el of document.querySelectorAll('#main-content *')) {
            const box = el.getBoundingClientRect()
            if (!box.width || !box.height || box.width < 40 || box.height < 24 || el.matches('img, svg, svg *')) continue
            if (el.closest('dialog, [role="dialog"], [role="menu"], [role="listbox"]')) continue
            const style = getComputedStyle(el)
            const outer = style.boxShadow !== 'none' && style.boxShadow.split(/,\s*(?=rgba?\(|color\()/).some((layer) => !/inset/.test(layer))
            const radius = parseFloat(style.borderTopLeftRadius) || 0
            const round = Math.abs(box.width - box.height) < 3
            if (outer || (radius > 8 && !round)) bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} ${outer ? 'shadow' : ''}${radius > 8 && !round ? ` r${Math.round(radius)}` : ''}`)
          }
          return { logo, h1, bad: bad.slice(0, 6), over: document.documentElement.scrollWidth - document.documentElement.clientWidth }
        })
        expect(result.over, 'sideways scroll').toBe(0)
        expect(result.h1, 'page title on the header edge').toBe(result.logo)
        expect(result.bad, 'shadows and large radii on the page').toEqual([])
      })
    }
  }
}

test('folio home is the same page in both home layouts, and the layout choice says why it is off', async ({ page }) => {
  for (const layout of ['compact', 'scenes']) {
    await page.addInitScript((value) => {
      localStorage.setItem('kwcoms-appearance-theme:v1', 'folio')
      localStorage.setItem('kwcoms-home-layout:v1', value)
      localStorage.setItem('kwcoms-intro-style:v1', 'off')
      sessionStorage.setItem('coms.intro.played:v1', '1')
    }, layout)
  }
  await mockOptionalApis(page)
  await page.route('**/api/site-settings', (request) => request.fulfill({ json: {} }))
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const layout of ['scenes', 'compact']) {
    await page.evaluate((value) => localStorage.setItem('kwcoms-home-layout:v1', value), layout).catch(() => {})
    await page.goto('/')
    await page.evaluate((value) => localStorage.setItem('kwcoms-home-layout:v1', value), layout)
    await page.reload()
    await expect(page.locator('.folio-home h1')).toBeVisible()
    await expect(page.locator('.scenes')).toHaveCount(0)
  }
  await page.getByRole('button', { name: /화면 설정/ }).first().click()
  await expect(page.locator('[data-home-layout-note]')).toBeVisible()
  await expect(page.locator('[data-home-layout]')).toHaveCount(0)
})
