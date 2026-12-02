import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../App.jsx'
import { AuthProvider } from '../AuthContext.jsx'
import { addDays, todayIso } from '../common/dates.js'

const STUDENT = { id: 1, full_name: 'Ali Khan', role: 'student', email: 'ali@students.au.edu.pk', department: 5, program: 7 }
const COMPANY = { id: 3, name: 'Systems Ltd', address: 'Software Technology Park\nLahore', contact_person: '',
  contact_email: '', contact_phone: '042-111' }
const DRAFT = { id: 9, reference: 'INT-2026-0009', status: 'draft', status_label: 'Draft', program: 7,
  program_name: 'BS Computer Science', semester: null, company: null, company_detail: null, start_date: null,
  duration_weeks: null, end_date: null, mode: '', supervisor_name: null, supervisor_email: null, letter: null,
  site_supervisor_name: '', site_supervisor_designation: '', site_supervisor_email: '', site_supervisor_phone: '',
  documents: [], activity_log: [], progress_reports: [], progress_weeks: [], schedule: [], forms: [],
  evaluation: null, summary_url: null, submitted_at: null, status_history: [] }
const history = (action, from, to, remarks = '', role = 'Student') => ({ action, from_status: from, to_status: to,
  remarks, changed_by: 'X', changed_by_role: role, changed_at: '2026-11-20T10:00:00Z' })

let calls
let me
function mockApi(routes, user = STUDENT) {
  me = user
  calls = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body // JSON or an upload form
    calls.push({ method, url, body })
    const hit = routes.find(([m, part]) => m === method && url.includes(part))
    let data = {}
    let status = method === 'POST' ? 201 : 200
    if (hit) [data, status] = [hit[2](body, url), hit[3] ?? status] // a fourth item: an error status
    else if (url.includes('/auth/me/')) data = me
    else if (url.includes('/notifications/')) data = { count: 0, unread: 0, results: [] }
    return { ok: status < 400, status, json: async () => data }
  })
}

function renderAt(path) {
  localStorage.setItem('asims_tokens', JSON.stringify({ access: 'a', refresh: 'r' }))
  return render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>)
}

/** A link in the sidebar menu, once the signed-in user has loaded. */
const menuLink = async (name) => within(await screen.findByRole('navigation', { name: 'Main' }, { timeout: 4000 }))
  .getByRole('link', { name })

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('a student starts a request, adds the company and submits it to the DIC', async () => {
  let saved = DRAFT
  mockApi([
    ['GET', '/internships/requests/9/', () => saved],
    ['GET', '/internships/requests/', () => ({ count: 0, results: [] })],
    ['POST', '/internships/requests/9/submit/', () => ({ ...saved, status: 'dic_review' })],
    ['POST', '/internships/requests/', () => DRAFT],
    ['PATCH', '/internships/requests/9/', (body) => (saved = { ...DRAFT, ...body, company_detail: COMPANY })],
    ['GET', '/programs/', () => [{ id: 7, name: 'BS Computer Science' }]],
    ['GET', '/internships/companies/', () => []],
    ['POST', '/internships/companies/', (body) => ({ id: 3, ...body })],
  ])
  renderAt('/internships')
  await userEvent.click(await screen.findByRole('button', { name: 'Start an internship request' }, { timeout: 4000 }))
  const form = await screen.findByRole('form', { name: 'Internship request' })
  expect(await within(form).findByRole('option', { name: 'BS Computer Science' })).toBeInTheDocument()
  expect(within(form).getByLabelText(/Program/)).toHaveValue('7') // prefilled from the profile

  await userEvent.type(within(form).getByLabelText(/Semester/), '7')
  await userEvent.type(within(form).getByLabelText(/Starting date/), '2026-12-01')
  await userEvent.selectOptions(within(form).getByLabelText(/Duration/), '8')
  await userEvent.selectOptions(within(form).getByLabelText(/Mode/), 'on_site')
  await userEvent.type(within(form).getByLabelText('Search companies'), 'Systems')
  await userEvent.click(within(form).getByRole('button', { name: 'Search' }))
  expect(await within(form).findByText('No company found.')).toBeInTheDocument()
  await userEvent.click(within(form).getByRole('button', { name: /Add a new company/ }))
  await userEvent.type(within(form).getByLabelText(/Company name/), 'Systems Ltd')
  await userEvent.type(within(form).getByLabelText(/Phone/), '042-111')
  await userEvent.type(within(form).getByLabelText(/Address/), 'Lahore')
  await userEvent.click(within(form).getByRole('button', { name: 'Add company' }))
  expect(await within(form).findByRole('button', { name: 'Choose another company' })).toBeInTheDocument()

  await userEvent.click(within(form).getByRole('button', { name: 'Submit to DIC' }))
  expect(calls.find((c) => c.method === 'PATCH').body).toEqual({ program: 7, semester: 7, company: 3,
    start_date: '2026-12-01', duration_weeks: 8, mode: 'on_site' })
  expect(calls.some((c) => c.method === 'POST' && c.url.includes('/9/submit/'))).toBe(true)
  expect(await screen.findByRole('heading', { name: 'Internship INT-2026-0009' })).toBeInTheDocument()
}, 15_000) // types into many fields, which takes a few seconds

test('a returned request shows why and is submitted again with a note', async () => {
  const returned = { ...DRAFT, status: 'returned', semester: 7, company: 3, company_detail: COMPANY,
    start_date: '2026-12-01', duration_weeks: 8, mode: 'on_site',
    status_history: [history('submit', 'draft', 'dic_review'), history('return', 'dic_review', 'returned', 'Wrong start date.', 'DIC')] }
  mockApi([
    ['GET', '/internships/requests/9/', () => returned],
    ['PATCH', '/internships/requests/9/', () => returned],
    ['POST', '/internships/requests/9/submit/', () => ({ ...returned, status: 'dic_review' })],
    ['GET', '/programs/', () => [{ id: 7, name: 'BS Computer Science' }]],
  ])
  renderAt('/internships/9/edit')
  expect(await screen.findByText(/Wrong start date\./, {}, { timeout: 4000 })).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText(/What did you change/), 'Fixed the date.')
  await userEvent.click(screen.getByRole('button', { name: 'Submit to DIC again' }))
  expect(calls.find((c) => c.url.includes('/submit/')).body).toEqual({ remarks: 'Fixed the date.' })
})

test('the status page shows the letter, the supervisor, the progress and the timeline', async () => {
  const assigned = { ...DRAFT, status: 'supervisor_assigned', semester: 7, company: 3, company_detail: COMPANY,
    start_date: '2026-12-01', end_date: '2027-01-26', duration_weeks: 8, mode: 'remote',
    supervisor_name: 'Dr Amna', supervisor_email: 'amna@au.edu.pk', submitted_at: '2026-11-20T10:00:00Z',
    letter: { reference: 'ASIMS/IRL/INT-2026-0009', issued_on: '2026-11-21', signed_issued_on: null,
      signed_copy: false, download_url: '/api/v1/internships/letters/9/' },
    status_history: [history('submit', 'draft', 'dic_review'), history('forward', 'dic_review', 'placement_approval', '', 'DIC'),
      history('approve', 'placement_approval', 'approved', '', 'Placement Officer'),
      history('assign_supervisor', 'approved', 'supervisor_assigned', 'Faculty Supervisor: Dr Amna', 'DIC')] }
  mockApi([['GET', '/internships/requests/9/', () => assigned]])
  renderAt('/internships/9')
  const letter = await screen.findByRole('region', { name: 'Recommendation letter' }, { timeout: 4000 })
  expect(within(letter).getByText(/ASIMS\/IRL\/INT-2026-0009/)).toBeInTheDocument()
  expect(within(letter).getByRole('button', { name: 'Download letter' })).toBeInTheDocument()
  expect(screen.getByText(/Dr Amna \(amna@au.edu.pk\)/)).toBeInTheDocument()
  expect(screen.getByText('Remote')).toBeInTheDocument()
  const progress = screen.getByRole('list', { name: 'Approval stages' })
  expect(within(progress).getByText('Supervisor assigned')).toHaveAttribute('aria-current', 'step')
  expect(screen.getByText('Faculty Supervisor assigned by DIC')).toBeInTheDocument()
})

test('students see the internship link on the dashboard', async () => {
  mockApi([])
  renderAt('/dashboard')
  expect(await screen.findByRole('link', { name: 'Internship' }, { timeout: 4000 })).toHaveAttribute('href', '/internships')
})


// ---------- staff ----------

const DIC = { id: 20, full_name: 'Dr Kamran', role: 'dic', email: 'dic@au.edu.pk', department: 5 }
const PLACEMENT = { id: 21, full_name: 'Sana Placement', role: 'placement_officer', email: 'po@au.edu.pk' }
const SUBMITTED = { ...DRAFT, status: 'dic_review', semester: 7, company: 3, company_detail: COMPANY,
  start_date: '2026-12-01', end_date: '2027-01-26', duration_weeks: 8, mode: 'on_site', supervisor: null,
  submitted_at: '2026-11-20T10:00:00Z', student_name: 'Ali Khan', student_email: 'ali@students.au.edu.pk',
  registration_id: '233585', department_name: 'Computer Science', status_history: [history('submit', 'draft', 'dic_review')],
  available_actions: [{ action: 'forward', label: 'Forward to Placement Office', to_status: 'placement_approval', remarks_required: false },
    { action: 'return', label: 'Return to student', to_status: 'returned', remarks_required: true }] }
const LETTER = { reference: 'ASIMS/IRL/INT-2026-0009', issued_on: '2026-11-21', signed_issued_on: null, signed_copy: false,
  download_url: '/api/v1/internships/letters/9/', generated_url: '/api/v1/internships/letters/9/?version=generated',
  signed_scan_name: '' }

test('the DIC sees the queue and forwards a request', async () => {
  mockApi([
    ['GET', '/internships/review/requests/9/', () => SUBMITTED],
    ['GET', '/internships/review/requests/', () => ({ count: 1, next: null, previous: null, results: [{ id: 9,
      reference: 'INT-2026-0009', status: 'dic_review', student_name: 'Ali Khan', registration_id: '233585',
      department_name: 'Computer Science', company_name: 'Systems Ltd', start_date: '2026-12-01', submitted_at: '2026-11-20T10:00:00Z' }] })],
    ['POST', '/internships/review/requests/9/actions/', () => ({ ...SUBMITTED, status: 'placement_approval', available_actions: [] })],
  ], DIC)
  renderAt('/dashboard')
  await userEvent.click(await menuLink('Internship requests'))
  await userEvent.click(await screen.findByRole('link', { name: 'INT-2026-0009' }))
  const decision = await screen.findByRole('form', { name: 'Decision' })
  expect(screen.getByText('Systems Ltd')).toBeInTheDocument()
  await userEvent.selectOptions(within(decision).getByLabelText('Action'), 'forward')
  await userEvent.click(within(decision).getByRole('button', { name: 'Forward to Placement Office' }))
  expect(await within(decision).findByRole('status')).toHaveTextContent('now at "Pending Placement approval"')
  expect(calls.find((c) => c.method === 'POST').body).toEqual({ action: 'forward', remarks: '' })
})

test('the DIC assigns a Faculty Supervisor once the letter is issued', async () => {
  const approved = { ...SUBMITTED, status: 'approved', letter: LETTER, available_actions: [
    { action: 'assign_supervisor', label: 'Assign supervisor', to_status: 'supervisor_assigned', remarks_required: false }] }
  mockApi([
    ['GET', '/internships/review/requests/9/', () => approved],
    ['GET', '/internships/supervisors/', () => [{ id: 30, full_name: 'Dr Amna', email: 'amna@au.edu.pk' }]],
    ['POST', '/internships/review/requests/9/supervisor/', () => ({ ...approved, status: 'supervisor_assigned',
      supervisor: 30, supervisor_name: 'Dr Amna', supervisor_email: 'amna@au.edu.pk', available_actions: [] })],
  ], DIC)
  renderAt('/internships/review/9')
  const panel = await screen.findByRole('form', { name: 'Faculty Supervisor' }, { timeout: 4000 })
  expect(screen.getByRole('form', { name: 'Decision' })).toHaveTextContent('You have no action at this stage.')
  await within(panel).findByRole('option', { name: 'Dr Amna (amna@au.edu.pk)' }) // the list loads after the panel
  await userEvent.selectOptions(within(panel).getByLabelText('Faculty Supervisor'), '30')
  await userEvent.click(within(panel).getByRole('button', { name: 'Assign supervisor' }))
  expect(calls.find((c) => c.method === 'POST').body).toEqual({ supervisor: 30 })
  expect(await screen.findByText('Dr Amna (amna@au.edu.pk)', { selector: 'p' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Change supervisor' })).toBeDisabled()
  expect(screen.queryByRole('form', { name: 'Signed recommendation letter' })).not.toBeInTheDocument() // Placement only
})

test('Placement records the signed letter and can regenerate it before', async () => {
  const approved = { ...SUBMITTED, status: 'approved', letter: LETTER, available_actions: [] }
  mockApi([
    ['GET', '/internships/review/requests/9/', () => approved],
    ['POST', '/internships/review/requests/9/letter/regenerate/', () => approved],
    ['POST', '/internships/review/requests/9/letter/signed/', () => ({ ...approved,
      letter: { ...LETTER, signed_issued_on: '2026-11-22' } })],
  ], PLACEMENT)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  renderAt('/internships/review/9')
  await userEvent.click(await screen.findByRole('button', { name: 'Regenerate letter' }, { timeout: 4000 }))
  expect(calls.some((c) => c.url.includes('/letter/regenerate/'))).toBe(true)
  const signed = screen.getByRole('form', { name: 'Signed recommendation letter' })
  await userEvent.click(within(signed).getByRole('button', { name: 'Record signed letter' }))
  expect(await screen.findByText('Saved.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Regenerate letter' })).not.toBeInTheDocument()
  expect(screen.queryByRole('form', { name: 'Faculty Supervisor' })).not.toBeInTheDocument() // the DIC's job
})


test('the student records the site supervisor, uploads the joining form and starts the internship', async () => {
  const assigned = { ...DRAFT, status: 'supervisor_assigned', semester: 7, company: 3, company_detail: COMPANY,
    start_date: '2026-12-01', duration_weeks: 8, mode: 'on_site', supervisor_name: 'Dr Amna',
    supervisor_email: 'amna@au.edu.pk', status_history: [history('submit', 'draft', 'dic_review')] }
  let current = assigned
  mockApi([
    ['GET', '/internships/requests/9/', () => current],
    ['POST', '/internships/requests/9/site-supervisor/', (body) => (current = { ...current, ...body })],
    ['POST', '/internships/requests/9/documents/', () => (current = { ...current, documents: [{ id: 1,
      kind: 'joining_form', kind_label: 'Joining form', original_name: 'joining.pdf', size: 2048,
      uploaded_at: '2026-12-01T09:00:00Z', download_url: '/api/v1/internships/documents/1/' }] })],
    ['POST', '/internships/requests/9/start/', () => (current = { ...current, status: 'in_progress' })],
  ])
  renderAt('/internships/9')
  const site = await screen.findByRole('form', { name: 'Site supervisor' }, { timeout: 4000 })
  await userEvent.type(within(site).getByLabelText(/^Name/), 'Mr Bilal Ahmed')
  await userEvent.type(within(site).getByLabelText(/^Designation/), 'Engineering Manager')
  await userEvent.type(within(site).getByLabelText(/^Phone/), '0300-1234567')
  await userEvent.click(within(site).getByRole('button', { name: 'Save site supervisor' }))
  expect(calls.find((c) => c.url.includes('/site-supervisor/')).body).toEqual({ site_supervisor_name: 'Mr Bilal Ahmed',
    site_supervisor_designation: 'Engineering Manager', site_supervisor_email: '', site_supervisor_phone: '0300-1234567' })

  const joining = screen.getByRole('listitem', { name: 'Joining form' })
  await userEvent.upload(within(joining).getByTestId('Upload Joining form'),
    new File(['%PDF-1.4'], 'joining.pdf', { type: 'application/pdf' }))
  expect(await within(joining).findByText('joining.pdf')).toBeInTheDocument()
  const sent = calls.find((c) => c.url.includes('/documents/')).body
  expect(sent.get('kind')).toBe('joining_form')

  await userEvent.click(screen.getByRole('button', { name: 'Start internship' }))
  expect(await screen.findByText('Internship in progress', { selector: '.chip' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start internship' })).not.toBeInTheDocument()
}, 15_000)


test('during the internship the student writes the weekly log and a progress report', async () => {
  const inProgress = { ...DRAFT, status: 'in_progress', semester: 7, company: 3, company_detail: COMPANY,
    start_date: addDays(todayIso(), -15), duration_weeks: 6, mode: 'on_site', progress_weeks: [2, 4, 6],
    activity_log: [{ id: 5, week: 1, tasks: 'Induction.', review_status: 'needs_revision',
      review_status_label: 'Needs revision', review_remarks: 'Name the tools you used.', reviewed_by: 'Dr Amna',
      updated_at: '2026-12-08T09:00:00Z' }],
    schedule: [{ key: 'week-2', title: 'Activity log, week 2', due_on: '2026-12-21', done: false, overdue: true }] }
  mockApi([
    ['GET', '/internships/requests/9/', () => inProgress],
    ['POST', '/internships/requests/9/activity-log/', () => inProgress],
    ['POST', '/internships/requests/9/progress-reports/', () => inProgress],
  ])
  renderAt('/internships/9')
  const week1 = await screen.findByRole('form', { name: 'Week 1' }, { timeout: 4000 })
  expect(within(week1).getByText('Dr Amna: Name the tools you used.')).toBeInTheDocument()
  // weeks 1-3 have started: open; weeks 4-6 are not due yet: folded to one line
  const isOpen = (title) => screen.getByText(title, { selector: 'summary strong' }).closest('details').open
  expect([1, 2, 3, 4, 5, 6].map((w) => isOpen(`Week ${w}`))).toEqual([true, true, true, false, false, false])
  expect(screen.getAllByText('Not due yet')).toHaveLength(5) // weeks 4-6, progress reports 2 and 3 (weeks 4, 6)
  expect(isOpen('Progress report 1 (week 2)')).toBe(true)
  const week2 = screen.getByText('Week 2', { selector: 'summary strong' }).closest('summary')
  expect(within(week2).getByText('Overdue')).toBeInTheDocument()
  expect(within(week2).getByText('due 21 Dec 2026')).toBeInTheDocument()
  await userEvent.clear(within(week1).getByLabelText(/Tasks performed/))
  await userEvent.type(within(week1).getByLabelText(/Tasks performed/), 'Induction; Git and Docker.')
  await userEvent.click(within(week1).getByRole('button', { name: 'Save changes' }))
  expect(calls.find((c) => c.url.includes('/activity-log/')).body).toEqual({ week: 1, tasks: 'Induction; Git and Docker.' })

  const report = screen.getByRole('form', { name: 'Progress report 1 (week 2)' })
  await userEvent.type(within(report).getByLabelText(/Tasks assigned/), 'Login API.')
  await userEvent.type(within(report).getByLabelText(/Learning experience/), 'DRF.')
  await userEvent.type(within(report).getByLabelText(/Limitations/), 'None.')
  await userEvent.click(within(report).getByRole('button', { name: 'Submit' }))
  expect(calls.find((c) => c.url.includes('/progress-reports/')).body).toEqual({ number: 1,
    tasks_performed: 'Login API.', learning_experience: 'DRF.', challenges: 'None.' })
}, 15_000)


test('the Faculty Supervisor sees their students and reviews the weekly log', async () => {
  const SUPERVISOR = { id: 30, full_name: 'Dr Amna', role: 'faculty_supervisor', email: 'amna@au.edu.pk', department: 5 }
  const pending = { id: 5, week: 1, tasks: 'Induction.', review_status: 'pending', review_status_label: 'Waiting for review',
    review_remarks: '', reviewed_by: null, reviewed_at: null, updated_at: '2026-12-08T09:00:00Z' }
  const inProgress = { ...SUBMITTED, status: 'in_progress', supervisor: 30, supervisor_name: 'Dr Amna',
    duration_weeks: 6, progress_weeks: [2, 4, 6], activity_log: [pending], available_actions: [] }
  mockApi([
    ['GET', '/internships/review/requests/9/', () => inProgress],
    ['GET', '/internships/review/requests/', () => ({ count: 1, next: null, previous: null, results: [{ id: 9,
      reference: 'INT-2026-0009', status: 'in_progress', student_name: 'Ali Khan', registration_id: '233585',
      department_name: 'Computer Science', company_name: 'Systems Ltd', start_date: '2026-12-01',
      submitted_at: '2026-11-20T10:00:00Z', to_review: 1 }] })],
    ['POST', '/internships/review/requests/9/activity-log/5/review/', (body) => ({ ...inProgress,
      activity_log: [{ ...pending, review_status: body.status, review_status_label: 'Needs revision',
        review_remarks: body.remarks, reviewed_by: 'Dr Amna' }] })],
  ], SUPERVISOR)
  renderAt('/dashboard')
  await userEvent.click(await menuLink('Internship requests'))
  const row = (await screen.findByRole('link', { name: 'INT-2026-0009' })).closest('tr')
  expect(within(row).getByText('1')).toBeInTheDocument() // waiting for review
  await userEvent.click(within(row).getByRole('link', { name: 'INT-2026-0009' }))

  const review = await screen.findByRole('group', { name: 'Review Week 1' })
  expect(screen.getByText('Induction.')).toBeInTheDocument()
  await userEvent.type(within(review).getByLabelText(/Remarks/), 'Name the tools you used.')
  await userEvent.click(within(review).getByRole('button', { name: 'Needs revision' }))
  expect(calls.filter((c) => c.method === 'POST').at(-1).body).toEqual({ status: 'needs_revision',
    remarks: 'Name the tools you used.' })
  expect(await screen.findByText('Remarks: Name the tools you used.')).toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Review Week 1' })).not.toBeInTheDocument()
}, 15_000)

// ---------- completion (phase 11) ----------

const CRITERIA = Array.from({ length: 9 }, (_, i) => `Statement ${i + 1}`)
const EVALUATION_FORM = { form_c_criteria: CRITERIA, marks: { log_marks: 20, final_report_marks: 30, viva_marks: 20 },
  form_c_marks: 30 }
const FINAL_DOCS = ['joining_form', 'acceptance_letter', 'final_report', 'completion_certificate', 'form_c'].map(
  (kind, i) => ({ id: i + 1, kind, kind_label: kind, original_name: `${kind}.pdf`, size: 1000,
    uploaded_at: '2026-12-01T09:00:00Z', download_url: `/api/v1/internships/documents/${i + 1}/`, review_status: '',
    review_note: '' }))

test('the student submits the final work and sees what is still missing', async () => {
  const inProgress = { ...DRAFT, status: 'in_progress', semester: 7, company: 3, company_detail: COMPANY,
    start_date: '2026-12-01', duration_weeks: 6, mode: 'on_site', progress_weeks: [2, 4, 6] }
  mockApi([
    ['GET', '/internships/requests/9/', () => inProgress],
    ['POST', '/internships/requests/9/submit-final/', () => ({ action: ['Upload the final internship report.'] }), 400],
  ])
  renderAt('/internships/9')
  await userEvent.click(await screen.findByRole('button', { name: 'Submit final work' }, { timeout: 4000 }))
  expect(await screen.findByText('Upload the final internship report.')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST' && c.url.includes('/9/submit-final/'))).toBe(true)
}, 15_000)

test('the Faculty Supervisor enters Form C and the marks', async () => {
  const SUPERVISOR = { id: 30, full_name: 'Dr Amna', role: 'faculty_supervisor', email: 'amna@au.edu.pk', department: 5 }
  const review = { ...SUBMITTED, status: 'faculty_review', supervisor: 30, duration_weeks: 6, progress_weeks: [2, 4, 6],
    documents: FINAL_DOCS.slice(0, 4), evaluation_form: EVALUATION_FORM, available_actions: [] }
  mockApi([
    ['GET', '/internships/review/requests/9/', () => review],
    ['POST', '/internships/review/requests/9/evaluation/', (body) => ({ ...review, evaluation: { ...body,
      form_c_total: 36, form_c_marks: '24.0', total: '84.0', grade: 'A-', complete: true } })],
  ], SUPERVISOR)
  renderAt('/internships/review/9')
  const form = await screen.findByRole('form', { name: 'Evaluation' }, { timeout: 4000 })
  for (let i = 1; i <= 9; i += 1) {
    await userEvent.selectOptions(within(form).getByLabelText(`${i}. Statement ${i}`), '4')
  }
  await userEvent.type(within(form).getByLabelText(/Forms D and E/), '18')
  await userEvent.type(within(form).getByLabelText(/Final report/), '25')
  await userEvent.type(within(form).getByLabelText(/Presentation/), '17')
  await userEvent.click(within(form).getByRole('button', { name: 'Save evaluation' }))
  expect(calls.find((c) => c.url.includes('/evaluation/')).body).toEqual({ remarks: '', log_marks: '18',
    final_report_marks: '25', viva_marks: '17', form_c_ratings: [4, 4, 4, 4, 4, 4, 4, 4, 4] })
  expect(await within(form).findByText('84.0 / 100')).toBeInTheDocument()
  expect(within(form).getByText('A-')).toBeInTheDocument()
}, 20_000)

test('Placement asks for a clearer document with a note', async () => {
  const atPlacement = { ...SUBMITTED, status: 'placement_verification', supervisor: 30, documents: FINAL_DOCS,
    available_actions: [{ action: 'complete', label: 'Mark internship completed', to_status: 'completed',
      remarks_required: false }] }
  mockApi([
    ['GET', '/internships/review/requests/9/', () => atPlacement],
    ['POST', '/internships/review/requests/9/documents/4/review/', (body) => ({ ...atPlacement,
      documents: FINAL_DOCS.map((d) => (d.id === 4 ? { ...d, review_status: body.review_status, review_note: body.note } : d)) })],
  ], PLACEMENT)
  renderAt('/internships/review/9')
  const check = await screen.findByRole('group', { name: 'Check completion_certificate' }, { timeout: 4000 })
  await userEvent.type(within(check).getByLabelText(/Note on/), 'The stamp is not readable.')
  await userEvent.click(within(check).getByRole('button', { name: 'Needs clarification' }))
  expect(calls.find((c) => c.method === 'POST').body).toEqual({ review_status: 'needs_clarification',
    note: 'The stamp is not readable.' })
  expect(await screen.findByText('The stamp is not readable.', { selector: 'p' })).toBeInTheDocument()
}, 15_000)

test('a completed internship shows the student the grade, the summary and the forms', async () => {
  const completed = { ...DRAFT, status: 'completed', semester: 7, company: 3, company_detail: COMPANY,
    start_date: '2026-12-01', duration_weeks: 6, mode: 'on_site', summary_url: '/api/v1/internships/summary/9/',
    evaluation: { log_marks: '18.0', final_report_marks: '25.0', viva_marks: '17.0', form_c_marks: '24.0',
      form_c_total: 36, total: '84.0', grade: 'A-', remarks: 'Good work.' },
    forms: [{ title: 'Form E, activity log', url: '/api/v1/internships/forms/9/form-e/' }] }
  mockApi([['GET', '/internships/requests/9/', () => completed]])
  renderAt('/internships/9')
  const result = await screen.findByRole('region', { name: 'Result' }, { timeout: 4000 })
  expect(within(result).getByText('84.0 / 100')).toBeInTheDocument()
  expect(within(result).getByText('A-')).toBeInTheDocument()
  expect(within(result).getByRole('button', { name: 'Download completion summary' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Form E, activity log' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Submit final work/ })).not.toBeInTheDocument()
})

test('Placement reads the internship report and downloads the CSV', async () => {
  const report = { year: null, years: [2026], submitted: 3, in_progress: 1, completed: 1, rejected: 1, average_total: '84.0',
    by_stage: [{ stage: 'completed', label: 'Completed', count: 1 }],
    by_department: [{ department: 'Computer Science', submitted: 3, completed: 1, rejected: 1 }],
    by_company: [{ company: 'Systems Ltd', count: 2 }], grades: [{ grade: 'A-', count: 1 }] }
  mockApi([['GET', '/reports/internships/', () => report]], PLACEMENT)
  renderAt('/dashboard')
  await userEvent.click(await menuLink('Internship reports'))
  expect(await screen.findByText('84.0 / 100')).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Companies (top 10)' })).getByText('Systems Ltd')).toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Grades of completed internships' })).getByText('A-')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Year'), '2026')
  expect(calls.some((c) => c.url.endsWith('/reports/internships/?year=2026'))).toBe(true)
})

test('the DIC dashboard shows the work waiting, each linking to its queue', async () => {
  mockApi([['GET', '/internships/dashboard/', () => ({ tiles: [
    { label: 'Requests to review', count: 2, status: 'dic_review' }, { label: 'Records to verify', count: 0,
      status: 'dic_verification' }] })]], DIC)
  renderAt('/dashboard')
  const work = await screen.findByRole('list', { name: 'Internship work' }, { timeout: 4000 })
  expect(within(work).getByRole('link', { name: 'Requests to review' })).toHaveAttribute('href',
    '/internships/review?status=dic_review')
  expect(within(work).getByText('2')).toBeInTheDocument()
})

test('the student dashboard shows the current internship and what is overdue', async () => {
  mockApi([['GET', '/internships/dashboard/', () => ({ internship: { id: 9, reference: 'INT-2026-0009',
    status: 'in_progress', status_label: 'Internship in progress', company: 'Systems Ltd', supervisor: 'Dr Faculty',
    start_date: '2026-07-01', end_date: '2026-08-26', overdue: 2 } })]])
  renderAt('/dashboard')
  const mine = await screen.findByRole('region', { name: 'Your internship' }, { timeout: 4000 })
  expect(mine).toHaveTextContent('INT-2026-0009 Internship in progress')
  expect(mine).toHaveTextContent('Faculty SupervisorDr Faculty')
  expect(mine).toHaveTextContent('2 item(s) overdue')
  expect(within(mine).getByRole('link', { name: 'Open internship' })).toHaveAttribute('href', '/internships/9')
  // no scholarship application yet
  expect(screen.getByRole('region', { name: 'Your scholarship' })).toHaveTextContent('not applied')
})


test('Placement merges a duplicate company', async () => {
  const list = [{ ...COMPANY, internship_count: 0 }, { id: 4, name: 'Systems Limited', address: 'Lahore',
    contact_person: '', contact_email: '', contact_phone: '1', internship_count: 1 }]
  mockApi([
    ['GET', '/internships/companies/', () => list],
    ['POST', '/internships/companies/4/merge/', () => list[0]],
  ], PLACEMENT)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  renderAt('/internships/companies')
  const duplicate = await screen.findByRole('listitem', { name: 'Systems Limited' }, { timeout: 4000 })
  await userEvent.selectOptions(within(duplicate).getByLabelText('Duplicate of'), '3')
  await userEvent.click(within(duplicate).getByRole('button', { name: 'Merge' }))
  expect(calls.find((c) => c.method === 'POST').body).toEqual({ into: 3 })
})

test('students find the blank forms on their internship page', async () => {
  mockApi([['GET', '/internships/requests/', () => ({ count: 0, results: [] })]])
  renderAt('/internships')
  const blank = await screen.findByRole('region', { name: 'Blank forms' }, { timeout: 4000 })
  expect(within(blank).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Form C, site supervisor evaluation', 'Form D, progress form', 'Form E, activity log'])
})
