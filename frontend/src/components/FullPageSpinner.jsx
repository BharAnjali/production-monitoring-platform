import { useEffect, useState } from 'react'

/**
 * Full-page loading state. If it lasts more than a few seconds, the backend
 * is most likely waking up (free hosting sleeps when nobody uses it), so say
 * so instead of leaving the visitor staring at a spinner.
 */
export function FullPageSpinner({ slowAfterMs = 4000 }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), slowAfterMs)
    return () => clearTimeout(t)
  }, [slowAfterMs])
  return (
    <div className="fullpage-center" role="status" aria-live="polite">
      <div className="waking">
        <span className="spinner" aria-hidden="true" />
        {slow ? (
          <>
            <p className="waking__title">Waking up the server…</p>
            <p className="muted small">
              This demo runs on free hosting that sleeps when nobody is using it. The first load can take up to a
              minute; after that it is fast.
            </p>
          </>
        ) : (
          <span className="visually-hidden">Loading…</span>
        )}
      </div>
    </div>
  )
}
