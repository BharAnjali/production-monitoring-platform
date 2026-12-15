import { lazy, Suspense, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { analyticsApi } from '../api/analytics'
import { getErrorMessage } from '../api/client'
import { monitoringApi } from '../api/healthChecks'
import { EnvTag } from '../components/EnvTag'
import { Severity } from '../components/IncidentBits'
import { StatusBanner } from '../components/StatusBanner'
import { StatusGlyph } from '../components/StatusGlyph'
import { usePolling } from '../hooks/usePolling'
import { DEMO } from '../utils/demo'
import { formatDateTime, formatDuration, formatMs, formatRelative } from '../utils/format'
import { HEALTH_LABELS } from '../utils/labels'

// Charts load on demand: Recharts stays out of the first page load.
const IncidentTrendChart = lazy(() => import('../components/charts/IncidentTrendChart'))
const ResponseBars = lazy(() => import('../components/charts/ResponseBars'))

const WINDOWS = [
  { hours: 24, label: 'Last 24 hours' },
  { hours: 168, label: 'Last 7 days' },
]
const HEALTH_ORDER = ['UNHEALTHY', 'DEGRADED', 'HEALTHY', 'UNKNOWN']

/** Loads one dashboard panel; each panel has its own loading / error state. */
function usePanel(load, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  useEffect(() => {
    let cancelled = false
    load()
      .then((data) => !cancelled && setState({ loading: false, data, error: '' }))
      .catch((e) => !cancelled && setState((s) => ({ loading: false, data: s.data, error: getErrorMessage(e) })))
    return () => {
      cancelled = true
    }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return state
}

export function DashboardPage() {
  const [hours, setHours] = useState(24)
  const poll = usePolling(60_000)
  const overview = usePanel(() => analyticsApi.overview(hours), [hours, poll])
  const services = usePanel(() => analyticsApi.services(hours), [hours, poll])
  const trend = usePanel(() => analyticsApi.trend(14), [poll])
  const engine = usePanel(() => monitoringApi.status(), [])
  const o = overview.data
  const windowLabel = WINDOWS.find((w) => w.hours === hours).label.toLowerCase()

  return (
    <main className="page">
      <header className="page__header">
        <div>
          <h1>Dashboard</h1>
          <p className="page__lede">What is broken right now, and how reliable things have been.</p>
        </div>
        <div className="segmented" role="group" aria-label="Time window">
          {WINDOWS.map((w) => (
            <button key={w.hours} type="button" aria-pressed={hours === w.hours} onClick={() => setHours(w.hours)}>
              {w.label}
            </button>
          ))}
        </div>
      </header>

      {overview.error && !o && <p role="alert" className="alert alert--error">{overview.error}</p>}
      {overview.loading && !o && <p className="muted">Loading…</p>}

      {o && (
        <>
          <StatusBanner overview={o} />
          {DEMO.enabled && engine.data?.startedAt && (
            <p className="gap-note" title={formatDateTime(engine.data.startedAt)}>
              Monitoring started {formatRelative(engine.data.startedAt)}. This free demo server sleeps while nobody is
              using it, so periods before that may have no checks.
            </p>
          )}
          <section aria-labelledby="now-h">
            <h2 id="now-h" className="dash__heading">Right now</h2>
            <div className="tiles">
              <Link to="/services" className="tile tile--link">
                <span className="tile__label">Services</span>
                <span className="tile__value">{o.services.monitored}</span>
                <span className="tile__sub">monitored{o.services.paused ? `, ${o.services.paused} paused` : ''}</span>
                <span className="tile__breakdown">
                  {HEALTH_ORDER.filter((h) => o.services.byHealth[h] > 0).map((h) => (
                    <span key={h} className="tile__chip">
                      <StatusGlyph status={h} pulse={false} /> {o.services.byHealth[h]} {HEALTH_LABELS[h].toLowerCase()}
                    </span>
                  ))}
                </span>
              </Link>
              <Link to="/incidents" className={`tile tile--link${o.incidents.active ? ' tile--attention' : ''}`}>
                <span className="tile__label">Active incidents</span>
                <span className="tile__value">{o.incidents.active}</span>
                <span className="tile__sub">{o.incidents.active ? 'need attention' : 'nothing is on fire'}</span>
                <span className="tile__breakdown">
                  {['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
                    .filter((s) => o.incidents.activeBySeverity[s] > 0)
                    .map((s) => (
                      <span key={s} className="tile__chip">
                        <Severity severity={s} /> {o.incidents.activeBySeverity[s]}
                      </span>
                    ))}
                </span>
              </Link>
            </div>
          </section>

          <section aria-labelledby="window-h">
            <h2 id="window-h" className="dash__heading">In the {windowLabel}</h2>
            <dl className="tiles tiles--stats">
              <Stat label="Uptime" value={o.checks.uptimePercent != null ? `${o.checks.uptimePercent}%` : '—'} sub={`${o.checks.total} checks`} />
              <Stat label="Average response" value={o.checks.avgResponseMs != null ? formatMs(o.checks.avgResponseMs) : '—'} sub="successful checks" />
              <Stat label="Incidents" value={o.incidents.openedInWindow} sub={`opened, ${o.incidents.resolvedInWindow} resolved`} />
              <Stat label="Time to acknowledge" value={o.incidents.mttaSeconds != null ? formatDuration(o.incidents.mttaSeconds) : '—'} sub="average" />
              <Stat label="Time to resolve" value={o.incidents.mttrSeconds != null ? formatDuration(o.incidents.mttrSeconds) : '—'} sub="average" />
            </dl>
          </section>
        </>
      )}

      <div className="dash__grid">
        <section className="panel" aria-labelledby="trend-h">
          <h2 id="trend-h">Incidents opened per day</h2>
          <p className="muted small panel__sub">Last 14 days, your time zone</p>
          <Panel state={trend} empty={(d) => d.points.every((p) => p.total === 0)} emptyText="No incidents in the last 14 days.">
            {(d) => (
              <Suspense fallback={<p className="muted">Loading chart…</p>}>
                <IncidentTrendChart points={d.points} />
              </Suspense>
            )}
          </Panel>
        </section>

        <section className="panel" aria-labelledby="resp-h">
          <h2 id="resp-h">Slowest services</h2>
          <p className="muted small panel__sub">Average response, {windowLabel}</p>
          <Panel state={services} empty={(d) => d.services.length === 0} emptyText="No services yet.">
            {(d) => (
              <Suspense fallback={<p className="muted">Loading chart…</p>}>
                <ResponseBars services={d.services} degradedMs={engine.data?.config.degradedMs} />
              </Suspense>
            )}
          </Panel>
        </section>
      </div>

      <section className="panel" aria-labelledby="fail-h">
        <h2 id="fail-h">Failures by service</h2>
        <p className="muted small panel__sub">Most failed checks first, {windowLabel}</p>
        <Panel state={services} empty={(d) => d.services.length === 0} emptyText="No services yet.">
          {(d) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Environment</th>
                    <th className="num">Checks</th>
                    <th className="num">Failed</th>
                    <th className="num">Slow</th>
                    <th className="num">Uptime</th>
                    <th className="num">Incidents</th>
                  </tr>
                </thead>
                <tbody>
                  {d.services.slice(0, 8).map((s) => (
                    <tr key={s.id}>
                      <td>
                        <span className="status">
                          <StatusGlyph status={s.healthStatus} pulse={false} />
                          <Link className="row-link" to={`/services/${s.id}`}>{s.name}</Link>
                        </span>
                      </td>
                      <td><EnvTag environment={s.environment} /></td>
                      <td className="num">{s.checks}</td>
                      <td className="num">{s.failures}</td>
                      <td className="num">{s.slow}</td>
                      <td className="num">{s.uptimePercent != null ? `${s.uptimePercent}%` : '—'}</td>
                      <td className="num">{s.incidents}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </section>
    </main>
  )
}

function Stat({ label, value, sub }) {
  return (
    <div className="tile">
      <dt className="tile__label">{label}</dt>
      <dd className="tile__value">{value}</dd>
      <dd className="tile__sub">{sub}</dd>
    </div>
  )
}

function Panel({ state, empty, emptyText, children }) {
  if (state.error && !state.data) return <p role="alert" className="alert alert--error">{state.error}</p>
  if (!state.data) return <p className="muted">Loading…</p>
  if (empty(state.data)) return <p className="muted">{emptyText}</p>
  return children(state.data)
}
