/**
 * The mark: the app's three status shapes (healthy circle, degraded diamond,
 * unhealthy triangle) rising like a signal escalating. Monochrome on purpose:
 * in this product, color only ever means a service's state.
 */
export function LogoMark({ size = 28, inverted = false }) {
  const tile = inverted ? 'var(--surface)' : 'var(--ink)'
  const shape = inverted ? 'var(--ink)' : '#fff'
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill={tile} />
      <circle cx="8.5" cy="22" r="3.3" fill={shape} />
      <rect x="13" y="13" width="6" height="6" transform="rotate(45 16 16)" fill={shape} />
      <path d="M23.5 6.2 28 14H19Z" fill={shape} />
    </svg>
  )
}

/** Mark + wordmark. `compact` hides the words (narrow sidebars, mobile bar). */
export function Logo({ inverted = false, compact = false, size = 28 }) {
  return (
    <span className={`logo${inverted ? ' logo--inverted' : ''}`}>
      <LogoMark size={size} inverted={inverted} />
      {!compact && (
        <span className="logo__words">
          <span className="logo__name">Production Monitoring</span>
          <span className="logo__tagline">Incident intelligence</span>
        </span>
      )}
    </span>
  )
}
