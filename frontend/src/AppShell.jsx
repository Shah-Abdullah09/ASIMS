import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import logo from './assets/au-logo.png'
import { useAuth } from './AuthContext.jsx'
import Icon from './common/icons.jsx'
import { navSections } from './nav.js'
import NotificationBell from './notifications/NotificationBell.jsx'
import { ROLE_LABELS } from './roles.js'

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')

function Brand() {
  return (
    <Link className="brand-link" to="/dashboard">
      <img className="brand-logo" src={logo} alt="Air University" />
      <span className="brand-text">
        <span className="brand-name">ASIMS</span>
        <span className="brand-sub">Air University Multan</span>
      </span>
    </Link>
  )
}

/** The signed-in person's menu: their name and role, change password and log out. */
function UserMenu({ user }) {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const box = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const close = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])

  function onLogout() {
    logout()
    navigate('/login')
  }

  return (
    <div className="user-menu" ref={box}>
      <button type="button" className="user-button" aria-expanded={open} aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}>
        <span className="avatar" aria-hidden="true">{initials(user.full_name)}</span>
        <span className="user-text">
          <span className="user-name">{user.full_name}</span>
          <span className="user-role">{ROLE_LABELS[user.role] ?? user.role}</span>
        </span>
        <Icon name="chevron" size={16} />
      </button>
      {open && (
        <div className="user-dropdown">
          <p className="user-dropdown-head">{user.email}</p>
          <Link to="/account/password" onClick={() => setOpen(false)}><Icon name="key" size={18} /> Change password</Link>
          <button type="button" onClick={onLogout}><Icon name="logout" size={18} /> Log out</button>
        </div>
      )}
    </div>
  )
}

/** Sidebar, top bar and content area for signed-in users; the sidebar becomes a drawer on small screens. */
export default function AppShell({ children }) {
  const { user } = useAuth()
  const location = useLocation()
  const [drawer, setDrawer] = useState(false)

  const closeButton = useRef(null)

  // a new page closes the drawer
  const [path, setPath] = useState(location.pathname)
  if (path !== location.pathname) {
    setPath(location.pathname)
    setDrawer(false)
  }

  // the open drawer takes the focus, and Escape closes it
  useEffect(() => {
    if (!drawer) return undefined
    closeButton.current?.focus()
    const close = (e) => e.key === 'Escape' && setDrawer(false)
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [drawer])

  if (!user) {
    return (
      <div className="auth-shell">
        {children}
        <footer className="auth-footer">Air University Multan · Automated Scholarship and Internship Management System</footer>
      </div>
    )
  }
  return (
    <div className={`shell${drawer ? ' drawer-open' : ''}`}>
      <aside className="sidebar" id="sidebar">
        <div className="sidebar-brand">
          <Brand />
          <button type="button" ref={closeButton} className="icon-button menu-toggle" aria-label="Close menu"
            onClick={() => setDrawer(false)}>
            <Icon name="close" size={22} />
          </button>
        </div>
        <nav aria-label="Main">
          {navSections(user.role).map((section) => (
            <div className="nav-section" key={section.title || 'main'}>
              {section.title && <p className="nav-title">{section.title}</p>}
              <ul>
                {section.items.map((it) => (
                  <li key={it.to}>
                    <NavLink to={it.to} end={it.to === '/reports'}><Icon name={it.icon} /> {it.label}</NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        {user.department_name && <p className="sidebar-foot">{user.department_name}</p>}
      </aside>
      {drawer && <div className="drawer-backdrop" onClick={() => setDrawer(false)} aria-hidden="true" />}
      <div className="shell-main">
        <header className="topbar">
          <button type="button" className="icon-button menu-toggle" aria-controls="sidebar" aria-expanded={drawer}
            aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Icon name="menu" size={22} />
          </button>
          <span className="topbar-title">Scholarship and Internship Management</span>
          <NotificationBell />
          <UserMenu user={user} />
        </header>
        <div className="content">{children}</div>
      </div>
    </div>
  )
}
