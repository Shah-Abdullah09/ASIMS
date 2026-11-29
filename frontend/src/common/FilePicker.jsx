import { useRef } from 'react'
import { ACCEPT } from './files.js'

/** A button that opens the file chooser (PDF, JPG or PNG) and hands the chosen file to `onPick`. */
export default function FilePicker({ label, onPick, disabled, ariaLabel }) {
  const input = useRef(null)
  return (
    <>
      <button type="button" className="secondary" disabled={disabled} aria-label={ariaLabel}
        onClick={() => input.current.click()}>
        {label}
      </button>
      <input ref={input} type="file" accept={ACCEPT} hidden data-testid={ariaLabel}
        onChange={(e) => {
          const file = e.target.files[0]
          e.target.value = '' // allow choosing the same file again
          if (file) onPick(file)
        }} />
    </>
  )
}
