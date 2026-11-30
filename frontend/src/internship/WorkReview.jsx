import { useState } from 'react'
import { api } from '../api.js'
import { day } from '../common/dates.js'
import { LOG_FIELDS, REPORT_FIELDS, scheduleItem, weekStarted } from './options.js'
import { Status } from './WorkEntries.jsx'

/** The Faculty Supervisor accepts an entry or returns it for revision (remarks needed then). */
function ReviewForm({ url, title, onSaved }) {
  const [remarks, setRemarks] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function send(status) {
    setBusy(true)
    setError('')
    try {
      onSaved(await api(url, { method: 'POST', body: { status, remarks } }))
    } catch (err) {
      setError(err.data?.remarks || err.data?.detail || err.message)
    } finally {
      setBusy(false)
    }
  }

  const id = `remarks-${url.replace(/\W+/g, '-')}`
  return (
    <div className="field" role="group" aria-label={`Review ${title}`}>
      <label htmlFor={id}>Remarks (shown to the student; needed to ask for a revision)</label>
      <textarea id={id} rows={2} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => send('accepted')}>Accept</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => send('needs_revision')}>Needs revision</button>
      </div>
      {error && <p className="field-error" role="alert">{[].concat(error).join(' ')}</p>}
    </div>
  )
}

/** One entry as the student wrote it; open while it waits for review. */
function Entry({ title, fields, entry, due, item, reviewUrl, canReview, onSaved }) {
  const waiting = entry?.review_status === 'pending'
  return (
    <li className="doc-slot">
      <details className="entry" open={waiting}>
        <summary><strong>{title}</strong> <Status entry={entry} due={due} item={item} /></summary>
        {entry && (
          <>
            {fields.map((f) => (
              <div key={f.name}>
                <p className="field-label">{f.label}</p>
                <p className="prose">{entry[f.name]}</p>
              </div>
            ))}
            <p className="field-hint">Last changed {day(entry.updated_at)}
              {entry.reviewed_by && ` · reviewed by ${entry.reviewed_by} on ${day(entry.reviewed_at)}`}</p>
            {entry.review_remarks && <p className="field-hint">Remarks: {entry.review_remarks}</p>}
            {canReview && waiting && <ReviewForm url={reviewUrl(entry)} title={title} onSaved={onSaved} />}
          </>
        )}
      </details>
    </li>
  )
}

/** The student's Form D progress reports and Form E weekly log, as staff see them; the assigned Faculty Supervisor
 * reviews them. */
export default function WorkReview({ request, canReview, onSaved }) {
  const base = `/internships/review/requests/${request.id}`
  const reports = Object.fromEntries(request.progress_reports.map((r) => [r.number, r]))
  const log = Object.fromEntries(request.activity_log.map((e) => [e.week, e]))
  const weeks = Array.from({ length: request.duration_weeks }, (_, i) => i + 1)
  return (
    <section className="review-section" aria-labelledby="work-review">
      <h2 id="work-review">Weekly log and progress reports</h2>
      <h3>Progress reports (Form D)</h3>
      <ul className="doc-list">
        {request.progress_weeks.map((week, i) => (
          <Entry key={i + 1} title={`Progress report ${i + 1} (week ${week})`} fields={REPORT_FIELDS}
            entry={reports[i + 1]} due={weekStarted(request, week)} item={scheduleItem(request, `report-${i + 1}`)}
            reviewUrl={(e) => `${base}/progress-reports/${e.id}/review/`} canReview={canReview} onSaved={onSaved} />
        ))}
      </ul>
      <h3>Weekly activity log (Form E)</h3>
      <ul className="doc-list">
        {weeks.map((week) => (
          <Entry key={week} title={`Week ${week}`} fields={LOG_FIELDS} entry={log[week]} due={weekStarted(request, week)}
            item={scheduleItem(request, `week-${week}`)}
            reviewUrl={(e) => `${base}/activity-log/${e.id}/review/`} canReview={canReview} onSaved={onSaved} />
        ))}
      </ul>
    </section>
  )
}
