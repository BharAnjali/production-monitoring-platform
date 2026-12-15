import { Navigate, Route, Routes } from 'react-router-dom'
import { SystemStatusPage } from '../pages/SystemStatusPage'

// Pages (Login, Dashboard, Services, ...) are added here phase by phase.
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/status" element={<SystemStatusPage />} />
      <Route path="*" element={<Navigate to="/status" replace />} />
    </Routes>
  )
}
