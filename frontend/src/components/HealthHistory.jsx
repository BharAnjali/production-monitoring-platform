import { lazy, Suspense, useEffect, useState } from 'react'
import { getErrorMessage } from '../api/client'
import { healthChecksApi } from '../api/healthChecks'
import { formatDateTime, formatMs, formatRelative } from '../utils/format'
import { Pagination } from './Pagination'
import { ResultBadge } from './StatusGlyph'

// Loaded on demand so Recharts is not part of the first page load.
const ResponseTimeChart = lazy(() => import('./ResponseTimeChart').then((m) => ({ default: m.ResponseTimeChart })))

const WINDOWS = [
  { hours: 24, label: 'Last 24 hours' },
  { hours: 168, label: 'Last 7 days' },
]

/**
 * Summary, response-time chart and the check log for one service.
 * `refreshKey` changes when the parent wants fresh data (polling, "Check now").
 */
export function HealthHistory({ serviceId, degradedMs, refreshKey, monitoringEnabled }) {
  const [hours, setHours] = useState(24)
  const [overview, setOverview] = useState({ loading: true, summary: null, series: null, error: '' })
  const [log, setLog] = useState({ loading: true, data: [], meta: null, error: '' })
  const [page, setPage] = useState(1)
  const [result, setResult] = useState('')

  useEffect(() => {
    let cancelled = false
    Promise.all([healthChecksApi.summary(serviceId, hours), healthChecksApi.series(serviceId, hours)])
      .then(([summary, series]) => !cancelled && setOverview({ loading: false, summary, series, error: '' }))
      .catch((e) => !cancelled && setOverview({ loading: false, summary: null, series: null, error: getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [serviceId, hours, refreshKey])

  useEffect(() => {
    let cancelled = false
    const params = { page, limit: 15 }
    if (result) params.result = result
    healthChecksApi
      .list(serviceId, params)
      .then((r) => !cancelled && setLog({ loading: false, data: r.data, meta: r.meta, error: '' }))
      .catch((e) => !cancelled && setLog({ loading: false, data: [], meta: null, error: getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [serviceId, page, result, refreshKey])

  const { summary, series } = overview
  const empty = summary && summary.total === 0

  return (
    <section className="section" aria-labelledby="history-h">
      <div className="section__head">
        <h2 id="history-h">Health check history</h2>
        <div className="segmented" role="group" aria-label="Time window">
          {WINDOWS.map((w) => (
            <button key={w.hours} type="button" aria-pressed={hours === w.hours} onClick={() => setHours(w.hours)}>
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {overview.error && (
        <p role="alert" className="alert alert--error">
          {overview.error}
        </p>
      )}

      {empty ? (
        <p className="muted">
          {monitoringEnabled
            ? 'No checks in this period yet. Results appear here once monitoring runs.'
            : 'Monitoring is paused, so no checks are being recorded.'}
        </p>
      ) : (
        summary && (
          <>
            <dl className="facts facts--compact">
              <div>
                <dt>Uptime</dt>
                <dd>{summary.uptimePercent != null ? `${summary.uptimePercent}%` : '—'}</dd>
              </div>
              <div>
                <dt>Average response</dt>
                <dd>{summary.avgResponseMs != null ? formatMs(summary.avgResponseMs) : '—'}</dd>
              </div>
              <div>
                <dt>95th percentile</dt>
                <dd>{summary.p95ResponseMs != null ? formatMs(summary.p95ResponseMs) : '—'}</dd>
              </div>
              <div>
                <dt>Failed checks</dt>
                <dd>
                  {summary.down} of {summary.total}
                </dd>
              </div>
            </dl>
            {series && (
              <Suspense fallback={<p className="muted">Loading chart…</p>}>
                <ResponseTimeChart points={series.points} bucketSeconds={series.bucketSeconds} degradedMs={degradedMs} hours={hours} />
              </Suspense>
            )}
          </>
        )
      )}

      {!empty && (
        <>
          <div className="section__head section__head--sub">
            <h3>Check log</h3>
            <select
              className="field__control field__control--sm"
              aria-label="Filter checks by result"
              value={result}
              onChange={(e) => {
                setResult(e.target.value)
                setPage(1)
              }}
            >
              <option value="">All results</option>
              <option value="DOWN">Down</option>
              <option value="DEGRADED">Slow</option>
              <option value="UP">Up</option>
            </select>
          </div>
          {log.error ? (
            <p role="alert" className="alert alert--error">
              {log.error}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Checked</th>
                    <th>Result</th>
                    <th className="num">HTTP status</th>
                    <th className="num">Response time</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {!log.loading && log.data.length === 0 && (
                    <tr>
                      <td colSpan={5} className="table__empty">
                        No checks match this filter.
                      </td>
                    </tr>
                  )}
                  {log.data.map((c) => (
                    <tr key={c.id}>
                      <td title={formatDateTime(c.checkedAt)}>{formatRelative(c.checkedAt)}</td>
                      <td>
                        <ResultBadge result={c.result} />
                      </td>
                      <td className="num">{c.statusCode ?? '—'}</td>
                      <td className="num">{c.responseTimeMs != null ? formatMs(c.responseTimeMs) : '—'}</td>
                      <td className="muted">{c.errorMessage ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination meta={log.meta} onPageChange={setPage} />
        </>
      )}
    </section>
  )
}
