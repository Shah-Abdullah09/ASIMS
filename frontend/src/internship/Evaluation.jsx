import { useState } from 'react'
import { api, apiUpload, openProtectedFile } from '../api.js'
import FilePicker from '../common/FilePicker.jsx'
import { checkFile, uploadError } from '../common/files.js'

/** Forms to open and print: Forms D and E filled in with the student's work, or the blank forms. */
export function PrintForms({ forms, title = 'Forms to print and sign' }) {
  const [error, setError] = useState('')
  if (forms.length === 0) return null
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <div className="actions">
        {forms.map((f) => (
          <button key={f.url} type="button" className="secondary"
            onClick={() => openProtectedFile(f.url).catch((e) => setError(e.message))}>{f.title}</button>
        ))}
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </section>
  )
}

/** The marks, Form C and the grade. */
export function EvaluationFacts({ evaluation }) {
  const rows = [
    ['Forms D and E', `${evaluation.log_marks ?? '—'} / 20`],
    ['Final report', `${evaluation.final_report_marks ?? '—'} / 30`],
    ['Presentation / viva', `${evaluation.viva_marks ?? '—'} / 20`],
    ['Form C', evaluation.form_c_marks == null ? '—'
      : `${evaluation.form_c_marks} / 30 (ratings ${evaluation.form_c_total} / 45)`],
    ['Total', evaluation.total == null ? 'Not complete yet' : `${evaluation.total} / 100`],
    ['Grade', evaluation.grade ?? '—'],
  ]
  return (
    <>
      <dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {evaluation.remarks && <p className="prose">{evaluation.remarks}</p>}
    </>
  )
}

/** The signed Form C the site supervisor sent, uploaded (or replaced) by the Faculty Supervisor. */
export function FormCUpload({ request, onSaved }) {
  const [error, setError] = useState('')
  const formC = request.documents.find((d) => d.kind === 'form_c')

  async function upload(file) {
    const problem = checkFile(file)
    if (problem) return setError(problem)
    setError('')
    const data = new FormData()
    data.append('file', file)
    try {
      onSaved(await apiUpload(`/internships/review/requests/${request.id}/form-c/`, data))
    } catch (err) {
      setError(uploadError(err))
    }
  }

  return (
    <div className="field" role="group" aria-label="Signed Form C">
      <p>Signed Form C: {formC ? formC.original_name : 'not uploaded yet'}
        {formC?.review_note && <span className="field-hint"> ({formC.review_note})</span>}</p>
      <FilePicker label={formC ? 'Replace signed Form C' : 'Upload signed Form C'} ariaLabel="Upload signed Form C"
        onPick={upload} />
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

const blankMarks = (evaluation, marks) => Object.fromEntries(Object.keys(marks).map((k) => [k, evaluation?.[k] ?? '']))

/** The Faculty Supervisor enters the site supervisor's Form C ratings and the marks, and uploads the signed Form C;
 * the server works out the total and the grade. */
export function EvaluationForm({ request, onSaved }) {
  const { form_c_criteria: criteria, marks } = request.evaluation_form
  const evaluation = request.evaluation
  const [ratings, setRatings] = useState(() => criteria.map((_, i) => String(evaluation?.form_c_ratings[i] ?? '')))
  const [values, setValues] = useState(() => blankMarks(evaluation, marks))
  const [remarks, setRemarks] = useState(evaluation?.remarks ?? '')
  const [errors, setErrors] = useState({})
  const [saved, setSaved] = useState('')
  const base = `/internships/review/requests/${request.id}`

  async function save(e) {
    e.preventDefault()
    setErrors({})
    setSaved('')
    const body = { remarks, ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === '' ? null : v])) }
    if (ratings.every(Boolean)) body.form_c_ratings = ratings.map(Number)
    try {
      onSaved(await api(`${base}/evaluation/`, { method: 'POST', body }))
      setSaved('Saved.')
    } catch (err) {
      setErrors(err.data && typeof err.data === 'object' ? err.data : { detail: err.message })
    }
  }

  const error = (k) => errors[k] && [].concat(errors[k]).join(' ')
  return (
    <form className="decision-panel" onSubmit={save} noValidate aria-label="Evaluation">
      <h2>Evaluation</h2>
      <h3>Form C (from the site supervisor)</h3>
      <p className="field-hint">1 = does not meet expectations ... 5 = far above expectations</p>
      {criteria.map((text, i) => (
        <div className="field rating-row" key={text}>
          <label htmlFor={`rating-${i}`}>{i + 1}. {text}</label>
          <select id={`rating-${i}`} value={ratings[i]}
            onChange={(e) => setRatings((r) => r.map((x, j) => (j === i ? e.target.value : x)))}>
            <option value="">Rating</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      ))}
      {error('form_c_ratings') && <p className="field-error">{error('form_c_ratings')}</p>}
      <FormCUpload request={request} onSaved={onSaved} />
      <h3>Marks</h3>
      <div className="marks-grid">
        {Object.entries(marks).map(([name, most]) => (
          <div className="field" key={name}>
            <label htmlFor={name}>{{ log_marks: 'Forms D and E', final_report_marks: 'Final report',
              viva_marks: 'Presentation / viva' }[name]} (out of {most})</label>
            <input id={name} type="number" min={0} max={most} step="0.5" value={values[name]}
              onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))} />
            {error(name) && <p className="field-error">{error(name)}</p>}
          </div>
        ))}
      </div>
      <div className="field">
        <label htmlFor="evaluation-remarks">Remarks</label>
        <textarea id="evaluation-remarks" rows={3} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </div>
      {error('detail') && <p className="field-error" role="alert">{error('detail')}</p>}
      {saved && <p className="notice-ok" role="status">{saved}</p>}
      <button type="submit">Save evaluation</button>
      {evaluation && <EvaluationFacts evaluation={evaluation} />}
      <p className="field-hint">When everything is entered and all the work is accepted, choose "Submit evaluation and
        grade" in the Decision box.</p>
    </form>
  )
}
