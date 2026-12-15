import { api } from './client'

export const usersApi = {
  /** params: { page, limit, search, role, isActive } -> { data, meta } */
  list: (params) => api.get('/users', { params }).then((r) => r.data),
  create: (input) => api.post('/users', input).then((r) => r.data),
  update: (id, changes) => api.patch(`/users/${id}`, changes).then((r) => r.data),
}
