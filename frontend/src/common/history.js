// Reading a case's status history (oldest first), as the API returns it.

/** Where a rejected case stopped: the stage it was rejected from. */
export const rejectedAt = (history) => [...history].reverse().find((h) => h.to_status === 'rejected')?.from_status

/** The remarks of the latest action of this kind, e.g. why the case was last returned. */
export const lastRemarks = (history, action) => [...history].reverse().find((h) => h.action === action)?.remarks || ''
