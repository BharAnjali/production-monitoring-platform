import { Outlet } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark'

/** Centered card used by the login and registration pages. */
export function AuthLayout() {
  return (
    <div className="auth">
      <div className="auth__card">
        <div className="auth__brand">
          <BrandMark />
          Production Monitoring
        </div>
        <Outlet />
      </div>
    </div>
  )
}
