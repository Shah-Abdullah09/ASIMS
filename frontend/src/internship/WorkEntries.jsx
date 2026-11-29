import { useState } from 'react'
import { api } from '../api.js'
import { addDays, day, todayIso } from '../common/dates.js'
import { TextArea } from '../common/fields.jsx'

/** Where an entry stands: the Faculty Supervisor's review, or whether it is still to be written. */
function Status({ entry, due }) {
  if (entry) return <span className={`chip chip-${entry.review_status}`}>{entry.review_status_label}</span>
  return <span className="chip chip-draft">{due ? 'Not written yet' : 'Not due yet'}</span>
}

/** One log entry or progress report: the student writes it, and can change it until it is accepted. `pick` is the
 * field that identifies it, e.g. { week: 3 }. Accepted entries and those not due yet start folded to one line. */
function EntryForm({ title, url, pick, fields, entry, due, onSaved }) {
  const [form, setForm] = useState(Object.fromEntries(fields.map((f) => [f.name, entry?.[f.name] || ''])))
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const locked = entry?.review_status === 'accepted'
  const [open, setOpen] = useState(!locked && (Boolean(entry) || due))

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      onSaved(await api(url, { method: 'POST', body: { ...pick, ...form } }))
    } catch (err) {
      setErrors(err.data && typeof err.data === 'object' ? err.data : { detail: err.message })
    } finally {
      setBusy(false)
    }
  }

  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }))
  return (
    <li className="doc-slot">
      <details className="entry" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary><strong>{title}</strong> <Status entry={entry} due={due} /></summary>
        <form onSubmit={save} noValidate aria-label={title}>
          {entry?.review_remarks && <p className="field-hint">{entry.reviewed_by}: {entry.review_remarks}</p>}
          {fields.map((f) => (
            <TextArea key={f.name} form={form} set={set} errors={errors} name={f.name} label={f.label} hint={f.hint}
              rows={3} maxLength={4000} disabled={locked} required />
          ))}
          {errors.detail && <p className="field-error" role="alert">{errors.detail}</p>}
          {!locked && (
            <div className="actions">
              <button type="submit" disabled={busy}>{entry ? 'Save changes' : 'Submit'}</button>
              {entry && <span className="field-hint">Last saved {day(entry.updated_at)}</span>}
            </div>
          )}
        </form>
      </details>
    </li>
  )
}

const LOG_FIELDS = [{ name: 'tasks', label: 'Tasks performed' }]
const REPORT_FIELDS = [
  { name: 'tasks_performed', label: 'Tasks assigned and performed', hint: 'Assigned duties and completed tasks.' },
  { name: 'learning_experience', label: 'Learning experience', hint: 'Skills and knowledge gained.' },
  { name: 'challenges', label: 'Limitations and challenges', hint: 'Obstacles while fulfilling the tasks.' },
]

/** Form E: one entry per week, and Form D: three progress reports, written online during the internship. */
export default function WorkEntries({ request, onSaved }) {
  const base = `/internships/requests/${request.id}`
  const logByWeek = Object.fromEntries(request.activity_log.map((e) => [e.week, e]))
  const reportByNumber = Object.fromEntries(request.progress_reports.map((r) => [r.number, r]))
  const weeks = Array.from({ length: request.duration_weeks }, (_, i) => i + 1)
  // A week is due once it has started
  const today = todayIso()
  const due = (week) => addDays(request.start_date, (week - 1) * 7) <= today
  return (
    <>
      <h3>Progress reports (Form D)</h3>
      <p className="field-hint">Due in weeks {request.progress_weeks.join(', ')}. Your Faculty Supervisor reviews each one.</p>
      <ul className="doc-list">
        {request.progress_weeks.map((week, i) => (
          <EntryForm key={i + 1} title={`Progress report ${i + 1} (week ${week})`} url={`${base}/progress-reports/`}
            pick={{ number: i + 1 }} fields={REPORT_FIELDS} entry={reportByNumber[i + 1]} due={due(week)}
            onSaved={onSaved} />
        ))}
      </ul>
      <h3>Weekly activity log (Form E)</h3>
      <ul className="doc-list">
        {weeks.map((week) => (
          <EntryForm key={week} title={`Week ${week}`} url={`${base}/activity-log/`} pick={{ week }}
            fields={LOG_FIELDS} entry={logByWeek[week]} due={due(week)} onSaved={onSaved} />
        ))}
      </ul>
    </>
  )
}
