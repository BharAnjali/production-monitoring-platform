import {
  HealthStatus,
  ServiceEnvironment,
} from '../services/service.entity.js';
import { IncidentSeverity, IncidentStatus } from './incident.entity.js';

/**
 * Initial severity of an automatically opened incident. Production outages are
 * critical; lower environments matter less. People can re-triage later.
 */
export function severityFor(environment: ServiceEnvironment): IncidentSeverity {
  switch (environment) {
    case ServiceEnvironment.Production:
      return IncidentSeverity.Critical;
    case ServiceEnvironment.Staging:
      return IncidentSeverity.Medium;
    default:
      return IncidentSeverity.Low;
  }
}

export type ActiveIncident = {
  id: number;
  status: IncidentStatus;
  recoveredAt: Date | null;
} | null;

export type AutomationStep =
  | { kind: 'none' }
  | { kind: 'open' } // unhealthy and no active incident
  | { kind: 'failure-recurred'; incidentId: number } // failing again after a recorded recovery
  | { kind: 'auto-resolve'; incidentId: number } // recovered, nobody investigating
  | { kind: 'record-recovery'; incidentId: number }; // recovered, a person decides

/**
 * What the engine should do to incidents after a check moved a service from
 * `previous` to `next`. Pure: no database, fully unit-tested.
 */
export function decideAutomation(
  previous: HealthStatus,
  next: HealthStatus,
  active: ActiveIncident,
  autoResolve: boolean,
): AutomationStep {
  if (next === HealthStatus.Unhealthy) {
    if (!active) return { kind: 'open' };
    if (active.recoveredAt)
      return { kind: 'failure-recurred', incidentId: active.id };
    return { kind: 'none' };
  }
  const recovered = previous === HealthStatus.Unhealthy;
  if (!recovered || !active || active.recoveredAt) return { kind: 'none' };
  if (autoResolve && active.status === IncidentStatus.Open) {
    return { kind: 'auto-resolve', incidentId: active.id };
  }
  return { kind: 'record-recovery', incidentId: active.id };
}

/** Allowed manual status changes (resolving has its own endpoint, with a note). */
export const MANUAL_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  [IncidentStatus.Open]: [IncidentStatus.Investigating],
  [IncidentStatus.Investigating]: [IncidentStatus.Open],
  [IncidentStatus.Resolved]: [], // final: a new failure opens a new incident
};
