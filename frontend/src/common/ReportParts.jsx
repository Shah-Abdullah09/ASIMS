import { Link } from 'react-router-dom'

/** Headline figures as tiles: [[label, value, link?], ...]; a tile with a link opens the matching list. */
export function StatTiles({ tiles, label = 'Headline figures' }) {
  return (
    <ul className="stat-tiles" aria-label={label}>
      {tiles.map(([name, value, to]) => (
        <li key={name} className="stat-tile">
          <span className="stat-value">{value}</span>
          <span className="stat-label">{to ? <Link to={to}>{name}</Link> : name}</span>
        </li>
      ))}
    </ul>
  )
}

/** A titled table of counts. `columns`: [[heading, row => value, numeric?], ...]; the first column names the row. */
export function CountTable({ id, title, rows, columns, empty = 'Nothing yet.' }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {rows.length === 0 ? <p className="empty">{empty}</p> : (
        <div className="table-scroll">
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
        </div>
      )}
    </section>
  )
}
