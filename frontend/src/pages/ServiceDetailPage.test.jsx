import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { servicesApi } from '../api/services'
import { DEV, renderWithAuth } from '../test/render'
import { ServiceDetailPage } from './ServiceDetailPage'

vi.mock('../api/services', () => ({ servicesApi: { get: vi.fn(), update: vi.fn(), remove: vi.fn() } }))
vi.mock('../api/healthChecks', () => ({
  healthChecksApi: { summary: vi.fn(), series: vi.fn(), list: vi.fn(), checkNow: vi.fn() },
  monitoringApi: { status: vi.fn() },
}))
import { healthChecksApi, monitoringApi } from '../api/healthChecks'

const emptySummary = { hours: 24, total: 0, up: 0, degraded: 0, down: 0, uptimePercent: null, avgResponseMs: null, p95ResponseMs: null }

const svc = {
  id: 5, name: 'echo-failing', description: 'Always 503', environment: 'DEVELOPMENT',
  url: 'https://httpbin.org/status/503', healthStatus: 'UNKNOWN', monitoringEnabled: true,
  lastCheckedAt: null, lastResponseTimeMs: null, createdBy: { id: 1, fullName: 'Asha Admin' },
  createdAt: '2026-12-15T10:00:00Z', updatedAt: '2026-12-15T10:00:00Z',
}

const renderAt = (opts) =>
  renderWithAuth(<ServiceDetailPage />, {
    path: '/services/5',
    routePath: '/services/:id',
    routes: [['/services', <p key="l">services list</p>]],
    ...opts,
  })

describe('ServiceDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    servicesApi.get.mockResolvedValue(svc)
    healthChecksApi.summary.mockResolvedValue(emptySummary)
    healthChecksApi.series.mockResolvedValue({ bucketSeconds: 1800, points: [] })
    healthChecksApi.list.mockResolvedValue({ data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 0 } })
    monitoringApi.status.mockResolvedValue({ config: { degradedMs: 2000 } })
  })

  it('shows the service facts honestly (no checks yet)', async () => {
    renderAt()
    expect(await screen.findByRole('heading', { name: 'echo-failing' })).toBeInTheDocument()
    expect(screen.getByText('Not yet')).toBeInTheDocument()
    expect(await screen.findByText(/No checks in this period yet/)).toBeInTheDocument()
    expect(screen.getByText(/by Asha Admin/)).toBeInTheDocument()
  })

  it('pauses monitoring and shows the new state', async () => {
    servicesApi.update.mockResolvedValue({ ...svc, monitoringEnabled: false })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Pause monitoring' }))
    expect(servicesApi.update).toHaveBeenCalledWith(5, { monitoringEnabled: false })
    expect(await screen.findByRole('button', { name: 'Resume monitoring' })).toBeInTheDocument()
  })

  it('delete is enabled only after typing the exact name', async () => {
    servicesApi.remove.mockResolvedValue({})
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete service…' }))
    const confirm = screen.getByRole('button', { name: 'Delete service' })
    expect(confirm).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Type echo-failing to confirm'), 'echo-fail')
    expect(confirm).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Type echo-failing to confirm'), 'ing')
    await userEvent.click(confirm)
    expect(servicesApi.remove).toHaveBeenCalledWith(5)
    expect(await screen.findByText('services list')).toBeInTheDocument()
  })

  it('explains a refused delete (open incident)', async () => {
    servicesApi.remove.mockRejectedValue({ response: { status: 409, data: { message: 'Resolve the open incident on this service before deleting it' } } })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete service…' }))
    await userEvent.type(screen.getByLabelText('Type echo-failing to confirm'), 'echo-failing')
    await userEvent.click(screen.getByRole('button', { name: 'Delete service' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/open incident/)
  })

  it('check now runs a check, reports the result and refreshes the history', async () => {
    healthChecksApi.checkNow.mockResolvedValue({ result: 'DOWN', statusCode: 503, responseTimeMs: 40, error: null })
    renderAt()
    await screen.findByRole('heading', { name: 'echo-failing' })
    const calls = healthChecksApi.summary.mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: 'Check now' }))
    expect(healthChecksApi.checkNow).toHaveBeenCalledWith(5)
    expect(await screen.findByText(/Checked just now\. Down: HTTP 503/)).toBeInTheDocument()
    await waitFor(() => expect(healthChecksApi.summary.mock.calls.length).toBeGreaterThan(calls))
  })

  it('developers see no admin actions', async () => {
    renderAt({ auth: { user: DEV } })
    await screen.findByRole('heading', { name: 'echo-failing' })
    expect(screen.queryByRole('button', { name: /monitoring/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Edit service' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Delete service' })).toBeNull()
  })

  it('a missing service shows a clear message', async () => {
    servicesApi.get.mockRejectedValue({ response: { status: 404, data: { message: 'Service not found' } } })
    renderAt()
    expect(await screen.findByRole('alert')).toHaveTextContent('does not exist or was deleted')
  })
})
