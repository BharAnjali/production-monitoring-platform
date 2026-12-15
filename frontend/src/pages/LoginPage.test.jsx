import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithAuth } from '../test/render'
import { LoginPage } from './LoginPage'

const anonymous = { status: 'anonymous', user: null }

describe('LoginPage', () => {
  it('shows validation errors and does not call the API for empty input', async () => {
    const { auth } = renderWithAuth(<LoginPage />, { auth: anonymous, path: '/login' })
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByText('Email is required')).toBeInTheDocument()
    expect(screen.getByText('Password is required')).toBeInTheDocument()
    expect(auth.login).not.toHaveBeenCalled()
  })

  it('shows the server message on failed sign-in', async () => {
    const login = vi.fn().mockRejectedValue({ response: { status: 401, data: { message: 'Invalid email or password' } } })
    renderWithAuth(<LoginPage />, { auth: { ...anonymous, login }, path: '/login' })
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
  })

  it('explains rate limiting in plain words', async () => {
    const login = vi.fn().mockRejectedValue({ response: { status: 429, data: { message: 'ThrottlerException' } } })
    renderWithAuth(<LoginPage />, { auth: { ...anonymous, login }, path: '/login' })
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many attempts/i)
  })

  it('signs in with trimmed email', async () => {
    const login = vi.fn().mockResolvedValue({})
    renderWithAuth(<LoginPage />, { auth: { ...anonymous, login }, path: '/login' })
    await userEvent.type(screen.getByLabelText('Email'), '  a@b.co ')
    await userEvent.type(screen.getByLabelText('Password'), 'Secret-123x')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(login).toHaveBeenCalledWith('a@b.co', 'Secret-123x')
  })
})
