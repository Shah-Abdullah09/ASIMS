/** A workflow stage as a coloured badge (the colour comes from the `chip-<status>` class in pages.css). */
export function StatusChip({ status, label }) {
  return <span className={`chip chip-${status}`}>{label}</span>
}

/** An on/off state as a badge: green when on, gray when off (accounts, departments, programs, cycles). */
export function ActiveChip({ active, on = 'Active', off = 'Inactive' }) {
  return <span className={`chip ${active ? 'chip-ok' : 'chip-draft'}`}>{active ? on : off}</span>
}
