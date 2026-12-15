export function FullPageSpinner() {
  return (
    <div className="fullpage-center" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="visually-hidden">Loading…</span>
    </div>
  )
}
