import { useCallback, useEffect, useMemo, useState } from 'react'
import { authApi } from '../api/auth'
import { SESSION_EXPIRED_EVENT } from '../api/client'
import { AuthContext } from './auth-context'

/**
 * Holds who is signed in. The session itself lives in HttpOnly cookies the
 * browser manages; this only keeps the user profile for the UI.
 * status: 'loading' (checking) | 'authenticated' | 'anonymous'
 */
export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null })

  useEffect(() => {
    let cancelled = false
    authApi
      .me()
      .then((user) => !cancelled && setState({ status: 'authenticated', user }))
      .catch(() => !cancelled && setState({ status: 'anonymous', user: null }))
    const onExpired = () => setState({ status: 'anonymous', user: null })
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => {
      cancelled = true
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
    }
  }, [])

  const login = useCallback(async (email, password) => {
    const user = await authApi.login(email, password)
    setState({ status: 'authenticated', user })
    return user
  }, [])

  const register = useCallback(async (input) => {
    const user = await authApi.register(input)
    setState({ status: 'authenticated', user })
    return user
  }, [])

  const logout = useCallback(async () => {
    try {
      await authApi.logout()
    } finally {
      setState({ status: 'anonymous', user: null }) // sign out locally even if the call failed
    }
  }, [])

  const value = useMemo(() => ({ ...state, login, register, logout }), [state, login, register, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
