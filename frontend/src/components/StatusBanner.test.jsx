import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StatusBanner } from './StatusBanner'

const overview = (byHealth, active = 0, monitored = 5) => ({
  services: { monitored, byHealth: { HEALTHY: 0, DEGRADED: 0, UNHEALTHY: 0, UNKNOWN: 0, ...byHealth } },
  incidents: { active },
})
const show = (o) => render(<MemoryRouter><StatusBanner overview={o} /></MemoryRouter>)

describe('StatusBanner', () => {
  it('all healthy', () => {
    const { container } = show(overview({ HEALTHY: 5 }))
    expect(screen.getByText('All monitored services are healthy')).toBeInTheDocument()
    expect(screen.getByText('5 services checked continuously.')).toBeInTheDocument()
    expect(container.firstChild).toHaveClass('banner--ok')
  })

  it('worst state wins and incidents link through', () => {
    const { container } = show(overview({ UNHEALTHY: 1, DEGRADED: 2 }, 1))
    expect(screen.getByText('1 service is unhealthy')).toBeInTheDocument()
    expect(screen.getByText('2 more degraded. 1 incident needs attention.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View incidents' })).toHaveAttribute('href', '/incidents')
    expect(container.firstChild).toHaveClass('banner--fail')
  })

  it('degraded only', () => {
    const { container } = show(overview({ DEGRADED: 3 }))
    expect(screen.getByText('3 services are degraded')).toBeInTheDocument()
    expect(screen.getByText('No open incidents.')).toBeInTheDocument()
    expect(container.firstChild).toHaveClass('banner--warn')
  })

  it('nothing monitored yet', () => {
    show(overview({}, 0, 0))
    expect(screen.getByText('No services are being monitored yet')).toBeInTheDocument()
  })
})
