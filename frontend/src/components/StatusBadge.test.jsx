import { render, screen } from '@testing-library/react'
import { StatusBadge } from './StatusBadge'

describe('StatusBadge', () => {
  it('shows the label for a known status', () => {
    render(<StatusBadge status="DEGRADED" />)
    expect(screen.getByText('Degraded')).toHaveClass('badge--degraded')
  })

  it('falls back to Unknown for unexpected values', () => {
    render(<StatusBadge status="SOMETHING_ELSE" />)
    expect(screen.getByText('Unknown')).toHaveClass('badge--unknown')
  })
})
