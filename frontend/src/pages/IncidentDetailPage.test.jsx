import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { healthChecksApi } from '../api/healthChecks'
import { alertsApi, incidentsApi } from '../api/incidents'
import { renderWithAuth } from '../test/render'
import { IncidentDetailPage } from './IncidentDetailPage'

vi.mock('../api/incidents', () => ({
  incidentsApi: { get: vi.fn(), timeline: vi.fn(), update: vi.fn(), resolve: vi.fn(), addNote: vi.fn() },
  alertsApi: { acknowledge: vi.fn() },
  markBadgesStale: vi.fn(),
}))
vi.mock('../api/healthChecks', () => ({ healthChecksApi: { list: vi.fn() } }))

const now = Date.now()
const base = {
  id: 3, title: 'payments-api is unhealthy', description: '3 health checks in a row failed. Latest: HTTP 503.',
  severity: 'CRITICAL', status: 'OPEN', service: { id: 1, name: 'payments-api', environment: 'PRODUCTION', healthStatus: 'UNHEALTHY', deleted: false },
  createdAt: new Date(now - 600_000).toISOString(), recoveredAt: null, resolvedAt: null, resolutionType: null, resolutionNote: null, resolvedBy: null,
  durationSeconds: 600, alert: { id: 9, status: 'ACTIVE', acknowledgedAt: null, acknowledgedBy: null },
}
const timeline = [
  { kind: 'event', id: 'e1', at: new Date(now - 600_000).toISOString(), action: 'INCIDENT_OPENED', actor: null, metadata: { reason: 'HTTP 503' } },
  { kind: 'event', id: 'e2', at: new Date(now - 590_000).toISOString(), action: 'ALERT_CREATED', actor: null, metadata: {} },
  { kind: 'note', id: 'n1', noteId: 1, at: new Date(now - 60_000).toISOString(), body: 'Gateway returns 503', author: { id: 2, fullName: 'Dev Kumar' } },
]
const render = (incident = base) => {
  incidentsApi.get.mockResolvedValue(incident)
  return renderWithAuth(<IncidentDetailPage />, { path: '/incidents/3', routePath: '/incidents/:id' })
}

describe('IncidentDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    incidentsApi.timeline.mockResolvedValue(timeline)
    healthChecksApi.list.mockResolvedValue({ data: [{ result: 'DOWN' }, { result: 'UP' }] })
  })

  it('shows the incident, its service context and a readable timeline', async () => {
    render()
    expect(await screen.findByRole('heading', { name: 'payments-api is unhealthy' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'payments-api' })).toHaveAttribute('href', '/services/1')
    expect(screen.getByText('Opened automatically: HTTP 503.')).toBeInTheDocument()
    expect(screen.getByText('Gateway returns 503')).toBeInTheDocument()
    expect(screen.getByText('Dev Kumar added a note')).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Last 2 checks: 1 up, 1 down' })).toBeInTheDocument()
  })

  it('acknowledges the alert and refreshes', async () => {
    alertsApi.acknowledge.mockResolvedValue({})
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'Acknowledge alert' }))
    expect(alertsApi.acknowledge).toHaveBeenCalledWith(9)
    await waitFor(() => expect(incidentsApi.get).toHaveBeenCalledTimes(2))
  })

  it('shows who acknowledged first when acknowledging loses a race', async () => {
    alertsApi.acknowledge.mockRejectedValue({ response: { status: 409, data: { message: 'Already acknowledged by Neha Oncall' } } })
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'Acknowledge alert' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Already acknowledged by Neha Oncall')
  })

  it('triage: start investigating and change severity', async () => {
    incidentsApi.update.mockResolvedValue({})
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'Start investigating' }))
    expect(incidentsApi.update).toHaveBeenCalledWith(3, { status: 'INVESTIGATING' })
    await userEvent.selectOptions(screen.getByLabelText('Severity'), 'HIGH')
    expect(incidentsApi.update).toHaveBeenCalledWith(3, { severity: 'HIGH' })
  })

  it('resolving needs a note', async () => {
    incidentsApi.resolve.mockResolvedValue({})
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'Resolve incident…' }))
    await userEvent.click(screen.getByRole('button', { name: 'Resolve incident' }))
    expect(screen.getByText(/Describe what fixed it/)).toBeInTheDocument()
    expect(incidentsApi.resolve).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('What fixed it?'), 'Failover to backup gateway')
    await userEvent.click(screen.getByRole('button', { name: 'Resolve incident' }))
    expect(incidentsApi.resolve).toHaveBeenCalledWith(3, 'Failover to backup gateway')
  })

  it('adds a note', async () => {
    incidentsApi.addNote.mockResolvedValue({})
    render()
    await userEvent.type(await screen.findByLabelText('Add a note'), 'Checking gateway logs')
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect(incidentsApi.addNote).toHaveBeenCalledWith(3, 'Checking gateway logs')
  })

  it('suggests resolving once the service recovered', async () => {
    render({ ...base, status: 'INVESTIGATING', recoveredAt: new Date(now - 120_000).toISOString(), alert: { ...base.alert, status: 'ACKNOWLEDGED', acknowledgedBy: { fullName: 'Dev Kumar' } } })
    expect(await screen.findByText(/The service recovered 2 minutes ago/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Acknowledge alert' })).toBeNull()
    expect(screen.getByText('Acknowledged by Dev Kumar')).toBeInTheDocument()
  })

  it('read-only demo accounts see no actions', async () => {
    incidentsApi.get.mockResolvedValue(base)
    renderWithAuth(<IncidentDetailPage />, { path: '/incidents/3', routePath: '/incidents/:id', auth: { user: { id: 9, fullName: 'Demo', role: 'DEVELOPER', readOnly: true } } })
    await screen.findByRole('heading', { name: 'payments-api is unhealthy' })
    expect(screen.queryByRole('button', { name: 'Acknowledge alert' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Start investigating' })).toBeNull()
    expect(screen.queryByLabelText('Add a note')).toBeNull()
    expect(screen.getByText(/read-only demo account/)).toBeInTheDocument()
  })

  it('a resolved incident shows how it was resolved and offers no triage', async () => {
    render({ ...base, status: 'RESOLVED', resolvedAt: new Date(now - 60_000).toISOString(), resolutionType: 'AUTO_RECOVERY', alert: { ...base.alert, status: 'RESOLVED' } })
    expect(await screen.findByText(/Resolved automatically/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start investigating' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Resolve incident…' })).toBeNull()
    expect(screen.getByLabelText('Add a note')).toBeInTheDocument() // notes still allowed
  })
})
