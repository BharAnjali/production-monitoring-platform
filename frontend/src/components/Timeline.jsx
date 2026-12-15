import { formatDateTime, formatRelative } from '../utils/format'
import { INCIDENT_STATUS_LABELS, SEVERITY_LABELS } from '../utils/labels'

/** One sentence per lifecycle event, written for the reader, not the database. */
function describe(item) {
  const who = item.actor?.fullName
  const m = item.metadata ?? {}
  switch (item.action) {
    case 'INCIDENT_OPENED':
      return `Opened automatically: ${m.reason ?? 'health checks failed'}.`
    case 'ALERT_CREATED':
      return 'Alert raised.'
    case 'ALERT_ACKNOWLEDGED':
      return `${who ?? 'Someone'} acknowledged the alert.`
    case 'INCIDENT_STATUS_CHANGED':
      return `${who ?? 'Someone'} moved it from ${INCIDENT_STATUS_LABELS[m.from] ?? m.from} to ${INCIDENT_STATUS_LABELS[m.to] ?? m.to}.`
    case 'INCIDENT_SEVERITY_CHANGED':
      return `${who ?? 'Someone'} changed severity from ${SEVERITY_LABELS[m.from] ?? m.from} to ${SEVERITY_LABELS[m.to] ?? m.to}.`
    case 'RECOVERY_DETECTED':
      return 'Monitoring saw the service recover.'
    case 'FAILURE_RECURRED':
      return `The service failed again: ${m.reason ?? 'checks failing'}.`
    case 'INCIDENT_AUTO_RESOLVED':
      return 'Resolved automatically after the service recovered.'
    case 'INCIDENT_RESOLVED':
      return `${who ?? 'Someone'} resolved the incident.`
    case 'ALERT_RESOLVED':
      return 'Alert closed.'
    default:
      return item.action
  }
}

export function Timeline({ items }) {
  if (items.length === 0) return <p className="muted">Nothing has happened yet.</p>
  return (
    <ol className="timeline">
      {items.map((item) => (
        <li key={item.id} className={`timeline__item timeline__item--${item.kind}`}>
          <time className="timeline__time" dateTime={item.at} title={formatDateTime(item.at)}>
            {formatRelative(item.at)}
          </time>
          {item.kind === 'note' ? (
            <div className="timeline__body">
              <div className="timeline__who">{item.author?.fullName ?? 'Former user'} added a note</div>
              <blockquote className="timeline__note">{item.body}</blockquote>
            </div>
          ) : (
            <div className="timeline__body">
              <div className={item.actor ? '' : 'muted'}>{describe(item)}</div>
              {item.action === 'INCIDENT_RESOLVED' && item.metadata?.note && (
                <blockquote className="timeline__note">{item.metadata.note}</blockquote>
              )}
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}
