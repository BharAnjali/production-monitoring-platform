import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { useAuth } from '../hooks/useAuth'

/** Renders child routes only for signed-in users; otherwise sends them to /login. */
export function ProtectedRoute() {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <FullPageSpinner />
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }
  return <Outlet />
}

/**
 * Hides pages from users without the role. This is only for UX: the backend
 * enforces the same rule on every API call.
 */
export function RoleRoute({ roles }) {
  const { user } = useAuth()
  if (!user || !roles.includes(user.role)) return <Navigate to="/forbidden" replace />
  return <Outlet />
}

/** Login/register pages: a signed-in user is sent to the app instead. */
export function GuestOnlyRoute() {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <FullPageSpinner />
  if (status === 'authenticated') return <Navigate to={location.state?.from ?? '/'} replace />
  return <Outlet />
}
