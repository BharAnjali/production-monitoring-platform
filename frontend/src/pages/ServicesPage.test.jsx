import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { servicesApi } from '../api/services'
import { DEV, renderWithAuth } from '../test/render'
import { ServicesPage } from './ServicesPage'

vi.mock('../api/services', () => ({ servicesApi: { list: vi.fn(), stats: vi.fn() } }))

const service = (over = {}) => ({
  id: 1, name: 'payments-api', description: 'Card payments', environment: 'PRODUCTION',
  url: 'https://payments.example.com/health', healthStatus: 'UNHEALTHY', monitoringEnabled: true,
  lastCheckedAt: null, lastResponseTimeMs: null, createdBy: null,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...over,
})
const stats = (total = 2) => ({
  total,
  byEnvironment: { PRODUCTION: 1, STAGING: 1, DEVELOPMENT: 0 },
  byHealth: { HEALTHY: 1, DEGRADED: 0, UNHEALTHY: 1, UNKNOWN: 0 },
})
const page = (data) => ({ data, meta: { page: 1, limit: 20, total: data.length, totalPages: 1 } })

describe('ServicesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    servicesApi.stats.mockResolvedValue(stats())
    servicesApi.list.mockResolvedValue(
      page([service(), service({ id: 2, name: 'auth', url: 'https://auth.example.com/', environment: 'STAGING', healthStatus: 'HEALTHY', lastResponseTimeMs: 84, monitoringEnabled: false })]),
    )
  })

  it('asks the API for worst-health-first and renders real values', async () => {
    renderWithAuth(<ServicesPage />)
    expect(await screen.findByRole('link', { name: 'payments-api' })).toHaveAttribute('href', '/services/1')
    expect(servicesApi.list).toHaveBeenCalledWith(expect.objectContaining({ sort: 'health', page: 1 }))
    expect(within(screen.getByRole('table')).getByText('Unhealthy')).toBeInTheDocument()
    expect(screen.getByText('84 ms')).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: 'No checks yet' })).toHaveLength(2)
    expect(screen.getByText('Monitoring paused')).toBeInTheDocument()
    expect(screen.getAllByText('Not checked yet')).toHaveLength(2)
    expect(screen.getByText('payments.example.com/health')).toBeInTheDocument()
  })

  it('shows environment counts from /services/stats and filters by environment', async () => {
    renderWithAuth(<ServicesPage />)
    const group = await screen.findByRole('group', { name: 'Environment' })
    const staging = within(group).getByRole('button', { name: /Staging/ })
    await waitFor(() => expect(staging).toHaveTextContent('Staging 1'))
    await userEvent.click(staging)
    expect(staging).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() =>
      expect(servicesApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ environment: 'STAGING', page: 1 })),
    )
  })

  it('shows "Add service" only to admins', async () => {
    const { unmount } = renderWithAuth(<ServicesPage />)
    expect(await screen.findByRole('link', { name: 'Add service' })).toBeInTheDocument()
    unmount()
    renderWithAuth(<ServicesPage />, { auth: { user: DEV } })
    await screen.findByRole('link', { name: 'payments-api' })
    expect(screen.queryByRole('link', { name: 'Add service' })).toBeNull()
  })

  it('first-run empty state invites an admin to add a service', async () => {
    servicesApi.stats.mockResolvedValue({ ...stats(0), total: 0 })
    servicesApi.list.mockResolvedValue(page([]))
    renderWithAuth(<ServicesPage />)
    expect(await screen.findByRole('heading', { name: 'No services yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add service' })).toHaveAttribute('href', '/services/new')
  })

  it('distinguishes "no matches" from "no services"', async () => {
    servicesApi.list.mockResolvedValue(page([]))
    renderWithAuth(<ServicesPage />)
    await userEvent.selectOptions(await screen.findByLabelText('Filter by health'), 'DEGRADED')
    expect(await screen.findByText('No services match these filters.')).toBeInTheDocument()
  })

  it('shows the API error', async () => {
    servicesApi.list.mockRejectedValue({ response: { status: 500, data: { message: 'Internal server error' } } })
    renderWithAuth(<ServicesPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error')
  })
})
