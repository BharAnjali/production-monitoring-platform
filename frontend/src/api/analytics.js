import { api } from './client'

/** The browser's offset from UTC in minutes (IST = 330), so "days" are the viewer's days. */
export const tzOffsetMinutes = () => -new Date().getTimezoneOffset()

export const analyticsApi = {
  overview: (hours) => api.get('/analytics/overview', { params: { hours } }).then((r) => r.data),
  services: (hours) => api.get('/analytics/services', { params: { hours } }).then((r) => r.data),
  trend: (days) => api.get('/analytics/incident-trend', { params: { days, tzOffsetMinutes: tzOffsetMinutes() } }).then((r) => r.data),
}

export const reportsApi = {
  get: (type, from, to) => api.get(`/reports/${type}`, { params: { from, to } }).then((r) => r.data),
  /** Downloads the CSV through the authenticated client and saves it with the server's file name. */
  async downloadCsv(type, from, to) {
    const res = await api.get(`/reports/${type}`, { params: { from, to, format: 'csv' }, responseType: 'blob' })
    const name = /filename="([^"]+)"/.exec(res.headers['content-disposition'] ?? '')?.[1] ?? `${type}.csv`
    const url = URL.createObjectURL(res.data)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    return name
  },
}
