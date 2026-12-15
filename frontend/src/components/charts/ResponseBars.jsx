import { formatMs } from '../../utils/format'

/**
 * Average response time by service as ranked horizontal bars (plain HTML:
 * one series, one axis, values labelled at the bar end). Bars past the
 * "slow" threshold get the warn colour, because being slow IS a state.
 */
export default function ResponseBars({ services, degradedMs }) {
  const rows = services
    .filter((s) => s.avgResponseMs != null)
    .sort((a, b) => b.avgResponseMs - a.avgResponseMs)
    .slice(0, 8)
  if (rows.length === 0) return <p className="muted">No successful checks in this period.</p>
  const max = Math.max(...rows.map((r) => r.avgResponseMs), degradedMs ?? 0)
  const thresholdLeft = degradedMs ? `${(100 * degradedMs) / max}%` : null
  return (
    <figure className="hbars" aria-label="Average response time by service">
      <ul>
        {rows.map((r) => {
          const slow = degradedMs != null && r.avgResponseMs > degradedMs
          return (
            <li key={r.id} className="hbars__row" title={`${r.name}: ${formatMs(r.avgResponseMs)} average`}>
              <span className="hbars__label">{r.name}</span>
              <span className="hbars__track">
                <span
                  className={`hbars__bar${slow ? ' hbars__bar--slow' : ''}`}
                  style={{ width: `${Math.max(1.5, (100 * r.avgResponseMs) / max)}%` }}
                />
                {thresholdLeft && <span className="hbars__threshold" style={{ left: thresholdLeft }} aria-hidden="true" />}
              </span>
              <span className="hbars__value">
                {formatMs(r.avgResponseMs)}
                {slow && <span className="visually-hidden"> (slow)</span>}
              </span>
            </li>
          )
        })}
      </ul>
      {degradedMs && <figcaption className="muted small">Dashed line: slow above {formatMs(degradedMs)}.</figcaption>}
    </figure>
  )
}
