// Labels and choices of the internship request (they match the server's choices).

export const STATUS_LABELS = {
  draft: 'Draft',
  dic_review: 'Submitted to DIC',
  returned: 'Returned to student',
  placement_approval: 'Pending Placement approval',
  approved: 'Approved, letter issued',
  supervisor_assigned: 'Supervisor assigned',
  rejected: 'Rejected',
}

/** The request chain in order, for the progress line. */
export const STAGES = ['dic_review', 'placement_approval', 'approved', 'supervisor_assigned']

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
}

/** One line of the history: what happened and by whom. */
export const historyTitle = (h) => `${ACTION_LABELS[h.action] ?? STATUS_LABELS[h.to_status]} by ${h.changed_by_role}`

/** Staff who work on internship requests, and what their queue holds (the server decides which requests). */
export const STAFF_QUEUES = {
  dic: 'Requests from your department: forward or return them, and assign a Faculty Supervisor once approved.',
  placement_officer: 'Requests forwarded by the DICs: approve, return or reject them, and handle the recommendation letters.',
  administrator: 'Every internship request at every stage. You can take the Placement Office actions.',
}
export const INTERNSHIP_STAFF = Object.keys(STAFF_QUEUES)

/** Where the DIC chooses the Faculty Supervisor: once the letter is issued, and later to change them. */
export const SUPERVISOR_STAGES = ['approved', 'supervisor_assigned']
