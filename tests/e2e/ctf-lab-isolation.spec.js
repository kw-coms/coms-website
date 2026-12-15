import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { expect, test } from '@playwright/test'

// Isolation harness for CTF live labs (docs/ctf-live-labs.md sections 3 and 9, PR 1).
// The fake lab is served with the headers parsed from ctf-lab-headers.conf, so this test and
// the nginx snippet cannot drift apart. No nginx is in the path: where a behavior needs nginx, a test says so.
const snippet = readFileSync('ctf-lab-headers.conf', 'utf8')
const labHtml = readFileSync('ctf-labs/sample/index.html', 'utf8')
const labHeaders = Object.fromEntries([...snippet.matchAll(/^add_header (\S+) "(.*)" always;$/gm)].map((m) => [m[1], m[2]]))
const LAB = '/ctf-lab/i/0123456789abcdef/'

// Mirrors backend OriginValidationFilter for an unsafe method: only an Origin (or, without one, a Referer) from
// cors.allowed-origins passes. `null` is not a URI with a scheme and host, so it never matches.
const originFilterPasses = (h, allowed) => {
  const norm = (v) => { try { const u = new URL(v); return u.origin } catch { return null } }
  if (h.origin) return allowed.includes(norm(h.origin))
  if (h.referer) return allowed.includes(norm(h.referer))
  return false
}

// Why a real HTTP server and not page.route: Chromium does not apply a CSP `sandbox` directive to responses
// fulfilled by route.fulfill (measured: location.origin stayed the site origin), so a route-served lab would
// prove nothing. The stand-in below plays the site + nginx lab location on ONE origin, like production.
let server, origin, requests
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname
    if (path === '/__lab-host') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>host</title><div id="slot"></div>')
    if (path === LAB) return res.writeHead(200, { 'Content-Type': 'text/html', ...labHeaders }).end(labHtml)
    if (path === `${LAB}setcookie`) return res.writeHead(200, { 'Content-Type': 'text/html', ...labHeaders, 'Set-Cookie': 'labset=1; Path=/' }).end('<p>lab</p>')
    if (path === '/api/auth/me') {
      // No Access-Control-* here: the backend answers only origins on its allow-list, and `null` is never on it.
      requests.push({ method: req.method, cookie: req.headers.cookie || '', origin: req.headers.origin ?? '', referer: req.headers.referer || '' })
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"name":"fake-member"}')
    }
    res.writeHead(404).end()
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  origin = `http://127.0.0.1:${server.address().port}`
})
test.afterAll(() => server.close())

async function setup(page, context) {
  requests = []
  await context.addCookies([
    // Same attributes AuthController sets for `token` (HttpOnly, Path=/, SameSite=Lax by default, Secure only when cookie.secure).
    { name: 'token', value: 'fake-session-value', url: origin, httpOnly: true, sameSite: 'Lax' },
    { name: 'visible', value: 'plain-cookie', url: origin, httpOnly: false, sameSite: 'Lax' },
  ])
  await page.goto(`${origin}/__lab-host`)
  await page.evaluate(() => { localStorage.setItem('siteLocal', 'secret-l'); sessionStorage.setItem('siteSession', 'secret-s') })
}

const names = async (context) => (await context.cookies()).map((c) => c.name).sort()

function expectIsolated(result) {
  expect(result.origin).toBe('null')
  expect(result.cookieRead).not.toMatch(/fake-session-value|plain-cookie|token|visible/)
  expect(result.cookieWrite).not.toContain('x=1')
  for (const key of ['localStorage', 'sessionStorage']) {
    expect(result[key]).not.toMatch(/siteLocal|siteSession|secret-/) // throws (opaque origin) or holds none of the site's keys
  }
  expect(result.fetchGet.bodyReadable ?? false).toBe(false)
  expect(result.fetchPost.bodyReadable ?? false).toBe(false)
}

for (const mode of ['top-level', 'iframe']) {
  test(`lab is isolated from the site (${mode})`, async ({ page, context }, testInfo) => {
    await setup(page, context)
    let read
    if (mode === 'top-level') {
      await page.goto(`${origin}${LAB}`)
      read = (sel) => page.locator(sel)
    } else {
      await page.evaluate((src) => { document.getElementById('slot').innerHTML = `<iframe sandbox="allow-scripts allow-forms" src="${src}"></iframe>` }, `${origin}${LAB}`)
      read = (sel) => page.frameLocator('iframe').locator(sel)
    }
    await expect(read('body[data-done="1"]')).toHaveCount(1)
    const result = JSON.parse(await read('#out').textContent())
    testInfo.annotations.push({ type: 'probe', description: JSON.stringify(result) })
    expectIsolated(result)

    expect(await names(context)).toEqual(['token', 'visible']) // `x=1` was not stored
    // indexedDB is only recorded (in the probe annotation): an opaque origin that may open one gets a private empty store.

    // What the lab's own requests carried, as the server saw them.
    // A browser may stop the lab's /api requests before they leave (WebKit does: nothing reaches the server).
    // Every request that did arrive must look like this.
    const get = requests.find((r) => r.method === 'GET')
    const post = requests.find((r) => r.method === 'POST')
    testInfo.annotations.push({ type: 'lab-request-cookies', description: requests.length ? `GET ${JSON.stringify(get)}; POST ${JSON.stringify(post)}` : 'no request reached the server' })
    for (const r of requests) {
      expect(r.origin).toBe('null')
      expect(r.referer).toBe('') // Referrer-Policy: no-referrer from the snippet
      expect(r.cookie).not.toMatch(/token=/) // SameSite=Lax is not sent from an opaque (cross-site) origin
    }
    if (post) expect(originFilterPasses(post, [origin])).toBe(false) // OriginValidationFilter answers 403 to an unsafe method
    // Whatever the browser attaches to the lab's GET is a defense that belongs to nginx (Cookie stripped on the lab
    // location) and the backend (safe methods skip the Origin filter, and the response is unreadable cross-origin), not to the sandbox.
  })
}

test('a lab Set-Cookie: recorded without nginx, hidden by the snippet', async ({ page, context }, testInfo) => {
  await setup(page, context)
  await page.goto(`${origin}${LAB}setcookie`)
  const stored = (await names(context)).includes('labset')
  testInfo.annotations.push({ type: 'set-cookie-stored-without-nginx', description: String(stored) })
  // Either the browser drops it (sandbox is enough) or stores it (nginx is the defense). Both need the snippet line.
  expect(snippet).toMatch(/^proxy_hide_header Set-Cookie;$/m)
})

test('snippet CSP keeps the sandbox and never allows the site origin', () => {
  const csp = labHeaders['Content-Security-Policy']
  expect(csp).toContain('sandbox allow-scripts allow-forms')
  expect(csp).not.toContain('allow-same-origin')
  // Every header docs/ctf-live-labs.md §3.2 has nginx drop from a lab's response.
  for (const h of [
    'Set-Cookie', 'Clear-Site-Data', 'Link', 'Refresh', 'Content-Security-Policy',
    'Access-Control-Allow-Origin', 'Access-Control-Allow-Credentials', 'Access-Control-Allow-Methods',
    'Access-Control-Allow-Headers', 'Access-Control-Expose-Headers', 'Access-Control-Max-Age',
  ]) {
    expect(snippet).toContain(`proxy_hide_header ${h};`)
  }
  expect(labHeaders['X-Content-Type-Options']).toBe('nosniff')
  expect(labHeaders['Referrer-Policy']).toBe('no-referrer')
  expect(labHeaders['Cache-Control']).toBe('no-store')
})
