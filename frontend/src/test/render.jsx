import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext } from '../context/auth-context'

export const ADMIN = { id: 1, email: 'admin@test.local', fullName: 'Asha Admin', role: 'ADMIN' }
export const DEV = { id: 2, email: 'dev@test.local', fullName: 'Dev Kumar', role: 'DEVELOPER' }

/** Renders UI with a fake auth context and router. `routes` adds extra paths to land on. */
export function renderWithAuth(ui, { auth = {}, path = '/', routePath = '*', routes = [] } = {}) {
  const value = {
    status: 'authenticated',
    user: ADMIN,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    ...auth,
  }
  const result = render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={routePath} element={ui} />
          {routes.map(([p, el]) => (
            <Route key={p} path={p} element={el} />
          ))}
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
  return { ...result, auth: value }
}
