import { expect, test } from '@playwright/test'
import { mockAdminApis } from './visualSupport.js'

// Set WITHDRAW_SHOTS to a folder to also save screenshots of the section and the open dialog.
const shots = process.env.WITHDRAW_SHOTS

for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  test(`${label}: a wrong password keeps the dialog open, then ends the session and goes home`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockAdminApis(page)
    const answers = [
      { status: 401, json: { message: '현재 비밀번호가 올바르지 않습니다.' } },
      { status: 204 },
    ]
    const bodies = []
    await page.route('**/api/auth/me', (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback()
      bodies.push(route.request().postDataJSON())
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
    const field = dialog.getByLabel('현재 비밀번호')
    await expect(field).toBeFocused()
    await expect(dialog.getByRole('button', { name: '탈퇴하기' })).toBeDisabled()
    if (shots) await page.screenshot({ path: `${shots}/dialog-${viewport.width}.png` })

    // Keyboard only: type the password, Enter sends it.
    await page.keyboard.type('Wrong!2345')
    await page.keyboard.press('Enter')
    await expect(dialog.getByRole('alert')).toHaveText('현재 비밀번호가 올바르지 않습니다.')
    await expect(page).toHaveURL(/\/settings/)
    await expect(field).toHaveValue('')
    await expect(field).toBeFocused()
    if (shots) await page.screenshot({ path: `${shots}/dialog-error-${viewport.width}.png` })

    await page.keyboard.type('Current!234')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByText('회원 탈퇴가 완료되었습니다')).toBeVisible()
    expect(bodies).toEqual([{ currentPassword: 'Wrong!2345' }, { currentPassword: 'Current!234' }])
  })
}
