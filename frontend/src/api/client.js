import axios from 'axios'

/**
 * The one Axios instance the app uses. Relative base URL: in development the
 * Vite proxy forwards /api to the backend; in production a reverse proxy does.
 * withCredentials lets the browser send the HttpOnly auth cookie (Phase 2).
 */
export const api = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  timeout: 15000,
})

/** Turns any Axios error into a short message that is safe to show users. */
export function getErrorMessage(error) {
  if (error?.response?.data?.message) {
    const msg = error.response.data.message
    return Array.isArray(msg) ? msg.join(', ') : msg
  }
  if (error?.code === 'ECONNABORTED') return 'The server took too long to respond.'
  if (error?.request && !error.response) return 'Cannot reach the server.'
  return 'Something went wrong.'
}
