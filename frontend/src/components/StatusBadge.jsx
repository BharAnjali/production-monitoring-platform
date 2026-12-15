const LABELS = {
  HEALTHY: 'Healthy',
  DEGRADED: 'Degraded',
  UNHEALTHY: 'Unhealthy',
  UNKNOWN: 'Unknown',
}

/** Colored health indicator reused across services, incidents and the dashboard. */
export function StatusBadge({ status }) {
  const key = LABELS[status] ? status : 'UNKNOWN'
  return (
    <span className={`badge badge--${key.toLowerCase()}`}>
      <span className="badge__dot" aria-hidden="true" />
      {LABELS[key]}
    </span>
  )
}
