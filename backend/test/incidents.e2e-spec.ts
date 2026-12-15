import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { Alert } from '../src/alerts/alert.entity.js';
import { AuditLog } from '../src/audit-logs/audit-log.entity.js';
import { IncidentAutomationService } from '../src/incidents/incident-automation.service.js';
import { Incident } from '../src/incidents/incident.entity.js';
import type { ProbeOutcome } from '../src/monitoring/health-rules.js';
import { HttpProbe } from '../src/monitoring/http-probe.js';
import { MonitoringService } from '../src/monitoring/monitoring.service.js';
import { HealthStatus, Service } from '../src/services/service.entity.js';
import { UserRole } from '../src/users/user.entity.js';
import { createTestApp, insertUser, login, resetDb } from './utils.js';

const OK: ProbeOutcome = { statusCode: 200, responseTimeMs: 100, error: null };
const FAIL: ProbeOutcome = { statusCode: 503, responseTimeMs: 30, error: null };
let answer: ProbeOutcome = OK;
const fakeProbe = { probe: async () => answer };

describe('Incidents and alerts (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let monitor: MonitoringService;
  let admin: string;
  let dev: string;
  let serviceId: number;
  const http = () => request(app.getHttpServer());

  /** Run `n` scheduled checks with the given answer. */
  const checks = async (n: number, a: ProbeOutcome) => {
    answer = a;
    for (let i = 0; i < n; i++) {
      await db.query('UPDATE services SET next_check_at = NULL');
      await monitor.runOnce();
    }
  };
  const incidents = () =>
    db.getRepository(Incident).find({ order: { id: 'ASC' } });
  const actions = async (incidentId: number) =>
    (
      await db.getRepository(AuditLog).find({
        where: { entityType: 'INCIDENT', entityId: incidentId },
        order: { id: 'ASC' },
      })
    ).map((a) => a.action);

  beforeAll(async () => {
    ({ app, db } = await createTestApp({
      overrides: [{ provide: HttpProbe, useValue: fakeProbe }],
    }));
    monitor = app.get(MonitoringService);
  });
  beforeEach(async () => {
    await resetDb(db);
    await insertUser(db, {
      email: 'admin@test.local',
      role: UserRole.Admin,
      fullName: 'Asha Admin',
    });
    await insertUser(db, { email: 'dev@test.local', fullName: 'Dev Kumar' });
    admin = await login(app, 'admin@test.local');
    dev = await login(app, 'dev@test.local');
    const { identifiers } = await db.getRepository(Service).insert({
      name: 'payments-api',
      environment: 'PRODUCTION' as Service['environment'],
      url: 'https://payments.test-public.dev/',
    });
    serviceId = identifiers[0].id as number;
  });
  afterAll(() => app.close());

  describe('automatic lifecycle', () => {
    it('opens exactly one incident + alert when the service becomes unhealthy', async () => {
      await checks(2, FAIL);
      expect(await incidents()).toHaveLength(0); // degraded, not yet unhealthy
      await checks(1, FAIL); // 3rd failure: threshold
      await checks(5, FAIL); // still failing: no duplicates
      const all = await incidents();
      expect(all).toHaveLength(1);
      expect(all[0]).toMatchObject({
        title: 'payments-api is unhealthy',
        severity: 'CRITICAL',
        status: 'OPEN',
      });
      expect(all[0].description).toMatch(
        /3 health checks in a row failed\. Latest: HTTP 503/,
      );
      expect(
        await db.getRepository(Alert).countBy({
          incidentId: all[0].id,
          status: 'ACTIVE' as Alert['status'],
        }),
      ).toBe(1);
      expect(await actions(all[0].id)).toEqual([
        'INCIDENT_OPENED',
        'ALERT_CREATED',
      ]);
    });

    it('auto-resolves an untouched incident after recovery (AUTO_RECOVERY)', async () => {
      await checks(3, FAIL);
      await checks(1, OK); // 1 success: still unhealthy
      expect((await incidents())[0].status).toBe('OPEN');
      await checks(1, OK); // 2nd success: recovered
      const [inc] = await incidents();
      expect(inc).toMatchObject({
        status: 'RESOLVED',
        resolutionType: 'AUTO_RECOVERY',
        resolvedById: null,
      });
      expect(inc.recoveredAt).not.toBeNull();
      expect(
        (await db.getRepository(Alert).findOneByOrFail({ incidentId: inc.id }))
          .status,
      ).toBe('RESOLVED');
      expect(await actions(inc.id)).toEqual([
        'INCIDENT_OPENED',
        'ALERT_CREATED',
        'RECOVERY_DETECTED',
        'INCIDENT_AUTO_RESOLVED',
        'ALERT_RESOLVED',
      ]);
    });

    it('while investigating, recovery is only recorded; a relapse clears it', async () => {
      await checks(3, FAIL);
      const [inc] = await incidents();
      await http()
        .patch(`/api/v1/incidents/${inc.id}`)
        .set('Cookie', dev)
        .send({ status: 'INVESTIGATING' })
        .expect(200);
      await checks(2, OK);
      let row = await db
        .getRepository(Incident)
        .findOneByOrFail({ id: inc.id });
      expect(row.status).toBe('INVESTIGATING');
      expect(row.recoveredAt).not.toBeNull();

      await checks(3, FAIL); // fails again
      row = await db.getRepository(Incident).findOneByOrFail({ id: inc.id });
      expect(row.recoveredAt).toBeNull();
      expect(await incidents()).toHaveLength(1); // same incident, not a new one
      expect(await actions(inc.id)).toContain('FAILURE_RECURRED');
    });

    it('a service still failing after a manual resolution gets a NEW incident', async () => {
      await checks(3, FAIL);
      const [first] = await incidents();
      await http()
        .post(`/api/v1/incidents/${first.id}/resolve`)
        .set('Cookie', dev)
        .send({ resolutionNote: 'Restarted the pods' })
        .expect(200);
      await checks(1, FAIL);
      const all = await incidents();
      expect(all).toHaveLength(2);
      expect(all[1].status).toBe('OPEN');
    });

    it('concurrent automation for the same service creates one incident (DB unique guard)', async () => {
      await db
        .getRepository(Service)
        .update({ id: serviceId }, { healthStatus: HealthStatus.Unhealthy });
      const automation = app.get(IncidentAutomationService);
      const ctx = {
        serviceId,
        previous: HealthStatus.Degraded,
        next: HealthStatus.Unhealthy,
        outcome: FAIL,
        checkedAt: new Date(),
        failureThreshold: 3,
      };
      await Promise.all(
        Array.from({ length: 5 }, () =>
          db.transaction((m) => automation.onCheckRecorded(m, ctx)),
        ),
      );
      expect(await incidents()).toHaveLength(1);
      expect(await db.getRepository(Alert).count()).toBe(1);
    });

    it('a staging outage opens a MEDIUM incident', async () => {
      await db
        .getRepository(Service)
        .update(
          { id: serviceId },
          { environment: 'STAGING' as Service['environment'] },
        );
      await checks(3, FAIL);
      expect((await incidents())[0].severity).toBe('MEDIUM');
    });
  });

  describe('triage, resolution, notes, timeline', () => {
    let id: number;
    beforeEach(async () => {
      await checks(3, FAIL);
      id = (await incidents())[0].id;
    });

    it('lists, filters and counts incidents', async () => {
      const list = await http()
        .get('/api/v1/incidents?status=ACTIVE')
        .set('Cookie', dev)
        .expect(200);
      expect(list.body.meta.total).toBe(1);
      expect(list.body.data[0]).toMatchObject({
        id,
        status: 'OPEN',
        severity: 'CRITICAL',
        service: {
          id: serviceId,
          name: 'payments-api',
          environment: 'PRODUCTION',
        },
        alert: { status: 'ACTIVE', acknowledgedBy: null },
      });
      expect(
        (
          await http()
            .get('/api/v1/incidents?status=RESOLVED')
            .set('Cookie', dev)
        ).body.meta.total,
      ).toBe(0);
      expect(
        (
          await http()
            .get('/api/v1/incidents?search=payments')
            .set('Cookie', dev)
        ).body.meta.total,
      ).toBe(1);
      await http()
        .get('/api/v1/incidents?severity=URGENT')
        .set('Cookie', dev)
        .expect(400);
      const stats = await http()
        .get('/api/v1/incidents/stats')
        .set('Cookie', dev)
        .expect(200);
      expect(stats.body).toMatchObject({
        total: 1,
        active: 1,
        byStatus: { OPEN: 1 },
        activeBySeverity: { CRITICAL: 1 },
      });
      await http().get('/api/v1/incidents').expect(401);
    });

    it('developers can triage; invalid transitions are 409; empty updates 400', async () => {
      await http()
        .patch(`/api/v1/incidents/${id}`)
        .set('Cookie', dev)
        .send({ severity: 'HIGH', status: 'INVESTIGATING' })
        .expect(200);
      await http()
        .patch(`/api/v1/incidents/${id}`)
        .set('Cookie', dev)
        .send({ status: 'RESOLVED' })
        .expect(400); // use /resolve
      await http()
        .patch(`/api/v1/incidents/${id}`)
        .set('Cookie', dev)
        .send({})
        .expect(400);
      expect(await actions(id)).toEqual(
        expect.arrayContaining([
          'INCIDENT_STATUS_CHANGED',
          'INCIDENT_SEVERITY_CHANGED',
        ]),
      );
    });

    it('resolving needs a note, records who and how, keeps notes, and is final', async () => {
      await http()
        .post(`/api/v1/incidents/${id}/notes`)
        .set('Cookie', dev)
        .send({ body: 'Gateway returns 503' })
        .expect(201);
      await http()
        .post(`/api/v1/incidents/${id}/resolve`)
        .set('Cookie', dev)
        .send({})
        .expect(400);
      const res = await http()
        .post(`/api/v1/incidents/${id}/resolve`)
        .set('Cookie', dev)
        .send({ resolutionNote: 'Failover to backup gateway' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'RESOLVED',
        resolutionType: 'MANUAL',
        resolutionNote: 'Failover to backup gateway',
        resolvedBy: { fullName: 'Dev Kumar' },
        alert: { status: 'RESOLVED' },
      });
      await http()
        .post(`/api/v1/incidents/${id}/resolve`)
        .set('Cookie', admin)
        .send({ resolutionNote: 'again please' })
        .expect(409);
      await http()
        .patch(`/api/v1/incidents/${id}`)
        .set('Cookie', admin)
        .send({ severity: 'LOW' })
        .expect(409);
      // notes survive resolution, and can still be added for the post-mortem
      await http()
        .post(`/api/v1/incidents/${id}/notes`)
        .set('Cookie', admin)
        .send({ body: 'Post-mortem scheduled' })
        .expect(201);
      const timeline = await http()
        .get(`/api/v1/incidents/${id}/timeline`)
        .set('Cookie', dev)
        .expect(200);
      expect(
        timeline.body
          .filter((t: { kind: string }) => t.kind === 'note')
          .map((n: { body: string }) => n.body),
      ).toEqual(['Gateway returns 503', 'Post-mortem scheduled']);
    });

    it('timeline merges system events, people and notes in order', async () => {
      await http()
        .post(
          `/api/v1/alerts/${(await db.getRepository(Alert).findOneByOrFail({ incidentId: id })).id}/acknowledge`,
        )
        .set('Cookie', dev)
        .expect(200);
      await http()
        .post(`/api/v1/incidents/${id}/notes`)
        .set('Cookie', dev)
        .send({ body: 'Looking at gateway logs' })
        .expect(201);
      const t = await http()
        .get(`/api/v1/incidents/${id}/timeline`)
        .set('Cookie', dev)
        .expect(200);
      expect(
        t.body.map((i: { kind: string; action?: string }) =>
          i.kind === 'note' ? 'NOTE' : i.action,
        ),
      ).toEqual([
        'INCIDENT_OPENED',
        'ALERT_CREATED',
        'ALERT_ACKNOWLEDGED',
        'INCIDENT_STATUS_CHANGED',
        'NOTE',
      ]);
      expect(t.body[0].actor).toBeNull(); // the system
      expect(t.body[2].actor).toMatchObject({ fullName: 'Dev Kumar' });
      expect(new Set(t.body.map((i: { id: string }) => i.id)).size).toBe(
        t.body.length,
      ); // unique keys
      await http()
        .get('/api/v1/incidents/999999/timeline')
        .set('Cookie', dev)
        .expect(404);
    });

    it('notes are validated', async () => {
      await http()
        .post(`/api/v1/incidents/${id}/notes`)
        .set('Cookie', dev)
        .send({ body: '   ' })
        .expect(400);
      await http()
        .post('/api/v1/incidents/999999/notes')
        .set('Cookie', dev)
        .send({ body: 'x' })
        .expect(404);
    });
  });

  describe('alerts', () => {
    let alertId: number;
    let incidentId: number;
    beforeEach(async () => {
      await checks(3, FAIL);
      const a = await db.getRepository(Alert).findOneOrFail({ where: {} });
      alertId = a.id;
      incidentId = a.incidentId;
    });

    it('acknowledging records who/when and moves the incident to INVESTIGATING', async () => {
      const res = await http()
        .post(`/api/v1/alerts/${alertId}/acknowledge`)
        .set('Cookie', dev)
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'ACKNOWLEDGED',
        acknowledgedBy: { fullName: 'Dev Kumar' },
        incident: { id: incidentId, status: 'INVESTIGATING' },
      });
      expect(res.body.acknowledgedAt).not.toBeNull();
      const again = await http()
        .post(`/api/v1/alerts/${alertId}/acknowledge`)
        .set('Cookie', admin)
        .expect(409);
      expect(again.body.message).toBe('Already acknowledged by Dev Kumar');
    });

    it('two people acknowledging at once: exactly one wins', async () => {
      const results = await Promise.all([
        http().post(`/api/v1/alerts/${alertId}/acknowledge`).set('Cookie', dev),
        http()
          .post(`/api/v1/alerts/${alertId}/acknowledge`)
          .set('Cookie', admin),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      expect(await actions(incidentId)).toEqual([
        'INCIDENT_OPENED',
        'ALERT_CREATED',
        'ALERT_ACKNOWLEDGED',
        'INCIDENT_STATUS_CHANGED',
      ]);
    });

    it('lists by status with incident and service; counts; 404', async () => {
      const active = await http()
        .get('/api/v1/alerts?status=ACTIVE')
        .set('Cookie', dev)
        .expect(200);
      expect(active.body.data[0]).toMatchObject({
        id: alertId,
        message: expect.stringMatching(
          /payments-api \(production\) is unhealthy: HTTP 503/,
        ),
        incident: { service: { name: 'payments-api' } },
      });
      expect(
        (await http().get('/api/v1/alerts/stats').set('Cookie', dev)).body
          .byStatus,
      ).toEqual({ ACTIVE: 1, ACKNOWLEDGED: 0, RESOLVED: 0 });
      await http()
        .post('/api/v1/alerts/999999/acknowledge')
        .set('Cookie', dev)
        .expect(404);
    });

    it('a service with an open incident cannot be deleted', async () => {
      await http()
        .delete(`/api/v1/services/${serviceId}`)
        .set('Cookie', admin)
        .expect(409);
    });
  });
});
