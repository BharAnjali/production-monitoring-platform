import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getErrorMessage } from '../api/client'
import { incidentsApi } from '../api/incidents'
import { EnvTag } from '../components/EnvTag'
import { IncidentStatus, Severity } from '../components/IncidentBits'
import { Pagination } from '../components/Pagination'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { usePolling } from '../hooks/usePolling'
import { formatDateTime, formatDuration, formatRelative } from '../utils/format'
import { SEVERITIES, SEVERITY_LABELS } from '../utils/labels'

const TABS = [
  { value: 'ACTIVE', label: 'Active', count: (s) => s.active },
  { value: 'OPEN', label: 'Open', count: (s) => s.byStatus.OPEN },
  { value: 'INVESTIGATING', label: 'Investigating', count: (s) => s.byStatus.INVESTIGATING },
  { value: 'RESOLVED', label: 'Resolved', count: (s) => s.byStatus.RESOLVED },
  { value: '', label: 'All', count: (s) => s.total },
]

export function IncidentsPage() {
  const [status, setStatus] = useState('ACTIVE')
  const [severity, setSeverity] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ loading: true, data: [], meta: null, error: '' })
  const [stats, setStats] = useState(null)
  const search = useDebouncedValue(searchInput.trim())
  const poll = usePolling(30_000)

  useEffect(() => {
    incidentsApi.stats().then(setStats).catch(() => setStats(null))
  }, [poll])

  useEffect(() => {
    let cancelled = false
    const params = { page, limit: 20 }
    if (status) params.status = status
    if (severity) params.severity = severity
    if (search) params.search = search
    incidentsApi
      .list(params)
      .then((r) => !cancelled && setResult({ loading: false, data: r.data, meta: r.meta, error: '' }))
      .catch((e) => !cancelled && setResult({ loading: false, data: [], meta: null, error: getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [page, status, severity, search, poll])

  const reset = (fn) => (v) => {
    fn(v)
    setPage(1)
    setResult((r) => ({ ...r, loading: true }))
  }

  return (
    <main className="page">
      <header className="page__header">
        <div>
          <h1>Incidents</h1>
          <p className="page__lede">Opened automatically when a service becomes unhealthy. Newest first.</p>
        </div>
      </header>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Incident status">
          {TABS.map((t) => (
            <button key={t.value || 'all'} type="button" aria-pressed={status === t.value} onClick={() => reset(setStatus)(t.value)}>
              {t.label} {stats && <span className="count">{t.count(stats)}</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="toolbar">
        <input
          className="field__control toolbar__search"
          type="search"
          placeholder="Search title or service"
          aria-label="Search incidents"
          value={searchInput}
          onChange={(e) => reset(setSearchInput)(e.target.value)}
        />
        <select className="field__control" aria-label="Filter by severity" value={severity} onChange={(e) => reset(setSeverity)(e.target.value)}>
          <option value="">Any severity</option>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {SEVERITY_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {result.error ? (
        <p role="alert" className="alert alert--error">
          {result.error}
        </p>
      ) : (
        <div className="table-wrap" aria-busy={result.loading}>
          <table className="table table--fixed">
            <colgroup>
              <col style={{ width: '12%' }} />
              <col style={{ width: '34%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '16%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Severity</th>
                <th>Incident</th>
                <th>Status</th>
                <th>Opened</th>
                <th className="num">Duration</th>
                <th>Alert</th>
              </tr>
            </thead>
            <tbody>
              {!result.loading && result.data.length === 0 && (
                <tr>
                  <td colSpan={6} className="table__empty">
                    {status === 'ACTIVE' && !search && !severity
                      ? 'No active incidents. Every monitored service is answering.'
                      : 'No incidents match these filters.'}
                  </td>
                </tr>
              )}
              {result.data.map((i) => (
                <tr key={i.id}>
                  <td>
                    <Severity severity={i.severity} />
                  </td>
                  <td>
                    <Link className="row-link" to={`/incidents/${i.id}`}>
                      {i.title}
                    </Link>
                    {i.service && (
                      <span className="cell-sub">
                        <EnvTag environment={i.service.environment} />
                      </span>
                    )}
                    {i.recoveredAt && i.status !== 'RESOLVED' && <span className="cell-sub">Service has recovered</span>}
                  </td>
                  <td>
                    <IncidentStatus status={i.status} />
                  </td>
                  <td title={formatDateTime(i.createdAt)}>{formatRelative(i.createdAt)}</td>
                  <td className="num">{formatDuration(i.durationSeconds)}</td>
                  <td className="muted">
                    {!i.alert
                      ? '—'
                      : i.alert.status === 'ACTIVE'
                        ? 'Not acknowledged'
                        : i.alert.status === 'ACKNOWLEDGED'
                          ? `Ack. by ${i.alert.acknowledgedBy?.fullName ?? 'someone'}`
                          : 'Closed'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        meta={result.meta}
        onPageChange={(p) => {
          setPage(p)
          setResult((r) => ({ ...r, loading: true }))
        }}
      />
    </main>
  )
}
