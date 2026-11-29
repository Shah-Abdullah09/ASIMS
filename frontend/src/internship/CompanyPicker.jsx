import { useState } from 'react'
import { api } from '../api.js'
import { Input, TextArea } from '../common/fields.jsx'

const BLANK = { name: '', address: '', contact_person: '', contact_email: '', contact_phone: '' }

/** Choose the company from the shared list, or add it when it is not there yet. Sits inside the request form, so it
 * uses buttons rather than a form of its own. */
export default function CompanyPicker({ company, onChange, error }) {
  const [search, setSearch] = useState('')
  const [results, setResults] = useState(null)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(BLANK)
  const [errors, setErrors] = useState({})
  const [problem, setProblem] = useState('')

  async function find() {
    setProblem('')
    try {
      setResults(await api(`/internships/companies/?search=${encodeURIComponent(search.trim())}`))
    } catch (err) {
      setProblem(err.message)
    }
  }

  async function add() {
    setErrors({})
    try {
      onChange(await api('/internships/companies/', { method: 'POST', body: form }))
      setAdding(false)
      setForm(BLANK)
    } catch (err) {
      setErrors(err.data && typeof err.data === 'object' ? err.data : { detail: err.message })
    }
  }

  function choose(chosen) {
    onChange(chosen)
    setResults(null)
    setSearch('')
  }

  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }))
  return (
    <fieldset className="company-picker">
      <legend>Company <span className="req" aria-hidden="true">*</span></legend>
      {company ? (
        <div>
          <p><strong>{company.name}</strong></p>
          <p className="field-hint prose">{company.address}</p>
          <p className="field-hint">{[company.contact_person, company.contact_phone, company.contact_email].filter(Boolean).join(' · ')}</p>
          <button type="button" className="secondary" onClick={() => onChange(null)}>Choose another company</button>
        </div>
      ) : adding ? (
        <div>
          <p className="field-hint">The letter is addressed to the contact person (or to the HR Manager when left empty).</p>
          <div className="grid">
            <Input form={form} set={set} errors={errors} name="name" label="Company name" required />
            <Input form={form} set={set} errors={errors} name="contact_phone" label="Phone" required />
            <Input form={form} set={set} errors={errors} name="contact_person" label="Contact person" />
            <Input form={form} set={set} errors={errors} name="contact_email" label="Contact email" type="email" />
            <TextArea form={form} set={set} errors={errors} name="address" label="Address" required rows={3} />
          </div>
          {errors.detail && <p className="field-error" role="alert">{errors.detail}</p>}
          <div className="actions">
            <button type="button" onClick={add}>Add company</button>
            <button type="button" className="secondary" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div>
          <div className="inline-form">
            <label className="visually-hidden" htmlFor="company-search">Search companies</label>
            <input id="company-search" type="search" placeholder="Search by company name" value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find() } }} />
            <button type="button" className="secondary" onClick={find}>Search</button>
          </div>
          {results && (results.length === 0 ? <p className="field-hint">No company found.</p> : (
            <ul className="doc-files" aria-label="Companies found">
              {results.map((c) => (
                <li key={c.id}>
                  <span className="doc-name">{c.name}</span>
                  <span className="field-hint">{c.address.split('\n')[0]}</span>
                  <span className="doc-actions"><button type="button" className="secondary" onClick={() => choose(c)}>Choose</button></span>
                </li>
              ))}
            </ul>
          ))}
          <button type="button" className="link-button neutral" onClick={() => setAdding(true)}>Not in the list? Add a new company</button>
          {problem && <p className="field-error" role="alert">{problem}</p>}
        </div>
      )}
      {error && <p className="field-error">{error}</p>}
    </fieldset>
  )
}
