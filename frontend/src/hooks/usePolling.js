import { useEffect, useState } from 'react'

/**
 * Returns a counter that increases every `ms` while the tab is visible.
 * Put it in an effect's dependencies to refetch live data. Hidden tabs do not
 * poll, and returning to the tab refreshes at once.
 */
export function usePolling(ms) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((t) => t + 1)
    }, ms)
    const onVisible = () => document.visibilityState === 'visible' && setTick((t) => t + 1)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ms])
  return tick
}
