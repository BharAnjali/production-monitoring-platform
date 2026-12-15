import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { alertsApi, BADGES_STALE_EVENT, incidentsApi } from '../api/incidents'
import { Icon } from '../components/Icon'
import { Logo } from '../components/Logo'
import { useAuth } from '../hooks/useAuth'
import { usePolling } from '../hooks/usePolling'

// Grouped by the job the reader is doing.
const NAV = [
  {
    group: 'Monitor',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
      { to: '/services', label: 'Services', icon: 'services' },
    ],
  },
  {
    group: 'Respond',
    items: [
      { to: '/incidents', label: 'Incidents', icon: 'incidents', badge: 'incidents' },
      { to: '/alerts', label: 'Alerts', icon: 'alerts', badge: 'alerts' },
    ],
  },
  { group: 'Analyze', items: [{ to: '/reports', label: 'Reports', icon: 'reports' }] },
  {
    group: 'Admin',
    items: [
      { to: '/status', label: 'System status', icon: 'status' },
      { to: '/users', label: 'Users', icon: 'users', roles: ['ADMIN'] },
    ],
  },
]

const ROLE_LABELS = { ADMIN: 'Admin', DEVELOPER: 'Developer' }

function initials(name) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('')
}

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
          <Logo size={32} />
        </div>
        <nav className="nav" aria-label="Main">
          {NAV.map((section) => {
            const items = section.items.filter((n) => !n.roles || n.roles.includes(user.role))
            if (items.length === 0) return null
            return (
              <div key={section.group} className="nav__group">
                <div className="nav__title">{section.group}</div>
                {items.map((n) => (
                  <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-link${isActive ? ' nav-link--active' : ''}`}>
                    <Icon name={n.icon} />
                    <span className="nav-link__label">{n.label}</span>
                    {n.badge && badges[n.badge] > 0 && (
                      <span
                        className={`nav-badge nav-badge--${n.badge}`}
                        aria-label={`${badges[n.badge]} ${n.badge === 'alerts' ? 'not acknowledged' : 'active'}`}
                      >
                        {badges[n.badge]}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            )
          })}
        </nav>
        <div className="sidebar__user">
          <span className="avatar" aria-hidden="true">
            {initials(user.fullName)}
          </span>
          <span className="sidebar__who">
            <span className="sidebar__name">{user.fullName}</span>
            <span className="sidebar__role">{ROLE_LABELS[user.role] ?? user.role}</span>
            {user.readOnly && <span className="demo-pill">Read-only demo</span>}
          </span>
          <button className="icon-btn" onClick={onLogout} title="Sign out" aria-label="Sign out">
            <Icon name="signout" />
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
