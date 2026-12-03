// The main screens on a phone: the menu opens as a drawer, and no page scrolls sideways (wide tables scroll
// inside their own box). Screenshots in e2e/screenshots/mobile/.
import { expect, test } from '@playwright/test'
import { login, screenshots } from './helpers.js'

test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }) // no drawer animation in screenshots
const shot = screenshots('mobile/')

async function expectNoSidewaysScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

/** Open the drawer and follow a menu link. */
async function menu(page, name) {
  await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible() // the drawer closed again
}

test('the main screens work on a phone', async ({ page }) => {
  await page.goto('/login')
  await expectNoSidewaysScroll(page)
  await shot(page, 'login')

  await login(page, 'student@e2e.test')
  await expectNoSidewaysScroll(page)
  await shot(page, 'student-dashboard')
  await page.getByRole('button', { name: 'Open menu' }).click()
  await shot(page, 'student-menu')
  await page.getByRole('button', { name: 'Close menu' }).click()
  await menu(page, 'Scholarships')
  await expect(page.getByRole('heading', { name: 'Scholarship applications', level: 1 })).toBeVisible()
  await expectNoSidewaysScroll(page)
  await shot(page, 'student-scholarships')
  await page.goto('/scholarships/1/income')
  await expect(page.getByRole('navigation', { name: 'Application steps' })).toBeVisible()
  await expectNoSidewaysScroll(page)
  await shot(page, 'student-wizard')

  await login(page, 'placement@e2e.test')
  await menu(page, 'Scholarship applications')
  await expect(page.getByRole('table')).toBeVisible()
  await expectNoSidewaysScroll(page)
  await shot(page, 'placement-queue')
  await page.getByRole('table').getByRole('link').first().click()
  await expect(page.getByRole('form', { name: 'Decision' })).toBeVisible()
  await expectNoSidewaysScroll(page)
  await shot(page, 'placement-case')
  await menu(page, 'Internship reports')
  await expect(page.getByRole('heading', { name: 'Internship reports' })).toBeVisible()
  await expectNoSidewaysScroll(page)
  await shot(page, 'placement-reports')
})
