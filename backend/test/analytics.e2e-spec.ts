import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { UserRole } from '../src/users/user.entity.js';
import { createTestApp, insertUser, login, resetDb } from './utils.js';

/**
 * Fixed, hand-computable data. Every expected number below can be checked
 * on paper against these rows.
 */
// One fixed, whole-second "now" for all rows: some DATETIME columns have no
// fractional seconds, so mixing millisecond offsets would make durations 1 s short.
const NOW = Math.floor(Date.now() / 1000) * 1000;
const ago = (minutes: number) => new Date(NOW - minutes * 60_000);

describe('Analytics and reports (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let cookie: string;
  let pay: number;
  let auth: number;
  let gone: number;
  const http = () => request(app.getHttpServer());
  const get = (url: string) => http().get(url).set('Cookie', cookie);

  const service = async (
    name: string,
    env: string,
    health: string,
    enabled = 1,
  ) => {
    const r = await db.query(
      'INSERT INTO services (name, environment, url, health_status, monitoring_enabled) VALUES (?, ?, ?, ?, ?)',
      [name, env, `https://${name}.test-public.dev/`, health, enabled],
    );
    return Number(r.insertId);
  };
  const check = (
    serviceId: number,
    minutesAgo: number,
    result: string,
    ms: number | null,
  ) =>
    db.query(
      'INSERT INTO health_checks (service_id, checked_at, result, status_code, response_time_ms) VALUES (?, ?, ?, ?, ?)',
      [serviceId, ago(minutesAgo), result, result === 'DOWN' ? 503 : 200, ms],
    );
  const incident = async (
    serviceId: number,
    severity: string,
    openedMinAgo: number,
    resolvedMinAgo: number | null,
    ackMinAgo: number | null,
    title = 'x is unhealthy',
  ) => {
    const r = await db.query(
      `INSERT INTO incidents (service_id, title, severity, status, created_at, resolved_at, resolution_type)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        serviceId,
        title,
        severity,
        resolvedMinAgo == null ? 'OPEN' : 'RESOLVED',
        ago(openedMinAgo),
        resolvedMinAgo == null ? null : ago(resolvedMinAgo),
        resolvedMinAgo == null ? null : 'MANUAL',
      ],
    );
    const id = Number(r.insertId);
    await db.query(
      'INSERT INTO alerts (incident_id, message, status, acknowledged_at) VALUES (?, ?, ?, ?)',
      [
        id,
        'm',
        ackMinAgo == null ? 'ACTIVE' : 'ACKNOWLEDGED',
        ackMinAgo == null ? null : ago(ackMinAgo),
      ],
    );
    return id;
  };

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });
  beforeEach(async () => {
    await resetDb(db);
    await insertUser(db, { email: 'dev@test.local', role: UserRole.Developer });
    cookie = await login(app, 'dev@test.local');

    pay = await service('payments', 'PRODUCTION', 'UNHEALTHY');
    auth = await service('auth', 'STAGING', 'HEALTHY');
    await service('docs', 'DEVELOPMENT', 'UNKNOWN', 0); // paused, never checked
    gone = await service('legacy', 'PRODUCTION', 'HEALTHY');
    await db.query(
      'UPDATE services SET deleted_at = UTC_TIMESTAMP() WHERE id = ?',
      [gone],
    );

    // payments, last 24h: 2 up (100, 300), 1 slow (2500), 2 down
    await check(pay, 10, 'UP', 100);
    await check(pay, 20, 'UP', 300);
    await check(pay, 30, 'DEGRADED', 2500);
    await check(pay, 40, 'DOWN', 30);
    await check(pay, 50, 'DOWN', null);
    // auth, last 24h: 3 up (50, 60, 70)
    await check(auth, 10, 'UP', 50);
    await check(auth, 20, 'UP', 60);
    await check(auth, 30, 'UP', 70);
    // outside 24h (and the deleted service): must be ignored by 24h figures
    await check(pay, 60 * 30, 'DOWN', null);
    await check(gone, 10, 'DOWN', null);

    // incidents: one active CRITICAL (acked 4 min after opening), one resolved HIGH (60 min to resolve, never acked)
    await incident(pay, 'CRITICAL', 120, null, 116, 'payments is unhealthy');
    await incident(auth, 'HIGH', 300, 240, null, 'auth is unhealthy');
  });
  afterAll(() => app.close());

  it('overview: every figure is a real aggregation over the window', async () => {
    const res = await get('/api/v1/analytics/overview?hours=24').expect(200);
    expect(res.body).toEqual({
      hours: 24,
      services: {
        total: 3,
        monitored: 2,
        paused: 1,
        byHealth: { HEALTHY: 1, DEGRADED: 0, UNHEALTHY: 1, UNKNOWN: 1 },
      },
      checks: {
        total: 8, // 5 payments + 3 auth; old and deleted-service checks excluded
        uptimePercent: 75, // 6 of 8 not DOWN
        avgResponseMs: 513, // (100 + 300 + 2500 + 50 + 60 + 70) / 6 = 513.3
      },
      incidents: {
        active: 1,
        activeBySeverity: { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 1 },
        openedInWindow: 2,
        resolvedInWindow: 1,
        mttrSeconds: 3600,
        mttaSeconds: 240,
      },
    });
    await get('/api/v1/analytics/overview?hours=0').expect(400);
    await http().get('/api/v1/analytics/overview').expect(401);
  });

  it('per-service stats: most failures first, deleted services excluded', async () => {
    const res = await get('/api/v1/analytics/services?hours=24').expect(200);
    expect(res.body.services.map((s: { name: string }) => s.name)).toEqual([
      'payments',
      'auth',
      'docs',
    ]);
    expect(res.body.services[0]).toMatchObject({
      checks: 5,
      failures: 2,
      slow: 1,
      uptimePercent: 60,
      avgResponseMs: 967,
      maxResponseMs: 2500,
      incidents: 1,
    });
    expect(res.body.services[2]).toMatchObject({
      checks: 0,
      failures: 0,
      uptimePercent: null,
      avgResponseMs: null,
    });
  });

  it('incident trend: one bucket per viewer-local day, gaps included', async () => {
    const res = await get(
      '/api/v1/analytics/incident-trend?days=7&tzOffsetMinutes=0',
    ).expect(200);
    expect(res.body.points).toHaveLength(7);
    const total = res.body.points.reduce(
      (a: number, p: { total: number }) => a + p.total,
      0,
    );
    expect(total).toBe(2);
    expect(res.body.points.at(-1).day).toBe(
      new Date().toISOString().slice(0, 10),
    );
    await get('/api/v1/analytics/incident-trend?tzOffsetMinutes=900').expect(
      400,
    );
  });

  it('incident trend respects the viewer time zone at day boundaries', async () => {
    await db.query('DELETE FROM alerts');
    await db.query('DELETE FROM incidents');
    // 23:30 UTC yesterday = 05:00 today in IST (+330)
    const t = new Date();
    t.setUTCHours(0, 0, 0, 0);
    const lateUtc = new Date(t.getTime() - 30 * 60_000);
    await db.query(
      "INSERT INTO incidents (service_id, title, severity, created_at) VALUES (?, 'tz', 'LOW', ?)",
      [pay, lateUtc],
    );
    const utc = await get(
      '/api/v1/analytics/incident-trend?days=2&tzOffsetMinutes=0',
    ).expect(200);
    const ist = await get(
      '/api/v1/analytics/incident-trend?days=2&tzOffsetMinutes=330',
    ).expect(200);
    expect(utc.body.points.map((p: { total: number }) => p.total)).toEqual([
      1, 0,
    ]); // yesterday in UTC
    expect(ist.body.points.at(-1).total).toBe(1); // today in IST
  });

  describe('reports', () => {
    const window = () =>
      `from=${encodeURIComponent(ago(24 * 60).toISOString())}&to=${encodeURIComponent(new Date().toISOString())}`;

    it('incident summary', async () => {
      const res = await get(
        `/api/v1/reports/incident-summary?${window()}`,
      ).expect(200);
      expect(res.body.summary).toMatchObject({
        opened: 2,
        resolved: 1,
        stillActive: 1,
        autoResolved: 0,
        mttrSeconds: 3600,
        bySeverity: { CRITICAL: 1, HIGH: 1, MEDIUM: 0, LOW: 0 },
      });
      expect(res.body.rows.map((r: { title: string }) => r.title)).toEqual([
        'auth is unhealthy',
        'payments is unhealthy',
      ]);
      expect(res.body).not.toHaveProperty('columns');
    });

    it('service health', async () => {
      const res = await get(
        `/api/v1/reports/service-health?${window()}`,
      ).expect(200);
      expect(res.body.summary).toEqual({
        services: 3,
        checks: 8,
        uptimePercent: 75,
        incidents: 2,
        servicesWithFailures: 1,
      });
      expect(res.body.rows[0]).toMatchObject({
        service: 'payments',
        up: 2,
        slow: 1,
        down: 2,
        uptimePercent: 60,
      });
    });

    it('response times with p95 from a window function', async () => {
      const res = await get(
        `/api/v1/reports/response-times?${window()}`,
      ).expect(200);
      const payments = res.body.rows.find(
        (r: { service: string }) => r.service === 'payments',
      );
      expect(payments).toMatchObject({
        samples: 3,
        minMs: 100,
        avgMs: 967,
        p95Ms: 2500,
        maxMs: 2500,
      });
      const authRow = res.body.rows.find(
        (r: { service: string }) => r.service === 'auth',
      );
      expect(authRow).toMatchObject({
        samples: 3,
        minMs: 50,
        avgMs: 60,
        p95Ms: 70,
        maxMs: 70,
      });
      expect(res.body.summary).toMatchObject({
        samples: 6,
        avgMs: 514,
        slowest: { service: 'payments' },
      }); // (967*3+60*3)/6
    });

    it('incident severity', async () => {
      const res = await get(
        `/api/v1/reports/incident-severity?${window()}`,
      ).expect(200);
      expect(res.body.rows).toEqual([
        {
          severity: 'CRITICAL',
          opened: 1,
          resolved: 0,
          autoResolved: 0,
          mttaSeconds: 240,
          mttrSeconds: null,
        },
        {
          severity: 'HIGH',
          opened: 1,
          resolved: 1,
          autoResolved: 0,
          mttaSeconds: null,
          mttrSeconds: 3600,
        },
        {
          severity: 'MEDIUM',
          opened: 0,
          resolved: 0,
          autoResolved: 0,
          mttaSeconds: null,
          mttrSeconds: null,
        },
        {
          severity: 'LOW',
          opened: 0,
          resolved: 0,
          autoResolved: 0,
          mttaSeconds: null,
          mttrSeconds: null,
        },
      ]);
    });

    it('CSV download: headers, filename, rows, formula injection neutralised', async () => {
      await db.query(
        'UPDATE incidents SET title = \'=HYPERLINK("http://evil","click")\' WHERE service_id = ?',
        [pay],
      );
      const res = await get(
        `/api/v1/reports/incident-summary?${window()}&format=csv`,
      ).expect(200);
      expect(res.headers['content-type']).toMatch(/^text\/csv/);
      expect(res.headers['content-disposition']).toMatch(
        /^attachment; filename="incident-summary_\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d\.csv"$/,
      );
      const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
      expect(lines[0]).toMatch(
        /^Incident ID,Title,Service,Environment,Severity,Status,Opened \(UTC\)/,
      );
      expect(lines).toHaveLength(3);
      expect(res.text).toContain(`"'=HYPERLINK(""http://evil"",""click"")"`);
      expect(res.text).not.toMatch(/(^|,)=HYPERLINK/m);
    });

    it('validates the window and report type', async () => {
      const now = new Date().toISOString();
      await get(`/api/v1/reports/service-health?from=${now}&to=${now}`).expect(
        400,
      ); // to must be after from
      await get(
        `/api/v1/reports/service-health?from=${encodeURIComponent(ago(200 * 1440).toISOString())}&to=${encodeURIComponent(now)}`,
      ).expect(400); // > 92 days
      await get(
        '/api/v1/reports/service-health?from=yesterday&to=today',
      ).expect(400);
      await get(`/api/v1/reports/everything?${window()}`).expect(400);
      await get(
        `/api/v1/reports/service-health?${window()}&format=xlsx`,
      ).expect(400);
    });
  });
});
