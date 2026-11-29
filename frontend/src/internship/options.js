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

// Internship policy: duration in weeks (6 weeks to 6 months)
export const MIN_WEEKS = 6
export const MAX_WEEKS = 26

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
