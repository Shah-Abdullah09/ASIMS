import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import { fieldError, toDate, toInput, toNumber } from '../common/convert.js'
import { Input, Select, TextArea } from '../common/fields.jsx'
import { lastRemarks } from '../common/history.js'
import CompanyPicker from './CompanyPicker.jsx'
import { EDITABLE, MAX_WEEKS, MIN_WEEKS, MODE_OPTIONS } from './options.js'

const toForm = (r) => ({ program: toInput(r.program), semester: toInput(r.semester), start_date: toInput(r.start_date),
  duration_weeks: toInput(r.duration_weeks), mode: r.mode, note: '' })

/** The student fills in the internship request and submits it to the DIC (again, after a return). */
export default function InternshipForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [request, setRequest] = useState(null)
  const [form, setForm] = useState(null)
  const [company, setCompany] = useState(null)
  const [programs, setPrograms] = useState([])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    api(`/internships/requests/${id}/`)
      .then((r) => { setRequest(r); setForm(toForm(r)); setCompany(r.company_detail) })
      .catch((err) => setLoadError(err.message))
    if (user.department) api(`/programs/?department=${user.department}`, { auth: false }).then(setPrograms).catch(() => {})
  }, [id, user.department])

  if (loadError) return <main className="sch-page"><p className="field-error" role="alert">{loadError}</p></main>
  if (!request) return <main className="sch-page"><p>Loading...</p></main>

  const returned = request.status === 'returned'
  const payload = () => ({ program: form.program ? Number(form.program) : null, semester: toNumber(form.semester),
    company: company?.id ?? null, start_date: toDate(form.start_date), duration_weeks: toNumber(form.duration_weeks),
    mode: form.mode })

  async function send(submit) {
    setSaving(true)
    setErrors({})
    setSaved('')
    try {
      const updated = await api(`/internships/requests/${id}/`, { method: 'PATCH', body: payload() })
      setRequest(updated)
      if (!submit) {
        setSaved('Draft saved.')
        return
      }
      await api(`/internships/requests/${id}/submit/`, { method: 'POST', body: { remarks: form.note } })
      navigate(`/internships/${id}`)
    } catch (err) {
      setErrors(err.data && typeof err.data === 'object' ? err.data : { detail: err.message })
    } finally {
      setSaving(false)
    }
  }

  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }))
  const crumbs = <p className="crumbs"><Link to="/internships">My internship requests</Link> / {request.reference}</p>
  if (!EDITABLE.includes(request.status)) {
    return (
      <main className="sch-page">
        {crumbs}
        <h1>Internship request</h1>
        <p className="notice">This request has been submitted and can no longer be changed.</p>
        <Link className="button" to={`/internships/${id}`}>View status</Link>
      </main>
    )
  }
  const general = [errors.detail, errors.non_field_errors].flat().filter(Boolean)
  return (
    <main className="sch-page">
      {crumbs}
      <h1>Internship request</h1>
      {returned && (
        <div className="notice" role="status">
          <p><strong>Returned for corrections.</strong> {lastRemarks(request.status_history, 'return')}</p>
          <p>Correct the request and submit it to your DIC again.</p>
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(true) }} noValidate aria-label="Internship request">
        <div className="grid">
          <Select form={form} set={set} errors={errors} name="program" label="Program" required
            options={programs.map((p) => ({ value: String(p.id), label: p.name }))} />
          <Input form={form} set={set} errors={errors} name="semester" label="Semester" type="number" min={1} max={12} required />
          <Input form={form} set={set} errors={errors} name="start_date" label="Starting date" type="date" required />
          <Input form={form} set={set} errors={errors} name="duration_weeks" label="Expected duration (weeks)" type="number"
            min={MIN_WEEKS} max={MAX_WEEKS} hint={`${MIN_WEEKS} to ${MAX_WEEKS} weeks`} required />
          <Select form={form} set={set} errors={errors} name="mode" label="Mode" options={MODE_OPTIONS} required />
        </div>
        <CompanyPicker company={company} onChange={setCompany} error={fieldError(errors, 'company')} />
        {returned && (
          <TextArea form={form} set={set} errors={errors} name="note" label="What did you change? (shown to your DIC)"
            maxLength={2000} rows={3} />
        )}
        {general.length > 0 && <p className="field-error" role="alert">{general.join(' ')}</p>}
        {saved && <p className="notice-ok" role="status">{saved}</p>}
        <div className="actions">
          <button type="button" className="secondary" disabled={saving} onClick={() => send(false)}>Save draft</button>
          <button type="submit" disabled={saving}>{returned ? 'Submit to DIC again' : 'Submit to DIC'}</button>
        </div>
      </form>
    </main>
  )
}
