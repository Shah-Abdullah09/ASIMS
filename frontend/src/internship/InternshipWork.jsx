import { useState } from 'react'
import { api, apiUpload, openProtectedFile } from '../api.js'
import { day } from '../common/dates.js'
import { Input } from '../common/fields.jsx'
import FilePicker from '../common/FilePicker.jsx'
import { checkFile, fileSize, uploadError } from '../common/files.js'
import { DOCUMENT_KINDS, DOCUMENT_REVIEW, scheduleItem } from './options.js'
import WorkEntries from './WorkEntries.jsx'

const SITE_FIELDS = ['site_supervisor_name', 'site_supervisor_designation', 'site_supervisor_email', 'site_supervisor_phone']

/** The site supervisor at the company (named on Forms C, D and E). */
function SiteSupervisor({ request, onSaved }) {
  const [form, setForm] = useState(Object.fromEntries(SITE_FIELDS.map((f) => [f, request[f] || ''])))
  const [errors, setErrors] = useState({})
  const [saved, setSaved] = useState('')

  async function save(e) {
    e.preventDefault()
    setErrors({})
    setSaved('')
    try {
      onSaved(await api(`/internships/requests/${request.id}/site-supervisor/`, { method: 'POST', body: form }))
      setSaved('Saved.')
    } catch (err) {
      setErrors(err.data && typeof err.data === 'object' ? err.data : { detail: err.message })
    }
  }

  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }))
  return (
    <form onSubmit={save} noValidate aria-label="Site supervisor">
      <h3>Site supervisor</h3>
      <p className="field-hint">Your supervisor at the company. Give an email or a phone number (or both).</p>
      <div className="grid">
        <Input form={form} set={set} errors={errors} name="site_supervisor_name" label="Name" required />
        <Input form={form} set={set} errors={errors} name="site_supervisor_designation" label="Designation" required />
        <Input form={form} set={set} errors={errors} name="site_supervisor_email" label="Email" type="email" />
        <Input form={form} set={set} errors={errors} name="site_supervisor_phone" label="Phone" />
      </div>
      {errors.detail && <p className="field-error" role="alert">{errors.detail}</p>}
      {saved && <p className="notice-ok" role="status">{saved}</p>}
      <div className="actions"><button type="submit" className="secondary">Save site supervisor</button></div>
    </form>
  )
}

/** One kind of document: what is uploaded, and a button to upload or replace it. */
function DocumentRow({ request, entry, doc, item, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send(file) {
    const problem = checkFile(file)
    if (problem) return setError(problem)
    setBusy(true)
    setError('')
    const data = new FormData()
    data.append('kind', entry.kind)
    data.append('file', file)
    try {
      onSaved(await apiUpload(`/internships/requests/${request.id}/documents/`, data))
    } catch (err) {
      setError(uploadError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className={`doc-slot${doc ? '' : ' doc-missing'}`} aria-label={entry.label}>
      <div className="doc-head">
        <strong>{entry.label}</strong>
        <span className="field-hint">
          {!doc && item?.overdue && <span className="chip chip-rejected">Overdue</span>}{' '}
          {item ? `Due ${day(item.due_on)}.` : entry.hint}
        </span>
      </div>
      {doc ? (
        <p>
          <span className="doc-name">{doc.original_name}</span>{' '}
          <span className="field-hint">{fileSize(doc.size)} · {day(doc.uploaded_at)}</span>{' '}
          <button type="button" className="link-button neutral"
            onClick={() => openProtectedFile(doc.download_url).catch((e) => setError(e.message))}>View</button>
        </p>
      ) : <p className="field-hint">Not uploaded yet.</p>}
      {doc?.review_status && (
        <p>
          <span className={`chip chip-${doc.review_status}`}>{DOCUMENT_REVIEW[doc.review_status]}</span>
          {doc.review_note && <span className="field-hint"> {doc.review_note}</span>}
        </p>
      )}
      <div className="doc-upload">
        <FilePicker label={busy ? 'Uploading...' : doc ? 'Replace' : 'Upload'} disabled={busy}
          ariaLabel={`Upload ${entry.label}`} onPick={send} />
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </li>
  )
}

// The next step the student takes at each stage: [endpoint, button, what to do first]
const NEXT_STEP = {
  supervisor_assigned: ['start', 'Start internship',
    'When you join the company, record your site supervisor, upload the joining form and start the internship.'],
  in_progress: ['submit-final', 'Submit final work', 'When every week and progress report is written and the final '
    + 'report and completion certificate are uploaded, submit the final work to your Faculty Supervisor.'],
  documents_incomplete: ['resubmit-documents', 'Send documents to the Placement Office', 'The Placement Office asked '
    + 'for documents: replace those marked "Needs clarification", then send them back.'],
}

/** The student's work once the Faculty Supervisor is assigned: the site supervisor, the documents, the weekly log
 * and progress reports, and the next step (start, submit the final work, or send corrected documents). */
export default function InternshipWork({ request, onSaved }) {
  const [errors, setErrors] = useState({})
  const [endpoint, label, help] = NEXT_STEP[request.status]

  async function next() {
    setErrors({})
    try {
      onSaved(await api(`/internships/requests/${request.id}/${endpoint}/`, { method: 'POST' }))
    } catch (err) {
      setErrors(err.data && typeof err.data === 'object' ? err.data : { detail: err.message })
    }
  }

  const byKind = Object.fromEntries(request.documents.map((d) => [d.kind, d]))
  const problems = Object.values(errors).flat()
  return (
    <section className="panel" aria-label="Internship documents">
      <h2>Your internship</h2>
      <p className="notice-info">{help}</p>
      <SiteSupervisor request={request} onSaved={onSaved} />
      <h3>Documents</h3>
      <ul className="doc-list">
        {DOCUMENT_KINDS.map((entry) => (
          <DocumentRow key={entry.kind} request={request} entry={entry} doc={byKind[entry.kind]}
            item={scheduleItem(request, entry.kind)} onSaved={onSaved} />
        ))}
      </ul>
      {request.status === 'in_progress' && <WorkEntries request={request} onSaved={onSaved} />}
      <div className="actions">
        <button type="button" onClick={next}>{label}</button>
      </div>
      {problems.length > 0 && <p className="field-error" role="alert">{problems.join(' ')}</p>}
    </section>
  )
}
