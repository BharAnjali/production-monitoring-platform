import { api } from './client'

export const incidentsApi = {
  /** params: { page, limit, status (OPEN|INVESTIGATING|RESOLVED|ACTIVE), severity, serviceId, search } */
  list: (params) => api.get('/incidents', { params }).then((r) => r.data),
  stats: () => api.get('/incidents/stats').then((r) => r.data),
  get: (id) => api.get(`/incidents/${id}`).then((r) => r.data),
  update: (id, changes) => api.patch(`/incidents/${id}`, changes).then((r) => r.data),
  resolve: (id, resolutionNote) => api.post(`/incidents/${id}/resolve`, { resolutionNote }).then((r) => r.data),
  timeline: (id) => api.get(`/incidents/${id}/timeline`).then((r) => r.data),
  addNote: (id, body) => api.post(`/incidents/${id}/notes`, { body }).then((r) => r.data),
}

export const alertsApi = {
  list: (params) => api.get('/alerts', { params }).then((r) => r.data),
  stats: () => api.get('/alerts/stats').then((r) => r.data),
  acknowledge: (id) => api.post(`/alerts/${id}/acknowledge`).then((r) => r.data),
}

/** Tell the layout to refresh its navigation counts now (after an action changed them). */
export const BADGES_STALE_EVENT = 'pmp:badges-stale'
export function markBadgesStale() {
  window.dispatchEvent(new Event(BADGES_STALE_EVENT))
}
