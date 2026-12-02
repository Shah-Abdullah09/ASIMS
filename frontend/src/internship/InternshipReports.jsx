import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, downloadProtectedFile } from '../api.js'
import { CountTable, StatTiles } from '../common/ReportParts.jsx'

/** Internship figures for one year (of the start date) or all, and the CSV export (Placement and Administrator). */
export default function InternshipReports() {
  const [year, setYear] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api(`/reports/internships/${year ? `?year=${year}` : ''}`).then(setData).catch((e) => setError(e.message))
  }, [year])

  async function exportCsv() {
    setError('')
    try {
      await downloadProtectedFile(`/reports/internships.csv${year ? `?year=${year}` : ''}`,
        `asims-internships-${year || 'all'}.csv`)
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <main className="sch-page">
      <p className="crumbs"><Link to="/dashboard">Dashboard</Link></p>
      <h1>Internship reports</h1>
      <div className="filters">
        <label>Year
          <select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">All years</option>
            {(data?.years ?? []).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <button type="button" onClick={exportCsv}>Download CSV (Excel)</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!data ? <p className="loading">Loading...</p> : (
        <>
          <StatTiles tiles={[['Submitted', data.submitted], ['In progress', data.in_progress],
            ['Completed', data.completed], ['Rejected', data.rejected],
            ['Average total', data.average_total ? `${data.average_total} / 100` : '—']]} />
          <p className="field-hint">Drafts are not counted. The year is the year the internship starts.</p>
          <div className="report-tables">
            <CountTable id="by-stage" title="By stage" rows={data.by_stage}
              columns={[['Stage', (r) => r.label], ['Internships', (r) => r.count, true]]} />
            <CountTable id="by-department" title="By department" rows={data.by_department}
              columns={[['Department', (r) => r.department], ['Submitted', (r) => r.submitted, true],
                ['Completed', (r) => r.completed, true], ['Rejected', (r) => r.rejected, true]]} />
            <CountTable id="by-company" title="Companies (top 10)" rows={data.by_company}
              columns={[['Company', (r) => r.company], ['Internships', (r) => r.count, true]]} />
            <CountTable id="grades" title="Grades of completed internships" rows={data.grades}
              columns={[['Grade', (r) => r.grade], ['Students', (r) => r.count, true]]} />
          </div>
        </>
      )}
    </main>
  )
}
