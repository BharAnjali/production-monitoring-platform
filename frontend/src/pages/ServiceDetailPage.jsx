import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { getErrorMessage } from '../api/client'
import { healthChecksApi, monitoringApi } from '../api/healthChecks'
import { servicesApi } from '../api/services'
import { EnvTag } from '../components/EnvTag'
import { FormField } from '../components/FormField'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { HealthHistory } from '../components/HealthHistory'
import { StatusGlyph } from '../components/StatusGlyph'
import { useAuth } from '../hooks/useAuth'
import { usePolling } from '../hooks/usePolling'
import { formatDateTime, formatMs, formatRelative } from '../utils/format'
import { HEALTH_LABELS } from '../utils/labels'

export function ServiceDetailPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const isAdmin = user.role === 'ADMIN'
  const [state, setState] = useState({ loading: true, service: null, error: '' })
  const [toggleError, setToggleError] = useState('')
  const [toggling, setToggling] = useState(false)
  const [checking, setChecking] = useState(false)
  const [checkMessage, setCheckMessage] = useState(null)
  const [degradedMs, setDegradedMs] = useState(null)
  const [manualRefresh, setManualRefresh] = useState(0)
  const poll = usePolling(30_000) // live view: refresh every 30 s while visible
  const refreshKey = poll + manualRefresh * 1000

  useEffect(() => {
    monitoringApi
      .status()
      .then((s) => setDegradedMs(s.config.degradedMs))
      .catch(() => setDegradedMs(null)) // the chart just omits the threshold line
  }, [])

  useEffect(() => {
    let cancelled = false
    servicesApi
      .get(id)
      .then((service) => !cancelled && setState({ loading: false, service, error: '' }))
      .catch((e) =>
        !cancelled &&
        setState({
          loading: false,
          service: null,
          error: e?.response?.status === 404 ? 'This service does not exist or was deleted.' : getErrorMessage(e),
        }),
      )
    return () => {
      cancelled = true
    }
  }, [id, refreshKey])

  if (state.loading && !state.service) return <FullPageSpinner />
  if (state.error) {
    return (
      <main className="page">
        <Link className="back-link" to="/services">
          Back to services
        </Link>
        <p role="alert" className="alert alert--error">
          {state.error}
        </p>
      </main>
    )
  }

  const s = state.service
  const checkNow = async () => {
    setChecking(true)
    setCheckMessage(null)
    try {
      const r = await healthChecksApi.checkNow(s.id)
      const what = r.result === 'DOWN' ? `Down: ${r.error ?? `HTTP ${r.statusCode}`}` : `${r.result === 'UP' ? 'Up' : 'Slow'}, HTTP ${r.statusCode} in ${formatMs(r.responseTimeMs)}`
      setCheckMessage({ kind: r.result === 'DOWN' ? 'error' : 'info', text: `Checked just now. ${what}` })
      setManualRefresh((n) => n + 1)
    } catch (e) {
      setCheckMessage({ kind: 'error', text: getErrorMessage(e) })
    } finally {
      setChecking(false)
    }
  }
  const toggleMonitoring = async () => {
    setToggling(true)
    setToggleError('')
    try {
      const updated = await servicesApi.update(s.id, { monitoringEnabled: !s.monitoringEnabled })
      setState((st) => ({ ...st, service: updated }))
    } catch (e) {
      setToggleError(getErrorMessage(e))
    } finally {
      setToggling(false)
    }
  }

  return (
    <main className="page">
      <Link className="back-link" to="/services">
        Back to services
      </Link>

      <header className="service-head">
        <div>
          <div className="service-head__title">
            <StatusGlyph status={s.healthStatus} size={20} />
            <h1>{s.name}</h1>
          </div>
          <div className="service-head__meta">
            <EnvTag environment={s.environment} />
            <a className="service-head__url" href={s.url} target="_blank" rel="noopener noreferrer">
              {s.url}
            </a>
          </div>
          {s.description && <p className="page__lede">{s.description}</p>}
        </div>
        {isAdmin && (
          <div className="btn-row">
            <button className="btn" onClick={checkNow} disabled={checking}>
              {checking ? 'Checking…' : 'Check now'}
            </button>
            <button className="btn" onClick={toggleMonitoring} disabled={toggling}>
              {s.monitoringEnabled ? 'Pause monitoring' : 'Resume monitoring'}
            </button>
            <Link className="btn btn--primary" to={`/services/${s.id}/edit`}>
              Edit service
            </Link>
          </div>
        )}
      </header>
      {checkMessage && (
        <p role="status" className={`alert ${checkMessage.kind === 'error' ? 'alert--error' : 'alert--info'}`} style={{ marginTop: 16 }}>
          {checkMessage.text}
        </p>
      )}
      {toggleError && (
        <p role="alert" className="alert alert--error" style={{ marginTop: 16 }}>
          {toggleError}
        </p>
      )}

      <section className="section" aria-labelledby="facts-h">
        <h2 id="facts-h" className="visually-hidden">
          Current state
        </h2>
        <dl className="facts">
          <div>
            <dt>Health</dt>
            <dd>{HEALTH_LABELS[s.healthStatus] ?? 'Unknown'}</dd>
          </div>
          <div>
            <dt>Monitoring</dt>
            <dd>{s.monitoringEnabled ? 'On' : 'Paused'}</dd>
          </div>
          <div>
            <dt>Last checked</dt>
            <dd title={s.lastCheckedAt ? formatDateTime(s.lastCheckedAt) : undefined}>
              {s.lastCheckedAt ? formatRelative(s.lastCheckedAt) : 'Not yet'}
            </dd>
          </div>
          <div>
            <dt>Last response time</dt>
            <dd>{s.lastResponseTimeMs != null ? `${s.lastResponseTimeMs} ms` : '—'}</dd>
          </div>
        </dl>
        <p className="muted small" style={{ marginTop: 16 }}>
          Added {formatDateTime(s.createdAt)}
          {s.createdBy ? ` by ${s.createdBy.fullName}` : ''}. Last changed {formatDateTime(s.updatedAt)}.
        </p>
      </section>

      <HealthHistory serviceId={s.id} degradedMs={degradedMs} refreshKey={refreshKey} monitoringEnabled={s.monitoringEnabled} />

      {isAdmin && <DeleteService service={s} />}
    </main>
  )
}

/** Deleting asks for the exact name, so it cannot happen by a stray click. */
function DeleteService({ service }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)

  const remove = async (e) => {
    e.preventDefault()
    setDeleting(true)
    setError('')
    try {
      await servicesApi.remove(service.id)
      navigate('/services', { replace: true })
    } catch (err) {
      setError(getErrorMessage(err))
      setDeleting(false)
    }
  }

  return (
    <section className="section" aria-labelledby="delete-h">
      <h2 id="delete-h">Delete service</h2>
      {!open ? (
        <>
          <p className="muted" style={{ marginBottom: 12 }}>
            Removes the service from the list and stops checking it. Its incident history is kept.
          </p>
          <button className="btn" onClick={() => setOpen(true)}>
            Delete service…
          </button>
        </>
      ) : (
        <form className="danger-zone" onSubmit={remove}>
          <p>
            This stops monitoring <strong>{service.name}</strong> and removes it from every list. A service with an open
            incident cannot be deleted.
          </p>
          {error && (
            <p role="alert" className="alert alert--error">
              {error}
            </p>
          )}
          <FormField
            label={`Type ${service.name} to confirm`}
            name="confirm"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <div className="btn-row">
            <button className="btn btn--danger" type="submit" disabled={typed !== service.name || deleting}>
              {deleting ? 'Deleting…' : 'Delete service'}
            </button>
            <button className="btn" type="button" onClick={() => setOpen(false)} disabled={deleting}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
