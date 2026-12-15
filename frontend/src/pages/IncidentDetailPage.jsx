import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getErrorMessage } from '../api/client'
import { healthChecksApi } from '../api/healthChecks'
import { alertsApi, incidentsApi, markBadgesStale } from '../api/incidents'
import { EnvTag } from '../components/EnvTag'
import { FormField } from '../components/FormField'
import { FullPageSpinner } from '../components/FullPageSpinner'
import { Heartbeat } from '../components/Heartbeat'
import { IncidentStatus, Severity } from '../components/IncidentBits'
import { StatusBadge } from '../components/StatusGlyph'
import { Timeline } from '../components/Timeline'
import { useAuth } from '../hooks/useAuth'
import { usePolling } from '../hooks/usePolling'
import { formatDateTime, formatDuration, formatRelative } from '../utils/format'
import { SEVERITIES, SEVERITY_LABELS } from '../utils/labels'

export function IncidentDetailPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const canAct = !user?.readOnly // the server enforces this too
  const [state, setState] = useState({ loading: true, incident: null, error: '' })
  const [timeline, setTimeline] = useState([])
  const [recent, setRecent] = useState([])
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const poll = usePolling(30_000)
  const refresh = useCallback(() => {
    setVersion((v) => v + 1)
    markBadgesStale()
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all([incidentsApi.get(id), incidentsApi.timeline(id)])
      .then(([incident, items]) => {
        if (cancelled) return
        setState({ loading: false, incident, error: '' })
        setTimeline(items)
        // Context: the service's last 30 checks, oldest first.
        if (incident.service && !incident.service.deleted) {
          healthChecksApi
            .list(incident.service.id, { limit: 30 })
            .then((r) => !cancelled && setRecent(r.data.map((c) => c.result).reverse()))
            .catch(() => setRecent([]))
        }
      })
      .catch((e) => !cancelled && setState({ loading: false, incident: null, error: e?.response?.status === 404 ? 'This incident does not exist.' : getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [id, poll, version])

  if (state.loading && !state.incident) return <FullPageSpinner />
  if (state.error) {
    return (
      <main className="page">
        <Link className="back-link" to="/incidents">Back to incidents</Link>
        <p role="alert" className="alert alert--error">{state.error}</p>
      </main>
    )
  }

  const i = state.incident
  const resolved = i.status === 'RESOLVED'
  const act = async (fn) => {
    setBusy(true)
    setActionError('')
    try {
      await fn()
      refresh()
    } catch (e) {
      setActionError(getErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="page">
      <Link className="back-link" to="/incidents">Back to incidents</Link>
      <header className="service-head">
        <div>
          <div className="incident-head__status">
            <IncidentStatus status={i.status} />
            <Severity severity={i.severity} />
          </div>
          <h1>{i.title}</h1>
          {i.service && (
            <div className="service-head__meta">
              <EnvTag environment={i.service.environment} />
              {i.service.deleted ? (
                <span className="muted">{i.service.name} (deleted)</span>
              ) : (
                <Link to={`/services/${i.service.id}`}>{i.service.name}</Link>
              )}
            </div>
          )}
          {i.description && <p className="page__lede">{i.description}</p>}
        </div>
        {!resolved && canAct && (
          <div className="btn-row">
            {i.status === 'OPEN' ? (
              <button className="btn" disabled={busy} onClick={() => act(() => incidentsApi.update(i.id, { status: 'INVESTIGATING' }))}>
                Start investigating
              </button>
            ) : (
              <button className="btn" disabled={busy} onClick={() => act(() => incidentsApi.update(i.id, { status: 'OPEN' }))}>
                Move back to open
              </button>
            )}
            <select
              className="field__control"
              aria-label="Severity"
              value={i.severity}
              disabled={busy}
              onChange={(e) => act(() => incidentsApi.update(i.id, { severity: e.target.value }))}
            >
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {SEVERITY_LABELS[s]} severity
                </option>
              ))}
            </select>
          </div>
        )}
      </header>

      {actionError && (
        <p role="alert" className="alert alert--error" style={{ marginTop: 16 }}>
          {actionError}
        </p>
      )}

      {i.alert?.status === 'ACTIVE' && canAct && (
        <div className="callout callout--attention">
          <p>Nobody has acknowledged this alert yet.</p>
          <button className="btn btn--primary" disabled={busy} onClick={() => act(() => alertsApi.acknowledge(i.alert.id))}>
            Acknowledge alert
          </button>
        </div>
      )}
      {!resolved && i.recoveredAt && (
        <div className="callout">
          <p>
            The service recovered {formatRelative(i.recoveredAt)}. Resolve the incident once you are sure the cause is fixed.
          </p>
        </div>
      )}

      <section className="section" aria-labelledby="facts-h">
        <h2 id="facts-h" className="visually-hidden">Details</h2>
        <dl className="facts">
          <div>
            <dt>Opened</dt>
            <dd title={formatDateTime(i.createdAt)}>{formatRelative(i.createdAt)}</dd>
          </div>
          <div>
            <dt>{resolved ? 'Lasted' : 'Open for'}</dt>
            <dd>{formatDuration(i.durationSeconds)}</dd>
          </div>
          <div>
            <dt>Alert</dt>
            <dd>
              {!i.alert ? '—' : i.alert.status === 'ACKNOWLEDGED' ? `Acknowledged by ${i.alert.acknowledgedBy?.fullName ?? 'someone'}` : i.alert.status === 'ACTIVE' ? 'Not acknowledged' : 'Closed'}
            </dd>
          </div>
          {i.service && !i.service.deleted && (
            <div>
              <dt>Service now</dt>
              <dd>
                <StatusBadge status={i.service.healthStatus} />
              </dd>
            </div>
          )}
        </dl>
        {recent.length > 0 && (
          <div className="incident-recent">
            <span className="muted small">Last {recent.length} checks</span>
            <Heartbeat results={recent} />
          </div>
        )}
      </section>

      {resolved && (
        <section className="section" aria-labelledby="resolution-h">
          <h2 id="resolution-h">Resolution</h2>
          <p>
            {i.resolutionType === 'AUTO_RECOVERY'
              ? `Resolved automatically ${formatRelative(i.resolvedAt)}, after the service passed its recovery checks.`
              : `Resolved by ${i.resolvedBy?.fullName ?? 'a former user'} ${formatRelative(i.resolvedAt)}.`}
          </p>
          {i.resolutionType === 'MANUAL' && i.resolutionNote && <blockquote className="timeline__note">{i.resolutionNote}</blockquote>}
        </section>
      )}

      {!resolved && canAct && <ResolveForm incidentId={i.id} onResolved={refresh} />}
      {!canAct && <p className="readonly-note" style={{ marginTop: 24 }}>You are using the read-only demo account, so incident actions are hidden.</p>}

      <section className="section" aria-labelledby="timeline-h">
        <h2 id="timeline-h">Timeline</h2>
        <Timeline items={timeline} />
        {canAct && <NoteForm incidentId={i.id} onAdded={refresh} />}
      </section>
    </main>
  )
}

function ResolveForm({ incidentId, onResolved }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  if (!open) {
    return (
      <section className="section">
        <button className="btn" onClick={() => setOpen(true)}>
          Resolve incident…
        </button>
      </section>
    )
  }
  const submit = async (e) => {
    e.preventDefault()
    if (note.trim().length < 5) return setError('Describe what fixed it (at least 5 characters)')
    setSaving(true)
    setError('')
    try {
      await incidentsApi.resolve(incidentId, note.trim())
      onResolved()
    } catch (err) {
      setError(getErrorMessage(err))
      setSaving(false)
    }
  }
  return (
    <section className="section" aria-labelledby="resolve-h">
      <h2 id="resolve-h">Resolve incident</h2>
      <form className="form-card form-narrow" onSubmit={submit} noValidate>
        <FormField
          label="What fixed it?"
          name="resolutionNote"
          as="textarea"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          error={error}
          hint="Kept with the incident. Investigation notes are kept too."
        />
        <div className="btn-row">
          <button className="btn btn--primary" type="submit" disabled={saving}>
            {saving ? 'Resolving…' : 'Resolve incident'}
          </button>
          <button className="btn" type="button" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  )
}

function NoteForm({ incidentId, onAdded }) {
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (!body.trim()) return setError('Write something first')
    setSaving(true)
    setError('')
    try {
      await incidentsApi.addNote(incidentId, body.trim())
      setBody('')
      onAdded()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }
  return (
    <form className="note-form" onSubmit={submit} noValidate>
      <FormField label="Add a note" name="body" as="textarea" value={body} onChange={(e) => setBody(e.target.value)} error={error} />
      <button className="btn btn--primary" type="submit" disabled={saving}>
        {saving ? 'Adding…' : 'Add note'}
      </button>
    </form>
  )
}
