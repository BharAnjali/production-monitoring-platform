import { render, screen } from '@testing-library/react'
import { SystemStatusPage } from './SystemStatusPage'
import { fetchReadiness } from '../api/system'

vi.mock('../api/system', () => ({ fetchReadiness: vi.fn() }))

describe('SystemStatusPage', () => {
  it('shows healthy backend and database from the readiness response', async () => {
    fetchReadiness.mockResolvedValue({ httpStatus: 200, status: 'ok', database: { up: true, latencyMs: 3 } })
    render(<SystemStatusPage />)
    expect(await screen.findByText('Query latency 3 ms')).toBeInTheDocument()
    expect(screen.getAllByText('Healthy')).toHaveLength(2)
  })

  it('shows the database as unhealthy when /ready answers 503', async () => {
    fetchReadiness.mockResolvedValue({ httpStatus: 503, status: 'error', database: { up: false } })
    render(<SystemStatusPage />)
    expect(await screen.findByText('Unhealthy')).toBeInTheDocument()
  })

  it('shows an error when the backend cannot be reached', async () => {
    fetchReadiness.mockRejectedValue(new Error('network'))
    render(<SystemStatusPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the backend.')
  })
})
