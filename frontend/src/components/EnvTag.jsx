import { ENV_LABELS } from '../utils/labels'

export function EnvTag({ environment }) {
  return <span className={`env env--${environment.toLowerCase()}`}>{ENV_LABELS[environment] ?? environment}</span>
}
