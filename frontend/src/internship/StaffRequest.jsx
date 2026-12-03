import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, openProtectedFile } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import { fieldError } from '../common/convert.js'
import { day, when } from '../common/dates.js'
import DecisionForm from '../common/DecisionForm.jsx'
import LetterPanel from '../common/LetterPanel.jsx'
import Timeline from '../common/Timeline.jsx'
import { PLACEMENT } from '../review/roles.js'
import { EvaluationFacts, EvaluationForm, FormCUpload, PrintForms } from './Evaluation.jsx'
import { DOCUMENT_REVIEW, MODE_OPTIONS, STATUS_LABELS, SUPERVISOR_STAGES, historyTitle } from './options.js'
import WorkReview from './WorkReview.jsx'

/** The DIC chooses the Faculty Supervisor of the student's department, or changes them later. */
function SupervisorPanel({ request, onSaved }) {
  const [people, setPeople] = useState(null)
  const [chosen, setChosen] = useState(String(request.supervisor ?? ''))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api('/internships/supervisors/').then(setPeople).catch((err) => setError(err.message))
  }, [])

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onSaved(await api(`/internships/review/requests/${request.id}/supervisor/`,
        { method: 'POST', body: { supervisor: Number(chosen) } }))
    } catch (err) {
      setError(fieldError(err.data, 'supervisor') || err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="decision-panel" onSubmit={save} aria-label="Faculty Supervisor">
      <h2>Faculty Supervisor</h2>
      <p>{request.supervisor_name ? `${request.supervisor_name} (${request.supervisor_email})` : 'Not assigned yet.'}</p>
      {people?.length === 0 ? (
        <p className="field-hint">Your department has no Faculty Supervisor yet: ask the Administrator to add one.</p>
      ) : (
        <>
          <div className="field">
            <label htmlFor="supervisor">Faculty Supervisor</label>
            <select id="supervisor" value={chosen} onChange={(e) => setChosen(e.target.value)} required>
              <option value="">Select</option>
              {(people || []).map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.email})</option>)}
            </select>
          </div>
          <button type="submit" disabled={busy || !chosen || chosen === String(request.supervisor ?? '')}>
            {request.supervisor ? 'Change supervisor' : 'Assign supervisor'}
          </button>
        </>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </form>
  )
}

/** Placement's final check of one document: Verified, or Needs clarification with a note for the student. */
function DocumentCheck({ request, doc, onSaved }) {
  const [note, setNote] = useState(doc.review_note)
  const [error, setError] = useState('')

  async function review(status) {
    setError('')
    try {
      onSaved(await api(`/internships/review/requests/${request.id}/documents/${doc.id}/review/`,
        { method: 'POST', body: { review_status: status, note } }))
    } catch (err) {
      setError(fieldError(err.data, 'note') || err.message)
    }
  }

  return (
    <span className="file-review" role="group" aria-label={`Check ${doc.kind_label}`}>
      <button type="button" className="secondary" onClick={() => review('verified')}>Verified</button>
      <input aria-label={`Note on ${doc.kind_label}`} placeholder="What is unclear (for the student)" value={note}
        onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="secondary" onClick={() => review('needs_clarification')}>Needs clarification</button>
      {error && <span className="field-error" role="alert">{error}</span>}
    </span>
  )
}

function Facts({ items }) {
  return <dl className="facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl>
}

/** One internship request for staff: the request and the student, the decision, the supervisor and the letter. */
export default function StaffRequest() {
  const { id } = useParams()
  const { user } = useAuth()
  const [request, setRequest] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api(`/internships/review/requests/${id}/`).then(setRequest).catch((err) => setError(err.message))
  }, [id])

  if (!request) return <main className="sch-page">{error ? <p className="field-error" role="alert">{error}</p> : <p className="loading">Loading...</p>}</main>
  const { letter, company_detail: company } = request
  const isPlacement = PLACEMENT.includes(user.role)
  const isSupervisor = user.id === request.supervisor

  async function regenerate() {
    if (!window.confirm('Generate the letter again from the current details?')) return
    try {
      setRequest(await api(`/internships/review/requests/${id}/letter/regenerate/`, { method: 'POST' }))
    } catch (err) {
      setError(err.message)
    }
  }

  // The supervisor is chosen in its own panel, not as a plain decision
  const actions = request.available_actions.filter((a) => a.action !== 'assign_supervisor')
  const header = (
    <>
      <h2>Decision</h2>
      <p>Current stage: <span className={`chip chip-${request.status}`}>{STATUS_LABELS[request.status]}</span></p>
    </>
  )
  return (
    <main className="sch-page">
      <p className="crumbs"><Link to="/internships/review">Internship requests</Link> / {request.reference}</p>
      <h1>{request.student_name}</h1>
      <p className="field-hint">{request.reference} · {request.department_name} · submitted {when(request.submitted_at)}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="review-layout">
        <div>
          <section className="review-section" aria-labelledby="student">
            <h2 id="student">Student</h2>
            <Facts items={[['Name', request.student_name], ['Registration ID', request.registration_id],
              ['Email', request.student_email], ['Department', request.department_name],
              ['Program', request.program_name], ['Semester', request.semester]]} />
          </section>
          <section className="review-section" aria-labelledby="internship">
            <h2 id="internship">Internship</h2>
            <Facts items={[['Company', company?.name], ['Address', company?.address],
              ['Contact person', company?.contact_person], ['Phone', company?.contact_phone],
              ['Email', company?.contact_email], ['Starting date', day(request.start_date)],
              ['Expected end', day(request.end_date)], ['Duration', `${request.duration_weeks} weeks`],
              ['Mode', MODE_OPTIONS.find((m) => m.value === request.mode)?.label]]} />
          </section>
          {(request.site_supervisor_name || request.documents.length > 0) && (
            <section className="review-section" aria-labelledby="work">
              <h2 id="work">Site supervisor and documents</h2>
              <Facts items={[['Site supervisor', request.site_supervisor_name],
                ['Designation', request.site_supervisor_designation], ['Email', request.site_supervisor_email],
                ['Phone', request.site_supervisor_phone]]} />
              <ul className="doc-files" aria-label="Documents">
                {request.documents.map((d) => (
                  <li key={d.id}>
                    <span className="doc-name">{d.kind_label}</span>
                    <span className="field-hint">{d.original_name} · {day(d.uploaded_at)}</span>
                    {d.review_status && (
                      <span className={`chip chip-${d.review_status}`}>{DOCUMENT_REVIEW[d.review_status]}</span>
                    )}
                    <span className="doc-actions">
                      <button type="button" className="secondary"
                        onClick={() => openProtectedFile(d.download_url).catch((e) => setError(e.message))}>View</button>
                    </span>
                    {d.review_note && <p className="file-note field-hint">{d.review_note}</p>}
                    {isPlacement && request.status === 'placement_verification' && (
                      <DocumentCheck key={`${d.id}-${d.review_status}`} request={request} doc={d} onSaved={setRequest} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {isSupervisor && request.status === 'faculty_review' && (
            <EvaluationForm request={request} onSaved={setRequest} />
          )}
          {isSupervisor && request.status === 'documents_incomplete' && (
            <FormCUpload request={request} onSaved={setRequest} />
          )}
          {request.evaluation && !(isSupervisor && request.status === 'faculty_review') && (
            <section className="review-section" aria-label="Evaluation">
              <h2>Evaluation</h2>
              <EvaluationFacts evaluation={request.evaluation} />
            </section>
          )}
          <PrintForms forms={request.forms} />
          {request.summary_url && (
            <button type="button" onClick={() => openProtectedFile(request.summary_url).catch((e) => setError(e.message))}>
              Completion summary
            </button>
          )}
          {(request.status === 'in_progress' || request.activity_log.length > 0) && (
            <WorkReview request={request} canReview={isSupervisor} onSaved={setRequest} />
          )}
          {letter && (
            <section className="review-section" aria-label="Recommendation letter">
              <h2>Recommendation letter</h2>
              <LetterPanel letter={letter} signUrl={`/internships/review/requests/${id}/letter/signed/`}
                canSign={isPlacement} onSaved={setRequest} name="Signed recommendation letter">
                {isPlacement && !letter.signed_issued_on && (
                  <button type="button" className="secondary" onClick={regenerate}>Regenerate letter</button>
                )}
              </LetterPanel>
            </section>
          )}
        </div>
        <div className="review-side">
          <DecisionForm actions={actions} stages={STATUS_LABELS} header={header} onSaved={setRequest}
            submit={(body) => api(`/internships/review/requests/${id}/actions/`, { method: 'POST', body })}>
            <h3>History</h3>
            <Timeline history={request.status_history} title={historyTitle} stages={STATUS_LABELS} showWho />
          </DecisionForm>
          {user.role === 'dic' && SUPERVISOR_STAGES.includes(request.status) && (
            <SupervisorPanel key={request.supervisor ?? 'none'} request={request} onSaved={setRequest} />
          )}
        </div>
      </div>
    </main>
  )
}
