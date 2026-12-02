import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import AuthCard from './AuthCard.jsx'

export default function Register() {
  const [departments, setDepartments] = useState([])
  const [programs, setPrograms] = useState([])
  const [form, setForm] = useState({ full_name: '', email: '', password: '', department: '', program: '' })
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  useEffect(() => {
    api('/departments/', { auth: false }).then(setDepartments).catch(() => setDepartments([]))
  }, [])

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value })

  function chooseDepartment(e) {
    const department = e.target.value
    setForm({ ...form, department, program: '' })
    setPrograms([])
    if (department) {
      api(`/programs/?department=${department}`, { auth: false }).then(setPrograms).catch(() => setPrograms([]))
    }
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    try {
      const res = await api('/auth/register/', {
        method: 'POST',
        auth: false,
        body: { ...form, department: Number(form.department), program: form.program ? Number(form.program) : null },
      })
      setDone(res.detail)
    } catch (err) {
      setError(err.message)
    }
  }

  if (done) {
    return (
      <AuthCard title="Check your email" links={<Link to="/login">Back to login</Link>}>
        <p role="status">{done}</p>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Student Registration" subtitle="Create your ASIMS account with your university email."
      links={<span>Already registered? <Link to="/login">Log in</Link></span>}>
      <form onSubmit={onSubmit}>
        <label>
          Full name
          <input value={form.full_name} onChange={set('full_name')} required />
        </label>
        <label>
          Email
          <input type="email" value={form.email} onChange={set('email')} required />
        </label>
        <label>
          Department
          <select value={form.department} onChange={chooseDepartment} required>
            <option value="">Select department</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        {programs.length > 0 && (
          <label>
            Program
            <select value={form.program} onChange={set('program')}>
              <option value="">Select program</option>
              {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label>
          Password
          <input type="password" value={form.password} onChange={set('password')} required />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit">Register</button>
      </form>
    </AuthCard>
  )
}
