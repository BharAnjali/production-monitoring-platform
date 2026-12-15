import { CheckResult } from '../health-checks/health-check.entity.js';
import { HealthStatus } from '../services/service.entity.js';

export type ProbeOutcome = {
  /** Final HTTP status after redirects, or null if no response arrived. */
  statusCode: number | null;
  /** Time until response headers arrived (ms), or null on failure. */
  responseTimeMs: number | null;
  /** Why the check failed (timeout, DNS, refused, SSRF, ...). Null on success. */
  error: string | null;
};

export type Thresholds = {
  degradedMs: number;
  failureThreshold: number;
  recoveryThreshold: number;
};

/** One check -> UP / DEGRADED / DOWN. */
export function classify(outcome: ProbeOutcome, t: Thresholds): CheckResult {
  if (
    outcome.error ||
    outcome.statusCode === null ||
    outcome.statusCode >= 400
  ) {
    return CheckResult.Down;
  }
  if (
    outcome.responseTimeMs !== null &&
    outcome.responseTimeMs > t.degradedMs
  ) {
    return CheckResult.Degraded;
  }
  return CheckResult.Up;
}

export type ServiceHealthState = {
  status: HealthStatus;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
};

/**
 * The service's next health status, given its current state and a new result.
 *
 * - DOWN results count toward the failure threshold. Below it the service is
 *   DEGRADED (failing, but maybe a blip); at it, UNHEALTHY.
 * - An UNHEALTHY service stays UNHEALTHY until it has succeeded
 *   `recoveryThreshold` times in a row (no flapping on one lucky check).
 * - A slow success is DEGRADED; a fast one HEALTHY.
 */
export function nextHealth(
  current: ServiceHealthState,
  result: CheckResult,
  t: Thresholds,
): ServiceHealthState {
  if (result === CheckResult.Down) {
    const failures = current.consecutiveFailures + 1;
    return {
      status:
        failures >= t.failureThreshold
          ? HealthStatus.Unhealthy
          : current.status === HealthStatus.Unhealthy
            ? HealthStatus.Unhealthy
            : HealthStatus.Degraded,
      consecutiveFailures: failures,
      consecutiveSuccesses: 0,
    };
  }

  const successes = current.consecutiveSuccesses + 1;
  const stillRecovering =
    current.status === HealthStatus.Unhealthy &&
    successes < t.recoveryThreshold;
  return {
    status: stillRecovering
      ? HealthStatus.Unhealthy
      : result === CheckResult.Degraded
        ? HealthStatus.Degraded
        : HealthStatus.Healthy,
    consecutiveFailures: 0,
    consecutiveSuccesses: successes,
  };
}
