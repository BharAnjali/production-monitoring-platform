import { Outlet } from 'react-router-dom'

/** Centered card used by the login and registration pages. */
export function AuthLayout() {
  return (
    <div className="auth">
      <div className="auth__card">
        <div className="auth__brand">
          <span className="sidebar__logo" aria-hidden="true" />
          Production Monitoring
        </div>
        <Outlet />
      </div>
    </div>
  )
}
