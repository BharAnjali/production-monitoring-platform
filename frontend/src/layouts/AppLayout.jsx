import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark'
import { useAuth } from '../hooks/useAuth'

// Only pages that exist are listed; later phases add Dashboard, Incidents, Alerts, Reports.
const NAV = [
  { to: '/services', label: 'Services' },
  { to: '/status', label: 'System status' },
  { to: '/users', label: 'Users', roles: ['ADMIN'] },
]

const ROLE_LABELS = { ADMIN: 'Admin', DEVELOPER: 'Developer' }

export function AppLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const onLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar__brand">
          <BrandMark />
          <span className="sidebar__brand-name">Monitoring</span>
        </div>
        <nav className="nav" aria-label="Main">
          {NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-link${isActive ? ' nav-link--active' : ''}`}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar__user">
          <div className="sidebar__name">{user.fullName}</div>
          <div className="sidebar__role">{ROLE_LABELS[user.role] ?? user.role}</div>
          <button className="btn btn--sm" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="shell__main">
        <Outlet />
      </div>
    </div>
  )
}
