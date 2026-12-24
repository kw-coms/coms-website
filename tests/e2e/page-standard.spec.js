import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// The shared page frame (docs/superpowers/specs/2026-12-24-page-standard-design.md). One context, one page, many addresses.
// Not here: home, sign-in, lesson, solving and workspace screens, the operations panel; /monthly-calendar,
// /study/groups and /sponsors are changed on other branches.
const ROUTES = '/about /activities /activity-events /activity-log /albums /apps /attendance /booking /cohorts /community /community/bookmarks /contact /draw /dues /forms /gatherings /hackathon /meet /notices /officers /opportunities /privacy /projects /records /recruit /recruit-notice /resources /rewards /settings /study /study/algorithms /study/algorithms/battles /study/algorithms/external /study/algorithms/problem-sets /study/algorithms/status /study/certifications /study/ctf /team-projects /weekly'.split(' ')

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

for (const [width, height, limit] of [[390, 844, { plain: 200, upper: 250 }], [1280, 800, { plain: 220, upper: 270 }]]) {
  test(`every inner page keeps the shared frame at ${width}`, async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width, height })
    await mockOptionalApis(page)
    await asMember(page)
    await page.addInitScript(() => sessionStorage.setItem('coms.intro.played:v1', '1'))
    const rows = []
    for (const route of ROUTES) {
      await page.goto(route)
      await expect(page.locator('#main-content h1').first(), route).toBeVisible()
      // Titles stand while the data is still on its way; give the rest of the page a moment.
      await page.waitForTimeout(350)
      rows.push({ route, ...(await measure(page)) })
    }
    const wrong = []
    const first = { true: rows.find((row) => row.upper).y, false: rows.find((row) => !row.upper).y }
    for (const row of rows) {
      const max = row.upper ? limit.upper : limit.plain
      if (row.titles !== 1) wrong.push(`${row.route}: ${row.titles} titles`)
      if (Math.abs(row.y - first[row.upper]) > 2) wrong.push(`${row.route}: title at ${row.y}, others at ${first[row.upper]}`)
      // The about page opens with a sentence; study and certification lists keep their own inner layout.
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
