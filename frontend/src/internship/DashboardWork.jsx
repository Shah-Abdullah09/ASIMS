import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'

/** The internship work waiting on the dashboard: the student's current internship, or the staff member's counts,
 * each opening the queue at that stage. */
export default function DashboardWork() {
  const [data, setData] = useState(null)

  useEffect(() => { api('/internships/dashboard/').then(setData).catch(() => setData(null)) }, [])

  if (!data) return null
  if ('internship' in data) {
    const mine = data.internship
    if (!mine) return null
    return (
      <p className="notice" aria-label="Your internship">
        <Link to={`/internships/${mine.id}`}>Internship {mine.reference}</Link>: {mine.status_label}.
        {mine.overdue > 0 && ` ${mine.overdue} item(s) overdue.`}
      </p>
    )
  }
  if (!data.tiles?.length) return null
  return (
    <ul className="stat-tiles" aria-label="Internship work">
      {data.tiles.map((t) => (
        <li key={t.label} className="stat-tile">
          <span className="stat-value">{t.count}</span>
          <span className="stat-label">
            {t.status ? <Link to={`/internships/review?status=${t.status}`}>{t.label}</Link> : t.label}
          </span>
        </li>
      ))}
    </ul>
  )
}
