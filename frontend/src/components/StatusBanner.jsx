import { Link } from 'react-router-dom'
import { StatusGlyph } from './StatusGlyph'

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/**
 * The dashboard's opening line: the overall state in one sentence, built from
 * the overview numbers. Worst state wins.
 */
export function StatusBanner({ overview }) {
  const { byHealth, monitored } = overview.services
  const active = overview.incidents.active
  const unhealthy = byHealth.UNHEALTHY
  const degraded = byHealth.DEGRADED

  let kind = 'ok'
  let glyph = 'HEALTHY'
  let title = monitored ? 'All monitored services are healthy' : 'No services are being monitored yet'
  const parts = []
  if (unhealthy) {
    kind = 'fail'
    glyph = 'UNHEALTHY'
    title = `${plural(unhealthy, 'service is', 'services are')} unhealthy`
  } else if (degraded) {
    kind = 'warn'
    glyph = 'DEGRADED'
    title = `${plural(degraded, 'service is', 'services are')} degraded`
  }
  if (unhealthy && degraded) parts.push(`${degraded} more degraded.`)
  if (active) parts.push(`${plural(active, 'incident needs', 'incidents need')} attention.`)
  if (!active && kind !== 'ok') parts.push('No open incidents.')
  if (kind === 'ok' && monitored) parts.push(`${plural(monitored, 'service', 'services')} checked continuously.`)

  return (
    <section className={`banner banner--${kind}`} aria-live="polite">
      <span className="banner__icon">
        <StatusGlyph status={glyph} size={18} pulse={kind === 'fail'} />
      </span>
      <div>
        <div className="banner__title">{title}</div>
        {parts.length > 0 && <div className="banner__detail">{parts.join(' ')}</div>}
      </div>
      {active > 0 && (
        <Link className="btn btn--primary banner__action" to="/incidents">
          View incidents
        </Link>
      )}
    </section>
  )
}
