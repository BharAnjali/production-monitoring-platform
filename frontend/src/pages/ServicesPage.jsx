import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getErrorMessage } from '../api/client'
import { servicesApi } from '../api/services'
import { EnvTag } from '../components/EnvTag'
import { Heartbeat } from '../components/Heartbeat'
import { Pagination } from '../components/Pagination'
import { StatusBadge } from '../components/StatusGlyph'
import { useAuth } from '../hooks/useAuth'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { usePolling } from '../hooks/usePolling'
import { displayUrl, formatDateTime, formatMs, formatRelative } from '../utils/format'
import { ENV_LABELS, ENVIRONMENTS, HEALTH_LABELS } from '../utils/labels'

const PAGE_SIZE = 20

/** Every registered service, worst health first, with real counts per environment. */
export function ServicesPage() {
  const { user } = useAuth()
  const isAdmin = user.role === 'ADMIN'
  const [environment, setEnvironment] = useState('')
  const [filters, setFilters] = useState({ search: '', healthStatus: '', monitoringEnabled: '' })
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ loading: true, data: [], meta: null, error: '' })
  const [stats, setStats] = useState(null)
  const search = useDebouncedValue(filters.search.trim())
  const poll = usePolling(30_000) // live list: refresh every 30 s while visible

  useEffect(() => {
    let cancelled = false
    servicesApi
      .stats()
      .then((s) => !cancelled && setStats(s))
      .catch(() => !cancelled && setStats(null)) // counts are optional; the list still works
    return () => {
      cancelled = true
    }
  }, [poll])

  useEffect(() => {
    let cancelled = false
    const params = { page, limit: PAGE_SIZE, sort: 'health' }
    if (search) params.search = search
    if (environment) params.environment = environment
    if (filters.healthStatus) params.healthStatus = filters.healthStatus
    if (filters.monitoringEnabled) params.monitoringEnabled = filters.monitoringEnabled
    servicesApi
      .list(params)
      .then((r) => !cancelled && setResult({ loading: false, data: r.data, meta: r.meta, error: '' }))
      .catch((e) => !cancelled && setResult({ loading: false, data: [], meta: null, error: getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [page, search, environment, filters.healthStatus, filters.monitoringEnabled, poll])

  const startLoading = () => setResult((r) => ({ ...r, loading: true }))
  const onFilter = (e) => {
    setFilters((f) => ({ ...f, [e.target.name]: e.target.value }))
    setPage(1)
    startLoading()
  }
  const pickEnvironment = (env) => {
    setEnvironment(env)
    setPage(1)
    startLoading()
  }

  const filtered = Boolean(search || environment || filters.healthStatus || filters.monitoringEnabled)
  const noServicesAtAll = stats?.total === 0

  return (
    <main className="page">
      <header className="page__header">
        <div>
          <h1>Services</h1>
          <p className="page__lede">Everything being watched, with problems listed first.</p>
        </div>
        {isAdmin && !noServicesAtAll && (
          <Link className="btn btn--primary" to="/services/new">
            Add service
          </Link>
        )}
      </header>

      {noServicesAtAll ? (
        <div className="empty">
          <h2>No services yet</h2>
          <p>
            {isAdmin
              ? 'Add the first service you want to watch. Its health is checked from the moment you save it.'
              : 'An admin needs to add the services your team wants to watch.'}
          </p>
          {isAdmin && (
            <Link className="btn btn--primary" to="/services/new">
              Add service
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="toolbar">
            <div className="segmented" role="group" aria-label="Environment">
              <button type="button" aria-pressed={environment === ''} onClick={() => pickEnvironment('')}>
                All {stats && <span className="count">{stats.total}</span>}
              </button>
              {ENVIRONMENTS.map((env) => (
                <button key={env} type="button" aria-pressed={environment === env} onClick={() => pickEnvironment(env)}>
                  {ENV_LABELS[env]} {stats && <span className="count">{stats.byEnvironment[env]}</span>}
                </button>
              ))}
            </div>
          </div>
          <div className="toolbar">
            <input
              className="field__control toolbar__search"
              name="search"
              type="search"
              placeholder="Search name, URL or description"
              aria-label="Search services"
              value={filters.search}
              onChange={onFilter}
            />
            <select className="field__control" name="healthStatus" aria-label="Filter by health" value={filters.healthStatus} onChange={onFilter}>
              <option value="">Any health</option>
              {Object.entries(HEALTH_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <select
              className="field__control"
              name="monitoringEnabled"
              aria-label="Filter by monitoring"
              value={filters.monitoringEnabled}
              onChange={onFilter}
            >
              <option value="">Monitored or paused</option>
              <option value="true">Monitored</option>
              <option value="false">Paused</option>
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
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '10%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Health</th>
                    <th>Service</th>
                    <th>Environment</th>
                    <th>Endpoint</th>
                    <th>Last 30 checks</th>
                    <th className="num">Response</th>
                  </tr>
                </thead>
                <tbody>
                  {result.loading && result.data.length === 0 && (
                    <tr>
                      <td colSpan={6} className="table__empty">
                        Loading services…
                      </td>
                    </tr>
                  )}
                  {!result.loading && result.data.length === 0 && (
                    <tr>
                      <td colSpan={6} className="table__empty">
                        {filtered ? 'No services match these filters.' : 'No services to show.'}
                      </td>
                    </tr>
                  )}
                  {result.data.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <StatusBadge status={s.healthStatus} />
                      </td>
                      <td>
                        <Link className="row-link" to={`/services/${s.id}`}>
                          {s.name}
                        </Link>
                        {!s.monitoringEnabled && <span className="cell-sub">Monitoring paused</span>}
                        {s.monitoringEnabled && s.description && <span className="cell-sub">{s.description}</span>}
                      </td>
                      <td>
                        <EnvTag environment={s.environment} />
                      </td>
                      <td title={s.url}>{displayUrl(s.url)}</td>
                      <td title={s.lastCheckedAt ? formatDateTime(s.lastCheckedAt) : undefined}>
                        <Heartbeat results={s.recentResults ?? []} />
                        <span className="cell-sub">{s.lastCheckedAt ? `Checked ${formatRelative(s.lastCheckedAt)}` : 'Not checked yet'}</span>
                      </td>
                      <td className="num">{s.lastResponseTimeMs != null ? formatMs(s.lastResponseTimeMs) : '—'}</td>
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
              startLoading()
            }}
          />
        </>
      )}
    </main>
  )
}
