import { CheckResult } from '../health-checks/health-check.entity.js';
import { HealthStatus } from '../services/service.entity.js';
import { classify, nextHealth, ServiceHealthState } from './health-rules.js';

const t = { degradedMs: 2000, failureThreshold: 3, recoveryThreshold: 2 };
const { Up, Degraded: Slow, Down } = CheckResult;
const H = HealthStatus;

describe('classify', () => {
  it.each([
    [{ statusCode: 200, responseTimeMs: 120, error: null }, Up],
    [{ statusCode: 204, responseTimeMs: 2000, error: null }, Up], // exactly at threshold
    [{ statusCode: 200, responseTimeMs: 2001, error: null }, Slow],
    [{ statusCode: 301, responseTimeMs: 50, error: null }, Up], // redirect limit reached, still answering
    [{ statusCode: 404, responseTimeMs: 40, error: null }, Down],
    [{ statusCode: 503, responseTimeMs: 40, error: null }, Down],
    [
      {
        statusCode: null,
        responseTimeMs: null,
        error: 'Timed out after 10000 ms',
      },
      Down,
    ],
    [
      {
        statusCode: 200,
        responseTimeMs: 30,
        error: 'Redirect to an internal address',
      },
      Down,
    ],
  ])('%j -> %s', (outcome, expected) => {
    expect(classify(outcome, t)).toBe(expected);
  });
});

/** Feeds a sequence of results through the rules and returns the statuses. */
function run(
  results: CheckResult[],
  start: HealthStatus = H.Unknown,
): HealthStatus[] {
  let state: ServiceHealthState = {
    status: start,
    consecutiveFailures: 0,
    consecutiveSuccesses: 0,
  };
  return results.map((r) => (state = nextHealth(state, r, t)).status);
}

describe('nextHealth', () => {
  it('first fast success makes an unknown service healthy', () => {
    expect(run([Up])).toEqual([H.Healthy]);
  });

  it('failures below the threshold are DEGRADED, at the threshold UNHEALTHY', () => {
    expect(run([Up, Down, Down, Down])).toEqual([
      H.Healthy,
      H.Degraded,
      H.Degraded,
      H.Unhealthy,
    ]);
  });

  it('a single blip does not make a service unhealthy', () => {
    expect(run([Up, Down, Up])).toEqual([H.Healthy, H.Degraded, H.Healthy]);
  });

  it('a failure resets the success streak and vice versa', () => {
    expect(run([Down, Down, Up, Down, Down])).toEqual([
      H.Degraded,
      H.Degraded,
      H.Healthy,
      H.Degraded,
      H.Degraded,
    ]);
  });

  it('recovery needs N successes in a row (no flapping)', () => {
    expect(run([Down, Down, Down, Up, Down, Up, Up])).toEqual([
      H.Degraded,
      H.Degraded,
      H.Unhealthy, // threshold reached
      H.Unhealthy, // 1 success < recovery threshold
      H.Unhealthy, // failure while unhealthy keeps it unhealthy
      H.Unhealthy,
      H.Healthy, // 2 successes in a row: recovered
    ]);
  });

  it('slow successes are DEGRADED and also count toward recovery', () => {
    expect(run([Down, Down, Down, Slow, Slow, Up])).toEqual([
      H.Degraded,
      H.Degraded,
      H.Unhealthy,
      H.Unhealthy,
      H.Degraded,
      H.Healthy,
    ]);
  });

  it('streak counters are tracked', () => {
    let s: ServiceHealthState = {
      status: H.Healthy,
      consecutiveFailures: 0,
      consecutiveSuccesses: 4,
    };
    s = nextHealth(s, Down, t);
    expect(s).toMatchObject({
      consecutiveFailures: 1,
      consecutiveSuccesses: 0,
    });
    s = nextHealth(s, Up, t);
    expect(s).toMatchObject({
      consecutiveFailures: 0,
      consecutiveSuccesses: 1,
    });
  });

  it('a failure threshold of 1 goes straight to UNHEALTHY', () => {
    const strict = { ...t, failureThreshold: 1 };
    expect(
      nextHealth(
        { status: H.Healthy, consecutiveFailures: 0, consecutiveSuccesses: 3 },
        Down,
        strict,
      ).status,
    ).toBe(H.Unhealthy);
  });
});
