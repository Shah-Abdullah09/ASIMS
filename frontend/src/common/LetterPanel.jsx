import { useState } from 'react'
import { apiUpload, openProtectedFile } from '../api.js'
import { fieldError } from './convert.js'
import { day, todayIso } from './dates.js'
import { ACCEPT } from './files.js'

/** A generated letter for staff: open the letter (the signed scan once uploaded) or the generated PDF; Placement
 * records the date the signed letter was issued and may upload its scan. `facts` adds the letter's own rows,
 * `children` its own buttons; `name` is how the form is announced, e.g. "Signed award letter". */
export default function LetterPanel({ letter, signUrl, canSign, onSaved, name, facts = [], children }) {
  const [date, setDate] = useState(letter.signed_issued_on || todayIso())
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setDone('')
    const data = new FormData()
    data.append('signed_issued_on', date)
    if (file) data.append('file', file)
    try {
      const updated = await apiUpload(signUrl, data)
      setFile(null)
      setDone('Saved.')
      onSaved(updated)
    } catch (err) {
      setError(fieldError(err.data, 'signed_issued_on') || fieldError(err.data, 'file') || err.message)
    } finally {
      setBusy(false)
    }
  }

  const open = (url) => openProtectedFile(url).catch((e) => setError(e.message))
  return (
    <div className="award-letter">
      <dl className="facts">
        <div><dt>Reference</dt><dd>{letter.reference}</dd></div>
        <div><dt>Issued</dt><dd>{day(letter.issued_on)}</dd></div>
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        <div><dt>Signed letter issued</dt><dd>{letter.signed_issued_on ? day(letter.signed_issued_on) : 'Not yet'}</dd></div>
      </dl>
      <div className="actions">
        <button type="button" className="secondary" onClick={() => open(letter.generated_url)}>Open generated letter</button>
        {letter.signed_copy && (
          <button type="button" className="secondary" onClick={() => open(letter.download_url)}>Open signed scan</button>
        )}
        {children}
      </div>
      {canSign && (
        <form className="signed-form" onSubmit={save} aria-label={name}>
          <label>
            Signed letter issued on
            <input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label>
            Scan of the signed letter (optional{letter.signed_copy ? ', replaces the current one' : ''})
            <input type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files[0] || null)} />
          </label>
          <button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Record signed letter'}</button>
        </form>
      )}
      {done && <p className="notice-ok" role="status">{done}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}
