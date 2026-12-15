import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AuditLog } from '../src/audit-logs/audit-log.entity.js';
import type { ProbeOutcome } from '../src/monitoring/health-rules.js';
import { HttpProbe } from '../src/monitoring/http-probe.js';
import { MonitoringService } from '../src/monitoring/monitoring.service.js';
import { Service } from '../src/services/service.entity.js';
import { UserRole } from '../src/users/user.entity.js';
import { createTestApp, insertUser, login, resetDb } from './utils.js';

// Read by ConfigModule when the app is created below (this file runs in its own worker).
process.env.DEMO_READONLY_EMAILS = 'demo@test.local, Other@Test.local';
process.env.TRUST_PROXY = '2'; // Vercel rewrite + Render load balancer

let answer: ProbeOutcome = { statusCode: 503, responseTimeMs: 20, error: null };
const fakeProbe = { probe: async () => answer };

describe('Hosting: read-only demo, proxies, sleeping host (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, db } = await createTestApp({
      overrides: [{ provide: HttpProbe, useValue: fakeProbe }],
    }));
  });
  beforeEach(() => resetDb(db));
  afterAll(() => app.close());

  describe('read-only demo account', () => {
    let demo: string;
    let serviceId: number;
    beforeEach(async () => {
      await insertUser(db, {
        email: 'demo@test.local',
        role: UserRole.Developer,
        fullName: 'Demo Visitor',
      });
      const { identifiers } = await db.getRepository(Service).insert({
        name: 'web',
        environment: 'PRODUCTION' as Service['environment'],
        url: 'https://web.test-public.dev/',
      });
      serviceId = identifiers[0].id as number;
      demo = await login(app, 'demo@test.local');
    });

    it('is flagged read-only at sign-in and on /me', async () => {
      const res = await http()
        .post('/api/v1/auth/login')
        .send({ email: 'demo@test.local', password: 'Test-pass-2026' })
        .expect(200);
      expect(res.body.readOnly).toBe(true);
      expect(
        (await http().get('/api/v1/auth/me').set('Cookie', demo)).body.readOnly,
      ).toBe(true);
    });

    it('can read everything', async () => {
      for (const url of [
        '/api/v1/services',
        `/api/v1/services/${serviceId}`,
        '/api/v1/incidents',
        '/api/v1/alerts',
        '/api/v1/analytics/overview',
        '/api/v1/monitoring/status',
      ]) {
        await http().get(url).set('Cookie', demo).expect(200);
      }
    });

    it('cannot change anything, and nothing is written', async () => {
      const before = await db.getRepository(AuditLog).count();
      const attempts = [
        http().post('/api/v1/incidents/1/notes').send({ body: 'spam' }),
        http().patch('/api/v1/incidents/1').send({ status: 'INVESTIGATING' }),
        http().post('/api/v1/alerts/1/acknowledge'),
      ];
      for (const a of attempts) {
        const res = await a.set('Cookie', demo).expect(403);
        expect(res.body.message).toMatch(/read-only demo account/);
      }
      expect(await db.getRepository(AuditLog).count()).toBe(before);
    });

    it('can still sign out; normal accounts are unaffected; matching ignores case', async () => {
      await http().post('/api/v1/auth/logout').set('Cookie', demo).expect(204);
      await insertUser(db, { email: 'dev@test.local' });
      const dev = await login(app, 'dev@test.local');
      expect(
        (await http().get('/api/v1/auth/me').set('Cookie', dev)).body.readOnly,
      ).toBe(false);
      await insertUser(db, { email: 'other@test.local' });
      const other = await login(app, 'other@test.local');
      expect(
        (await http().get('/api/v1/auth/me').set('Cookie', other)).body
          .readOnly,
      ).toBe(true);
    });
  });

  describe('behind proxies', () => {
    it('records the real client IP from X-Forwarded-For (2 trusted hops)', async () => {
      await insertUser(db, { email: 'dev@test.local' });
      await http()
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.9, 76.76.21.21') // client, Vercel edge (app sees the LB as the socket)
        .send({ email: 'dev@test.local', password: 'Test-pass-2026' })
        .expect(200);
      const log = await db
        .getRepository(AuditLog)
        .findOneByOrFail({ action: 'USER_LOGIN' });
      expect(log.ipAddress).toBe('203.0.113.9');
    });
  });

  describe('sleeping host', () => {
    it('after a long gap, old failure streaks do not count "in a row"', async () => {
      const monitor = app.get(MonitoringService);
      const { identifiers } = await db.getRepository(Service).insert({
        name: 'flaky',
        environment: 'PRODUCTION' as Service['environment'],
        url: 'https://flaky.test-public.dev/',
      });
      const id = identifiers[0].id as number;
      // Two failures in a row, then the host slept for an hour.
      await db.query(
        `UPDATE services SET health_status = 'DEGRADED', consecutive_failures = 2,
                last_checked_at = UTC_TIMESTAMP(3) - INTERVAL 1 HOUR, next_check_at = NULL WHERE id = ?`,
        [id],
      );
      answer = { statusCode: 503, responseTimeMs: 20, error: null };
      await monitor.runOnce();
      const row = await db
        .getRepository(Service)
        .findOneOrFail({
          where: { id },
          select: { id: true, healthStatus: true, consecutiveFailures: true },
        });
      expect(row.consecutiveFailures).toBe(1); // a fresh streak, not 3
      expect(row.healthStatus).toBe('DEGRADED'); // so no incident yet
      const [{ n }] = await db.query('SELECT COUNT(*) AS n FROM incidents');
      expect(Number(n)).toBe(0); // MySQL returns COUNT(*) as a string
    });

    it('a recent streak still counts', async () => {
      const monitor = app.get(MonitoringService);
      const { identifiers } = await db.getRepository(Service).insert({
        name: 'flaky2',
        environment: 'PRODUCTION' as Service['environment'],
        url: 'https://flaky2.test-public.dev/',
      });
      const id = identifiers[0].id as number;
      await db.query(
        `UPDATE services SET health_status = 'DEGRADED', consecutive_failures = 2,
                last_checked_at = UTC_TIMESTAMP(3) - INTERVAL 30 SECOND, next_check_at = NULL WHERE id = ?`,
        [id],
      );
      await monitor.runOnce();
      const row = await db
        .getRepository(Service)
        .findOneOrFail({
          where: { id },
          select: { id: true, healthStatus: true },
        });
      expect(row.healthStatus).toBe('UNHEALTHY'); // 3rd failure in a row
    });

    it('reports when this process started monitoring', async () => {
      await insertUser(db, { email: 'dev@test.local' });
      const res = await http()
        .get('/api/v1/monitoring/status')
        .set('Cookie', await login(app, 'dev@test.local'))
        .expect(200);
      expect(Date.parse(res.body.startedAt)).toBeLessThanOrEqual(Date.now());
    });
  });
});
