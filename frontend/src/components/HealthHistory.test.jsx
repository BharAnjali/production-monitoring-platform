import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { healthChecksApi } from '../api/healthChecks'
import { HealthHistory } from './HealthHistory'

vi.mock('../api/healthChecks', () => ({ healthChecksApi: { summary: vi.fn(), series: vi.fn(), list: vi.fn() } }))
// Recharts needs real layout; jsdom has none. The chart is exercised in the browser.
vi.mock('./ResponseTimeChart', () => ({ ResponseTimeChart: (p) => <div data-testid="chart" data-points={p.points.length} data-degraded={p.degradedMs} /> }))

const summary = { hours: 24, total: 5, up: 3, degraded: 1, down: 1, uptimePercent: 80, avgResponseMs: 775, p95ResponseMs: 2500 }
const checks = [
  { id: 2, checkedAt: new Date().toISOString(), result: 'DOWN', statusCode: 503, responseTimeMs: 40, errorMessage: null },
  { id: 1, checkedAt: new Date(Date.now() - 600_000).toISOString(), result: 'DEGRADED', statusCode: 200, responseTimeMs: 2500, errorMessage: null },
]

describe('HealthHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    healthChecksApi.summary.mockResolvedValue(summary)
    healthChecksApi.series.mockResolvedValue({ bucketSeconds: 1800, points: [{ t: 'x' }, { t: 'y' }] })
    healthChecksApi.list.mockResolvedValue({ data: checks, meta: { page: 1, limit: 15, total: 2, totalPages: 1 } })
  })

  it('shows summary numbers from the API and passes the threshold to the chart', async () => {
    render(<HealthHistory serviceId={5} degradedMs={2000} refreshKey={0} monitoringEnabled />)
    expect(await screen.findByText('80%')).toBeInTheDocument()
    expect(screen.getByText('775 ms')).toBeInTheDocument()
    expect(within(screen.getByText('95th percentile').closest('div')).getByText('2.5 s')).toBeInTheDocument()
    expect(screen.getByText('1 of 5')).toBeInTheDocument()
    expect(await screen.findByTestId('chart')).toHaveAttribute('data-degraded', '2000') // lazy-loaded
  })

  it('lists checks with up/slow/down wording', async () => {
    render(<HealthHistory serviceId={5} degradedMs={2000} refreshKey={0} monitoringEnabled />)
    const table = await screen.findByRole('table')
    await waitFor(() => expect(within(table).getByText('Down')).toBeInTheDocument())
    expect(within(table).getByText('Slow')).toBeInTheDocument()
    expect(within(table).getByText('503')).toBeInTheDocument()
  })

  it('switches the window to 7 days', async () => {
    render(<HealthHistory serviceId={5} degradedMs={2000} refreshKey={0} monitoringEnabled />)
    await userEvent.click(await screen.findByRole('button', { name: 'Last 7 days' }))
    await waitFor(() => expect(healthChecksApi.summary).toHaveBeenLastCalledWith(5, 168))
    expect(healthChecksApi.series).toHaveBeenLastCalledWith(5, 168)
  })

  it('filters the log by result', async () => {
    render(<HealthHistory serviceId={5} degradedMs={2000} refreshKey={0} monitoringEnabled />)
    await userEvent.selectOptions(await screen.findByLabelText('Filter checks by result'), 'DOWN')
    await waitFor(() => expect(healthChecksApi.list).toHaveBeenLastCalledWith(5, { page: 1, limit: 15, result: 'DOWN' }))
  })

  it('refetches when refreshKey changes (polling, Check now)', async () => {
    const { rerender } = render(<HealthHistory serviceId={5} degradedMs={2000} refreshKey={0} monitoringEnabled />)
    await screen.findByText('80%')
    rerender(<HealthHistory serviceId={5} degradedMs={2000} refreshKey={1} monitoringEnabled />)
    await waitFor(() => expect(healthChecksApi.summary).toHaveBeenCalledTimes(2))
  })

  it('explains an empty window honestly', async () => {
    healthChecksApi.summary.mockResolvedValue({ ...summary, total: 0, up: 0, degraded: 0, down: 0, uptimePercent: null })
    render(<HealthHistory serviceId={5} degradedMs={2000} refreshKey={0} monitoringEnabled={false} />)
    expect(await screen.findByText(/Monitoring is paused/)).toBeInTheDocument()
    expect(screen.queryByTestId('chart')).toBeNull()
  })
})
