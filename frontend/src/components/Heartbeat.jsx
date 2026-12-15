/**
 * The last N check results as a strip of thin bars, oldest on the left.
 * Height is a second encoding next to color: up = short, degraded = medium,
 * down = full height, so the strip reads without color vision.
 */
const HEIGHT = { UP: 7, DEGRADED: 13, DOWN: 20 }
const LABEL = { UP: 'up', DEGRADED: 'slow', DOWN: 'down' }

export function Heartbeat({ results, slots = 30 }) {
  const bar = 4
  const gap = 2
  const width = slots * (bar + gap) - gap
  const offset = slots - results.length // newest stays at the right edge
  const counts = results.reduce((c, r) => ({ ...c, [r]: (c[r] ?? 0) + 1 }), {})
  const summary =
    results.length === 0
      ? 'No checks yet'
      : `Last ${results.length} checks: ` +
        ['UP', 'DEGRADED', 'DOWN']
          .filter((k) => counts[k])
          .map((k) => `${counts[k]} ${LABEL[k]}`)
          .join(', ')

  return (
    <svg className="heartbeat" width={width} height={20} viewBox={`0 0 ${width} 20`} role="img" aria-label={summary}>
      <title>{summary}</title>
      {Array.from({ length: slots }, (_, i) => {
        const r = results[i - offset]
        const x = i * (bar + gap)
        if (!r) return <rect key={i} x={x + 1} y={18.5} width={2} height={1.5} rx={0.75} className="hb hb--empty" />
        const h = HEIGHT[r] ?? 2
        return <rect key={i} x={x} y={20 - h} width={bar} height={h} rx={1} className={`hb hb--${r.toLowerCase()}`} />
      })}
    </svg>
  )
}
