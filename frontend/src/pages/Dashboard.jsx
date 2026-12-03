import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import { day, when } from '../common/dates.js'
import Icon from '../common/icons.jsx'
import { StatTiles } from '../common/ReportParts.jsx'
import { ROLE_LABELS } from '../roles.js'

/** GET `path` once; null until it answers or when it fails (a dashboard box simply stays out). */
function useSummary(path) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let current = true
    api(path).then((d) => current && setData(d)).catch(() => {})
    return () => { current = false }
  }, [path])
  return data
}

const Chip = ({ status, label }) => <span className={`chip chip-${status}`}>{label}</span>

/** A staff member's counts for one module; each count opens the queue at that stage. */
function WorkPanel({ title, data, queue, open }) {
  if (!data?.tiles?.length) return null
  return (
    <section className="panel" aria-labelledby={`${queue}-title`}>
      <div className="panel-head">
        <h2 id={`${queue}-title`}>{title}</h2>
        <Link className="button secondary" to={queue}>{open}</Link>
      </div>
      <StatTiles label={title} tiles={data.tiles.map((t) => [t.label, t.count,
        t.status ? `${queue}?status=${t.status}` : undefined])} />
    </section>
  )
}

function ScholarshipCard({ data }) {
  if (!data || !('application' in data)) return null
  const app = data.application
  const editable = app && ['draft', 'returned'].includes(app.status)
  return (
    <section className="panel summary-card" aria-label="Your scholarship">
      <p className="summary-kicker"><Icon name="award" size={18} /> Need Based Financial Grant</p>
      {!app ? (
        <>
          <p>You have not applied for a scholarship yet.</p>
          <Link className="button" to="/scholarships">Apply for a scholarship</Link>
        </>
      ) : (
        <>
          <p className="summary-title">Application {app.cycle} <Chip status={app.status} label={app.status_label} /></p>
          {app.status === 'returned' && <p className="notice">Returned for corrections: correct and resubmit it.</p>}
          {app.status === 'draft' && <p className="field-hint">Not submitted yet: finish the form and submit it.</p>}
          <Link className="button" to={editable ? '/scholarships' : `/scholarships/${app.id}/status`}>
            {editable ? 'Continue application' : 'View application status'}
          </Link>
        </>
      )}
    </section>
  )
}

function InternshipCard({ data }) {
  if (!data || !('internship' in data)) return null
  const mine = data.internship
  return (
    <section className="panel summary-card" aria-label="Your internship">
      <p className="summary-kicker"><Icon name="briefcase" size={18} /> Internship</p>
      {!mine ? (
        <>
          <p>No internship request yet.</p>
          <Link className="button" to="/internships">Request a recommendation letter</Link>
        </>
      ) : (
        <>
          <p className="summary-title">{mine.reference} <Chip status={mine.status} label={mine.status_label} /></p>
          <dl className="facts">
            <div><dt>Company</dt><dd>{mine.company || '—'}</dd></div>
            <div><dt>Faculty Supervisor</dt><dd>{mine.supervisor || 'Not assigned yet'}</dd></div>
            {mine.start_date && <div className="facts-wide"><dt>Period</dt><dd>{day(mine.start_date)} to {day(mine.end_date)}</dd></div>}
          </dl>
          {mine.overdue > 0 && <p className="notice">{mine.overdue} item(s) overdue: weekly log entries or progress reports.</p>}
          <Link className="button" to={`/internships/${mine.id}`}>Open internship</Link>
        </>
      )}
    </section>
  )
}

/** The newest unread notifications. */
function RecentNotifications() {
  const data = useSummary('/notifications/?unread=true')
  if (!Array.isArray(data?.results)) return null
  const notes = data.results.slice(0, 5)
  return (
    <section className="panel" aria-labelledby="recent-title">
      <div className="panel-head">
        <h2 id="recent-title">Unread notifications</h2>
        <Link className="button secondary" to="/notifications">All notifications</Link>
      </div>
      {notes.length === 0 ? <p className="field-hint">You are up to date.</p> : (
        <ul className="recent-list">
          {notes.map((n) => (
            <li key={n.id}><span>{n.title}</span><span className="field-hint">{when(n.created_at)}</span></li>
          ))}
        </ul>
      )}
    </section>
  )
}

function StudentOverview() {
  const scholarship = useSummary('/scholarships/dashboard/')
  const internship = useSummary('/internships/dashboard/')
  return (
    <div className="overview-grid">
      <ScholarshipCard data={scholarship} />
      <InternshipCard data={internship} />
    </div>
  )
}

function StaffOverview() {
  const scholarship = useSummary('/scholarships/dashboard/')
  const internship = useSummary('/internships/dashboard/')
  return (
    <>
      <WorkPanel title="Scholarship work" data={scholarship} queue="/review" open="Open scholarship queue" />
      <WorkPanel title="Internship work" data={internship} queue="/internships/review" open="Open internship queue" />
    </>
  )
}

/** Each role's start page: what is waiting for them in both modules, and their unread notifications. */
export default function Dashboard() {
  const { user } = useAuth()
  return (
    <main className="sch-page">
      <h1>Welcome, {user.full_name}</h1>
      <p className="page-lead">
        {ROLE_LABELS[user.role] ?? user.role}{user.department_name ? ` · ${user.department_name}` : ''}
      </p>
      {user.role === 'student' ? <StudentOverview /> : <StaffOverview />}
      <RecentNotifications />
    </main>
  )
}
