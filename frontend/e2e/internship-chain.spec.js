// The internship request chain in a real browser, one role after another, with a numbered screenshot of every
// screen in e2e/screenshots/internship/. The seed (seed_e2e) gives the student Ali Khan, enrolled in BS Computer
// Science, a DIC and a Faculty Supervisor of Computer Science; the request is made from scratch here.
import { expect, test } from '@playwright/test'
import { act, login, screenshots } from './helpers.js'

const SCAN = { name: 'signed-recommendation.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') }
const REQUEST = /INT-\d{4}-0001/
const shot = screenshots('internship/')

async function openRequest(page) {
  await page.getByRole('link', { name: 'Internship requests' }).click()
  await page.getByRole('link', { name: REQUEST }).click()
  await expect(page.getByRole('heading', { name: 'Ali Khan', level: 1 })).toBeVisible()
}

test('an internship request goes from the student to a Faculty Supervisor', async ({ page }) => {
  // ---------- 1. The student fills in the request, adds the company and submits it ----------
  await login(page, 'student@e2e.test')
  await page.getByRole('link', { name: 'Internship', exact: true }).click()
  await page.getByRole('button', { name: 'Start an internship request' }).click()
  const form = page.getByRole('form', { name: 'Internship request' })
  await expect(form.getByLabel(/^Program/)).toHaveValue(/\d+/) // prefilled from the profile
  await form.getByLabel(/^Semester/).fill('7')
  await form.getByLabel(/^Starting date/).fill('2027-01-04')
  await form.getByLabel(/^Duration/).selectOption({ label: '8 weeks' })
  await form.getByLabel(/^Mode/).selectOption({ label: 'On-site' })
  await form.getByLabel('Search companies').fill('Systems')
  await form.getByRole('button', { name: 'Search' }).click()
  await expect(form.getByText('No company found.')).toBeVisible()
  await form.getByRole('button', { name: /Add a new company/ }).click()
  await form.getByLabel(/^Company name/).fill('Systems Ltd')
  await form.getByLabel(/^Phone/).fill('042-111-797-836')
  await form.getByLabel(/^Contact person/).fill('Ms Hina Ahmed')
  await form.getByLabel(/^Address/).fill('Software Technology Park\nFerozepur Road, Lahore')
  await shot(page, 'student-request-form')
  await form.getByRole('button', { name: 'Add company' }).click()
  await expect(form.getByRole('button', { name: 'Choose another company' })).toBeVisible()
  await form.getByRole('button', { name: 'Submit to DIC' }).click()
  await expect(page.getByRole('heading', { name: REQUEST })).toBeVisible()
  await shot(page, 'student-submitted')

  // ---------- 2. The DIC returns it for a correction ----------
  await login(page, 'dic.cs@e2e.test')
  await shot(page, 'dic-dashboard')
  await page.getByRole('link', { name: 'Internship requests' }).click()
  await shot(page, 'dic-queue')
  await page.getByRole('link', { name: REQUEST }).click()
  await shot(page, 'dic-request')
  await act(page, 'Return to student', { remarks: 'The internship starts a week later, on 11 January.' })
  await expect(page.getByRole('status')).toContainText('Returned to student')

  // ---------- 3. The student corrects the date and submits again ----------
  await login(page, 'student@e2e.test')
  await page.getByRole('link', { name: 'Internship', exact: true }).click()
  await page.getByRole('link', { name: 'Make corrections' }).click()
  await expect(page.getByText(/starts a week later/)).toBeVisible()
  await shot(page, 'student-returned')
  await form.getByLabel(/^Starting date/).fill('2027-01-11')
  await form.getByLabel(/What did you change/).fill('Start date corrected to 11 January.')
  await form.getByRole('button', { name: 'Submit to DIC again' }).click()
  await expect(page.getByText('Submitted to DIC', { exact: true })).toBeVisible()

  // ---------- 4. The DIC forwards it; the Placement Office approves and records the signed letter ----------
  await login(page, 'dic.cs@e2e.test')
  await openRequest(page)
  await act(page, 'Forward to Placement Office')
  await expect(page.getByRole('status')).toContainText('Pending Placement approval')

  await login(page, 'placement@e2e.test')
  await openRequest(page)
  await shot(page, 'placement-request')
  await act(page, 'Approve', { remarks: 'Approved: Systems Ltd is a registered software house.' })
  const letter = page.getByRole('region', { name: 'Recommendation letter' })
  await expect(letter).toContainText(/ASIMS\/IRL\/INT-\d{4}-0001/)
  await letter.getByLabel(/Scan of the signed letter/).setInputFiles(SCAN)
  await letter.getByRole('button', { name: 'Record signed letter' }).click()
  await expect(letter.getByRole('button', { name: 'Open signed scan' })).toBeVisible()
  await shot(page, 'placement-letter-signed')

  // ---------- 5. The DIC assigns the Faculty Supervisor ----------
  await login(page, 'dic.cs@e2e.test')
  await openRequest(page)
  const supervisor = page.getByRole('form', { name: 'Faculty Supervisor' })
  await supervisor.getByLabel('Faculty Supervisor').selectOption({ label: 'Dr Amna Supervisor (supervisor@e2e.test)' })
  await supervisor.getByRole('button', { name: 'Assign supervisor' }).click()
  // the name is also in the list of options, so look at the panel's text
  await expect(supervisor.locator('p').filter({ hasText: 'Dr Amna Supervisor (supervisor@e2e.test)' })).toBeVisible()
  await shot(page, 'dic-supervisor-assigned')

  // ---------- 6. The student sees the letter and the supervisor; the supervisor is told ----------
  await login(page, 'student@e2e.test')
  await page.getByRole('link', { name: 'Internship', exact: true }).click()
  await page.getByRole('link', { name: 'View status' }).click()
  await expect(page.getByText('Supervisor assigned', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download signed letter' })).toBeVisible()
  await expect(page.getByText(/Dr Amna Supervisor \(supervisor@e2e.test\)/)).toBeVisible()
  await shot(page, 'student-status')

  // ---------- 7. The student joins: site supervisor, joining form, start ----------
  const site = page.getByRole('form', { name: 'Site supervisor' })
  await site.getByLabel(/^Name/).fill('Mr Bilal Ahmed')
  await site.getByLabel(/^Designation/).fill('Engineering Manager')
  await site.getByLabel(/^Email/).fill('bilal@systems.example')
  await site.getByRole('button', { name: 'Save site supervisor' }).click()
  await expect(site.getByText('Saved.')).toBeVisible()
  const joining = page.getByRole('listitem', { name: 'Joining form' })
  await joining.getByTestId('Upload Joining form').setInputFiles({ ...SCAN, name: 'joining-form.pdf' })
  await expect(joining.getByText('joining-form.pdf')).toBeVisible()
  await shot(page, 'student-joining')
  await page.getByRole('button', { name: 'Start internship' }).click()
  await expect(page.getByText('Internship in progress', { exact: true }).first()).toBeVisible()
  await shot(page, 'student-in-progress')

  // ---------- 8. The student writes the weekly log (Form E) and the first progress report (Form D) ----------
  // the internship starts in January, so its weeks are "not due yet" and folded: open them first
  await expect(page.getByText('Not due yet').first()).toBeVisible()
  await page.locator('summary', { hasText: 'Week 1' }).click()
  const week1 = page.getByRole('form', { name: 'Week 1' })
  await week1.getByLabel(/Tasks performed/).fill('Induction, set up the development environment, read the code base.')
  await week1.getByRole('button', { name: 'Submit' }).click()
  await expect(page.locator('summary', { hasText: 'Week 1' }).getByText('Waiting for review')).toBeVisible()
  await page.locator('summary', { hasText: 'Progress report 1 (week 2)' }).click()
  const report = page.getByRole('form', { name: 'Progress report 1 (week 2)' })
  await report.getByLabel(/Tasks assigned/).fill('Built the login API and its tests.')
  await report.getByLabel(/Learning experience/).fill('Django REST framework and code review.')
  await report.getByLabel(/Limitations/).fill('Slow test database at first.')
  await report.getByRole('button', { name: 'Submit' }).click()
  await expect(page.locator('summary', { hasText: 'Progress report 1' }).getByText('Waiting for review')).toBeVisible()
  await shot(page, 'student-log-and-report')

  await login(page, 'supervisor@e2e.test')
  await page.goto('/notifications')
  await expect(page.getByText('You are the Faculty Supervisor of Ali Khan')).toBeVisible()
  await expect(page.getByText('Ali Khan has started the internship')).toBeVisible()
  await shot(page, 'supervisor-notification')

  // ---------- 9. The Faculty Supervisor reviews: week 1 needs revision, progress report 1 accepted ----------
  await page.goto('/dashboard')
  await page.getByRole('link', { name: 'Internship requests' }).click()
  await expect(page.getByRole('link', { name: REQUEST })).toBeVisible()
  await shot(page, 'supervisor-queue')
  await page.getByRole('link', { name: REQUEST }).click()
  const week1Review = page.getByRole('group', { name: 'Review Week 1' })
  await week1Review.getByLabel(/Remarks/).fill('Name the tools you set up.')
  await week1Review.getByRole('button', { name: 'Needs revision' }).click()
  await expect(page.locator('summary', { hasText: 'Week 1' }).getByText('Needs revision')).toBeVisible()
  await page.getByRole('group', { name: 'Review Progress report 1 (week 2)' }).getByRole('button', { name: 'Accept' }).click()
  await expect(page.locator('summary', { hasText: 'Progress report 1' }).getByText('Accepted')).toBeVisible()
  await shot(page, 'supervisor-reviewed')
})
