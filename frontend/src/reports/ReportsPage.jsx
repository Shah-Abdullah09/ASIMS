import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, downloadProtectedFile } from '../api.js'
import { useAuth } from '../AuthContext.jsx'
import { rupees } from '../common/convert.js'
import { CountTable, StatTiles } from '../common/ReportParts.jsx'

const CAN_EXPORT = ['placement_officer', 'administrator']

/** Scholarship figures for one cycle or all: headline numbers, then counts by stage and by department. */
export default function ReportsPage() {
  const { user } = useAuth()
  const [cycles, setCycles] = useState([])
  const [cycle, setCycle] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { api('/scholarships/cycles/').then(setCycles).catch(() => setCycles([])) }, [])
  useEffect(() => {
    api(`/reports/scholarships/${cycle ? `?cycle=${cycle}` : ''}`).then(setData).catch((e) => setError(e.message))
  }, [cycle])

  async function exportCsv() {
    setError('')
    const name = cycles.find((c) => String(c.id) === cycle)?.name || 'all'
    try {
      await downloadProtectedFile(`/reports/scholarships.csv${cycle ? `?cycle=${cycle}` : ''}`, `asims-scholarships-${name}.csv`)
    } catch (err) {
      setError(err.message)
    }
  }

  const tiles = data && [
    ['Submitted', data.submitted], ['In progress', data.in_progress], ['Approved', data.approved],
    ['Rejected', data.rejected], ['Completed', data.completed], ['Average approved', `${data.average_percentage}%`],
    ['Scholarship amount adjusted', rupees(data.total_scholarship_amount)],
  ]
  return (
    <main className="sch-page">
      <p className="crumbs"><Link to="/dashboard">Dashboard</Link></p>
      <h1>Scholarship reports</h1>
      <div className="filters">
        <label>Cycle
          <select value={cycle} onChange={(e) => setCycle(e.target.value)}>
            <option value="">All cycles</option>
            {cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {CAN_EXPORT.includes(user.role) && <button type="button" onClick={exportCsv}>Download CSV (Excel)</button>}
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!data ? <p className="loading">Loading...</p> : (
        <>
          <StatTiles tiles={tiles} />
          <p className="field-hint">Drafts are not counted. Approved includes completed cases.</p>
          <div className="report-tables">
            <CountTable id="by-stage" title="By stage" rows={data.by_stage}
              columns={[['Stage', (r) => r.label], ['Applications', (r) => r.count, true]]} />
            <CountTable id="by-department" title="By department" rows={data.by_department} empty="No applications yet."
              columns={[['Department', (r) => r.department], ['Submitted', (r) => r.submitted, true],
                ['Approved', (r) => r.approved, true], ['Rejected', (r) => r.rejected, true]]} />
          </div>
        </>
      )}
    </main>
  )
}
