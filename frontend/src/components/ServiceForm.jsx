import { useState } from 'react'
import { getErrorMessage } from '../api/client'
import { ENV_LABELS, ENVIRONMENTS } from '../utils/labels'
import { validateServiceUrl } from '../utils/validation'
import { FormField } from './FormField'

function validate(form) {
  const name = form.name.trim()
  return {
    name: name.length < 2 ? 'Give the service a name (2–100 characters)' : name.length > 100 ? 'Use at most 100 characters' : '',
    url: validateServiceUrl(form.url),
    description: form.description.length > 1000 ? 'Use at most 1000 characters' : '',
  }
}

/** Puts a server error next to the field it is about, when we can tell. */
function routeServerError(error) {
  const message = getErrorMessage(error)
  const status = error?.response?.status
  if (status === 409) return { name: message }
  if (status === 400 && /url|host|address|http/i.test(message)) return { url: message }
  return { form: message }
}

/**
 * Shared by "Add service" and "Edit service". `initial` is the service when
 * editing; `submitLabel` names the action ("Add service" / "Save changes").
 */
export function ServiceForm({ initial, submitLabel, onSubmit, onCancel }) {
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    environment: initial?.environment ?? 'PRODUCTION',
    url: initial?.url ?? '',
    description: initial?.description ?? '',
    monitoringEnabled: initial?.monitoringEnabled ?? true,
  })
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)

  const onChange = (e) => {
    const { name, type, checked, value } = e.target
    setForm((f) => ({ ...f, [name]: type === 'checkbox' ? checked : value }))
  }

  const submit = async (e) => {
    e.preventDefault()
    const next = validate(form)
    setErrors(next)
    if (Object.values(next).some(Boolean)) return
    setSubmitting(true)
    try {
      await onSubmit({
        name: form.name.trim(),
        environment: form.environment,
        url: form.url.trim(),
        description: form.description.trim() || null,
        monitoringEnabled: form.monitoringEnabled,
      })
    } catch (err) {
      setErrors(routeServerError(err))
      setSubmitting(false)
    }
  }

  return (
    <form className="form-card form-narrow" onSubmit={submit} noValidate>
      {errors.form && (
        <p role="alert" className="alert alert--error">
          {errors.form}
        </p>
      )}
      <FormField label="Name" name="name" value={form.name} onChange={onChange} error={errors.name} hint="Unique within its environment, e.g. payments-api" />

      <fieldset className="field">
        <legend>Environment</legend>
        <div className="segmented">
          {ENVIRONMENTS.map((env) => (
            <label key={env}>
              <input type="radio" name="environment" value={env} checked={form.environment === env} onChange={onChange} />
              {ENV_LABELS[env]}
            </label>
          ))}
        </div>
      </fieldset>

      <FormField
        label="URL to check"
        name="url"
        type="url"
        inputMode="url"
        value={form.url}
        onChange={onChange}
        error={errors.url}
        hint="Must be reachable from the internet. Private and internal addresses are refused."
      />
      <FormField label="Description (optional)" name="description" as="textarea" value={form.description} onChange={onChange} error={errors.description} />

      <div className="field">
        <label className="check">
          <input type="checkbox" name="monitoringEnabled" checked={form.monitoringEnabled} onChange={onChange} />
          <span>
            Monitor this service
            <span className="field__hint" style={{ display: 'block' }}>
              Turn off to keep the service listed without checking it.
            </span>
          </span>
        </label>
      </div>

      <div className="btn-row">
        <button className="btn btn--primary" type="submit" disabled={submitting}>
          {submitting ? 'Saving…' : submitLabel}
        </button>
        <button className="btn" type="button" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
      </div>
    </form>
  )
}
