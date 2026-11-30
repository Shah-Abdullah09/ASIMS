/** Headline figures as tiles: [[label, value], ...]. */
export function StatTiles({ tiles }) {
  return (
    <ul className="stat-tiles" aria-label="Headline figures">
      {tiles.map(([label, value]) => (
        <li key={label} className="stat-tile"><span className="stat-value">{value}</span><span className="stat-label">{label}</span></li>
      ))}
    </ul>
  )
}

/** A titled table of counts. `columns`: [[heading, row => value, numeric?], ...]; the first column names the row. */
export function CountTable({ id, title, rows, columns, empty = 'Nothing yet.' }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {rows.length === 0 ? <p>{empty}</p> : (
        <table className="list-table">
          <thead>
            <tr>{columns.map(([heading, , numeric]) => <th key={heading} scope="col" className={numeric ? 'num' : undefined}>{heading}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={columns[0][1](row)}>
                {columns.map(([heading, value, numeric]) => <td key={heading} className={numeric ? 'num' : undefined}>{value(row)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
