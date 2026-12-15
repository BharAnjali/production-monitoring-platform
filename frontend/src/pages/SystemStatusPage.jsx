import { useEffect, useState } from 'react'
import { fetchReadiness } from '../api/system'
import { StatusBadge } from '../components/StatusGlyph'
import { MonitoringEngine } from '../components/MonitoringEngine'

/**
 * Phase 1 page: shows the real readiness of the backend and its MySQL
 * connection. Every value comes from GET /ready; nothing is hardcoded.
 */
export function SystemStatusPage() {
  const [state, setState] = useState({ loading: true, data: null, error: null })
  const [checkId, setCheckId] = useState(0)

  useEffect(() => {
    let cancelled = false // ignore a response that arrives after unmount or a newer check
    fetchReadiness()
      .then((data) => !cancelled && setState({ loading: false, data, error: null }))
      .catch(() => !cancelled && setState({ loading: false, data: null, error: 'Cannot reach the backend.' }))
    return () => {
      cancelled = true
    }
  }, [checkId])

  const recheck = () => {
    setState((s) => ({ ...s, loading: true, error: null }))
    setCheckId((n) => n + 1)
  }

  const { loading, data, error } = state
  const backendUp = typeof data?.status === 'string'
  const dbUp = data?.database?.up === true

  return (
    <main className="page">
      <header className="page__header">
        <h1>System status</h1>
        <button className="btn" onClick={recheck} disabled={loading}>
          {loading ? 'Checking…' : 'Re-check'}
        </button>
      </header>

      {error && (
        <p role="alert" className="alert alert--error">
          {error}
        </p>
      )}

      {!error && (
        <section className="card-grid" aria-busy={loading}>
          <article className="card">
            <h2 className="card__label">Backend API</h2>
            {loading && !data ? (
              <p className="muted">Checking…</p>
            ) : (
              <StatusBadge status={backendUp ? 'HEALTHY' : 'UNHEALTHY'} />
            )}
          </article>
          <article className="card">
            <h2 className="card__label">MySQL</h2>
            {loading && !data ? (
              <p className="muted">Checking…</p>
            ) : (
              <>
                <StatusBadge status={dbUp ? 'HEALTHY' : 'UNHEALTHY'} />
                {dbUp && <p className="muted">Query latency {data.database.latencyMs} ms</p>}
              </>
            )}
          </article>
        </section>
      )}
      <MonitoringEngine />
    </main>
  )
}
