import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import { day } from '../common/dates.js'
import { PLACEMENT } from '../review/roles.js'
import { PrintForms } from './Evaluation.jsx'
import { BLANK_FORMS, STAFF_QUEUES, STATUS_LABELS } from './options.js'

const STAGE_FILTERS = Object.entries(STATUS_LABELS).filter(([value]) => value !== 'draft')

/** A staff member's internship requests: the DIC sees its department's, Placement and the Administrator every
 * submitted request. Filters stay in the address bar. */
export default function StaffQueue() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState(params.get('search') || '')
  const query = params.toString()

  useEffect(() => {
    let current = true
    api(`/internships/review/requests/${query ? `?${query}` : ''}`)
      .then((d) => current && (setData(d), setError('')))
      .catch((e) => current && setError(e.message))
    return () => { current = false }
  }, [query])

  function setFilter(name, value) {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    if (name !== 'page') next.delete('page') // new filter -> back to the first page
    setParams(next)
  }

  const page = Number(params.get('page') || 1)
  return (
    <main className="sch-page">
      <p className="crumbs"><Link to="/dashboard">Dashboard</Link></p>
      <h1>Internship requests</h1>
      <p className="field-hint">{STAFF_QUEUES[user.role]}</p>
      {PLACEMENT.includes(user.role) && <p><Link to="/internships/companies">Companies</Link>: correct details, merge duplicates.</p>}
      <form className="filters" role="search" onSubmit={(e) => { e.preventDefault(); setFilter('search', search.trim()) }}>
        <label>Stage
          <select value={params.get('status') || ''} onChange={(e) => setFilter('status', e.target.value)}>
            <option value="">All stages</option>
            {STAGE_FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Search
          <input type="search" placeholder="Student, Registration ID or company" value={search}
            onChange={(e) => setSearch(e.target.value)} />
        </label>
        <button type="submit">Search</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!data ? <p className="loading">Loading...</p> : data.results.length === 0 ? <p className="empty">No internship requests here.</p> : (
        <>
          <div className="table-scroll">
            <table className="list-table">
              <thead>
                <tr>
                  <th scope="col">Request</th><th scope="col">Student</th><th scope="col">Department</th>
                  <th scope="col">Company</th><th scope="col">Starts</th><th scope="col">Stage</th><th scope="col">Submitted</th>
                  <th scope="col">To review</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((r) => (
                  <tr key={r.id}>
                    <td><Link to={`/internships/review/${r.id}`}>{r.reference}</Link></td>
                    <td>{r.student_name}<br /><span className="field-hint">{r.registration_id || '—'}</span></td>
                    <td>{r.department_name || '—'}</td>
                    <td>{r.company_name || '—'}</td>
                    <td>{day(r.start_date)}</td>
                    <td><span className={`chip chip-${r.status}`}>{STATUS_LABELS[r.status]}</span></td>
                    <td>{day(r.submitted_at)}</td>
                    <td className="num">{r.to_review || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(data.previous || data.next) && (
            <nav className="actions" aria-label="Pages">
              <button type="button" className="secondary" disabled={!data.previous} onClick={() => setFilter('page', String(page - 1))}>
                Previous
              </button>
              <span>Page {page}</span>
              <button type="button" className="secondary" disabled={!data.next} onClick={() => setFilter('page', String(page + 1))}>
                Next
              </button>
            </nav>
          )}
        </>
      )}
      <PrintForms forms={BLANK_FORMS} title="Blank forms" />
    </main>
  )
}
