import { render, screen } from '@testing-library/react'
import { Heartbeat } from './Heartbeat'

describe('Heartbeat', () => {
  it('summarizes the results for screen readers', () => {
    render(<Heartbeat results={['UP', 'UP', 'DEGRADED', 'DOWN']} />)
    expect(screen.getByRole('img')).toHaveAccessibleName('Last 4 checks: 2 up, 1 slow, 1 down')
  })

  it('encodes results by height as well as color (worse = taller)', () => {
    const { container } = render(<Heartbeat results={['UP', 'DEGRADED', 'DOWN']} slots={3} />)
    const heights = [...container.querySelectorAll('rect')].map((r) => Number(r.getAttribute('height')))
    expect(heights[0]).toBeLessThan(heights[1])
    expect(heights[1]).toBeLessThan(heights[2])
  })

  it('right-aligns the newest result and marks empty slots', () => {
    const { container } = render(<Heartbeat results={['DOWN']} slots={5} />)
    const rects = [...container.querySelectorAll('rect')]
    expect(rects.filter((r) => r.classList.contains('hb--empty'))).toHaveLength(4)
    expect(rects[4]).toHaveClass('hb--down')
  })

  it('says when there are no checks', () => {
    render(<Heartbeat results={[]} />)
    expect(screen.getByRole('img')).toHaveAccessibleName('No checks yet')
  })
})
