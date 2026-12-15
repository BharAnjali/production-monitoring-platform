import {
  HealthStatus as H,
  ServiceEnvironment,
} from '../services/service.entity.js';
import { IncidentSeverity, IncidentStatus as S } from './incident.entity.js';
import {
  decideAutomation,
  MANUAL_TRANSITIONS,
  severityFor,
} from './incident-rules.js';

const open = { id: 7, status: S.Open, recoveredAt: null };
const investigating = { id: 7, status: S.Investigating, recoveredAt: null };
const recovered = { id: 7, status: S.Investigating, recoveredAt: new Date() };

describe('severityFor', () => {
  it.each([
    [ServiceEnvironment.Production, IncidentSeverity.Critical],
    [ServiceEnvironment.Staging, IncidentSeverity.Medium],
    [ServiceEnvironment.Development, IncidentSeverity.Low],
  ])('%s -> %s', (env, sev) => expect(severityFor(env)).toBe(sev));
});

describe('decideAutomation', () => {
  it('opens an incident when a service becomes unhealthy with none active', () => {
    expect(decideAutomation(H.Degraded, H.Unhealthy, null, true)).toEqual({
      kind: 'open',
    });
  });

  it('opens a new one if still unhealthy after a manual resolution (no active incident)', () => {
    expect(decideAutomation(H.Unhealthy, H.Unhealthy, null, true)).toEqual({
      kind: 'open',
    });
  });

  it('never duplicates while an incident is active', () => {
    expect(decideAutomation(H.Unhealthy, H.Unhealthy, open, true)).toEqual({
      kind: 'none',
    });
  });

  it('flags a recurrence after a recorded recovery', () => {
    expect(decideAutomation(H.Degraded, H.Unhealthy, recovered, true)).toEqual({
      kind: 'failure-recurred',
      incidentId: 7,
    });
  });

  it('auto-resolves an untouched (OPEN) incident on recovery', () => {
    expect(decideAutomation(H.Unhealthy, H.Healthy, open, true)).toEqual({
      kind: 'auto-resolve',
      incidentId: 7,
    });
    expect(decideAutomation(H.Unhealthy, H.Degraded, open, true)).toEqual({
      kind: 'auto-resolve',
      incidentId: 7,
    });
  });

  it('only records recovery when someone is investigating', () => {
    expect(
      decideAutomation(H.Unhealthy, H.Healthy, investigating, true),
    ).toEqual({ kind: 'record-recovery', incidentId: 7 });
  });

  it('only records recovery when auto-resolve is off', () => {
    expect(decideAutomation(H.Unhealthy, H.Healthy, open, false)).toEqual({
      kind: 'record-recovery',
      incidentId: 7,
    });
  });

  it('records a recovery once, not on every healthy check', () => {
    expect(decideAutomation(H.Unhealthy, H.Healthy, recovered, true)).toEqual({
      kind: 'none',
    });
    expect(decideAutomation(H.Healthy, H.Healthy, investigating, true)).toEqual(
      { kind: 'none' },
    );
  });

  it('does nothing for ordinary healthy/degraded changes', () => {
    expect(decideAutomation(H.Healthy, H.Degraded, null, true)).toEqual({
      kind: 'none',
    });
    expect(decideAutomation(H.Unknown, H.Healthy, null, true)).toEqual({
      kind: 'none',
    });
  });
});

describe('MANUAL_TRANSITIONS', () => {
  it('resolved is final', () =>
    expect(MANUAL_TRANSITIONS[S.Resolved]).toEqual([]));
  it('open <-> investigating', () => {
    expect(MANUAL_TRANSITIONS[S.Open]).toEqual([S.Investigating]);
    expect(MANUAL_TRANSITIONS[S.Investigating]).toEqual([S.Open]);
  });
});
