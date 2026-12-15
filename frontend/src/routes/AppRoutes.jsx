import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '../layouts/AppLayout'
import { AuthLayout } from '../layouts/AuthLayout'
import { ForbiddenPage } from '../pages/ForbiddenPage'
import { LoginPage } from '../pages/LoginPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { RegisterPage } from '../pages/RegisterPage'
import { ServiceDetailPage } from '../pages/ServiceDetailPage'
import { ServiceFormPage } from '../pages/ServiceFormPage'
import { ServicesPage } from '../pages/ServicesPage'
import { SystemStatusPage } from '../pages/SystemStatusPage'
import { UsersPage } from '../pages/UsersPage'
import { GuestOnlyRoute, ProtectedRoute, RoleRoute } from './ProtectedRoute'

// Dashboard, Incidents, Alerts and Reports are added in later phases.
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<GuestOnlyRoute />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route index element={<Navigate to="/services" replace />} />
          <Route path="/services" element={<ServicesPage />} />
          <Route path="/services/:id" element={<ServiceDetailPage />} />
          <Route path="/status" element={<SystemStatusPage />} />
          <Route element={<RoleRoute roles={['ADMIN']} />}>
            <Route path="/services/new" element={<ServiceFormPage />} />
            <Route path="/services/:id/edit" element={<ServiceFormPage />} />
            <Route path="/users" element={<UsersPage />} />
          </Route>
          <Route path="/forbidden" element={<ForbiddenPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  )
}
