import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { alertsApi } from '../api/incidents'
import { renderWithAuth } from '../test/render'
import { AlertsPage } from './AlertsPage'

vi.mock('../api/incidents', () => ({ alertsApi: { list: vi.fn(), stats: vi.fn(), acknowledge: vi.fn() }, markBadgesStale: vi.fn() }))

const alert = {
  id: 9, message: 'payments-api (production) is unhealthy: HTTP 503', status: 'ACTIVE', createdAt: new Date().toISOString(),
  acknowledgedAt: null, acknowledgedBy: null, incident: { id: 3, title: 'payments-api is unhealthy', severity: 'CRITICAL', status: 'OPEN' },
}

describe('AlertsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    alertsApi.stats.mockResolvedValue({ byStatus: { ACTIVE: 1, ACKNOWLEDGED: 0, RESOLVED: 4 } })
    alertsApi.list.mockResolvedValue({ data: [alert], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } })
  })

  it('lists unacknowledged alerts with a link to the incident', async () => {
    renderWithAuth(<AlertsPage />)
    expect(await screen.findByText(alert.message)).toBeInTheDocument()
    expect(alertsApi.list).toHaveBeenCalledWith({ status: 'ACTIVE', page: 1, limit: 20 })
    expect(screen.getByRole('link', { name: 'View incident' })).toHaveAttribute('href', '/incidents/3')
  })

  it('acknowledges and reloads', async () => {
    alertsApi.acknowledge.mockResolvedValue({})
    renderWithAuth(<AlertsPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Acknowledge' }))
    expect(alertsApi.acknowledge).toHaveBeenCalledWith(9)
    await waitFor(() => expect(alertsApi.list).toHaveBeenCalledTimes(2))
  })

  it('explains a lost race and refreshes to the current state', async () => {
    alertsApi.acknowledge.mockRejectedValue({ response: { status: 409, data: { message: 'Already acknowledged by Neha Oncall' } } })
    renderWithAuth(<AlertsPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Acknowledge' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Already acknowledged by Neha Oncall')
    await waitFor(() => expect(alertsApi.list).toHaveBeenCalledTimes(2))
  })

  it('empty state when nothing is waiting', async () => {
    alertsApi.list.mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } })
    renderWithAuth(<AlertsPage />)
    expect(await screen.findByRole('heading', { name: 'Nothing waiting for you' })).toBeInTheDocument()
  })
})
