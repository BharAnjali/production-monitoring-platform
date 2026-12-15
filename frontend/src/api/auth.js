import { api } from './client'

export const authApi = {
  me: () => api.get('/auth/me').then((r) => r.data),
  login: (email, password) => api.post('/auth/login', { email, password }).then((r) => r.data),
  register: (input) => api.post('/auth/register', input).then((r) => r.data),
  logout: () => api.post('/auth/logout'),
}
