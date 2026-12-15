import axios from 'axios'

/**
 * The one Axios instance the app uses. Relative base URL: in development the
 * Vite proxy forwards /api to the backend; in production a reverse proxy does.
 * withCredentials lets the browser send the HttpOnly auth cookies. The app
 * never reads or stores tokens itself.
 */
export const api = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  // Long enough for a free-tier backend to wake from sleep (up to about a minute).
  timeout: 70000,
})

export const SESSION_EXPIRED_EVENT = 'auth:session-expired'

// Auth endpoints never trigger a refresh-and-retry (avoids loops).
const NO_RETRY = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']

/**
 * On a 401, refresh the session once and replay the request. Concurrent 401s
 * share one refresh call. If the refresh fails, the request is still replayed
 * once (another tab may have just refreshed the shared cookies); if that also
 * fails, the session is over and SESSION_EXPIRED_EVENT is dispatched.
 */
export function attachSessionRefresh(instance, { refresh, onExpired }) {
  let inFlight = null

  instance.interceptors.response.use(undefined, async (error) => {
    const original = error.config
    const status = error.response?.status
    if (status !== 401 || !original || original._retried || NO_RETRY.some((p) => original.url?.startsWith(p))) {
      throw error
    }
    original._retried = true
    inFlight ??= refresh().finally(() => {
      inFlight = null
    })
    try {
      await inFlight
    } catch {
      // fall through: replay once anyway (another tab may own the new cookies)
    }
    try {
      return await instance(original)
    } catch (retryError) {
      if (retryError.response?.status === 401) onExpired()
      throw retryError
    }
  })
}

attachSessionRefresh(api, {
  refresh: () => api.post('/auth/refresh'),
  onExpired: () => window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)),
})

/** Turns any Axios error into a short message that is safe to show users. */
export function getErrorMessage(error) {
  if (error?.response?.status === 429) return 'Too many attempts. Please wait a minute and try again.'
  if (error?.response?.data?.message) {
    const msg = error.response.data.message
    return Array.isArray(msg) ? msg.join(', ') : msg
  }
  if (error?.code === 'ECONNABORTED') return 'The server took too long to respond.'
  if (error?.request && !error.response) return 'Cannot reach the server.'
  return 'Something went wrong.'
}
