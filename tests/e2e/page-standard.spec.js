import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// The shared page frame (docs/superpowers/specs/2026-12-24-page-standard-design.md). One context, one page, many addresses.
// Not here: home, sign-in, lesson, solving and workspace screens, the operations panel.
const ROUTES = '/about /activities /activity-events /activity-log /albums /apps /attendance /booking /cohorts /community /community/bookmarks /contact /draw /dues /forms /gatherings /groups /hackathon /meet /monthly-calendar /notices /officers /opportunities /privacy /projects /records /recruit /recruit-notice /resources /rewards /settings /sponsors /study /study/algorithms /study/algorithms/battles /study/algorithms/external /study/algorithms/problem-sets /study/algorithms/status /study/certifications /study/ctf /study/groups /team-projects /weekly'.split(' ')

// Pages under those, opened while their data is missing: the title and the way back must already stand.
const INNER = '/activity-log?write=1 /albums/1 /apps/3 /cohorts/60 /forms/1 /gatherings/1 /groups/1 /meet/1 /study/algorithms/settings /study/groups/1'.split(' ')
const THEMES = ['retro', 'blueprint', 'terminal', 'folio', 'room403']
// One of each kind: board, records, reading text, form, works, study list, problem list, groups.
const THEMED = '/activities /activity-log /apps /attendance /booking /community /contact /groups /monthly-calendar /notices /privacy /records /sponsors /study/algorithms /weekly'.split(' ')

export async function measure(page) {
  return page.evaluate(() => {
    const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && getComputedStyle(e).visibility !== 'hidden' }
    const top = (e) => Math.round(e.getBoundingClientRect().top + window.scrollY)
    const main = document.querySelector('#main-content')
    const titles = [...main.querySelectorAll('h1')].filter(seen)
    const h1 = titles[0]
    const head = h1?.closest('.page-heading')
    // What comes after the title: the condition line, or else the first thing drawn below the title line.
    const row = head?.querySelector('.page-title-row')?.getBoundingClientRect().bottom ?? h1?.getBoundingClientRect().bottom ?? 0
    const next = [...main.querySelectorAll('*')].filter((e) => seen(e) && !head?.querySelector('.page-title-row')?.contains(e) && !e.contains(h1) && !e.classList.contains('sr-only') && h1.compareDocumentPosition(e) & 4 && e.getBoundingClientRect().top >= row - 1)
    return {
      titles: titles.length,
      title: h1?.textContent,
      y: h1 ? top(h1) : -1,
      size: h1 ? getComputedStyle(h1).fontSize : '',
      x: h1 ? Math.round(h1.getBoundingClientRect().left) : -1,
      next: next.length ? Math.min(...next.map(top)) : 0,
      upper: Boolean(document.querySelector('.section-tabs') || head?.querySelector('.page-back')),
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      home: document.body.innerText.includes('메인으로 돌아가기'),
      code: /HTTP \d{3}/.test(main.innerText),
      small: [...main.querySelectorAll('.page-heading a, .page-heading button, .section-tabs a')].filter(seen).filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent),
    }
  })
}

async function open(page, route) {
  await page.goto(route)
  await expect(page.locator('#main-content h1').first(), route).toBeVisible()
  // Titles stand while the data is still on its way; give the rest of the page a moment.
  await page.waitForTimeout(350)
  return measure(page)
}

for (const [width, height, limit] of [[390, 844, { plain: 200, upper: 250 }], [1280, 800, { plain: 220, upper: 270 }]]) {
  test(`every inner page keeps the shared frame at ${width}`, async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width, height })
    await mockOptionalApis(page)
    await asMember(page)
    await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
    const rows = []
    for (const route of [...ROUTES, ...INNER]) rows.push({ route, ...(await open(page, route)) })
    const wrong = []
    const first = { true: rows.find((row) => row.upper).y, false: rows.find((row) => !row.upper).y }
    for (const row of rows) {
      const max = row.upper ? limit.upper : limit.plain
      if (row.titles !== 1) wrong.push(`${row.route}: ${row.titles} titles`)
      if (Math.abs(row.y - first[row.upper]) > 2) wrong.push(`${row.route}: title at ${row.y}, others at ${first[row.upper]}`)
      if (row.x !== rows[0].x) wrong.push(`${row.route}: title starts at ${row.x} from the left, others at ${rows[0].x}`)
      if (row.size !== rows[0].size) wrong.push(`${row.route}: title is ${row.size}, others ${rows[0].size}`)
      if (row.next > max) wrong.push(`${row.route}: content starts at ${row.next} (> ${max})`)
      if (row.sideways > 0) wrong.push(`${row.route}: scrolls sideways ${row.sideways}`)
      if (row.home) wrong.push(`${row.route}: home button`)
      if (row.code) wrong.push(`${row.route}: HTTP code on screen`)
      if (row.small.length) wrong.push(`${row.route}: small targets ${row.small.join(', ')}`)
    }
    if (process.env.PAGE_TABLE) console.log(JSON.stringify(rows.map((r) => [r.route, r.upper ? 'u' : '-', r.y, r.next, r.x, r.size])))
    expect(wrong).toEqual([])
  })
}

for (const [width, height] of [[390, 844], [1280, 800]]) {
  test(`a theme does not move the frame at ${width}`, async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width, height })
    await mockOptionalApis(page)
    await asMember(page)
    await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
    const place = ({ x, y, size, sideways }) => ({ x, y, size, sideways })
    const standard = {}
    for (const route of THEMED) standard[route] = place(await open(page, route))
    const wrong = []
    for (const theme of THEMES) {
      await page.evaluate((id) => localStorage.setItem('kwcoms-appearance-theme:v1', id), theme)
      for (const route of THEMED) {
        const now = place(await open(page, route))
        await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
        const moved = Object.keys(now).filter((key) => (typeof now[key] === 'number' ? Math.abs(now[key] - standard[route][key]) > 2 : now[key] !== standard[route][key]))
        if (moved.length) wrong.push(`${theme} ${route}: ${moved.map((key) => `${key} ${standard[route][key]} -> ${now[key]}`).join(', ')}`)
      }
    }
    expect(wrong).toEqual([])
  })
}

test('the study map stays inside the page column in every theme', async ({ page }) => {
  test.setTimeout(120_000)
  await mockOptionalApis(page)
  await asMember(page)
  await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
  await open(page, '/study')
  const wrong = []
  for (const theme of ['standard', ...THEMES]) {
    await page.evaluate((id) => localStorage.setItem('kwcoms-appearance-theme:v1', id), theme)
    for (const width of [1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      await open(page, '/study')
      await expect(page.locator('html')).toHaveAttribute('data-appearance-theme', theme)
      const [column, map] = await page.evaluate(() => ['.study-hub-inner', '.rm-section'].map((name) => {
        const e = document.querySelector(name), b = e.getBoundingClientRect(), s = getComputedStyle(e)
        return name === '.rm-section' ? [b.left, b.right] : [b.left + parseFloat(s.paddingLeft), b.right - parseFloat(s.paddingRight)]
      }))
      if (map[0] < column[0] - 1 || map[1] > column[1] + 1) wrong.push(`${theme} ${width}: map ${map.map(Math.round)}, column ${column.map(Math.round)}`)
    }
  }
  expect(wrong).toEqual([])
})

// The desktop is teal: page words are readable only on the window painted behind the column.
test('the retro theme puts one window behind every page', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockOptionalApis(page)
  await page.route('**/api/hackathon/events/1', (route) => route.fulfill({ status: 404, json: { message: '해커톤을 찾을 수 없습니다.' } }))
  await page.addInitScript(() => {
    sessionStorage.setItem('coms.intro.played:v1', '1')
    localStorage.setItem('kwcoms-appearance-theme:v1', 'retro')
    localStorage.setItem('kwcoms-theme-mode:v2', 'light')
  })
  const wrong = []
  for (const route of ['/signup', ...ROUTES, ...INNER, '/hackathon/1']) {
    if (route === ROUTES[0]) await asMember(page)
    await open(page, route)
    const windows = await page.evaluate(() => {
      const probe = document.createElement('i')
      probe.style.color = 'var(--rs-field)'
      document.body.append(probe)
      const field = getComputedStyle(probe).color
      probe.remove()
      let count = 0
      for (let e = document.querySelector('#main-content h1'); e && e.id !== 'main-content'; e = e.parentElement) {
        const style = getComputedStyle(e)
        if (e.getBoundingClientRect().width >= 1180 && (style.backgroundImage.includes(field) || style.backgroundColor !== 'rgba(0, 0, 0, 0)')) count += 1
      }
      return count
    })
    if (windows !== 1) wrong.push(`${route}: ${windows} windows`)
  }
  expect(wrong).toEqual([])
})

test('text and forms keep a readable line, lists use the whole width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockOptionalApis(page)
  await asMember(page)
  await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
  const widest = () => page.evaluate(() => {
    const head = document.querySelector('#main-content .page-heading')
    return Math.max(...[...head.parentElement.children].filter((e) => e !== head).map((e) => Math.round(e.getBoundingClientRect().width)))
  })
  for (const route of ['/contact', '/privacy', '/weekly']) {
    await open(page, route)
    expect(await widest(), route).toBeLessThanOrEqual(768)
  }
  for (const route of ['/records', '/booking', '/attendance', '/notices']) {
    await open(page, route)
    expect(await widest(), route).toBe(1180)
  }
})

test('the sign-in card and the member gate stay narrow and centred', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockOptionalApis(page)
  for (const route of ['/login', '/booking']) {
    await page.goto(route)
    const card = page.locator('#main-content main > div, main.apple-page-shell-main > div').first()
    await expect(card, route).toBeVisible()
    const box = await card.boundingBox()
    expect(Math.round(box.width), route).toBe(576)
    expect(Math.abs(box.x + box.width / 2 - 640), route).toBeLessThanOrEqual(8)
  }
})

// Safari ignores min-height on a select, so the height itself has to come from the base layer.
test('a select is as tall as the fields beside it without a min-height', async ({ page }) => {
  await mockOptionalApis(page)
  await page.goto('/contact')
  await expect(page.locator('#main-content h1').first()).toBeVisible()
  expect(await page.evaluate(() => {
    const select = document.createElement('select')
    document.querySelector('#main-content').append(select)
    return getComputedStyle(select).height
  })).toBe('44px')
})
