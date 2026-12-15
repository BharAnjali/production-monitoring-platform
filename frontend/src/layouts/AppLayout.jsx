import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'

// Only pages that exist are listed; later phases add Dashboard, Services, etc.
const NAV = [
  { to: '/status', label: 'System status' },
  { to: '/users', label: 'Users', roles: ['ADMIN'] },
]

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
          <span className="sidebar__logo" aria-hidden="true" />
          Monitoring
        </div>
        <nav aria-label="Main">
          {NAV.filter((n) => !n.roles || n.roles.includes(user.role)).map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-link${isActive ? ' nav-link--active' : ''}`}>
              {n.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="shell__main">
        <header className="topbar">
          <div className="topbar__user">
            <span className="topbar__name">{user.fullName}</span>
            <span className={`role-tag role-tag--${user.role.toLowerCase()}`}>{user.role}</span>
          </div>
          <button className="btn btn--sm" onClick={onLogout}>
            Sign out
          </button>
        </header>
        <Outlet />
      </div>
    </div>
  )
}
