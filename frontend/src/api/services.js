import { api } from './client'

export const servicesApi = {
  /** params: { page, limit, search, environment, healthStatus, monitoringEnabled, sort } */
  list: (params) => api.get('/services', { params }).then((r) => r.data),
  stats: () => api.get('/services/stats').then((r) => r.data),
  get: (id) => api.get(`/services/${id}`).then((r) => r.data),
  create: (input) => api.post('/services', input).then((r) => r.data),
  update: (id, changes) => api.patch(`/services/${id}`, changes).then((r) => r.data),
  remove: (id) => api.delete(`/services/${id}`),
}
