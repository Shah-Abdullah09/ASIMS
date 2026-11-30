// The whole internship chain in a real browser, one role after another, with a numbered screenshot of every
// screen in e2e/screenshots/internship/. The seed (seed_e2e) gives the student Ali Khan, enrolled in BS Computer
// Science, a DIC and a Faculty Supervisor of Computer Science; the request is made from scratch here.
import { expect, test } from '@playwright/test'
import { act, login, screenshots } from './helpers.js'

const SCAN = { name: 'signed-recommendation.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') }
const REQUEST = /INT-\d{4}-0001/
const shot = screenshots('internship/')

/** The folded line of a log week or progress report, by its exact title (e.g. "Week 2"). */
const summary = (page, title) => page.locator('summary').filter({ has: page.getByText(title, { exact: true }) })

async function openRequest(page) {
  await page.getByRole('link', { name: 'Internship requests' }).click()
  await page.getByRole('link', { name: REQUEST }).click()
  await expect(page.getByRole('heading', { name: 'Ali Khan', level: 1 })).toBeVisible()
}

test('an internship goes from the request to completion', async ({ page }) => {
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

  // ---------- 10. The student revises week 1, writes the rest, uploads the final documents and submits ----------
  await login(page, 'student@e2e.test')
  await page.getByRole('link', { name: 'Internship', exact: true }).click()
  await page.getByRole('link', { name: 'View status' }).click()
  const revise = page.getByRole('form', { name: 'Week 1' })
  await revise.getByLabel(/Tasks performed/).fill('Induction; set up Git, Docker and the Python environment.')
  await revise.getByRole('button', { name: 'Save changes' }).click()
  await expect(summary(page, 'Week 1').getByText('Waiting for review')).toBeVisible()
  for (let week = 2; week <= 8; week += 1) {
    await summary(page, `Week ${week}`).click()
    const form = page.getByRole('form', { name: `Week ${week}` })
    await form.getByLabel(/Tasks performed/).fill(`Week ${week}: features, tests and code review.`)
    await form.getByRole('button', { name: 'Submit' }).click()
    await expect(summary(page, `Week ${week}`).getByText('Waiting for review')).toBeVisible()
  }
  for (const [number, week] of [[2, 4], [3, 8]]) {
    await page.locator('summary', { hasText: `Progress report ${number} (week ${week})` }).click()
    const form = page.getByRole('form', { name: `Progress report ${number} (week ${week})` })
    await form.getByLabel(/Tasks assigned/).fill('Built and tested the reports module.')
    await form.getByLabel(/Learning experience/).fill('Working with real users and deadlines.')
    await form.getByLabel(/Limitations/).fill('None worth noting.')
    await form.getByRole('button', { name: 'Submit' }).click()
    await expect(page.locator('summary', { hasText: `Progress report ${number}` }).getByText('Waiting for review'))
      .toBeVisible()
  }
  for (const [label, file] of [['Acceptance / confirmation letter', 'acceptance-letter.pdf'],
    ['Final internship report', 'final-report.pdf'], ['Completion certificate', 'completion-certificate.pdf']]) {
    const row = page.getByRole('listitem', { name: label })
    await row.getByTestId(`Upload ${label}`).setInputFiles({ ...SCAN, name: file })
    await expect(row.getByText(file)).toBeVisible()
  }
  await page.getByRole('button', { name: 'Submit final work' }).click()
  await expect(page.getByText('Under Faculty Review', { exact: true }).first()).toBeVisible()
  await shot(page, 'student-final-submitted')

  // ---------- 11. The Faculty Supervisor accepts the work, enters Form C and the marks, and grades ----------
  await login(page, 'supervisor@e2e.test')
  await page.getByRole('link', { name: 'Internship requests' }).click()
  await page.getByRole('link', { name: REQUEST }).click()
  const waiting = page.getByRole('group', { name: /^Review / })
  await expect(waiting).toHaveCount(10) // weeks 1 (revised) to 8 and progress reports 2 and 3
  for (let left = 10; left > 0; left -= 1) {
    await waiting.first().getByRole('button', { name: 'Accept' }).click()
    await expect(waiting).toHaveCount(left - 1)
  }
  const evaluation = page.getByRole('form', { name: 'Evaluation' })
  for (let i = 1; i <= 9; i += 1) await evaluation.getByLabel(new RegExp(`^${i}\\. `)).selectOption('4')
  await evaluation.getByLabel(/^Forms D and E/).fill('18')
  await evaluation.getByLabel(/^Final report/).fill('25')
  await evaluation.getByLabel(/^Presentation/).fill('17')
  await evaluation.getByTestId('Upload signed Form C').setInputFiles({ ...SCAN, name: 'form-c-signed.pdf' })
  await expect(evaluation.getByText('form-c-signed.pdf')).toBeVisible()
  await evaluation.getByRole('button', { name: 'Save evaluation' }).click()
  await expect(evaluation.getByText('84.0 / 100')).toBeVisible()
  await shot(page, 'supervisor-evaluation')
  await act(page, 'Submit evaluation and grade')
  await expect(page.getByRole('status')).toContainText('Under DIC Verification')

  // ---------- 12. The DIC verifies; the Placement Office checks every document and completes ----------
  await login(page, 'dic.cs@e2e.test')
  await openRequest(page)
  await expect(page.getByRole('region', { name: 'Evaluation' })).toContainText('A-')
  await act(page, 'Verify and forward to Placement Office')
  await expect(page.getByRole('status')).toContainText('Under Placement Verification')

  await login(page, 'placement@e2e.test')
  await openRequest(page)
  const checks = page.getByRole('group', { name: /^Check / })
  await expect(checks).toHaveCount(5)
  for (let i = 0; i < 5; i += 1) {
    await checks.nth(i).getByRole('button', { name: 'Verified' }).click()
    await expect(page.locator('.chip-verified')).toHaveCount(i + 1)
  }
  await shot(page, 'placement-documents-verified')
  await act(page, 'Mark internship completed')
  await expect(page.getByRole('status')).toContainText('Completed')

  // ---------- 13. The student sees the result ----------
  await login(page, 'student@e2e.test')
  await page.getByRole('link', { name: 'Internship', exact: true }).click()
  await page.getByRole('link', { name: 'View status' }).click()
  const result = page.getByRole('region', { name: 'Result' })
  await expect(result.getByText('84.0 / 100')).toBeVisible()
  await expect(result.getByText('A-', { exact: true })).toBeVisible()
  await expect(result.getByRole('button', { name: 'Download completion summary' })).toBeVisible()
  await shot(page, 'student-completed')

  // ---------- 14. The Placement Office's dashboard, reports and company list ----------
  await login(page, 'placement@e2e.test')
  await expect(page.getByRole('list', { name: 'Internship work' })).toBeVisible()
  await shot(page, 'placement-dashboard')
  await page.getByRole('link', { name: 'Internship reports' }).click()
  await expect(page.getByRole('region', { name: 'Grades of completed internships' }).getByText('A-')).toBeVisible()
  await expect(page.getByText('84.0 / 100')).toBeVisible()
  await shot(page, 'placement-reports')
  await page.goto('/internships/companies')
  await expect(page.getByRole('listitem', { name: 'Systems Ltd' })).toContainText('1 internship(s)')
  await shot(page, 'placement-companies')
})
