// The white-and-blue theme holds on every screen even when the device asks for dark mode. Screenshots in
// e2e/screenshots/theme/.
import { expect, test } from '@playwright/test'
import { login, menu, screenshots } from './helpers.js'

test.use({ colorScheme: 'dark' })
const shot = screenshots('theme/')

const WHITE = 'rgb(255, 255, 255)'
const PAGE = 'rgb(247, 249, 252)' // #F7F9FC
const TEXT = 'rgb(31, 41, 55)' // #1F2937

const style = (locator, property) => locator.first().evaluate((el, p) => getComputedStyle(el)[p], property)

test('every screen stays white and blue on a device set to dark mode', async ({ page }) => {
  await page.goto('/login')
  await expect(page.locator('.auth-card')).toBeVisible()
  expect(await style(page.locator('body'), 'backgroundColor')).toBe(PAGE)
  expect(await style(page.locator('.auth-card'), 'backgroundColor')).toBe(WHITE)
  expect(await style(page.getByLabel('Email'), 'backgroundColor')).toBe(WHITE)
  await shot(page, 'login')

  await login(page, 'placement@e2e.test')
  for (const part of ['.sidebar', '.topbar', '.panel']) {
    expect(await style(page.locator(part), 'backgroundColor'), part).toBe(WHITE)
  }
  expect(await style(page.getByRole('heading', { level: 1 }), 'color')).toBe(TEXT)
  // the active menu item is marked in university blue
  const active = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' })
  expect(await style(active, 'color')).toBe('rgb(26, 111, 160)') // #1A6FA0
  await shot(page, 'placement-dashboard')

  await menu(page, 'Scholarship applications')
  await expect(page.getByRole('table')).toBeVisible()
  expect(await style(page.locator('.table-scroll'), 'backgroundColor')).toBe(WHITE)
  expect(await style(page.locator('.list-table thead th'), 'color')).toBe('rgb(100, 116, 139)') // #64748B
  await shot(page, 'placement-queue')

  await login(page, 'student@e2e.test')
  await menu(page, 'Internship')
  await expect(page.getByRole('heading', { name: 'Internship requests', level: 1 })).toBeVisible()
  expect(await style(page.locator('main'), 'color')).toBe(TEXT)
  await shot(page, 'student-internship')
})
