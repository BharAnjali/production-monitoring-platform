import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getErrorMessage } from '../api/client'
import { alertsApi, markBadgesStale } from '../api/incidents'
import { Severity } from '../components/IncidentBits'
import { Pagination } from '../components/Pagination'
import { useAuth } from '../hooks/useAuth'
import { usePolling } from '../hooks/usePolling'
import { formatDateTime, formatRelative } from '../utils/format'

const TABS = [
  { value: 'ACTIVE', label: 'Not acknowledged' },
  { value: 'ACKNOWLEDGED', label: 'Acknowledged' },
  { value: 'RESOLVED', label: 'Closed' },
]

export function AlertsPage() {
  const { user } = useAuth()
  const [status, setStatus] = useState('ACTIVE')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ loading: true, data: [], meta: null, error: '' })
  const [stats, setStats] = useState(null)
  const [actionError, setActionError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [version, setVersion] = useState(0)
  const poll = usePolling(30_000)

  useEffect(() => {
    alertsApi.stats().then(setStats).catch(() => setStats(null))
  }, [poll, version])

  useEffect(() => {
    let cancelled = false
    alertsApi
      .list({ status, page, limit: 20 })
      .then((r) => !cancelled && setResult({ loading: false, data: r.data, meta: r.meta, error: '' }))
      .catch((e) => !cancelled && setResult({ loading: false, data: [], meta: null, error: getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [status, page, poll, version])

  const acknowledge = async (id) => {
    setBusyId(id)
    setActionError('')
    try {
      await alertsApi.acknowledge(id)
      setVersion((v) => v + 1)
      markBadgesStale()
    } catch (e) {
      setActionError(getErrorMessage(e))
      setVersion((v) => v + 1) // someone else may have acknowledged it: show the current state
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="page">
      <header className="page__header">
        <div>
          <h1>Alerts</h1>
          <p className="page__lede">One alert per incident. Acknowledging it tells the team you are on it.</p>
        </div>
      </header>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Alert status">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={status === t.value}
              onClick={() => {
                setStatus(t.value)
                setPage(1)
                setResult((r) => ({ ...r, loading: true }))
              }}
            >
              {t.label} {stats && <span className="count">{stats.byStatus[t.value]}</span>}
            </button>
          ))}
        </div>
      </div>
      {actionError && (
        <p role="alert" className="alert alert--error">
          {actionError}
        </p>
      )}
      {result.error ? (
        <p role="alert" className="alert alert--error">
          {result.error}
        </p>
      ) : result.data.length === 0 && !result.loading ? (
        <div className="empty">
          <h2>{status === 'ACTIVE' ? 'Nothing waiting for you' : 'No alerts here'}</h2>
          <p>{status === 'ACTIVE' ? 'Every alert has been acknowledged or closed.' : 'Alerts appear here as incidents move along.'}</p>
        </div>
      ) : (
        <ul className="alert-list" aria-busy={result.loading}>
          {result.data.map((a) => (
            <li key={a.id} className={`alert-row alert-row--${a.status.toLowerCase()}`}>
              <div className="alert-row__main">
                <div className="alert-row__message">{a.message}</div>
                <div className="alert-row__meta">
                  {a.incident && <Severity severity={a.incident.severity} />}
                  <span title={formatDateTime(a.createdAt)}>Raised {formatRelative(a.createdAt)}</span>
                  {a.acknowledgedBy && <span>Acknowledged by {a.acknowledgedBy.fullName} {formatRelative(a.acknowledgedAt)}</span>}
                  {a.incident && <Link to={`/incidents/${a.incident.id}`}>View incident</Link>}
                </div>
              </div>
              {a.status === 'ACTIVE' && !user?.readOnly && (
                <button className="btn btn--primary" disabled={busyId === a.id} onClick={() => acknowledge(a.id)}>
                  {busyId === a.id ? 'Acknowledging…' : 'Acknowledge'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pagination meta={result.meta} onPageChange={setPage} />
    </main>
  )
}
