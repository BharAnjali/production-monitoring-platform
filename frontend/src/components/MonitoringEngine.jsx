import { useEffect, useState } from 'react'
import { monitoringApi } from '../api/healthChecks'
import { formatMs, formatRelative } from '../utils/format'

/** How the monitoring engine is configured, and what its last run did. */
export function MonitoringEngine() {
  const [state, setState] = useState({ loading: true, data: null, error: false })

  useEffect(() => {
    let cancelled = false
    monitoringApi
      .status()
      .then((data) => !cancelled && setState({ loading: false, data, error: false }))
      .catch(() => !cancelled && setState({ loading: false, data: null, error: true }))
    return () => {
      cancelled = true
    }
  }, [])

  if (state.loading) return null
  if (state.error) {
    return (
      <section className="engine">
        <h2>Monitoring engine</h2>
        <p className="muted">The engine status could not be loaded.</p>
      </section>
    )
  }
  const { enabled, config: c, lastRun, lastTickAt } = state.data
  return (
    <section className="engine" aria-labelledby="engine-h">
      <h2 id="engine-h">Monitoring engine</h2>
      <dl className="facts facts--compact">
        <div>
          <dt>Scheduler</dt>
          <dd>{enabled ? 'Running' : 'Off on this server'}</dd>
        </div>
        <div>
          <dt>Each service is checked</dt>
          <dd>every {c.intervalSeconds} s</dd>
        </div>
        <div>
          <dt>Counted as slow above</dt>
          <dd>{formatMs(c.degradedMs)}</dd>
        </div>
        <div>
          <dt>Unhealthy after</dt>
          <dd>{c.failureThreshold} failures in a row</dd>
        </div>
        <div>
          <dt>Healthy again after</dt>
          <dd>{c.recoveryThreshold} successes in a row</dd>
        </div>
        <div>
          <dt>Timeout per check</dt>
          <dd>{formatMs(c.timeoutMs)}</dd>
        </div>
      </dl>
      <p className="muted small">
        {lastRun
          ? `Last checks ran ${formatRelative(lastRun.finishedAt)}: ${lastRun.recorded} of ${lastRun.claimed} due services recorded in ${formatMs(lastRun.durationMs)}${lastRun.failed ? `, ${lastRun.failed} failed unexpectedly` : ''}.`
          : enabled
            ? 'No services have been due since this server started.'
            : 'This server does not run checks.'}
        {enabled && lastTickAt ? ` The scheduler last looked for due services ${formatRelative(lastTickAt)}.` : ''}
      </p>
    </section>
  )
}
