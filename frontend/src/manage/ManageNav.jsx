import { NavLink } from 'react-router-dom'

const PAGES = [['/manage/users', 'Users'], ['/manage/departments', 'Departments'],
  ['/manage/programs', 'Programs'], ['/manage/cycles', 'Scholarship cycles'],
  ['/manage/deadlines', 'Internship deadlines'],
  ['/manage/audit', 'Audit log']]

/** The Administrator's Manage area: one page per kind of record. */
export default function ManageNav() {
  return (
    <nav className="jump manage-nav" aria-label="Manage">
      {PAGES.map(([to, label]) => (
        <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : undefined)}>{label}</NavLink>
      ))}
    </nav>
  )
}
