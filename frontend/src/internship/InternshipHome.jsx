import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { day } from '../common/dates.js'
import { PrintForms } from './Evaluation.jsx'
import { BLANK_FORMS, EDITABLE, STATUS_LABELS } from './options.js'

/** The student's internship requests; a new one can be started when none is open. */
export default function InternshipHome() {
  const navigate = useNavigate()
  const [requests, setRequests] = useState(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    api('/internships/requests/').then((d) => setRequests(d.results)).catch((err) => setError(err.message))
  }, [])

  async function start() {
    setStarting(true)
    setError('')
    try {
      const created = await api('/internships/requests/', { method: 'POST', body: {} })
      navigate(`/internships/${created.id}/edit`)
    } catch (err) {
      setError(err.message)
      setStarting(false)
    }
  }

  if (!requests) return <main className="sch-page">{error ? <p className="field-error" role="alert">{error}</p> : <p className="loading">Loading...</p>}</main>
  const open = requests.some((r) => r.status !== 'rejected')
  return (
    <main className="sch-page">
      <p className="crumbs"><Link to="/dashboard">Dashboard</Link></p>
      <h1>Internship requests</h1>
      <p>Request an Internship Recommendation Letter: your DIC reviews the request, the Placement Office approves it
        and issues the letter, and your DIC assigns a Faculty Supervisor.</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      {requests.length === 0 ? <p className="empty">You have not made an internship request yet.</p> : (
        <ul className="cards">
          {requests.map((r) => (
            <li key={r.id} className="card">
              <p className="card-title">{r.reference}</p>
              <p>{r.company_detail?.name ?? 'Company not chosen yet'}</p>
              <p><span className={`chip chip-${r.status}`}>{STATUS_LABELS[r.status]}</span></p>
              {r.start_date && <p className="field-hint">Starts {day(r.start_date)}, {r.duration_weeks} weeks</p>}
              {EDITABLE.includes(r.status) ? (
                <Link className="button" to={`/internships/${r.id}/edit`}>{r.status === 'draft' ? 'Continue' : 'Make corrections'}</Link>
              ) : <Link className="button" to={`/internships/${r.id}`}>View status</Link>}
            </li>
          ))}
        </ul>
      )}
      {!open && (
        <button type="button" disabled={starting} onClick={start}>{starting ? 'Starting...' : 'Start an internship request'}</button>
      )}
      <PrintForms forms={BLANK_FORMS} title="Blank forms" />
    </main>
  )
}
