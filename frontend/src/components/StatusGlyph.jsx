import { HEALTH_LABELS, normalizeStatus } from '../utils/labels'

/**
 * Health is shown by SHAPE and color, so it reads for colour-blind users and
 * in greyscale: healthy circle, degraded diamond, unhealthy triangle, unknown ring.
 */
const SHAPES = {
  HEALTHY: <circle cx="6" cy="6" r="5" fill="currentColor" />,
  DEGRADED: <rect x="2.2" y="2.2" width="7.6" height="7.6" fill="currentColor" transform="rotate(45 6 6)" />,
  UNHEALTHY: <path d="M6 0.8 11.4 10.6H0.6Z" fill="currentColor" />,
  UNKNOWN: <circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.6" />,
}


/** `pulse`: only the CURRENT state of a service should animate, never history. */
export function StatusGlyph({ status, size = 12, pulse = true }) {
  const key = normalizeStatus(status)
  const svg = (
    <svg className={`glyph glyph--${key.toLowerCase()}`} width={size} height={size} viewBox="0 0 12 12" aria-hidden="true">
      {SHAPES[key]}
    </svg>
  )
  // Motion only where attention is needed: an unhealthy service.
  return key === 'UNHEALTHY' && pulse ? <span className="glyph-pulse">{svg}</span> : svg
}

/** Glyph + text label. The label carries the meaning for screen readers. */
export function StatusBadge({ status }) {
  const key = normalizeStatus(status)
  return (
    <span className={`status status--${key.toLowerCase()}`}>
      <StatusGlyph status={key} />
      <span className="status__label">{HEALTH_LABELS[key]}</span>
    </span>
  )
}


const RESULT_AS_STATUS = { UP: 'HEALTHY', DEGRADED: 'DEGRADED', DOWN: 'UNHEALTHY' }
const RESULT_LABEL = { UP: 'Up', DEGRADED: 'Slow', DOWN: 'Down' }

/** One check's result (up / slow / down), drawn with the matching health shape. */
export function ResultBadge({ result }) {
  const status = RESULT_AS_STATUS[result] ?? 'UNKNOWN'
  return (
    <span className={`status status--${status.toLowerCase()}`}>
      <StatusGlyph status={status} pulse={false} />
      <span className="status__label">{RESULT_LABEL[result] ?? 'Unknown'}</span>
    </span>
  )
}
