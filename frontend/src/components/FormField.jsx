import { useId } from 'react'

/** Label + input + error message, wired for screen readers. */
export function FormField({ label, error, hint, as = 'input', children, ...inputProps }) {
  const id = useId()
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined
  const Control = as
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <Control
        id={id}
        className={`field__control${error ? ' field__control--invalid' : ''}`}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...inputProps}
      >
        {children}
      </Control>
      {error ? (
        <p id={`${id}-error`} className="field__error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="field__hint">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
