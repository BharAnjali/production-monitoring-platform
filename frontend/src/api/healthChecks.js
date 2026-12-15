import { api } from './client'

export const healthChecksApi = {
  /** params: { page, limit, result } -> { data, meta } */
  list: (serviceId, params) => api.get(`/services/${serviceId}/health-checks`, { params }).then((r) => r.data),
  summary: (serviceId, hours) => api.get(`/services/${serviceId}/health-checks/summary`, { params: { hours } }).then((r) => r.data),
  series: (serviceId, hours) => api.get(`/services/${serviceId}/health-checks/series`, { params: { hours } }).then((r) => r.data),
  checkNow: (serviceId) => api.post(`/services/${serviceId}/check`).then((r) => r.data),
}

export const monitoringApi = {
  status: () => api.get('/monitoring/status').then((r) => r.data),
}
