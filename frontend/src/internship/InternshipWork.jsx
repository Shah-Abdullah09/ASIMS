import { useState } from 'react'
import { api, apiUpload, openProtectedFile } from '../api.js'
import { day } from '../common/dates.js'
import { Input } from '../common/fields.jsx'
import FilePicker from '../common/FilePicker.jsx'
import { checkFile, fileSize, uploadError } from '../common/files.js'
import { DOCUMENT_KINDS, scheduleItem } from './options.js'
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
      <div className="doc-upload">
        <FilePicker label={busy ? 'Uploading...' : doc ? 'Replace' : 'Upload'} disabled={busy}
          ariaLabel={`Upload ${entry.label}`} onPick={send} />
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </li>
  )
}

/** The student's work once the Faculty Supervisor is assigned: the site supervisor, the documents and, before the
 * internship has started, the button that starts it. */
export default function InternshipWork({ request, onSaved }) {
  const [errors, setErrors] = useState({})
  const notStarted = request.status === 'supervisor_assigned'

  async function start() {
    setErrors({})
    try {
      onSaved(await api(`/internships/requests/${request.id}/start/`, { method: 'POST' }))
    } catch (err) {
      setErrors(err.data && typeof err.data === 'object' ? err.data : { detail: err.message })
    }
  }

  const byKind = Object.fromEntries(request.documents.map((d) => [d.kind, d]))
  const problems = Object.values(errors).flat()
  return (
    <section aria-label="Internship documents">
      <h2>Your internship</h2>
      {notStarted && (
        <p className="notice">When you join the company, record your site supervisor, upload the joining form and
          start the internship.</p>
      )}
      <SiteSupervisor request={request} onSaved={onSaved} />
      <h3>Documents</h3>
      <ul className="doc-list">
        {DOCUMENT_KINDS.map((entry) => (
          <DocumentRow key={entry.kind} request={request} entry={entry} doc={byKind[entry.kind]}
            item={scheduleItem(request, entry.kind)} onSaved={onSaved} />
        ))}
      </ul>
      {notStarted && (
        <div className="actions">
          <button type="button" onClick={start}>Start internship</button>
        </div>
      )}
      {problems.length > 0 && <p className="field-error" role="alert">{problems.join(' ')}</p>}
      {request.status === 'in_progress' && <WorkEntries request={request} onSaved={onSaved} />}
    </section>
  )
}
