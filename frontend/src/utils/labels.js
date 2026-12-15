export const ENV_LABELS = { PRODUCTION: 'Production', STAGING: 'Staging', DEVELOPMENT: 'Development' }
export const ENVIRONMENTS = ['PRODUCTION', 'STAGING', 'DEVELOPMENT']

export const HEALTH_LABELS = { HEALTHY: 'Healthy', DEGRADED: 'Degraded', UNHEALTHY: 'Unhealthy', UNKNOWN: 'Unknown' }

export function normalizeStatus(status) {
  return HEALTH_LABELS[status] ? status : 'UNKNOWN'
}
