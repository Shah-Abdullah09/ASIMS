import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { Input, TextArea } from '../common/fields.jsx'

const FIELDS = ['name', 'address', 'contact_person', 'contact_email', 'contact_phone']
const messages = (err) => (err?.data && typeof err.data === 'object' ? Object.values(err.data).flat().join(' ') : err.message)

/** One company: its details can be corrected, or it can be merged into another when it is a duplicate. */
function CompanyRow({ company, companies, onChanged }) {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map((f) => [f, company[f]])))
  const [errors, setErrors] = useState({})
  const [into, setInto] = useState('')
  const [error, setError] = useState('')

  async function save(e) {
    e.preventDefault()
    setErrors({})
    try {
      await api(`/internships/companies/${company.id}/`, { method: 'PATCH', body: form })
      setEditing(false)
      onChanged()
    } catch (err) {
      setErrors(err.data && typeof err.data === 'object' ? err.data : { detail: err.message })
    }
  }

  async function merge() {
    const target = companies.find((c) => String(c.id) === into)
    if (!window.confirm(`Merge "${company.name}" into "${target.name}"? Its internships move there and it is removed.`)) return
    setError('')
    try {
      await api(`/internships/companies/${company.id}/merge/`, { method: 'POST', body: { into: Number(into) } })
      onChanged()
    } catch (err) {
      setError(messages(err))
    }
  }

  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }))
  return (
    <li className="doc-slot" aria-label={company.name}>
      {editing ? (
        <form onSubmit={save} noValidate aria-label={`Edit ${company.name}`}>
          <div className="grid">
            <Input form={form} set={set} errors={errors} name="name" label="Company name" required />
            <Input form={form} set={set} errors={errors} name="contact_phone" label="Phone" required />
            <Input form={form} set={set} errors={errors} name="contact_person" label="Contact person" />
            <Input form={form} set={set} errors={errors} name="contact_email" label="Contact email" type="email" />
            <TextArea form={form} set={set} errors={errors} name="address" label="Address" required rows={3} />
          </div>
          <div className="actions">
            <button type="submit">Save</button>
            <button type="button" className="secondary" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          <div className="doc-head">
            <strong>{company.name}</strong>
            <span className="field-hint">{company.internship_count} internship(s)</span>
          </div>
          <p className="field-hint prose">{company.address}</p>
          <p className="field-hint">{[company.contact_person, company.contact_phone, company.contact_email].filter(Boolean).join(' · ')}</p>
          <div className="actions">
            <button type="button" className="secondary" onClick={() => setEditing(true)}>Edit</button>
            <label className="inline-field">Duplicate of
              <select value={into} onChange={(e) => setInto(e.target.value)}>
                <option value="">Choose a company</option>
                {companies.filter((c) => c.id !== company.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <button type="button" className="secondary" disabled={!into} onClick={merge}>Merge</button>
          </div>
        </>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </li>
  )
}

/** The Placement Office keeps the shared company list clean: corrects details and merges duplicates. */
export default function Companies() {
  const [companies, setCompanies] = useState(null)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const load = useCallback(() => api('/internships/companies/').then(setCompanies).catch((e) => setError(e.message)), [])
  useEffect(() => { load() }, [load])

  const shown = (companies ?? []).filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <main className="sch-page">
      <p className="crumbs"><Link to="/internships/review">Internship requests</Link></p>
      <h1>Companies</h1>
      <p className="field-hint">Students add companies when they request an internship. Correct the details here, and
        merge a company entered twice into the right one.</p>
      <div className="filters">
        <label>Search<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!companies ? <p className="loading">Loading...</p> : (
        <ul className="doc-list">
          {shown.map((c) => <CompanyRow key={`${c.id}-${c.internship_count}`} company={c} companies={companies} onChanged={load} />)}
        </ul>
      )}
    </main>
  )
}
