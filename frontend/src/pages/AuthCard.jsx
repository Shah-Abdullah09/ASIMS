import logo from '../assets/au-logo.png'

/** The card shared by the sign-in, registration and password pages: logo, title, a short line, the form, and
 * links below the card. */
export default function AuthCard({ title, subtitle, links, showLogo = true, children }) {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <div className="auth-head">
          {showLogo && <img className="auth-logo" src={logo} alt="Air University logo" />}
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {children}
      </div>
      {links && <div className="auth-links">{links}</div>}
    </main>
  )
}
