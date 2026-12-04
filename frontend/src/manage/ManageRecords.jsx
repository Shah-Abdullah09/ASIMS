import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { ActiveChip } from '../common/Chips.jsx'
import { day, todayIso, when } from '../common/dates.js'

const messages = (err) => (err?.data && typeof err.data === 'object'
  ? Object.values(err.data).flat().join(' ') : err.message)

function Page({ title, children }) {
  return (
    <main className="sch-page">
      <p className="crumbs"><Link to="/dashboard">Dashboard</Link> / Manage</p>
      <h1>{title}</h1>
      {children}
    </main>
  )
}

/** A Manage list: its rows, and `call` to change one and reload the list (an error is shown on the page). */
function useRecords(url) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(() => api(url).then((d) => setRows(d.results ?? d)), [url])
  useEffect(() => { load().catch((e) => setError(e.message)) }, [load])

  async function call(path, method, body) {
    setError('')
    try {
      await api(path, { method, body })
      await load()
      return true
    } catch (err) {
      setError(messages(err))
      return false
    }
  }

  return { rows, error, call }
}

/** Departments: add, rename, activate or deactivate (students register into active departments). */
export function ManageDepartments() {
  const { rows, error, call } = useRecords('/admin/departments/')
  const [form, setForm] = useState({ name: '', code: '' })

  return (
    <Page title="Departments">
      <form className="filters" aria-label="Add a department"
        onSubmit={async (e) => { e.preventDefault(); if (await call('/admin/departments/', 'POST', form)) setForm({ name: '', code: '' }) }}>
        <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
        <label>Code<input value={form.code} maxLength={10} onChange={(e) => setForm({ ...form, code: e.target.value })} required /></label>
        <button type="submit">Add department</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!rows ? <p className="loading">Loading...</p> : (
        <div className="table-scroll">
          <table className="list-table">
            <thead><tr><th scope="col">Code</th><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.code}</td><td>{d.name}</td><td><ActiveChip active={d.is_active} /></td>
                  <td>
                    <button type="button" className="secondary"
                      onClick={() => call(`/admin/departments/${d.id}/`, 'PATCH', { is_active: !d.is_active })}>
                      {d.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  )
}

/** Programs of each department: add, activate or deactivate (students choose an active one when they register). */
export function ManagePrograms() {
  const { rows, error, call } = useRecords('/admin/programs/')
  const [departments, setDepartments] = useState([])
  const [form, setForm] = useState({ department: '', name: '' })
  useEffect(() => {
    api('/admin/departments/').then((d) => setDepartments(d.results ?? d)).catch(() => {})
  }, [])

  async function add(e) {
    e.preventDefault()
    if (await call('/admin/programs/', 'POST', { department: Number(form.department), name: form.name })) {
      setForm({ ...form, name: '' })
    }
  }

  return (
    <Page title="Programs">
      <form className="filters" aria-label="Add a program" onSubmit={add}>
        <label>Department
          <select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} required>
            <option value="">Select department</option>
            {departments.filter((d) => d.is_active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label>Program name<input value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
        <button type="submit">Add program</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!rows ? <p className="loading">Loading...</p> : (
        <div className="table-scroll">
          <table className="list-table">
            <thead><tr><th scope="col">Department</th><th scope="col">Program</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>{p.department_name}</td><td>{p.name}</td><td><ActiveChip active={p.is_active} /></td>
                  <td>
                    <button type="button" className="secondary"
                      onClick={() => call(`/admin/programs/${p.id}/`, 'PATCH', { is_active: !p.is_active })}>
                      {p.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  )
}

/** Scholarship cycles: open a new one, change dates, close; a cycle without applications can be deleted. */
export function ManageCycles() {
  const { rows, error, call } = useRecords('/admin/cycles/')
  const [form, setForm] = useState({ name: '', opens_on: '', closes_on: '' })
  const [editing, setEditing] = useState(null)

  return (
    <Page title="Scholarship cycles">
      <form className="filters" aria-label="Open a new cycle"
        onSubmit={async (e) => { e.preventDefault(); if (await call('/admin/cycles/', 'POST', form)) setForm({ name: '', opens_on: '', closes_on: '' }) }}>
        <label>Name<input value={form.name} placeholder="e.g. Spring-27" onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
        <label>Opens on<input type="date" value={form.opens_on} onChange={(e) => setForm({ ...form, opens_on: e.target.value })} required /></label>
        <label>Closes on<input type="date" value={form.closes_on} onChange={(e) => setForm({ ...form, closes_on: e.target.value })} required /></label>
        <button type="submit">Add cycle</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!rows ? <p className="loading">Loading...</p> : (
        <div className="table-scroll">
          <table className="list-table">
            <thead><tr><th scope="col">Cycle</th><th scope="col">Opens</th><th scope="col">Closes</th><th scope="col">Status</th><th scope="col">Applications</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {rows.map((c) => (editing?.id === c.id ? (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td><input type="date" aria-label={`Opening date of ${c.name}`} value={editing.opens_on} onChange={(e) => setEditing({ ...editing, opens_on: e.target.value })} /></td>
                  <td><input type="date" aria-label={`Closing date of ${c.name}`} value={editing.closes_on} onChange={(e) => setEditing({ ...editing, closes_on: e.target.value })} /></td>
                  <td><ActiveChip active={c.is_active} on="Open" off="Closed" /></td><td>{c.applications}</td>
                  <td>
                    <button type="button" onClick={async () => { if (await call(`/admin/cycles/${c.id}/`, 'PATCH', { opens_on: editing.opens_on, closes_on: editing.closes_on })) setEditing(null) }}>Save</button>{' '}
                    <button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button>
                  </td>
                </tr>
              ) : (
                <tr key={c.id}>
                  <td>{c.name}</td><td>{day(c.opens_on)}</td><td>{day(c.closes_on)}</td>
                  <td><ActiveChip active={c.is_active} on="Open" off="Closed" /></td><td>{c.applications}</td>
                  <td>
                    <button type="button" className="secondary" onClick={() => setEditing({ id: c.id, opens_on: c.opens_on, closes_on: c.closes_on })}>Change dates</button>{' '}
                    <button type="button" className="secondary" onClick={() => call(`/admin/cycles/${c.id}/`, 'PATCH', { is_active: !c.is_active })}>
                      {c.is_active ? 'Close' : 'Reopen'}
                    </button>{' '}
                    {c.applications === 0 && (
                      <button type="button" className="link-button"
                        onClick={() => window.confirm(`Delete the ${c.name} cycle?`) && call(`/admin/cycles/${c.id}/`, 'DELETE')}>Delete</button>
                    )}
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  )
}

/** The final internship deadline of each year (final report, completion certificate and Form E); without one the
 * deadline is 10 September, as printed on Form E. */
export function ManageDeadlines() {
  const { rows, error, call } = useRecords('/admin/internship-deadlines/')
  const [form, setForm] = useState(() => ({ year: todayIso().slice(0, 4), due_on: '' }))
  const [editing, setEditing] = useState(null)

  async function add(e) {
    e.preventDefault()
    if (await call('/admin/internship-deadlines/', 'POST', { year: Number(form.year), due_on: form.due_on })) {
      setForm({ ...form, due_on: '' })
    }
  }

  return (
    <Page title="Internship deadlines">
      <p className="field-hint">The final report, the completion certificate and the Form E activity log are due on
        this date. A year without a date uses 10 September, as printed on Form E. Students and supervisors are reminded
        of overdue work once a week.</p>
      <form className="filters" aria-label="Set a final deadline" onSubmit={add}>
        <label>Year<input type="number" min={2020} max={2100} value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} required /></label>
        <label>Final deadline<input type="date" value={form.due_on} onChange={(e) => setForm({ ...form, due_on: e.target.value })} required /></label>
        <button type="submit">Set deadline</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!rows ? <p className="loading">Loading...</p> : rows.length === 0 ? <p>No deadline set yet: 10 September applies.</p> : (
        <div className="table-scroll">
          <table className="list-table">
            <thead><tr><th scope="col">Year</th><th scope="col">Final deadline</th><th scope="col">Actions</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.year}</td>
                  <td>{editing?.id === d.id ? (
                    <input type="date" aria-label={`Final deadline of ${d.year}`} value={editing.due_on}
                      onChange={(e) => setEditing({ ...editing, due_on: e.target.value })} />
                  ) : day(d.due_on)}</td>
                  <td>
                    {editing?.id === d.id ? (
                      <>
                        <button type="button" onClick={async () => { if (await call(`/admin/internship-deadlines/${d.id}/`, 'PATCH', { due_on: editing.due_on })) setEditing(null) }}>Save</button>{' '}
                        <button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="secondary" onClick={() => setEditing({ id: d.id, due_on: d.due_on })}>Change date</button>{' '}
                        <button type="button" className="link-button"
                          onClick={() => window.confirm(`Remove the ${d.year} deadline (10 September applies)?`) && call(`/admin/internship-deadlines/${d.id}/`, 'DELETE')}>Remove</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  )
}

/** The audit log: who did what and when, filtered by action, person and dates. Read-only. */
export function AuditLogPage() {
  const [actions, setActions] = useState([])
  const [filters, setFilters] = useState({ action: '', actor: '', date_from: '', date_to: '' })
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { api('/admin/audit-log/actions/').then(setActions).catch(() => {}) }, [])
  const load = useCallback(() => {
    const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v))
    if (page > 1) params.set('page', page)
    return api(`/admin/audit-log/?${params}`).then(setData).catch((e) => setError(e.message))
  }, [filters, page])
  useEffect(() => { load() }, [load])

  const set = (k) => (e) => { setPage(1); setFilters((f) => ({ ...f, [k]: e.target.value })) }
  return (
    <Page title="Audit log">
      <p className="field-hint">Every login, change and decision, newest first. Entries cannot be changed or deleted.</p>
      <form className="filters" role="search" onSubmit={(e) => e.preventDefault()}>
        <label>Action
          <select value={filters.action} onChange={set('action')}>
            <option value="">All actions</option>
            {actions.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </label>
        <label>Person<input type="search" value={filters.actor} onChange={set('actor')} placeholder="Name or email" /></label>
        <label>From<input type="date" value={filters.date_from} onChange={set('date_from')} /></label>
        <label>To<input type="date" value={filters.date_to} onChange={set('date_to')} /></label>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!data ? <p className="loading">Loading...</p> : (
        <>
          <p role="status">{data.count} entr{data.count === 1 ? 'y' : 'ies'}.</p>
          <div className="table-scroll">
            <table className="list-table">
              <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Record</th><th scope="col">Details</th><th scope="col">IP</th></tr></thead>
              <tbody>
                {data.results.map((e) => (
                  <tr key={e.id}>
                    <td>{when(e.created_at)}</td>
                    <td>{e.actor_name || '—'}<br /><span className="field-hint">{e.actor || ''}{e.actor_role ? ` · ${e.actor_role.replace('_', ' ')}` : ''}</span></td>
                    <td>{e.action_label}</td>
                    <td>{e.target_type ? `${e.target_type.split('.')[1]} ${e.target_id}` : '—'}</td>
                    <td className="audit-details">{Object.entries(e.details).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('; ')}</td>
                    <td>{e.ip_address || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(data.previous || data.next) && (
            <nav className="actions" aria-label="Pages">
              <button type="button" className="secondary" disabled={!data.previous} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page}</span>
              <button type="button" className="secondary" disabled={!data.next} onClick={() => setPage(page + 1)}>Next</button>
            </nav>
          )}
        </>
      )}
    </Page>
  )
}
