import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { incidentsApi } from '../api/incidents'
import { renderWithAuth } from '../test/render'
import { IncidentsPage } from './IncidentsPage'

vi.mock('../api/incidents', () => ({ incidentsApi: { list: vi.fn(), stats: vi.fn() } }))

const incident = (over = {}) => ({
  id: 3, title: 'payments-api is unhealthy', severity: 'CRITICAL', status: 'OPEN',
  service: { id: 1, name: 'payments-api', environment: 'PRODUCTION' },
  createdAt: new Date(Date.now() - 600_000).toISOString(), recoveredAt: null, durationSeconds: 600,
  alert: { status: 'ACTIVE', acknowledgedBy: null }, ...over,
})
const stats = { total: 4, active: 2, byStatus: { OPEN: 1, INVESTIGATING: 1, RESOLVED: 2 }, activeBySeverity: {} }

describe('IncidentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    incidentsApi.stats.mockResolvedValue(stats)
    incidentsApi.list.mockResolvedValue({ data: [incident()], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } })
  })

  it('defaults to active incidents and renders severity, status, duration and alert state', async () => {
    renderWithAuth(<IncidentsPage />)
    const table = await screen.findByRole('table')
    await waitFor(() => expect(within(table).getByRole('link', { name: 'payments-api is unhealthy' })).toHaveAttribute('href', '/incidents/3'))
    expect(incidentsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'ACTIVE', page: 1 }))
    expect(within(table).getByText('Critical')).toBeInTheDocument()
    expect(within(table).getByText('Open')).toBeInTheDocument()
    expect(within(table).getByText('10 min')).toBeInTheDocument()
    expect(within(table).getByText('Not acknowledged')).toBeInTheDocument()
  })

  it('shows real counts on the tabs and filters by status', async () => {
    renderWithAuth(<IncidentsPage />)
    const tabs = await screen.findByRole('group', { name: 'Incident status' })
    await waitFor(() => expect(within(tabs).getByRole('button', { name: /Resolved/ })).toHaveTextContent('Resolved 2'))
    await userEvent.click(within(tabs).getByRole('button', { name: /Resolved/ }))
    await waitFor(() => expect(incidentsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'RESOLVED', page: 1 })))
  })

  it('marks an active incident whose service already recovered', async () => {
    incidentsApi.list.mockResolvedValue({ data: [incident({ status: 'INVESTIGATING', recoveredAt: new Date().toISOString() })], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } })
    renderWithAuth(<IncidentsPage />)
    expect(await screen.findByText('Service has recovered')).toBeInTheDocument()
  })

  it('has a reassuring empty state for "no active incidents"', async () => {
    incidentsApi.list.mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } })
    renderWithAuth(<IncidentsPage />)
    expect(await screen.findByText(/No active incidents/)).toBeInTheDocument()
  })
})
