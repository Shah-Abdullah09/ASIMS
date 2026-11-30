import { addDays, todayIso } from '../common/dates.js'

// Labels and choices of the internship request (they match the server's choices).

export const STATUS_LABELS = {
  draft: 'Draft',
  dic_review: 'Submitted to DIC',
  returned: 'Returned to student',
  placement_approval: 'Pending Placement approval',
  approved: 'Approved, letter issued',
  supervisor_assigned: 'Supervisor assigned',
  in_progress: 'Internship in progress',
  faculty_review: 'Under Faculty Review',
  dic_verification: 'Under DIC Verification',
  placement_verification: 'Under Placement Verification',
  documents_incomplete: 'Documents Incomplete',
  completed: 'Completed',
  rejected: 'Rejected',
}

/** The request chain in order, for the progress line. */
export const STAGES = ['dic_review', 'placement_approval', 'approved', 'supervisor_assigned', 'in_progress',
  'faculty_review', 'dic_verification', 'placement_verification', 'completed']

/** Where the student adds documents and the site supervisor: once the Faculty Supervisor is assigned. */
export const WORK_STAGES = ['supervisor_assigned', 'in_progress', 'documents_incomplete']

/** The documents the student uploads (all four are needed to complete the internship). */
export const DOCUMENT_KINDS = [
  { kind: 'joining_form', label: 'Joining form', hint: 'Needed to start the internship.' },
  { kind: 'acceptance_letter', label: 'Acceptance / confirmation letter', hint: 'From the company.' },
  { kind: 'final_report', label: 'Final internship report', hint: 'At the end of the internship.' },
  { kind: 'completion_certificate', label: 'Completion certificate', hint: 'From the company, at the end.' },
]

export const EDITABLE = ['draft', 'returned']

export const MODE_OPTIONS = [
  { value: 'on_site', label: 'On-site' },
  { value: 'remote', label: 'Remote' },
  { value: 'hybrid', label: 'Hybrid' },
]

// Internship policy (Form C): a summer internship of 6 or 8 weeks
export const DURATION_OPTIONS = [{ value: '6', label: '6 weeks' }, { value: '8', label: '8 weeks' }]

const ACTION_LABELS = {
  submit: 'Submitted to the DIC',
  resubmit: 'Submitted to the DIC again',
  forward: 'Forwarded to the Placement Office',
  return: 'Returned for corrections',
  approve: 'Approved, recommendation letter issued',
  reject: 'Not approved',
  assign_supervisor: 'Faculty Supervisor assigned',
  start: 'Internship started',
  submit_final: 'Final work submitted',
  return_final: 'Final work returned to the student',
  submit_evaluation: 'Evaluated and graded',
  verify: 'Verified and forwarded to the Placement Office',
  return_to_supervisor: 'Returned to the Faculty Supervisor',
  return_to_student: 'Returned to the student',
  complete: 'Completed: all documents verified',
  return_documents: 'Returned for documents',
  resubmit_documents: 'Documents sent again',
}

/** One line of the history: what happened and by whom. */
export const historyTitle = (h) => `${ACTION_LABELS[h.action] ?? STATUS_LABELS[h.to_status]} by ${h.changed_by_role}`

/** Staff who work on internship requests, and what their queue holds (the server decides which requests). */
export const STAFF_QUEUES = {
  dic: 'Requests from your department: forward or return them, and assign a Faculty Supervisor once approved.',
  placement_officer: 'Requests forwarded by the DICs: approve, return or reject them, and handle the recommendation letters.',
  administrator: 'Every internship request at every stage. You can take the Placement Office actions.',
  faculty_supervisor: 'Your students: their documents, weekly activity log and progress reports to review.',
}
export const INTERNSHIP_STAFF = Object.keys(STAFF_QUEUES)

/** Whether a week of the internship has started (its log entry, and a report due that week, can be written). */
export const weekStarted = (request, week) => addDays(request.start_date, (week - 1) * 7) <= todayIso()

/** The due date of an item of the internship (`key`: report-<n>, week-<n> or a document kind), as the server
 * schedules it: { due_on, done, overdue }, or undefined before the internship starts. */
export const scheduleItem = (request, key) => request.schedule.find((item) => item.key === key)

/** The blank official forms, to print and fill in by hand. */
export const BLANK_FORMS = [
  { title: 'Form C, site supervisor evaluation', url: '/api/v1/internships/blank-forms/form-c/' },
  { title: 'Form D, progress form', url: '/api/v1/internships/blank-forms/form-d/' },
  { title: 'Form E, activity log', url: '/api/v1/internships/blank-forms/form-e/' },
]

/** The Placement Office's check of a document at the final verification. */
export const DOCUMENT_REVIEW = { verified: 'Verified', needs_clarification: 'Needs clarification' }

/** The fields of a Form E log entry and of a Form D progress report. */
export const LOG_FIELDS = [{ name: 'tasks', label: 'Tasks performed' }]
export const REPORT_FIELDS = [
  { name: 'tasks_performed', label: 'Tasks assigned and performed', hint: 'Assigned duties and completed tasks.' },
  { name: 'learning_experience', label: 'Learning experience', hint: 'Skills and knowledge gained.' },
  { name: 'challenges', label: 'Limitations and challenges', hint: 'Obstacles while fulfilling the tasks.' },
]

/** Where the DIC chooses the Faculty Supervisor: once the letter is issued, and later to change them. */
export const SUPERVISOR_STAGES = ['approved', 'supervisor_assigned']
