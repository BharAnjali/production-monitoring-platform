const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

/** Formats an ISO timestamp from the API in the viewer's local time zone. */
export function formatDateTime(iso) {
  return dateTime.format(new Date(iso))
}

/** "just now", "3 minutes ago", "2 days ago". */
export function formatRelative(iso, now = Date.now()) {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 45) return 'just now'
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour')
  return relative.format(Math.round(seconds / 86400), 'day')
}

/** host + path, without the scheme, for compact display. */
export function displayUrl(url) {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname === '/' ? '' : u.pathname}${u.search}`
  } catch {
    return url
  }
}

/** 84 ms, 1.2 s, 12 s */
export function formatMs(ms) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)} s` : `${Math.round(ms)} ms`
}

/** 45 s, 12 min, 3 h 5 min, 2 d 4 h */
export function formatDuration(seconds) {
  if (seconds < 60) return `${seconds} s`
  const m = Math.floor(seconds / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`
}

/** Local date-time as ISO-8601 WITH the local offset, e.g. 2026-12-15T00:00:00+05:30. */
export function toLocalIso(date) {
  const pad = (n) => String(Math.abs(n)).padStart(2, '0')
  const off = -date.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`
  )
}

/** Local midnight of `date` plus `days`. */
export function startOfLocalDay(date, days = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

const dayFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
/** "15 Dec" from a YYYY-MM-DD string (treated as a calendar day, not an instant). */
export function formatDay(ymd) {
  const [y, m, d] = ymd.split('-').map(Number)
  return dayFmt.format(new Date(y, m - 1, d))
}
