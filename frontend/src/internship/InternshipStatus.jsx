import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, openProtectedFile } from '../api.js'
import { day, when } from '../common/dates.js'
import { lastRemarks, rejectedAt } from '../common/history.js'
import StageProgress from '../common/StageProgress.jsx'
import Timeline from '../common/Timeline.jsx'
import { EvaluationFacts, PrintForms } from './Evaluation.jsx'
import InternshipWork from './InternshipWork.jsx'
import { MODE_OPTIONS, STAGES, STATUS_LABELS, WORK_STAGES, historyTitle } from './options.js'

/** Where the stage line stands: a returned request is back with the stage that returned it, a rejected one stopped
 * where it was rejected. */
function progressAt(request) {
  const history = request.status_history
  if (request.status === 'returned') return [...history].reverse().find((h) => h.action === 'return')?.from_status
  if (request.status === 'rejected') return rejectedAt(history)
  return request.status
}

/** The student's view of one request: stage, decision, letter, supervisor, details and history. */
export default function InternshipStatus() {
  const { id } = useParams()
  const [request, setRequest] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api(`/internships/requests/${id}/`).then(setRequest).catch((err) => setError(err.message))
  }, [id])

  if (!request) return <main className="sch-page">{error ? <p className="field-error" role="alert">{error}</p> : <p className="loading">Loading...</p>}</main>
  const { letter, company_detail: company } = request
  const facts = [
    ['Program', request.program_name], ['Semester', request.semester], ['Company', company?.name],
    ['Company address', company?.address],
    ['Contact', [company?.contact_person, company?.contact_phone, company?.contact_email].filter(Boolean).join(' · ')],
    ['Starting date', day(request.start_date)], ['Expected end', day(request.end_date)],
    ['Duration', request.duration_weeks && `${request.duration_weeks} weeks`],
    ['Mode', MODE_OPTIONS.find((m) => m.value === request.mode)?.label],
  ]
  return (
    <main className="sch-page">
      <p className="crumbs"><Link to="/internships">My internship requests</Link> / {request.reference}</p>
      <h1>Internship {request.reference}</h1>
      <p className="status-line">
        Current stage: <span className={`chip chip-${request.status}`}>{STATUS_LABELS[request.status]}</span>
        {request.submitted_at && <span className="field-hint"> Submitted {when(request.submitted_at)}</span>}
      </p>

      {request.status === 'draft' && (
        <p className="notice">Not submitted yet. <Link to={`/internships/${id}/edit`}>Continue the request</Link></p>
      )}
      {request.status === 'returned' && (
        <div className="notice" role="status">
          <p><strong>Returned for corrections.</strong> {lastRemarks(request.status_history, 'return')}</p>
          <Link to={`/internships/${id}/edit`}>Make corrections</Link>
        </div>
      )}
      {request.status === 'rejected' && (
        <div className="decision">
          <p><strong>Your request was not approved.</strong></p>
          <p>Reason: {lastRemarks(request.status_history, 'reject')}</p>
        </div>
      )}

      {letter && (
        <section className="panel award-letter" aria-label="Recommendation letter">
          <h2>Recommendation letter</h2>
          <p>Reference {letter.reference}, issued {day(letter.issued_on)}.
            {letter.signed_issued_on ? ' The Placement Office has signed it: collect it from the Placement Office.'
              : ' The Placement Office will sign it; you will be told when to collect it.'}</p>
          <button type="button" onClick={() => openProtectedFile(letter.download_url).catch((e) => setError(e.message))}>
            {letter.signed_copy ? 'Download signed letter' : 'Download letter'}
          </button>
          {error && <p className="field-error" role="alert">{error}</p>}
        </section>
      )}
      {request.supervisor_name && (
        <section className="panel" aria-label="Faculty Supervisor">
          <h2>Faculty Supervisor</h2>
          <p>{request.supervisor_name} ({request.supervisor_email}).
            {request.status === 'supervisor_assigned' && ' Contact your supervisor before the internship starts.'}</p>
        </section>
      )}
      {request.evaluation && (
        <section className="panel" aria-label="Result">
          <h2>Result</h2>
          <EvaluationFacts evaluation={request.evaluation} />
          <button type="button" onClick={() => openProtectedFile(request.summary_url).catch((e) => setError(e.message))}>
            Download completion summary
          </button>
        </section>
      )}
      {WORK_STAGES.includes(request.status) && <InternshipWork request={request} onSaved={setRequest} />}
      <PrintForms forms={request.forms} />

      <section className="panel">
        <h2>Request</h2>
        <dl className="facts">
          {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
        </dl>
      </section>

      {request.status !== 'draft' && (
        <div className="two-col">
          <section className="panel">
            <h2>Progress</h2>
            <StageProgress stages={STAGES} labels={STATUS_LABELS} at={progressAt(request)} stopped={request.status === 'rejected'} />
          </section>
          <section className="panel">
            <h2>Timeline</h2>
            <Timeline history={request.status_history} title={historyTitle} stages={STATUS_LABELS} />
          </section>
        </div>
      )}
    </main>
  )
}
