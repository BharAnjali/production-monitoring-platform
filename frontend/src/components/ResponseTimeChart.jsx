import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { formatMs } from '../utils/format'

const css = (name) => `var(${name})`
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const dayTimeFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * One measure, one axis: average response time (successful checks only) per
 * time bucket. Buckets with failed checks are shaded with the failure status
 * color, so failures show on the same timeline without a second y-scale.
 * The dashed line marks a real threshold: above it, checks count as slow.
 */
export function ResponseTimeChart({ points, bucketSeconds, degradedMs, hours }) {
  const fmt = hours > 24 ? dayTimeFmt : timeFmt
  const data = points.map((p) => ({ ...p, ts: Date.parse(p.t) }))
  const failed = data.filter((p) => p.down > 0)
  const dataMax = Math.max(0, ...data.map((p) => p.avgResponseMs ?? 0))
  // Draw the "slow" line only when the data gets near it. Otherwise a fast
  // service (say 120 ms against a 2 s line) is squashed flat at the bottom.
  const showThreshold = Boolean(degradedMs) && dataMax >= degradedMs * 0.5
  const maxY = showThreshold ? Math.max(dataMax, degradedMs) * 1.1 : dataMax * 1.25
  const bucketMs = bucketSeconds * 1000
  // Each point is a bucket START; the axis must reach the END of the last
  // bucket, or the newest bucket (where current failures are) has no width.
  const domain = data.length ? [data[0].ts, data[data.length - 1].ts + bucketMs] : ['dataMin', 'dataMax']

  return (
    <figure className="chart" aria-label={`Average response time over the last ${hours} hours`}>
      <div className="chart__legend" aria-hidden="true">
        <span className="chart__key chart__key--line">Average response time</span>
        {failed.length > 0 && <span className="chart__key chart__key--fail">Period with failed checks</span>}
        {showThreshold && <span className="chart__key chart__key--threshold">Slow above {formatMs(degradedMs)}</span>}
        {degradedMs && !showThreshold && dataMax > 0 && (
          <span className="chart__note">Well under the {formatMs(degradedMs)} slow threshold</span>
        )}
      </div>
      <div className="chart__plot">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={css('--rule')} strokeWidth={1} />
            <XAxis
              dataKey="ts"
              type="number"
              scale="time"
              domain={domain}
              allowDataOverflow
              tickFormatter={(v) => fmt.format(v)}
              tick={{ fill: css('--graphite'), fontSize: 12 }}
              axisLine={{ stroke: css('--rule') }}
              tickLine={false}
              minTickGap={40}
            />
            <YAxis
              width={56}
              domain={[0, niceCeil(maxY) || 100]}
              tickFormatter={formatMs}
              tick={{ fill: css('--graphite'), fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            {failed.map((p) => (
              <ReferenceArea
                key={p.ts}
                x1={p.ts}
                x2={p.ts + bucketMs}
                fill={css('--fail')}
                fillOpacity={0.14}
                stroke="none"
                ifOverflow="hidden"
              />
            ))}
            {showThreshold && (
              <ReferenceLine y={degradedMs} stroke={css('--warn')} strokeDasharray="4 4" strokeWidth={1.5} ifOverflow="hidden" />
            )}
            <Tooltip
              content={<ChartTooltip fmt={fmt} />}
              filterNull={false} // still explain buckets that only had failures
              cursor={{ stroke: css('--graphite'), strokeWidth: 1 }}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="avgResponseMs"
              stroke={css('--ink')}
              strokeWidth={2}
              dot={(props) => <IsolatedDot key={props.index} {...props} data={data} />}
              activeDot={{ r: 4, fill: css('--ink'), stroke: css('--surface'), strokeWidth: 2 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

function ChartTooltip({ active, payload, fmt }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  return (
    <div className="chart-tip">
      <div className="chart-tip__time">{fmt.format(p.ts)}</div>
      {p.checks === 0 ? (
        <div className="muted">No checks</div>
      ) : (
        <>
          <div>Average {p.avgResponseMs != null ? formatMs(p.avgResponseMs) : '—'}</div>
          <div className="muted">Slowest {p.maxResponseMs != null ? formatMs(p.maxResponseMs) : '—'}</div>
          <div className="muted">
            {p.checks} {p.checks === 1 ? 'check' : 'checks'}
            {p.down > 0 ? `, ${p.down} failed` : ''}
          </div>
        </>
      )}
    </div>
  )
}

/** A line needs two neighbours to be visible; a lone bucket gets a dot instead. */
function IsolatedDot({ cx, cy, index, data }) {
  const isolated =
    data[index]?.avgResponseMs != null &&
    data[index - 1]?.avgResponseMs == null &&
    data[index + 1]?.avgResponseMs == null
  if (!isolated || cx == null || cy == null) return null
  return <circle cx={cx} cy={cy} r={3.5} fill="var(--ink)" stroke="var(--surface)" strokeWidth={2} />
}

/** Round an axis maximum up to a tidy number (1, 2 or 5 times a power of ten). */
function niceCeil(v) {
  if (v <= 0) return 0
  const pow = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow
  return 10 * pow
}
