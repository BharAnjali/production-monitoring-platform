import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { RefreshToken } from '../src/auth/refresh-token.entity.js';
import {
  CheckResult,
  HealthCheck,
} from '../src/health-checks/health-check.entity.js';
import type { ProbeOutcome } from '../src/monitoring/health-rules.js';
import { IncidentAutomationService } from '../src/incidents/incident-automation.service.js';
import { HttpProbe } from '../src/monitoring/http-probe.js';
import { MonitoringService } from '../src/monitoring/monitoring.service.js';
import { RetentionService } from '../src/monitoring/retention.service.js';
import { HealthStatus, Service } from '../src/services/service.entity.js';
import { UserRole } from '../src/users/user.entity.js';
import { createTestApp, insertUser, login, resetDb } from './utils.js';

/** The fake network: tests set what each URL "answers". */
const answers = new Map<string, ProbeOutcome | (() => Promise<ProbeOutcome>)>();
const probeCalls: string[] = [];
const OK: ProbeOutcome = { statusCode: 200, responseTimeMs: 120, error: null };
const SLOW: ProbeOutcome = {
  statusCode: 200,
  responseTimeMs: 3500,
  error: null,
};
const FAIL: ProbeOutcome = { statusCode: 503, responseTimeMs: 40, error: null };
const fakeProbe = {
  probe: async (url: string) => {
    probeCalls.push(url);
    const a = answers.get(url) ?? OK;
    return typeof a === 'function' ? a() : a;
  },
};

describe('Monitoring engine (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let monitor: MonitoringService;
  let admin: string;
  let dev: string;
  const http = () => request(app.getHttpServer());

  const addService = async (name: string, over: Partial<Service> = {}) => {
    const { identifiers } = await db.getRepository(Service).insert({
      name,
      environment: 'PRODUCTION' as Service['environment'],
      url: `https://${name}.test-public.dev/`,
      ...over,
    });
    return identifiers[0].id as number;
  };
  const svc = (id: number) =>
    db.getRepository(Service).findOne({
      where: { id },
      select: {
        id: true,
        healthStatus: true,
        consecutiveFailures: true,
        consecutiveSuccesses: true,
        nextCheckAt: true,
        leaseOwner: true,
        leaseUntil: true,
        lastCheckedAt: true,
        lastResponseTimeMs: true,
      },
      withDeleted: true,
    });
  const makeDue = () => db.query('UPDATE services SET next_check_at = NULL');

  beforeAll(async () => {
    ({ app, db } = await createTestApp({
      overrides: [{ provide: HttpProbe, useValue: fakeProbe }],
    }));
    monitor = app.get(MonitoringService);
  });
  beforeEach(async () => {
    await resetDb(db);
    answers.clear();
    probeCalls.length = 0;
    await insertUser(db, { email: 'admin@test.local', role: UserRole.Admin });
    await insertUser(db, { email: 'dev@test.local' });
    admin = await login(app, 'admin@test.local');
    dev = await login(app, 'dev@test.local');
  });
  afterAll(() => app.close());

  describe('scheduling', () => {
    it('checks only due, monitored, non-deleted services; then waits for the interval', async () => {
      const a = await addService('alpha');
      await addService('paused', { monitoringEnabled: false });
      const gone = await addService('gone');
      await db.getRepository(Service).softDelete({ id: gone });

      const run = await monitor.runOnce();
      expect(run).toMatchObject({ claimed: 1, recorded: 1, failed: 0 });
      expect(probeCalls).toEqual(['https://alpha.test-public.dev/']);

      const after = await svc(a);
      expect(after).toMatchObject({
        healthStatus: 'HEALTHY',
        leaseOwner: null,
        leaseUntil: null,
        lastResponseTimeMs: 120,
      });
      expect(after!.nextCheckAt!.getTime() - Date.now()).toBeGreaterThan(
        50_000,
      ); // ~60 s later
      expect(
        await db.getRepository(HealthCheck).countBy({ serviceId: a }),
      ).toBe(1);

      expect((await monitor.runOnce()).claimed).toBe(0); // not due yet
    });

    it('overlapping calls in one process share a single run', async () => {
      await addService('alpha');
      const [r1, r2] = await Promise.all([
        monitor.runOnce(),
        monitor.runOnce(),
      ]);
      expect(r1).toBe(r2);
      expect(probeCalls).toHaveLength(1);
    });

    it('two instances running at once never check the same service twice', async () => {
      for (let i = 0; i < 12; i++) await addService(`svc-${i}`);
      answers.clear();
      for (let i = 0; i < 12; i++) {
        answers.set(
          `https://svc-${i}.test-public.dev/`,
          () => new Promise((r) => setTimeout(() => r(OK), 30)),
        );
      }
      // A second engine with its own instance id, same database: like a 2nd backend.
      const other = new MonitoringService(
        db,
        fakeProbe as unknown as HttpProbe,
        app.get(SchedulerRegistry),
        app.get(IncidentAutomationService),
        app.get(ConfigService),
      );
      expect(other.instanceId).not.toBe(monitor.instanceId);

      const [a, b] = await Promise.all([monitor.runOnce(), other.runOnce()]);
      expect(a.claimed + b.claimed).toBe(12);
      expect(probeCalls).toHaveLength(12);
      expect(new Set(probeCalls).size).toBe(12);
      expect(await db.getRepository(HealthCheck).count()).toBe(12);
    });

    it('skips a service leased by another instance, and reclaims an expired lease', async () => {
      const id = await addService('alpha');
      await db.query(
        "UPDATE services SET lease_owner = 'other-host', lease_until = UTC_TIMESTAMP(3) + INTERVAL 60 SECOND WHERE id = ?",
        [id],
      );
      expect((await monitor.runOnce()).claimed).toBe(0);

      // The other instance "crashed": its lease is in the past.
      await db.query(
        'UPDATE services SET lease_until = UTC_TIMESTAMP(3) - INTERVAL 1 SECOND WHERE id = ?',
        [id],
      );
      expect((await monitor.runOnce()).recorded).toBe(1);
    });

    it('one broken check does not stop the others, and its lease is released', async () => {
      const bad = await addService('bad');
      const good = await addService('good');
      answers.set('https://bad.test-public.dev/', () =>
        Promise.reject(new Error('boom')),
      );
      const run = await monitor.runOnce();
      expect(run).toMatchObject({ claimed: 2, recorded: 1, failed: 1 });
      expect((await svc(good))!.healthStatus).toBe('HEALTHY');
      expect((await svc(bad))!.leaseOwner).toBeNull();
    });

    it('a result is discarded if the URL was changed while the check ran', async () => {
      const id = await addService('alpha');
      answers.set('https://alpha.test-public.dev/', async () => {
        await db
          .getRepository(Service)
          .update({ id }, { url: 'https://alpha-v2.test-public.dev/' });
        return FAIL;
      });
      const run = await monitor.runOnce();
      expect(run.recorded).toBe(0);
      expect(await db.getRepository(HealthCheck).count()).toBe(0);
    });
  });

  describe('health transitions over consecutive runs', () => {
    it('blip -> degraded; 3 failures -> unhealthy; 2 successes -> healthy', async () => {
      const id = await addService('flaky');
      const url = 'https://flaky.test-public.dev/';
      const sequence: Array<[ProbeOutcome, HealthStatus]> = [
        [OK, HealthStatus.Healthy],
        [FAIL, HealthStatus.Degraded],
        [FAIL, HealthStatus.Degraded],
        [FAIL, HealthStatus.Unhealthy],
        [OK, HealthStatus.Unhealthy], // 1 success is not enough
        [SLOW, HealthStatus.Degraded], // 2nd success: recovered, but slow
        [OK, HealthStatus.Healthy],
      ];
      for (const [answer, expected] of sequence) {
        answers.set(url, answer);
        await makeDue();
        await monitor.runOnce();
        expect((await svc(id))!.healthStatus).toBe(expected);
      }
      const rows = await db
        .getRepository(HealthCheck)
        .find({ where: { serviceId: id }, order: { id: 'ASC' } });
      expect(rows.map((r) => r.result)).toEqual([
        'UP',
        'DOWN',
        'DOWN',
        'DOWN',
        'UP',
        'DEGRADED',
        'UP',
      ]);
    });
  });

  describe('admin actions', () => {
    it('resuming monitoring or changing the URL makes the service due immediately', async () => {
      const id = (
        await http()
          .post('/api/v1/services')
          .set('Cookie', admin)
          .send({
            name: 'web',
            environment: 'PRODUCTION',
            url: 'https://web.test-public.dev/',
          })
          .expect(201)
      ).body.id;
      await monitor.runOnce();
      expect((await svc(id))!.nextCheckAt).not.toBeNull();

      await http()
        .patch(`/api/v1/services/${id}`)
        .set('Cookie', admin)
        .send({ monitoringEnabled: false })
        .expect(200);
      await http()
        .patch(`/api/v1/services/${id}`)
        .set('Cookie', admin)
        .send({ monitoringEnabled: true })
        .expect(200);
      expect((await svc(id))!.nextCheckAt).toBeNull();

      await monitor.runOnce();
      await http()
        .patch(`/api/v1/services/${id}`)
        .set('Cookie', admin)
        .send({ url: 'https://web2.test-public.dev/' })
        .expect(200);
      expect(await svc(id)).toMatchObject({
        nextCheckAt: null,
        healthStatus: 'UNKNOWN',
        consecutiveSuccesses: 0,
      });
    });

    it('check now: admin only, returns the result, 409 while a check is running, 404 when missing', async () => {
      const id = await addService('alpha');
      answers.set('https://alpha.test-public.dev/', FAIL);
      await http()
        .post(`/api/v1/services/${id}/check`)
        .set('Cookie', dev)
        .expect(403);
      const res = await http()
        .post(`/api/v1/services/${id}/check`)
        .set('Cookie', admin)
        .expect(200);
      expect(res.body).toMatchObject({
        result: 'DOWN',
        statusCode: 503,
        newStatus: 'DEGRADED',
        recorded: true,
      });

      await db.query(
        "UPDATE services SET lease_owner = 'other', lease_until = UTC_TIMESTAMP(3) + INTERVAL 60 SECOND WHERE id = ?",
        [id],
      );
      await http()
        .post(`/api/v1/services/${id}/check`)
        .set('Cookie', admin)
        .expect(409);
      await http()
        .post('/api/v1/services/999999/check')
        .set('Cookie', admin)
        .expect(404);
    });

    it('monitoring status is visible to signed-in users', async () => {
      const res = await http()
        .get('/api/v1/monitoring/status')
        .set('Cookie', dev)
        .expect(200);
      expect(res.body).toMatchObject({
        enabled: false,
        config: {
          failureThreshold: 3,
          recoveryThreshold: 2,
          intervalSeconds: 60,
        },
      });
      await http().get('/api/v1/monitoring/status').expect(401);
    });
  });

  describe('history API', () => {
    let id: number;
    const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
    beforeEach(async () => {
      id = await addService('alpha');
      const rows: Array<[number, CheckResult, number | null, number | null]> = [
        [50, CheckResult.Up, 200, 100],
        [40, CheckResult.Up, 200, 300],
        [30, CheckResult.Degraded, 200, 2500],
        [20, CheckResult.Down, 503, 40],
        [10, CheckResult.Up, 200, 200],
        [60 * 30, CheckResult.Down, null, null], // 30 h ago: outside a 24 h window
      ];
      for (const [m, result, statusCode, responseTimeMs] of rows) {
        await db.getRepository(HealthCheck).insert({
          serviceId: id,
          checkedAt: minutesAgo(m),
          result,
          statusCode,
          responseTimeMs,
          errorMessage: result === 'DOWN' ? 'boom' : null,
        });
      }
    });

    it('lists newest first with pagination and a result filter', async () => {
      const res = await http()
        .get(`/api/v1/services/${id}/health-checks?limit=2`)
        .set('Cookie', dev)
        .expect(200);
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 6,
        totalPages: 3,
      });
      expect(res.body.data.map((r: HealthCheck) => r.responseTimeMs)).toEqual([
        200, 40,
      ]);
      const down = await http()
        .get(`/api/v1/services/${id}/health-checks?result=DOWN`)
        .set('Cookie', dev)
        .expect(200);
      expect(down.body.meta.total).toBe(2);
      await http()
        .get(`/api/v1/services/${id}/health-checks?result=BAD`)
        .set('Cookie', dev)
        .expect(400);
      await http()
        .get('/api/v1/services/999999/health-checks')
        .set('Cookie', dev)
        .expect(404);
    });

    it('summary is computed in MySQL over the window', async () => {
      const res = await http()
        .get(`/api/v1/services/${id}/health-checks/summary?hours=24`)
        .set('Cookie', dev)
        .expect(200);
      expect(res.body).toEqual({
        hours: 24,
        total: 5,
        up: 3,
        degraded: 1,
        down: 1,
        uptimePercent: 80, // (3 up + 1 degraded) / 5
        avgResponseMs: 775, // (100 + 300 + 2500 + 200) / 4, failures excluded
        p95ResponseMs: 2500,
      });
      await http()
        .get(`/api/v1/services/${id}/health-checks/summary?hours=0`)
        .set('Cookie', dev)
        .expect(400);
    });

    it('series returns evenly spaced buckets, including empty ones', async () => {
      const res = await http()
        .get(`/api/v1/services/${id}/health-checks/series?hours=24`)
        .set('Cookie', dev)
        .expect(200);
      expect(res.body.bucketSeconds).toBe(1800);
      expect(res.body.points.length).toBeGreaterThanOrEqual(48);
      const sum = (k: 'checks' | 'down') =>
        res.body.points.reduce(
          (n: number, p: Record<string, number>) => n + p[k],
          0,
        );
      expect(sum('checks')).toBe(5);
      expect(sum('down')).toBe(1);
      expect(
        res.body.points.some(
          (p: { avgResponseMs: number | null }) => p.avgResponseMs === null,
        ),
      ).toBe(true);
    });

    it('the services list carries the last results, oldest first', async () => {
      const res = await http()
        .get('/api/v1/services')
        .set('Cookie', dev)
        .expect(200);
      expect(res.body.data[0].recentResults).toEqual([
        'DOWN',
        'UP',
        'UP',
        'DEGRADED',
        'DOWN',
        'UP',
      ]);
    });
  });

  describe('retention', () => {
    it('deletes only old health checks and stale refresh tokens', async () => {
      const id = await addService('alpha');
      const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);
      for (const d of [40, 31, 29, 1]) {
        await db.getRepository(HealthCheck).insert({
          serviceId: id,
          checkedAt: daysAgo(d),
          result: CheckResult.Up,
          statusCode: 200,
          responseTimeMs: 10,
        });
      }
      const userId = (
        await db.query("SELECT id FROM users WHERE email = 'dev@test.local'")
      )[0].id;
      const tokens = db.getRepository(RefreshToken);
      const liveBefore = await tokens.count();
      await tokens.insert({
        userId,
        tokenHash: 'a'.repeat(64),
        expiresAt: daysAgo(3),
      });
      await tokens.insert({
        userId,
        tokenHash: 'b'.repeat(64),
        expiresAt: daysAgo(-5),
        revokedAt: daysAgo(2),
      });

      const removed = await app.get(RetentionService).run();
      expect(removed).toEqual({ healthChecks: 2, refreshTokens: 2 });
      expect(await db.getRepository(HealthCheck).count()).toBe(2);
      expect(await tokens.count()).toBe(liveBefore); // live sessions untouched
    });
  });
});
