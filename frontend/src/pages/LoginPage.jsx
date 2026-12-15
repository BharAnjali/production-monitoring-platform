import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { getErrorMessage } from '../api/client'
import { FormField } from '../components/FormField'
import { useAuth } from '../hooks/useAuth'
import { DEMO } from '../utils/demo'
import { validateEmail } from '../utils/validation'

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [form, setForm] = useState({ email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }))

  const onSubmit = async (e) => {
    e.preventDefault()
    const next = {
      email: validateEmail(form.email),
      password: form.password ? '' : 'Password is required',
    }
    setErrors(next)
    if (next.email || next.password) return

    setSubmitting(true)
    setSubmitError('')
    try {
      await login(form.email.trim(), form.password)
      navigate(location.state?.from ?? '/', { replace: true })
    } catch (err) {
      setSubmitError(getErrorMessage(err))
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <h1 className="auth__title">Sign in</h1>
      <p className="muted auth__subtitle">Use the account your admin created for you.</p>
      {submitError && (
        <p role="alert" className="alert alert--error">
          {submitError}
        </p>
      )}
      <FormField label="Email" name="email" type="email" autoComplete="email" value={form.email} onChange={onChange} error={errors.email} />
      <FormField
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        value={form.password}
        onChange={onChange}
        error={errors.password}
      />
      <button className="btn btn--primary btn--block" type="submit" disabled={submitting}>
        {submitting ? 'Signing in…' : 'Sign in'}
      </button>
      {!DEMO.enabled && (
        <p className="auth__footer muted">
          No account? <Link to="/register">Create one</Link>
        </p>
      )}
      {DEMO.enabled && DEMO.email && (
        <div className="demo-box">
          <p>
            <strong>Just looking around?</strong> Use the read-only demo account: <code>{DEMO.email}</code>
          </p>
          <button
            type="button"
            className="btn btn--block"
            onClick={() => setForm({ email: DEMO.email, password: DEMO.password })}
          >
            Fill in the demo login
          </button>
        </div>
      )}
    </form>
  )
}
