import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { autoDriveModals, mockAdminApis } from './visualSupport.js'

async function openAppendix(page, { text = '제 1 장 총칙', documentStatus = 200 } = {}) {
  const calls = { documents: 0, saved: [] }
  await mockAdminApis(page)
  await autoDriveModals(page)
  await page.route('**/api/admin/club-appendix', (route) => {
    calls.documents += 1
    return documentStatus === 200
      ? route.fulfill({ contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', body: 'fake-docx' })
      : route.fulfill({ status: documentStatus, json: { message: '문서를 만들지 못했습니다.' } })
  })
  await page.route('**/api/admin/club-appendix/bylaws', (route) => {
    if (route.request().method() === 'PUT') calls.saved.push(route.request().postDataJSON())
    return route.fulfill({ json: route.request().method() === 'PUT' ? route.request().postDataJSON() : { text } })
  })
  await page.goto('/admin?tab=club-appendix')
  await expect(page.getByRole('heading', { name: '회지 부록' })).toBeVisible()
  return calls
}

test('the president downloads the appendix after the personal-data warning', async ({ page }) => {
  const calls = await openAppendix(page)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '부록 문서 만들기' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^COMs-부록-\d{4}\.docx$/)
  expect(await readFile(await download.path(), 'utf8')).toBe('fake-docx')
  expect(calls.documents).toBe(1)
  expect(await page.evaluate(() => window.__modalPromptMessages[0])).toContain('개인정보')
})

test('bylaws are edited and saved, and unsaved edits are called out', async ({ page }) => {
  const calls = await openAppendix(page)
  const field = page.getByRole('textbox', { name: '회칙' })
  await expect(field).toHaveValue('제 1 장 총칙')
  await expect(page.getByRole('button', { name: '회칙 저장' })).toBeDisabled()
  await field.fill('제 1 장 총칙\n제 1 조')
  await expect(page.getByText('저장하지 않은 회칙 수정은 문서에 들어가지 않습니다.')).toBeVisible()
  await page.getByRole('button', { name: '회칙 저장' }).click()
  await expect(page.getByText('회칙을 저장했습니다.')).toBeVisible()
  expect(calls.saved).toEqual([{ text: '제 1 장 총칙\n제 1 조' }])
  await expect(page.getByRole('button', { name: '회칙 저장' })).toBeDisabled()
})

test('an empty bylaws text and a failed document are both reported', async ({ page }) => {
  await openAppendix(page, { text: '', documentStatus: 500 })
  await expect(page.getByText('저장된 회칙이 없어 회칙 없이 만들어집니다.')).toBeVisible()
  await page.getByRole('button', { name: '부록 문서 만들기' }).click()
  await expect(page.getByRole('region', { name: '회지 부록' }).getByRole('alert')).toBeVisible()
  await expect(page.getByRole('button', { name: '부록 문서 만들기' })).toBeEnabled()
})
