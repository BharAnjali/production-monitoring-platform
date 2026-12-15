import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatDay } from '../../utils/format'
import { SEVERITY_LABELS } from '../../utils/labels'

// Stack order: most severe at the base, where the eye compares lengths best.
const STACK = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
const FILL = { CRITICAL: 'var(--sev-critical)', HIGH: 'var(--sev-high)', MEDIUM: 'var(--sev-medium)', LOW: 'var(--sev-low)' }

/** Incidents opened per day, stacked by severity (ordinal ink ramp, one axis). */
export default function IncidentTrendChart({ points }) {
  const max = Math.max(1, ...points.map((p) => p.total))
  return (
    <figure className="chart" aria-label="Incidents opened per day, by severity">
      <div className="chart__legend">
        {STACK.map((s) => (
          <span key={s} className="chart__key">
            <i className="chart__swatch" style={{ background: FILL[s] }} aria-hidden="true" />
            {SEVERITY_LABELS[s]}
          </span>
        ))}
      </div>
      <div className="chart__plot chart__plot--short">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--rule)" />
            <XAxis
              dataKey="day"
              tickFormatter={formatDay}
              tick={{ fill: 'var(--graphite)', fontSize: 12 }}
              axisLine={{ stroke: 'var(--rule)' }}
              tickLine={false}
              minTickGap={16}
            />
            <YAxis
              allowDecimals={false}
              domain={[0, Math.ceil(max * 1.15)]}
              width={32}
              tick={{ fill: 'var(--graphite)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<TrendTooltip />} cursor={{ fill: 'var(--hover)' }} isAnimationActive={false} />
            {STACK.map((s, i) => (
              <Bar
                key={s}
                dataKey={s}
                stackId="sev"
                fill={FILL[s]}
                stroke="var(--surface)"
                strokeWidth={1}
                isAnimationActive={false}
                radius={i === STACK.length - 1 ? [3, 3, 0, 0] : 0}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

function TrendTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  return (
    <div className="chart-tip">
      <div className="chart-tip__time">{formatDay(p.day)}</div>
      {p.total === 0 ? (
        <div className="muted">No incidents</div>
      ) : (
        <>
          <div>
            {p.total} {p.total === 1 ? 'incident' : 'incidents'}
          </div>
          {STACK.filter((s) => p[s] > 0).map((s) => (
            <div key={s} className="muted">
              {SEVERITY_LABELS[s]}: {p[s]}
            </div>
          ))}
        </>
      )}
    </div>
  )
}
