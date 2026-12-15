import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { reportsApi } from '../api/analytics'
import { renderWithAuth } from '../test/render'
import { ReportsPage } from './ReportsPage'

vi.mock('../api/analytics', () => ({ reportsApi: { get: vi.fn(), downloadCsv: vi.fn() } }))

const summary = {
  type: 'incident-summary',
  summary: { opened: 2, resolved: 1, stillActive: 1, autoResolved: 1, mttrSeconds: 3600, bySeverity: {}, topServices: [] },
  rows: [{ id: 1, title: 'payments is unhealthy', service: 'payments', severity: 'CRITICAL', openedAt: '2026-12-15T05:00:00Z', resolvedAt: '2026-12-15T06:00:00Z', resolution: 'AUTO_RECOVERY', durationSeconds: 3600 }],
}

describe('ReportsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    reportsApi.get.mockImplementation(async (type) => (type === 'incident-summary' ? summary : { type, summary: { services: 0, checks: 0, uptimePercent: null, servicesWithFailures: 0, incidents: 0 }, rows: [] }))
    reportsApi.downloadCsv.mockResolvedValue('incident-summary_2026-12-09_2026-12-16.csv')
  })

  it('defaults to a 7-day incident summary in local calendar days', async () => {
    renderWithAuth(<ReportsPage />)
    expect(await screen.findByText('payments is unhealthy')).toBeInTheDocument()
    const [type, from, to] = reportsApi.get.mock.calls[0]
    expect(type).toBe('incident-summary')
    expect(from).toMatch(/T00:00:00[+-]\d\d:\d\d$/)
    expect(to).toMatch(/T00:00:00[+-]\d\d:\d\d$/)
    expect((new Date(to) - new Date(from)) / 86_400_000).toBeCloseTo(7, 0)
    expect(screen.getByText('Recovered automatically')).toBeInTheDocument()
  })

  it('"Yesterday" asks for exactly one local day', async () => {
    renderWithAuth(<ReportsPage />)
    await screen.findByText('payments is unhealthy')
    await userEvent.click(screen.getByRole('button', { name: 'Yesterday' }))
    await waitFor(() => expect(reportsApi.get).toHaveBeenCalledTimes(2))
    const [, from, to] = reportsApi.get.mock.calls[1]
    expect((new Date(to) - new Date(from)) / 3_600_000).toBeGreaterThanOrEqual(23) // 23-25 h across DST
  })

  it('switches report type', async () => {
    renderWithAuth(<ReportsPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Service health' }))
    expect(await screen.findByText('No services.')).toBeInTheDocument()
    expect(reportsApi.get).toHaveBeenLastCalledWith('service-health', expect.any(String), expect.any(String))
  })

  it('custom range waits for both dates, then includes the end day', async () => {
    renderWithAuth(<ReportsPage />)
    await screen.findByText('payments is unhealthy')
    await userEvent.click(screen.getByRole('button', { name: 'Custom' }))
    expect(screen.getByText('Pick a start and end date.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('From'), '2026-12-01')
    await userEvent.type(screen.getByLabelText('To'), '2026-12-03')
    await waitFor(() => expect(reportsApi.get.mock.calls.at(-1)[1]).toMatch(/^2026-12-01T00:00:00/))
    expect(reportsApi.get.mock.calls.at(-1)[2]).toMatch(/^2026-12-04T00:00:00/)
  })

  it('downloads the CSV for the shown report and period', async () => {
    renderWithAuth(<ReportsPage />)
    await screen.findByText('payments is unhealthy')
    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
    const [, from, to] = reportsApi.get.mock.calls[0]
    expect(reportsApi.downloadCsv).toHaveBeenCalledWith('incident-summary', from, to)
    expect(await screen.findByText('Downloaded incident-summary_2026-12-09_2026-12-16.csv')).toBeInTheDocument()
  })

  it('shows server validation errors', async () => {
    reportsApi.get.mockRejectedValue({ response: { status: 400, data: { message: 'A report can cover at most 92 days' } } })
    renderWithAuth(<ReportsPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('at most 92 days')
  })
})
