import { INCIDENT_STATUS_LABELS, INCIDENT_STATUS_SHAPE, SEVERITY_LABELS, SEVERITY_LEVEL } from '../utils/labels'
import { StatusGlyph } from './StatusGlyph'

/**
 * Severity as a 4-step meter in ink, the same rising bars as the brand mark.
 * Severity is urgency, not health, so it gets no state color.
 */
export function Severity({ severity }) {
  const level = SEVERITY_LEVEL[severity] ?? 0
  return (
    <span className="severity">
      <svg width="17" height="12" viewBox="0 0 17 12" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <rect key={n} x={(n - 1) * 4.5} y={12 - n * 3} width="3" height={n * 3} rx="0.5" className={n <= level ? 'sev-on' : 'sev-off'} />
        ))}
      </svg>
      <span className={level === 4 ? 'severity__label severity__label--critical' : 'severity__label'}>{SEVERITY_LABELS[severity] ?? severity}</span>
    </span>
  )
}

export function IncidentStatus({ status }) {
  return (
    <span className={`status status--incident-${status.toLowerCase()}`}>
      <StatusGlyph status={INCIDENT_STATUS_SHAPE[status]} pulse={false} />
      <span className="status__label">{INCIDENT_STATUS_LABELS[status] ?? status}</span>
    </span>
  )
}
