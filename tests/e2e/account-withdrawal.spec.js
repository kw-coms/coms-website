import { expect, test } from '@playwright/test'
import { mockAdminApis } from './visualSupport.js'

// Set WITHDRAW_SHOTS to a folder to also save screenshots of the section and the open dialog.
const shots = process.env.WITHDRAW_SHOTS

for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  test(`${label}: leaving keeps the dialog open on a refusal, then ends the session and goes home`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockAdminApis(page)
    const answers = [
      { status: 409, json: { message: '마지막 관리자는 탈퇴할 수 없습니다.' } },
      { status: 204 },
    ]
    let deletes = 0
    await page.route('**/api/auth/me', (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback()
      deletes += 1
      return route.fulfill(answers.shift())
    })

    await page.goto('/settings')
    const section = page.locator('details#settings-withdraw')
    await section.locator('summary').scrollIntoViewIfNeeded()
    if ((await section.getAttribute('open')) === null) await section.locator('summary').click()
    await section.scrollIntoViewIfNeeded()
    if (shots) await section.screenshot({ path: `${shots}/section-${viewport.width}.png` })

    const trigger = section.getByRole('button', { name: '회원 탈퇴' })
    expect((await trigger.boundingBox()).height).toBeGreaterThanOrEqual(44)
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: '정말 탈퇴할까요?' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused()
    if (shots) await page.screenshot({ path: `${shots}/dialog-${viewport.width}.png` })

    await dialog.getByRole('button', { name: '탈퇴하기' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('마지막 관리자는 탈퇴할 수 없습니다.')
    await expect(page).toHaveURL(/\/settings/)
    if (shots) await page.screenshot({ path: `${shots}/dialog-error-${viewport.width}.png` })

    // Keyboard only: focus is back on the confirm button after the refusal, Enter sends it again.
    await expect(dialog.getByRole('button', { name: '탈퇴하기' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByText('회원 탈퇴가 완료되었습니다')).toBeVisible()
    expect(deletes).toBe(2)
  })
}
