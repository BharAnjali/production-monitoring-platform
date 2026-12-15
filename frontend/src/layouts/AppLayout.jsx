import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { alertsApi, BADGES_STALE_EVENT, incidentsApi } from '../api/incidents'
import { usePolling } from '../hooks/usePolling'
import { BrandMark } from '../components/BrandMark'
import { useAuth } from '../hooks/useAuth'

// Every page of the app, in the order an on-call engineer needs them.
const NAV = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/services', label: 'Services' },
  { to: '/incidents', label: 'Incidents', badge: 'incidents' },
  { to: '/alerts', label: 'Alerts', badge: 'alerts' },
  { to: '/reports', label: 'Reports' },
  { to: '/status', label: 'System status' },
  { to: '/users', label: 'Users', roles: ['ADMIN'] },
]

const ROLE_LABELS = { ADMIN: 'Admin', DEVELOPER: 'Developer' }

export function AppLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const badges = useNavBadges()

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
              <span>{n.label}</span>
              {n.badge && badges[n.badge] > 0 && (
                <span className={`nav-badge nav-badge--${n.badge}`} aria-label={`${badges[n.badge]} ${n.badge === 'alerts' ? 'not acknowledged' : 'active'}`}>
                  {badges[n.badge]}
                </span>
              )}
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

/** Live counts for the navigation: active incidents and unacknowledged alerts. */
function useNavBadges() {
  const poll = usePolling(30_000)
  const [badges, setBadges] = useState({ incidents: 0, alerts: 0 })
  const [stale, setStale] = useState(0)
  useEffect(() => {
    const onStale = () => setStale((n) => n + 1)
    window.addEventListener(BADGES_STALE_EVENT, onStale)
    return () => window.removeEventListener(BADGES_STALE_EVENT, onStale)
  }, [])
  useEffect(() => {
    let cancelled = false
    Promise.all([incidentsApi.stats(), alertsApi.stats()])
      .then(([i, a]) => !cancelled && setBadges({ incidents: i.active, alerts: a.byStatus.ACTIVE }))
      .catch(() => undefined) // badges are a hint; never block the layout
    return () => {
      cancelled = true
    }
  }, [poll, stale])
  return badges
}
