import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithAuth } from '../test/render'
import { RegisterPage } from './RegisterPage'

const anonymous = { status: 'anonymous', user: null }

async function fill({ name = 'Ann Lee', email = 'ann@b.co', password = 'Good-pass-123', confirm = password } = {}) {
  await userEvent.type(screen.getByLabelText('Full name'), name)
  await userEvent.type(screen.getByLabelText('Email'), email)
  await userEvent.type(screen.getByLabelText('Password'), password)
  await userEvent.type(screen.getByLabelText('Confirm password'), confirm)
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
}

describe('RegisterPage', () => {
  it('enforces the password policy before calling the API', async () => {
    const { auth } = renderWithAuth(<RegisterPage />, { auth: anonymous, path: '/register' })
    await fill({ password: 'short1' })
    expect(screen.getByText('Use at least 10 characters')).toBeInTheDocument()
    expect(auth.register).not.toHaveBeenCalled()
  })

  it('requires matching passwords', async () => {
    renderWithAuth(<RegisterPage />, { auth: anonymous, path: '/register' })
    await fill({ confirm: 'Different-123' })
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument()
  })

  it('shows the backend message when registration is disabled', async () => {
    const register = vi.fn().mockRejectedValue({
      response: { status: 403, data: { message: 'Self-registration is disabled. Ask an admin for an account.' } },
    })
    renderWithAuth(<RegisterPage />, { auth: { ...anonymous, register }, path: '/register' })
    await fill()
    expect(await screen.findByRole('alert')).toHaveTextContent(/registration is disabled/i)
    expect(register).toHaveBeenCalledWith({ fullName: 'Ann Lee', email: 'ann@b.co', password: 'Good-pass-123' })
  })
})
