import { expect, test } from '@playwright/test'
import { asMember, mockOptionalApis } from './visualSupport.js'

// The reader's visual system: reading measure, calm bold and code, callout labels, chapter opener, stepper states, and floating buttons that stay off the text.

const current = (page) => page.locator('section.part.is-current')

async function open(page, hash = '') {
  await mockOptionalApis(page)
  await asMember(page)
  await page.route('**/api/study-progress**', (route) => route.fulfill({ json: route.request().url().endsWith('study-progress') ? [] : { courseId: 'python', chapters: ['start'], practices: [] } }))
  await page.goto(`/study/python${hash}`)
  await expect(current(page)).toBeVisible()
  // A deep link holds the page at its anchor for a moment; a wheel tick hands the scroll back to the reader.
  await page.mouse.wheel(0, 1)
}

test('text keeps a 48em measure inside the 1040px column, while code and tables use the whole column; "넓게" lifts the limit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '#values')
  const read = () => current(page).evaluate((section) => {
    const p = section.querySelector(':scope > p:not(.lead)')
    const column = document.querySelector('.study-main').getBoundingClientRect()
    const box = p.getBoundingClientRect()
    return { max: getComputedStyle(p).maxWidth, em: parseFloat(getComputedStyle(p).fontSize) * 48, width: box.width, inside: box.left >= column.left && box.right <= column.right, pre: section.querySelector('pre.code').getBoundingClientRect().width }
  })
  const normal = await read()
  expect(normal.max).toBe(`${normal.em}px`)
  expect(normal.width).toBeLessThanOrEqual(normal.em + 0.5)
  expect(normal.inside).toBe(true)
  expect(normal.pre).toBeGreaterThan(900)
  await page.getByRole('button', { name: '목차' }).click()
  await page.getByRole('dialog', { name: '읽기 도우미' }).getByRole('group', { name: '줄 너비' }).getByRole('button', { name: '넓게' }).click()
  await page.keyboard.press('Escape')
  const wide = await read()
  expect(wide.max).toBe('none')
  expect(wide.width).toBeGreaterThan(normal.em)
  expect(wide.inside).toBe(true)
})

test('bold is lighter than a heading and inline code is a background without a border', async ({ page }) => {
  await open(page, '#values')
  const style = await current(page).evaluate((section) => {
    const bold = getComputedStyle(section.querySelector('p > b, p > strong'))
    const code = getComputedStyle(section.querySelector('p > code'))
    return { weight: Number(bold.fontWeight), border: code.borderTopWidth, decoration: code.getPropertyValue('box-decoration-break') }
  })
  expect(style.weight).toBeLessThanOrEqual(600)
  expect(style.border).toBe('0px')
  expect(style.decoration).toBe('clone')
})

test('callout boxes are as wide as code blocks and their text keeps the measure', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)
  const sizes = await current(page).evaluate((section) => {
    const box = section.querySelector('div.warn')
    const style = getComputedStyle(box)
    const text = box.getBoundingClientRect().width - ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, key) => sum + parseFloat(style[key]), 0)
    return { box: box.getBoundingClientRect().width, pre: section.querySelector('pre.code').getBoundingClientRect().width, text, em: parseFloat(style.fontSize) * 48 }
  })
  expect(Math.abs(sizes.box - sizes.pre)).toBeLessThan(1)
  expect(sizes.text).toBeLessThanOrEqual(sizes.em + 1)
})

test('every callout names its kind in words with an icon', async ({ page }) => {
  await open(page)
  const boxes = current(page).locator('div.note, div.tip, div.warn')
  const count = await boxes.count()
  expect(count).toBeGreaterThan(0)
  await expect(current(page).locator('.callout-label')).toHaveCount(count)
  await expect(boxes.first().locator('.callout-label svg')).toHaveCount(1)
  for (const [selector, label] of [['div.note', '참고'], ['div.tip', '팁'], ['div.warn', '주의']]) {
    const box = page.locator(`.study-main ${selector}`).first()
    if (await box.count()) await expect(box.locator('.callout-label')).toHaveText(label)
  }
})

test('a chapter opens with its number, reading time and sections, and the hero carries the course facts', async ({ page }) => {
  await open(page, '#values')
  await expect(current(page).locator('.step-opener-eyebrow')).not.toContainText('장')
  await expect(current(page).locator('.step-opener-eyebrow')).toContainText(/읽는 데 약 \d+분\s*· 소절 \d+개/)
  const subs = current(page).locator('.step-opener-subs a')
  expect(await subs.count()).toBeGreaterThan(1)
  await subs.first().click()
  await expect(page).toHaveURL(/#val-type$/)
  await page.goto('/study/python')
  const meta = page.locator('.hero-meta')
  await expect(meta).toContainText('12개')
  await expect(meta).toContainText('예상 시간')
  await expect(meta).toContainText('난이도')
  await expect(meta).toContainText('선수 과정')
})

test('the hero lists every prerequisite, not only the first', async ({ page }) => {
  await mockOptionalApis(page)
  await asMember(page)
  await page.goto('/study/android')
  const prerequisites = page.locator('.hero-meta > div').filter({ has: page.locator('dt', { hasText: '선수 과정' }) }).locator('dd')
  await expect(prerequisites).toHaveCount(2)
  await expect(prerequisites.nth(1)).toContainText('8 GB 이상의 메모리')
})

test('the stepper tells done, current and todo apart by shape and names the chapter on hover', async ({ page }) => {
  await open(page, '#values')
  const heights = await page.locator('.step-nav .step-seg').evaluateAll((segs) => segs.map((seg) => parseFloat(getComputedStyle(seg, '::before').height)))
  const [done, here, todo] = [heights[0], heights[1], heights[2]]
  expect(here).toBeGreaterThan(done)
  expect(done).toBeGreaterThan(todo)
  const seg = page.locator('.step-nav .step-seg').nth(2)
  await seg.hover()
  await expect.poll(() => seg.evaluate((el) => getComputedStyle(el, '::after').opacity)).toBe('1')
  await expect(seg).toHaveAttribute('data-label', /조건문/)
  // WCAG 1.4.13: the pointer can move onto the tooltip without losing it, and Escape hides it without moving pointer or focus.
  const tipOpacity = () => seg.evaluate((el) => getComputedStyle(el, '::after').opacity)
  const box = await seg.boundingBox()
  // A spot on the page, away from the bar and its tooltip.
  const away = [box.x + box.width / 2, box.y + box.height + 300]
  // Inside the tooltip, just under the segment: the segment stays hovered, so the tooltip stays.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 10)
  expect(await seg.evaluate((el) => el.matches(':hover'))).toBe(true)
  await expect.poll(tipOpacity).toBe('1')
  await page.keyboard.press('Escape')
  await expect.poll(tipOpacity).toBe('0')
  // A new hover brings it back, also on the next segment without leaving the bar.
  const next = page.locator('.step-nav .step-seg').nth(3)
  await next.hover()
  await expect.poll(() => next.evaluate((el) => getComputedStyle(el, '::after').opacity)).toBe('1')
  await page.mouse.move(...away)
  await seg.hover()
  await expect.poll(tipOpacity).toBe('1')
  // Keyboard: the focused segment's tooltip also closes on Escape, and focus stays where it was.
  await page.mouse.move(...away)
  await seg.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(seg).toBeFocused()
  await expect.poll(tipOpacity).toBe('1')
  await page.keyboard.press('Escape')
  await expect.poll(tipOpacity).toBe('0')
  await expect(seg).toBeFocused()
})

test('a wide screen shows the chapter outline in the margin once the stepper is stuck', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '#values')
  const outline = page.getByRole('navigation', { name: '이 장의 구성' })
  await page.evaluate(() => window.scrollBy(0, 700))
  await expect(outline).toBeVisible()
  const box = await outline.boundingBox()
  const column = await page.locator('.study-main').boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(column.x + column.width)
  await page.setViewportSize({ width: 1200, height: 900 })
  await expect(outline).toBeHidden()
})

test('on a phone the back-to-top button stays away from the text until the chapter end, then clears it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, '#values')
  await page.evaluate(() => window.scrollTo(0, 900))
  await page.waitForTimeout(400)
  // The question button is in the top bar on a phone: there at any point of the chapter, over no text.
  const ask = page.getByRole('button', { name: '질문하기' })
  await expect(ask).toBeInViewport()
  await expect(ask).toHaveCSS('opacity', '1')
  await expect(page.locator('.coms-ask-trigger')).toBeHidden()
  // Away from the eye and the pointer (transparent, not clickable) but still in the Tab order: visibility:hidden
  // used to take it out of it.
  const look = (node) => node.evaluate((el) => ({ opacity: getComputedStyle(el).opacity, pointer: getComputedStyle(el).pointerEvents }))
  const top = page.locator('.coms-to-top.is-visible')
  await expect.poll(() => look(top)).toEqual({ opacity: '0', pointer: 'none' })
  // It is reached with the Tab key (a round trip through its neighbour) and shows while focused.
  for (const button of [top]) {
    await button.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(button).toBeFocused()
    await expect.poll(() => look(button)).toEqual({ opacity: '1', pointer: 'auto' })
    // The round trip went through the footer, where the chapter end can be on screen: back to the middle of the text.
    await page.evaluate(() => window.scrollTo(0, 900))
    await button.blur()
    await expect.poll(() => look(button)).toEqual({ opacity: '0', pointer: 'none' })
  }
  await current(page).locator('.step-end').evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }))
  // toBeVisible() counts opacity 0 as visible: check that it really comes back at the chapter end.
  await expect.poll(() => look(top)).toEqual({ opacity: '1', pointer: 'auto' })
  await page.waitForTimeout(400)
  const overlaps = await page.evaluate(() => {
    const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
    const floats = [...document.querySelectorAll('.coms-ask-trigger, .coms-to-top.is-visible')].filter((n) => getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).opacity !== '0').map((n) => n.getBoundingClientRect())
    const covered = [...document.querySelectorAll('section.is-current :is(p, li, h2, h3, h4, summary, button, a, pre)')].filter((n) => n.getClientRects().length && floats.some((f) => hits(f, n.getBoundingClientRect()))).map((n) => `${n.tagName}.${n.className}`)
    return { floats: floats.length, covered }
  })
  expect(overlaps.floats).toBeGreaterThan(0)
  expect(overlaps.covered).toEqual([])
})

test('the outline marks the section whose heading has crossed 30% of the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '#values')
  await page.evaluate(() => window.scrollBy(0, 700))
  const target = current(page).locator('#val-var')
  // Put the heading of 1-2 at 25% of the viewport height (above the line): it is the marked one, not 1-1.
  await target.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight * 0.25))
  const outline = page.getByRole('navigation', { name: '이 장의 구성' })
  await expect(outline.locator('a[aria-current]')).toHaveText(/1-2/)
  // And just below the line (40%) it is still 1-1.
  await target.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight * 0.4))
  await expect(outline.locator('a[aria-current]')).toHaveText(/1-1/)
  // The line follows the viewport height: with 1-2 at 225px, a 900px window marks 1-2 (line 270px), a 600px one 1-1 (line 180px).
  await target.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 225))
  await expect(outline.locator('a[aria-current]')).toHaveText(/1-2/)
  await page.setViewportSize({ width: 1440, height: 600 })
  await expect(outline.locator('a[aria-current]')).toHaveText(/1-1/)
})
