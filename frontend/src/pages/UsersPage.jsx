import { useEffect, useState } from 'react'
import { getErrorMessage } from '../api/client'
import { usersApi } from '../api/users'
import { FormField } from '../components/FormField'
import { Pagination } from '../components/Pagination'
import { useAuth } from '../hooks/useAuth'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { formatDateTime } from '../utils/format'
import { validateEmail, validateFullName, validatePassword } from '../utils/validation'

const PAGE_SIZE = 10

/** Admin page: list, search, filter, create users, change role and status. */
export function UsersPage() {
  const { user: me } = useAuth()
  const [filters, setFilters] = useState({ search: '', role: '', isActive: '' })
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)
  const [result, setResult] = useState({ loading: true, data: [], meta: null, error: '' })
  const [actionError, setActionError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [confirmDeactivate, setConfirmDeactivate] = useState(null)
  const [showCreate, setShowCreate] = useState(false)
  const search = useDebouncedValue(filters.search.trim())

  useEffect(() => {
    let cancelled = false
    const params = { page, limit: PAGE_SIZE }
    if (search) params.search = search
    if (filters.role) params.role = filters.role
    if (filters.isActive) params.isActive = filters.isActive
    usersApi
      .list(params)
      .then((r) => !cancelled && setResult({ loading: false, data: r.data, meta: r.meta, error: '' }))
      .catch((e) => !cancelled && setResult({ loading: false, data: [], meta: null, error: getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [page, search, filters.role, filters.isActive, reloadKey])

  const reload = () => {
    setResult((r) => ({ ...r, loading: true }))
    setReloadKey((k) => k + 1)
  }

  const onFilter = (e) => {
    setFilters((f) => ({ ...f, [e.target.name]: e.target.value }))
    setPage(1)
    setResult((r) => ({ ...r, loading: true }))
  }

  const applyChange = async (id, changes) => {
    setBusyId(id)
    setActionError('')
    try {
      await usersApi.update(id, changes)
      reload()
    } catch (e) {
      setActionError(getErrorMessage(e))
    } finally {
      setBusyId(null)
      setConfirmDeactivate(null)
    }
  }

  return (
    <main className="page">
      <header className="page__header">
        <h1>Users</h1>
        <button className="btn btn--primary" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'Close' : 'Add user'}
        </button>
      </header>

      {showCreate && (
        <CreateUserForm
          onCreated={() => {
            setShowCreate(false)
            reload()
          }}
        />
      )}

      <div className="toolbar">
        <input
          className="field__control toolbar__search"
          name="search"
          type="search"
          placeholder="Search name or email"
          aria-label="Search users"
          value={filters.search}
          onChange={onFilter}
        />
        <select className="field__control" name="role" aria-label="Filter by role" value={filters.role} onChange={onFilter}>
          <option value="">All roles</option>
          <option value="ADMIN">Admin</option>
          <option value="DEVELOPER">Developer</option>
        </select>
        <select className="field__control" name="isActive" aria-label="Filter by status" value={filters.isActive} onChange={onFilter}>
          <option value="">Any status</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>

      {actionError && (
        <p role="alert" className="alert alert--error">
          {actionError}
        </p>
      )}

      {result.error ? (
        <p role="alert" className="alert alert--error">
          {result.error}
        </p>
      ) : (
        <div className="table-wrap" aria-busy={result.loading}>
          <table className="table table--fixed">
            {/* Fixed widths keep columns from jumping when filters change the rows. */}
            <colgroup>
              <col style={{ width: '20%' }} />
              <col style={{ width: '24%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '17%' }} />
              <col style={{ width: '14%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {result.loading && result.data.length === 0 && (
                <tr>
                  <td colSpan={6} className="table__empty">
                    Loading…
                  </td>
                </tr>
              )}
              {!result.loading && result.data.length === 0 && (
                <tr>
                  <td colSpan={6} className="table__empty">
                    No users match these filters.
                  </td>
                </tr>
              )}
              {result.data.map((u) => {
                const isMe = u.id === me.id
                const busy = busyId === u.id
                return (
                  <tr key={u.id}>
                    <td>
                      {u.fullName}
                      {isMe && <span className="muted"> (you)</span>}
                    </td>
                    <td>{u.email}</td>
                    <td>
                      <select
                        className="field__control field__control--sm"
                        aria-label={`Role of ${u.fullName}`}
                        value={u.role}
                        disabled={isMe || busy}
                        onChange={(e) => applyChange(u.id, { role: e.target.value })}
                      >
                        <option value="ADMIN">Admin</option>
                        <option value="DEVELOPER">Developer</option>
                      </select>
                    </td>
                    <td>
                      <span className={`status-pill ${u.isActive ? 'status-pill--on' : 'status-pill--off'}`}>
                        {u.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="muted">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'}</td>
                    <td className="table__actions">
                      {isMe ? null : u.isActive ? (
                        confirmDeactivate === u.id ? (
                          <>
                            <button className="btn btn--sm btn--danger" disabled={busy} onClick={() => applyChange(u.id, { isActive: false })}>
                              Confirm
                            </button>
                            <button className="btn btn--sm" disabled={busy} onClick={() => setConfirmDeactivate(null)}>
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button className="btn btn--sm" disabled={busy} onClick={() => setConfirmDeactivate(u.id)}>
                            Deactivate
                          </button>
                        )
                      ) : (
                        <button className="btn btn--sm" disabled={busy} onClick={() => applyChange(u.id, { isActive: true })}>
                          Activate
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination meta={result.meta} onPageChange={(p) => { setPage(p); setResult((r) => ({ ...r, loading: true })) }} />
    </main>
  )
}

function CreateUserForm({ onCreated }) {
  const [form, setForm] = useState({ fullName: '', email: '', password: '', role: 'DEVELOPER' })
  const [errors, setErrors] = useState({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }))

  const onSubmit = async (e) => {
    e.preventDefault()
    const next = {
      fullName: validateFullName(form.fullName),
      email: validateEmail(form.email),
      password: validatePassword(form.password),
    }
    setErrors(next)
    if (Object.values(next).some(Boolean)) return
    setSubmitting(true)
    setSubmitError('')
    try {
      await usersApi.create({ ...form, fullName: form.fullName.trim(), email: form.email.trim() })
      onCreated()
    } catch (err) {
      setSubmitError(getErrorMessage(err))
      setSubmitting(false)
    }
  }

  return (
    <form className="card create-user" onSubmit={onSubmit} noValidate aria-label="Add user">
      {submitError && (
        <p role="alert" className="alert alert--error">
          {submitError}
        </p>
      )}
      <div className="create-user__grid">
        <FormField label="Full name" name="fullName" value={form.fullName} onChange={onChange} error={errors.fullName} />
        <FormField label="Email" name="email" type="email" value={form.email} onChange={onChange} error={errors.email} />
        <FormField
          label="Initial password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={onChange}
          error={errors.password}
          hint="Share it securely; 10–72 characters with a letter and a number"
        />
        <FormField label="Role" name="role" as="select" value={form.role} onChange={onChange}>
          <option value="DEVELOPER">Developer</option>
          <option value="ADMIN">Admin</option>
        </FormField>
      </div>
      <button className="btn btn--primary" type="submit" disabled={submitting}>
        {submitting ? 'Creating…' : 'Create user'}
      </button>
    </form>
  )
}
