// Steps shared by the end-to-end tests: signing in, numbered screenshots and taking a Decision action.
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { expect } from '@playwright/test'

export const PASSWORD = 'E2e-Test-Passw0rd!'

/** A screenshot function for one test: numbered files in e2e/screenshots/<folder>, replacing the last run's. */
export function screenshots(folder = '') {
  const dir = new URL(`./screenshots/${folder}`, import.meta.url)
  mkdirSync(dir, { recursive: true })
  for (const name of readdirSync(dir)) if (name.endsWith('.png')) rmSync(new URL(name, dir))
  let number = 0
  return async (page, name) => {
    number += 1
    const file = `${String(number).padStart(2, '0')}-${name}.png`
    await page.screenshot({ path: new URL(file, dir).pathname.replace(/^\/([A-Za-z]:)/, '$1'), fullPage: true })
  }
}

export async function login(page, email) {
  await page.goto('/login')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  // a busy machine can take a while to sign in and load the dashboard
  await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible({ timeout: 30_000 })
}

/** Open a page from the sidebar menu by its exact name. */
export async function menu(page, name) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click()
}

/** Choose an action in the Decision box, with optional remarks and scholarship percentage, and take it. */
export async function act(page, action, { remarks = '', percentage } = {}) {
  const panel = page.getByRole('form', { name: 'Decision' })
  await panel.getByLabel('Action').selectOption({ label: action })
  if (percentage !== undefined) await panel.getByLabel(/Scholarship percentage/).fill(String(percentage))
  if (remarks) await panel.getByLabel(/Remarks/).fill(remarks)
  await panel.getByRole('button', { name: action }).click()
}
