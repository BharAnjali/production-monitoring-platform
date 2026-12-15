import { Link } from 'react-router-dom'

export function ForbiddenPage() {
  return (
    <main className="page">
      <h1>Access denied</h1>
      <p className="muted">Your role does not allow access to this page.</p>
      <Link to="/">Back to the app</Link>
    </main>
  )
}
