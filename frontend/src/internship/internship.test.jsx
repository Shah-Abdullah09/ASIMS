import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../App.jsx'
import { AuthProvider } from '../AuthContext.jsx'

const STUDENT = { id: 1, full_name: 'Ali Khan', role: 'student', email: 'ali@students.au.edu.pk', department: 5, program: 7 }
const COMPANY = { id: 3, name: 'Systems Ltd', address: 'Software Technology Park\nLahore', contact_person: '',
  contact_email: '', contact_phone: '042-111' }
const DRAFT = { id: 9, reference: 'INT-2026-0009', status: 'draft', status_label: 'Draft', program: 7,
  program_name: 'BS Computer Science', semester: null, company: null, company_detail: null, start_date: null,
  duration_weeks: null, end_date: null, mode: '', supervisor_name: null, supervisor_email: null, letter: null,
  submitted_at: null, status_history: [] }
const history = (action, from, to, remarks = '', role = 'Student') => ({ action, from_status: from, to_status: to,
  remarks, changed_by: 'X', changed_by_role: role, changed_at: '2026-11-20T10:00:00Z' })

let calls
function mockApi(routes) {
  calls = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : undefined
    calls.push({ method, url, body })
    const hit = routes.find(([m, part]) => m === method && url.includes(part))
    let data = {}
    if (hit) data = hit[2](body, url)
    else if (url.includes('/auth/me/')) data = STUDENT
    else if (url.includes('/notifications/')) data = { count: 0, unread: 0, results: [] }
    return { ok: true, status: method === 'POST' ? 201 : 200, json: async () => data }
  })
}

function renderAt(path) {
  localStorage.setItem('asims_tokens', JSON.stringify({ access: 'a', refresh: 'r' }))
  return render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>)
}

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
  await userEvent.type(within(form).getByLabelText(/Expected duration/), '8')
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
})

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
