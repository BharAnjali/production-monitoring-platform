import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext } from '../context/auth-context'
import { ADMIN, DEV } from '../test/render'
import { ProtectedRoute, RoleRoute } from './ProtectedRoute'

function renderAt(path, auth) {
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<p>login page</p>} />
          <Route path="/forbidden" element={<p>forbidden page</p>} />
          <Route element={<ProtectedRoute />}>
            <Route path="/status" element={<p>status page</p>} />
            <Route element={<RoleRoute roles={['ADMIN']} />}>
              <Route path="/users" element={<p>users page</p>} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('route guards', () => {
  it('shows a spinner while the session is being checked', () => {
    renderAt('/status', { status: 'loading', user: null })
    expect(screen.getByRole('status')).toBeInTheDocument()
  })

  it('sends anonymous users to /login', () => {
    renderAt('/status', { status: 'anonymous', user: null })
    expect(screen.getByText('login page')).toBeInTheDocument()
  })

  it('renders protected pages for signed-in users', () => {
    renderAt('/status', { status: 'authenticated', user: DEV })
    expect(screen.getByText('status page')).toBeInTheDocument()
  })

  it('blocks admin pages for a developer', () => {
    renderAt('/users', { status: 'authenticated', user: DEV })
    expect(screen.getByText('forbidden page')).toBeInTheDocument()
  })

  it('allows admin pages for an admin', () => {
    renderAt('/users', { status: 'authenticated', user: ADMIN })
    expect(screen.getByText('users page')).toBeInTheDocument()
  })
})
