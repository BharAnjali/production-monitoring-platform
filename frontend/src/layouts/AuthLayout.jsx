import { Outlet } from 'react-router-dom'
import { Logo } from '../components/Logo'
import { StatusGlyph } from '../components/StatusGlyph'

const LEGEND = [
  ['HEALTHY', 'Healthy', 'answering quickly'],
  ['DEGRADED', 'Degraded', 'slow, or failing now and then'],
  ['UNHEALTHY', 'Unhealthy', 'failing: an incident is open'],
  ['UNKNOWN', 'Unknown', 'not checked yet'],
]

/**
 * Sign-in and registration. The brand panel teaches the one visual rule of
 * the product (shape + color = a service's state) before the user ever sees
 * a dashboard. No numbers here: nothing on this screen is live data.
 */
export function AuthLayout() {
  return (
    <div className="auth">
      <aside className="auth__brand-panel">
        <Logo inverted size={36} />
        <div className="auth__pitch">
          <h2 className="auth__headline">Know what is broken before your users do.</h2>
          <p className="auth__lede">
            Every service is checked around the clock. When one starts failing, an incident opens on its own, with a
            timeline your team can work from.
          </p>
        </div>
        <div className="auth__legend" aria-label="How health is shown">
          <p className="auth__legend-title">Health always looks like this</p>
          <ul>
            {LEGEND.map(([status, label, meaning]) => (
              <li key={status}>
                <span className={`auth__glyph auth__glyph--${status.toLowerCase()}`}>
                  <StatusGlyph status={status} size={14} pulse={false} />
                </span>
                <span>
                  <strong>{label}</strong> {meaning}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <main className="auth__main">
        <div className="auth__card">
          <div className="auth__mobile-logo">
            <Logo />
          </div>
          <Outlet />
        </div>
      </main>
    </div>
  )
}
