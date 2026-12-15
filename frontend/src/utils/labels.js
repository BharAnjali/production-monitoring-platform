export const ENV_LABELS = { PRODUCTION: 'Production', STAGING: 'Staging', DEVELOPMENT: 'Development' }
export const ENVIRONMENTS = ['PRODUCTION', 'STAGING', 'DEVELOPMENT']

export const HEALTH_LABELS = { HEALTHY: 'Healthy', DEGRADED: 'Degraded', UNHEALTHY: 'Unhealthy', UNKNOWN: 'Unknown' }

export function normalizeStatus(status) {
  return HEALTH_LABELS[status] ? status : 'UNKNOWN'
}

export const SEVERITY_LABELS = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', CRITICAL: 'Critical' }
export const SEVERITY_LEVEL = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 }
export const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']

export const INCIDENT_STATUS_LABELS = { OPEN: 'Open', INVESTIGATING: 'Investigating', RESOLVED: 'Resolved' }
/** Incident status borrows the health shapes: open = triangle, investigating = diamond, resolved = circle. */
export const INCIDENT_STATUS_SHAPE = { OPEN: 'UNHEALTHY', INVESTIGATING: 'DEGRADED', RESOLVED: 'HEALTHY' }

export const ALERT_STATUS_LABELS = { ACTIVE: 'Not acknowledged', ACKNOWLEDGED: 'Acknowledged', RESOLVED: 'Closed' }
