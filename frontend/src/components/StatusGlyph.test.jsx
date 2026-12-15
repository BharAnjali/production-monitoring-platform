import { render, screen } from '@testing-library/react'
import { StatusBadge, StatusGlyph } from './StatusGlyph'

describe('status glyphs', () => {
  it.each([
    ['HEALTHY', 'circle', 'Healthy'],
    ['DEGRADED', 'rect', 'Degraded'],
    ['UNHEALTHY', 'path', 'Unhealthy'],
    ['UNKNOWN', 'circle', 'Unknown'],
  ])('%s uses its own shape and a text label', (status, shape, label) => {
    const { container } = render(<StatusBadge status={status} />)
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(container.querySelector(`svg ${shape}`)).not.toBeNull()
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('unknown is a hollow ring, healthy is filled', () => {
    const { container: unknown } = render(<StatusGlyph status="UNKNOWN" />)
    const { container: healthy } = render(<StatusGlyph status="HEALTHY" />)
    expect(unknown.querySelector('circle')).toHaveAttribute('fill', 'none')
    expect(healthy.querySelector('circle')).toHaveAttribute('fill', 'currentColor')
  })

  it('only unhealthy pulses', () => {
    const { container: bad } = render(<StatusGlyph status="UNHEALTHY" />)
    const { container: ok } = render(<StatusGlyph status="DEGRADED" />)
    expect(bad.querySelector('.glyph-pulse')).not.toBeNull()
    expect(ok.querySelector('.glyph-pulse')).toBeNull()
  })

  it('falls back to Unknown for unexpected values', () => {
    render(<StatusBadge status="BOGUS" />)
    expect(screen.getByText('Unknown')).toBeInTheDocument()
  })
})

describe('ResultBadge', () => {
  it('uses the matching shape with up/slow/down wording and never pulses', async () => {
    const { ResultBadge } = await import('./StatusGlyph')
    const { container } = render(<ResultBadge result="DOWN" />)
    expect(screen.getByText('Down')).toBeInTheDocument()
    expect(container.querySelector('svg path')).not.toBeNull()
    expect(container.querySelector('.glyph-pulse')).toBeNull()
  })
})
