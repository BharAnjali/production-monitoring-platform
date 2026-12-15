import { act, render, screen } from '@testing-library/react'
import { FullPageSpinner } from './FullPageSpinner'

describe('FullPageSpinner', () => {
  it('explains a slow first load (sleeping free-tier server)', () => {
    vi.useFakeTimers()
    render(<FullPageSpinner slowAfterMs={4000} />)
    expect(screen.queryByText('Waking up the server…')).toBeNull()
    act(() => vi.advanceTimersByTime(4000))
    expect(screen.getByText('Waking up the server…')).toBeInTheDocument()
    vi.useRealTimers()
  })
})
