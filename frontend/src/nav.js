/* The sidebar menu for each role. It is built from the same role lists as the routes in App.jsx, so a role only
   sees the pages it is allowed to open. */
import { INTERNSHIP_STAFF } from './internship/options.js'
import { PLACEMENT, QUEUES, REPORT_ROLES } from './review/roles.js'

const MANAGE = [
  ['/manage/users', 'Users', 'users'],
  ['/manage/departments', 'Departments', 'building'],
  ['/manage/programs', 'Programs', 'book'],
  ['/manage/cycles', 'Scholarship cycles', 'calendar'],
  ['/manage/deadlines', 'Internship deadlines', 'clock'],
  ['/manage/audit', 'Audit log', 'list'],
]

const item = ([to, label, icon]) => ({ to, label, icon })

/** [{ title, items: [{ to, label, icon }] }] for the signed-in user; empty sections are left out. */
export function navSections(role) {
  const work = []
  if (role === 'student') {
    work.push(item(['/scholarships', 'Scholarships', 'award']), item(['/internships', 'Internship', 'briefcase']))
  }
  if (QUEUES[role]) work.push(item(['/review', QUEUES[role].title, 'award']))
  if (INTERNSHIP_STAFF.includes(role)) work.push(item(['/internships/review', 'Internship requests', 'briefcase']))
  if (PLACEMENT.includes(role)) work.push(item(['/internships/companies', 'Companies', 'building']))

  const reports = []
  if (REPORT_ROLES.includes(role)) reports.push(item(['/reports', 'Scholarship reports', 'chart']))
  if (PLACEMENT.includes(role)) reports.push(item(['/reports/internships', 'Internship reports', 'chart']))

  return [
    { title: '', items: [item(['/dashboard', 'Dashboard', 'home']), item(['/notifications', 'Notifications', 'bell'])] },
    { title: 'My work', items: work },
    { title: 'Reports', items: reports },
    { title: 'Administration', items: role === 'administrator' ? MANAGE.map(item) : [] },
  ].filter((section) => section.items.length > 0)
}
