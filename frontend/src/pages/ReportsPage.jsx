import { useEffect, useMemo, useState } from 'react'
import { reportsApi } from '../api/analytics'
import { getErrorMessage } from '../api/client'
import { formatDateTime, formatDuration, formatMs, startOfLocalDay, toLocalIso } from '../utils/format'
import { SEVERITY_LABELS } from '../utils/labels'

const REPORTS = [
  { type: 'incident-summary', label: 'Incident summary', help: 'Every incident opened in the period and how it ended.' },
  { type: 'service-health', label: 'Service health', help: 'Checks, uptime and incidents for each service.' },
  { type: 'response-times', label: 'Response times', help: 'Minimum, average, 95th percentile and maximum per service.' },
  { type: 'incident-severity', label: 'Severity', help: 'Incidents per severity, with time to acknowledge and resolve.' },
]

/** Calendar periods in the reader's own time zone. `to` is exclusive. */
function periodRange(period, custom) {
  const today = startOfLocalDay(new Date())
  switch (period) {
    case 'today':
      return [today, startOfLocalDay(today, 1)]
    case 'yesterday':
      return [startOfLocalDay(today, -1), today]
    case 'week': // last 7 full days including today
      return [startOfLocalDay(today, -6), startOfLocalDay(today, 1)]
    case 'month':
      return [startOfLocalDay(today, -29), startOfLocalDay(today, 1)]
    default: {
      if (!custom.from || !custom.to) return null
      const [fy, fm, fd] = custom.from.split('-').map(Number)
      const [ty, tm, td] = custom.to.split('-').map(Number)
      return [new Date(fy, fm - 1, fd), new Date(ty, tm - 1, td + 1)] // "to" day included
    }
  }
}

const PERIODS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom' },
]

export function ReportsPage() {
  const [type, setType] = useState('incident-summary')
  const [period, setPeriod] = useState('week')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [state, setState] = useState({ loading: false, report: null, error: '' })
  const [download, setDownload] = useState({ busy: false, message: '', error: '' })

  const range = useMemo(() => periodRange(period, custom), [period, custom])
  const from = range ? toLocalIso(range[0]) : null
  const to = range ? toLocalIso(range[1]) : null

  useEffect(() => {
    if (!from || !to) return undefined
    let cancelled = false
    setState((s) => ({ ...s, loading: true, error: '' })) // eslint-disable-line react-hooks/set-state-in-effect
    reportsApi
      .get(type, from, to)
      .then((report) => !cancelled && setState({ loading: false, report, error: '' }))
      .catch((e) => !cancelled && setState({ loading: false, report: null, error: getErrorMessage(e) }))
    return () => {
      cancelled = true
    }
  }, [type, from, to])

  const onDownload = async () => {
    setDownload({ busy: true, message: '', error: '' })
    try {
      const name = await reportsApi.downloadCsv(type, from, to)
      setDownload({ busy: false, message: `Downloaded ${name}`, error: '' })
    } catch (e) {
      setDownload({ busy: false, message: '', error: getErrorMessage(e) })
    }
  }

  const current = REPORTS.find((r) => r.type === type)
  const report = state.report?.type === type ? state.report : null

  return (
    <main className="page">
      <header className="page__header">
        <div>
          <h1>Reports</h1>
          <p className="page__lede">Preview a report, then download it as CSV. Periods follow your local calendar.</p>
        </div>
      </header>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Report">
          {REPORTS.map((r) => (
            <button key={r.type} type="button" aria-pressed={type === r.type} onClick={() => setType(r.type)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.value} type="button" aria-pressed={period === p.value} onClick={() => setPeriod(p.value)}>
              {p.label}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <>
            <input className="field__control" type="date" aria-label="From" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            <input className="field__control" type="date" aria-label="To" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
          </>
        )}
      </div>

      <section className="panel" aria-labelledby="report-h" aria-busy={state.loading}>
        <div className="section__head">
          <div>
            <h2 id="report-h">{current.label}</h2>
            <p className="muted small panel__sub">
              {current.help}
              {range && ` ${formatDateTime(range[0])} to ${formatDateTime(range[1])}.`}
            </p>
          </div>
          <button className="btn btn--primary" onClick={onDownload} disabled={!range || download.busy || !report}>
            {download.busy ? 'Preparing…' : 'Download CSV'}
          </button>
        </div>
        {download.message && <p role="status" className="muted small">{download.message}</p>}
        {download.error && <p role="alert" className="alert alert--error">{download.error}</p>}

        {!range && <p className="muted">Pick a start and end date.</p>}
        {state.error && <p role="alert" className="alert alert--error">{state.error}</p>}
        {range && !state.error && !report && <p className="muted">Loading…</p>}
        {report && <ReportBody report={report} />}
      </section>
    </main>
  )
}

function ReportBody({ report }) {
  const s = report.summary
  switch (report.type) {
    case 'incident-summary':
      return (
        <>
          <dl className="facts facts--compact">
            <div><dt>Opened</dt><dd>{s.opened}</dd></div>
            <div><dt>Resolved</dt><dd>{s.resolved}</dd></div>
            <div><dt>Still active</dt><dd>{s.stillActive}</dd></div>
            <div><dt>Resolved automatically</dt><dd>{s.autoResolved}</dd></div>
            <div><dt>Time to resolve</dt><dd>{s.mttrSeconds != null ? formatDuration(s.mttrSeconds) : '—'}</dd></div>
          </dl>
          <Table
            empty="No incidents were opened in this period."
            rows={report.rows}
            cols={[
              ['Incident', (r) => r.title],
              ['Service', (r) => r.service],
              ['Severity', (r) => SEVERITY_LABELS[r.severity]],
              ['Opened', (r) => formatDateTime(r.openedAt)],
              ['Outcome', (r) => (r.resolvedAt ? (r.resolution === 'AUTO_RECOVERY' ? 'Recovered automatically' : `Resolved by ${r.resolvedBy ?? 'a former user'}`) : 'Still active')],
              ['Duration', (r) => formatDuration(r.durationSeconds), 'num'],
            ]}
          />
        </>
      )
    case 'service-health':
      return (
        <>
          <dl className="facts facts--compact">
            <div><dt>Services</dt><dd>{s.services}</dd></div>
            <div><dt>Checks</dt><dd>{s.checks}</dd></div>
            <div><dt>Uptime</dt><dd>{s.uptimePercent != null ? `${s.uptimePercent}%` : '—'}</dd></div>
            <div><dt>Services with failures</dt><dd>{s.servicesWithFailures}</dd></div>
            <div><dt>Incidents</dt><dd>{s.incidents}</dd></div>
          </dl>
          <Table
            empty="No services."
            rows={report.rows}
            cols={[
              ['Service', (r) => r.service],
              ['Checks', (r) => r.checks, 'num'],
              ['Up', (r) => r.up, 'num'],
              ['Slow', (r) => r.slow, 'num'],
              ['Down', (r) => r.down, 'num'],
              ['Uptime', (r) => (r.uptimePercent != null ? `${r.uptimePercent}%` : '—'), 'num'],
              ['Avg response', (r) => (r.avgResponseMs != null ? formatMs(r.avgResponseMs) : '—'), 'num'],
              ['Incidents', (r) => r.incidents, 'num'],
            ]}
          />
        </>
      )
    case 'response-times':
      return (
        <>
          <dl className="facts facts--compact">
            <div><dt>Samples</dt><dd>{s.samples}</dd></div>
            <div><dt>Average</dt><dd>{s.avgMs != null ? formatMs(s.avgMs) : '—'}</dd></div>
            <div><dt>Slowest service</dt><dd>{s.slowest ? `${s.slowest.service}` : '—'}</dd></div>
          </dl>
          <Table
            empty="No services."
            rows={report.rows}
            cols={[
              ['Service', (r) => r.service],
              ['Samples', (r) => r.samples, 'num'],
              ['Min', (r) => fmtMs(r.minMs), 'num'],
              ['Average', (r) => fmtMs(r.avgMs), 'num'],
              ['95th percentile', (r) => fmtMs(r.p95Ms), 'num'],
              ['Max', (r) => fmtMs(r.maxMs), 'num'],
            ]}
          />
        </>
      )
    default:
      return (
        <Table
          empty="No incidents."
          rows={report.rows}
          cols={[
            ['Severity', (r) => SEVERITY_LABELS[r.severity]],
            ['Opened', (r) => r.opened, 'num'],
            ['Resolved', (r) => r.resolved, 'num'],
            ['Resolved automatically', (r) => r.autoResolved, 'num'],
            ['Time to acknowledge', (r) => (r.mttaSeconds != null ? formatDuration(r.mttaSeconds) : '—'), 'num'],
            ['Time to resolve', (r) => (r.mttrSeconds != null ? formatDuration(r.mttrSeconds) : '—'), 'num'],
          ]}
        />
      )
  }
}

const fmtMs = (v) => (v != null ? formatMs(v) : '—')

function Table({ rows, cols, empty }) {
  if (rows.length === 0) return <p className="muted">{empty}</p>
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {cols.map(([h, , cls]) => (
              <th key={h} className={cls}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? r.severity ?? i}>
              {cols.map(([h, fn, cls]) => (
                <td key={h} className={cls}>{fn(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
