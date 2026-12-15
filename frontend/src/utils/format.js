const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** Formats an ISO timestamp from the API in the viewer's local time zone. */
export function formatDateTime(iso) {
  return dateTime.format(new Date(iso))
}
