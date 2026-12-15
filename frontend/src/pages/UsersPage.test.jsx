import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { usersApi } from '../api/users'
import { ADMIN, renderWithAuth } from '../test/render'
import { UsersPage } from './UsersPage'

vi.mock('../api/users', () => ({ usersApi: { list: vi.fn(), create: vi.fn(), update: vi.fn() } }))

const rows = [
  { ...ADMIN, isActive: true, lastLoginAt: null, createdAt: '2026-12-01T00:00:00Z' },
  { id: 2, email: 'dev@test.local', fullName: 'Dev Kumar', role: 'DEVELOPER', isActive: true, lastLoginAt: null, createdAt: '2026-12-01T00:00:00Z' },
]
const page = (data = rows) => ({ data, meta: { page: 1, limit: 10, total: data.length, totalPages: 1 } })

describe('UsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usersApi.list.mockResolvedValue(page())
    usersApi.update.mockResolvedValue({})
  })

  it('lists users from the API and locks the admin\'s own row', async () => {
    renderWithAuth(<UsersPage />)
    expect(await screen.findByText('dev@test.local')).toBeInTheDocument()
    expect(screen.getByLabelText('Role of Asha Admin')).toBeDisabled()
    const myRow = screen.getByText('(you)').closest('tr')
    expect(within(myRow).queryByRole('button', { name: 'Deactivate' })).toBeNull()
  })

  it('changes a role through the API and reloads', async () => {
    renderWithAuth(<UsersPage />)
    await userEvent.selectOptions(await screen.findByLabelText('Role of Dev Kumar'), 'ADMIN')
    expect(usersApi.update).toHaveBeenCalledWith(2, { role: 'ADMIN' })
    await waitFor(() => expect(usersApi.list).toHaveBeenCalledTimes(2))
  })

  it('asks for confirmation before deactivating', async () => {
    renderWithAuth(<UsersPage />)
    const row = (await screen.findByText('dev@test.local')).closest('tr')
    await userEvent.click(within(row).getByRole('button', { name: 'Deactivate' }))
    expect(usersApi.update).not.toHaveBeenCalled()
    await userEvent.click(within(row).getByRole('button', { name: 'Confirm' }))
    expect(usersApi.update).toHaveBeenCalledWith(2, { isActive: false })
  })

  it('shows the API error when an action is refused', async () => {
    usersApi.update.mockRejectedValue({ response: { status: 409, data: { message: 'At least one active admin must remain' } } })
    renderWithAuth(<UsersPage />)
    await userEvent.selectOptions(await screen.findByLabelText('Role of Dev Kumar'), 'ADMIN')
    expect(await screen.findByRole('alert')).toHaveTextContent('At least one active admin must remain')
  })

  it('sends filters to the API and shows an empty state', async () => {
    usersApi.list.mockResolvedValue(page([]))
    renderWithAuth(<UsersPage />)
    await userEvent.selectOptions(screen.getByLabelText('Filter by role'), 'DEVELOPER')
    await waitFor(() =>
      expect(usersApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'DEVELOPER', page: 1 })),
    )
    expect(await screen.findByText('No users match these filters.')).toBeInTheDocument()
  })

  it('validates the create-user form before calling the API', async () => {
    renderWithAuth(<UsersPage />)
    await userEvent.click(screen.getByRole('button', { name: 'Add user' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create user' }))
    expect(screen.getByText('Email is required')).toBeInTheDocument()
    expect(usersApi.create).not.toHaveBeenCalled()
  })
})
