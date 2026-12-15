import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { analyticsApi } from '../api/analytics'
import { monitoringApi } from '../api/healthChecks'
import { renderWithAuth } from '../test/render'
import { DashboardPage } from './DashboardPage'

vi.mock('../api/analytics', () => ({ analyticsApi: { overview: vi.fn(), services: vi.fn(), trend: vi.fn() } }))
vi.mock('../api/healthChecks', () => ({ monitoringApi: { status: vi.fn() } }))
vi.mock('../components/charts/IncidentTrendChart', () => ({ default: (p) => <div data-testid="trend" data-days={p.points.length} /> }))

const overview = {
  hours: 24,
  services: { total: 6, monitored: 5, paused: 1, byHealth: { HEALTHY: 3, DEGRADED: 1, UNHEALTHY: 1, UNKNOWN: 1 } },
  checks: { total: 720, uptimePercent: 83.33, avgResponseMs: 912 },
  incidents: { active: 1, activeBySeverity: { LOW: 1, MEDIUM: 0, HIGH: 0, CRITICAL: 0 }, openedInWindow: 2, resolvedInWindow: 1, mttrSeconds: 3600, mttaSeconds: 240 },
}
const services = {
  hours: 24,
  services: [
    { id: 5, name: 'echo-failing', environment: 'DEVELOPMENT', healthStatus: 'UNHEALTHY', checks: 144, failures: 144, slow: 0, uptimePercent: 0, avgResponseMs: null, maxResponseMs: null, incidents: 1 },
    { id: 4, name: 'echo-slow', environment: 'STAGING', healthStatus: 'DEGRADED', checks: 144, failures: 0, slow: 144, uptimePercent: 100, avgResponseMs: 3900, maxResponseMs: 4100, incidents: 0 },
  ],
}

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    analyticsApi.overview.mockResolvedValue(overview)
    analyticsApi.services.mockResolvedValue(services)
    analyticsApi.trend.mockResolvedValue({ points: Array.from({ length: 14 }, (_, i) => ({ day: `2026-12-${String(i + 2).padStart(2, '0')}`, total: i === 13 ? 1 : 0 })) })
    monitoringApi.status.mockResolvedValue({ config: { degradedMs: 2000 } })
  })

  it('shows headline numbers straight from the API', async () => {
    renderWithAuth(<DashboardPage />)
    expect(await screen.findByText('83.33%')).toBeInTheDocument()
    expect(screen.getByText('912 ms')).toBeInTheDocument()
    expect(screen.getByText('4 min')).toBeInTheDocument() // time to acknowledge
    expect(screen.getByText('1 h')).toBeInTheDocument() // time to resolve
    expect(screen.getByText('monitored, 1 paused')).toBeInTheDocument()
    expect(screen.getByText('1 unhealthy')).toBeInTheDocument()
  })

  it('links the tiles to the pages behind them', async () => {
    renderWithAuth(<DashboardPage />)
    expect((await screen.findByText('Active incidents')).closest('a')).toHaveAttribute('href', '/incidents')
    expect(screen.getByText('Services').closest('a')).toHaveAttribute('href', '/services')
  })

  it('renders the trend chart and the ranked slow services (lazy)', async () => {
    renderWithAuth(<DashboardPage />)
    expect(await screen.findByTestId('trend')).toHaveAttribute('data-days', '14')
    const bars = await screen.findByRole('figure', { name: 'Average response time by service' })
    expect(within(bars).getByText('echo-slow')).toBeInTheDocument()
    expect(within(bars).getByText('3.9 s')).toBeInTheDocument()
    expect(within(bars).getByText('(slow)')).toBeInTheDocument()
    expect(within(bars).queryByText('echo-failing')).toBeNull() // no successful checks: no bar
  })

  it('switches the window and refetches', async () => {
    renderWithAuth(<DashboardPage />)
    await screen.findByText('83.33%')
    await userEvent.click(screen.getByRole('button', { name: 'Last 7 days' }))
    await waitFor(() => expect(analyticsApi.overview).toHaveBeenLastCalledWith(168))
    expect(analyticsApi.services).toHaveBeenLastCalledWith(168)
  })

  it('one failing panel does not take the page down', async () => {
    analyticsApi.trend.mockRejectedValue({ response: { status: 500, data: { message: 'Internal server error' } } })
    renderWithAuth(<DashboardPage />)
    expect(await screen.findByText('83.33%')).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('Internal server error')
  })

  it('says so when there were no incidents', async () => {
    analyticsApi.trend.mockResolvedValue({ points: [{ day: '2026-12-15', total: 0 }] })
    renderWithAuth(<DashboardPage />)
    expect(await screen.findByText('No incidents in the last 14 days.')).toBeInTheDocument()
  })
})
