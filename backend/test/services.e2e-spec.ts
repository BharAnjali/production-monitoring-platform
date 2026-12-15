import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AuditLog } from '../src/audit-logs/audit-log.entity.js';
import {
  Incident,
  IncidentSeverity,
  IncidentStatus,
} from '../src/incidents/incident.entity.js';
import { HealthStatus, Service } from '../src/services/service.entity.js';
import { UserRole } from '../src/users/user.entity.js';
import { createTestApp, insertUser, login, resetDb } from './utils.js';

const API = '/api/v1/services';
const svc = (over: Record<string, unknown> = {}) => ({
  name: 'payments-api',
  description: 'Card payments',
  environment: 'PRODUCTION',
  url: 'https://payments.test-public.dev/health',
  ...over,
});

describe('Services (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let admin: string;
  let dev: string;
  const http = () => request(app.getHttpServer());
  const create = (body: Record<string, unknown>) =>
    http().post(API).set('Cookie', admin).send(body);

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });
  beforeEach(async () => {
    await resetDb(db);
    await insertUser(db, {
      email: 'admin@test.local',
      role: UserRole.Admin,
      fullName: 'Asha Admin',
    });
    await insertUser(db, { email: 'dev@test.local' });
    admin = await login(app, 'admin@test.local');
    dev = await login(app, 'dev@test.local');
  });
  afterAll(() => app.close());

  describe('create', () => {
    it('creates a service with defaults, creator and audit entry', async () => {
      const res = await create(svc()).expect(201);
      expect(res.body).toMatchObject({
        name: 'payments-api',
        environment: 'PRODUCTION',
        url: 'https://payments.test-public.dev/health',
        healthStatus: 'UNKNOWN',
        monitoringEnabled: true,
        lastCheckedAt: null,
        createdBy: { fullName: 'Asha Admin' },
      });
      expect(
        await db.getRepository(AuditLog).countBy({ action: 'SERVICE_CREATED' }),
      ).toBe(1);
    });

    it('requires ADMIN (developer gets 403, anonymous 401)', async () => {
      await http().post(API).set('Cookie', dev).send(svc()).expect(403);
      await http().post(API).send(svc()).expect(401);
    });

    it.each([
      ['missing name', { name: undefined }],
      ['one-letter name', { name: 'x' }],
      ['bad environment', { environment: 'QA' }],
      ['unknown field', { owner: 'me' }],
      ['healthStatus is not writable', { healthStatus: 'HEALTHY' }],
    ])('400 for %s', async (_l, over) => {
      await create(svc(over)).expect(400);
    });

    it.each([
      ['localhost', 'http://localhost:3000/health'],
      ['loopback IP', 'http://127.0.0.1/'],
      ['cloud metadata', 'http://169.254.169.254/latest/meta-data/'],
      ['private network', 'http://192.168.0.10/'],
      ['IPv6 loopback', 'http://[::1]/'],
      [
        'name resolving to a private IP',
        'https://internal-looking.test-public.dev/',
      ],
      ['name resolving to metadata IP', 'https://metadata.test-public.dev/'],
      ['unresolvable host', 'https://nope.invalid/'],
      ['non-http protocol', 'ftp://files.test-public.dev/'],
      ['embedded credentials', 'https://u:p@payments.test-public.dev/'],
    ])('rejects an unsafe URL: %s', async (_l, url) => {
      const res = await create(svc({ url })).expect(400);
      expect(typeof res.body.message).toBe('string');
      expect(await db.getRepository(Service).count()).toBe(0);
    });

    it('name is unique per environment, but may repeat across environments', async () => {
      await create(svc()).expect(201);
      const dup = await create(svc()).expect(409);
      expect(dup.body.message).toMatch(/already exists in this environment/);
      await create(svc({ environment: 'STAGING' })).expect(201);
    });

    it('concurrent duplicates: exactly one succeeds', async () => {
      const results = await Promise.all([create(svc()), create(svc())]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
    });
  });

  describe('list, filter, sort, paginate', () => {
    beforeEach(async () => {
      const rows: Array<[string, string, HealthStatus, boolean]> = [
        ['alpha', 'PRODUCTION', HealthStatus.Healthy, true],
        ['bravo', 'PRODUCTION', HealthStatus.Unhealthy, true],
        ['charlie', 'STAGING', HealthStatus.Degraded, true],
        ['delta', 'STAGING', HealthStatus.Unknown, false],
        ['echo', 'DEVELOPMENT', HealthStatus.Healthy, true],
      ];
      for (const [name, environment, healthStatus, monitoringEnabled] of rows) {
        await db.getRepository(Service).insert({
          name,
          environment: environment as Service['environment'],
          healthStatus,
          monitoringEnabled,
          url: `https://${name}.test-public.dev/`,
        });
      }
    });

    it('any signed-in user can list; default sort puts the worst health first', async () => {
      const res = await http().get(API).set('Cookie', dev).expect(200);
      expect(res.body.data.map((s: Service) => s.name)).toEqual([
        'bravo', // UNHEALTHY
        'charlie', // DEGRADED
        'delta', // UNKNOWN
        'alpha', // HEALTHY (by name)
        'echo',
      ]);
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 5,
        totalPages: 1,
      });
    });

    it('filters by environment, health, monitoring and search', async () => {
      const get = (qs: string) =>
        http().get(`${API}?${qs}`).set('Cookie', dev).expect(200);
      expect((await get('environment=STAGING')).body.meta.total).toBe(2);
      expect((await get('healthStatus=HEALTHY')).body.meta.total).toBe(2);
      expect((await get('monitoringEnabled=false')).body.data[0].name).toBe(
        'delta',
      );
      expect(
        (await get('search=charl')).body.data.map((s: Service) => s.name),
      ).toEqual(['charlie']);
      expect((await get('search=%25')).body.meta.total).toBe(0); // LIKE wildcard is literal
    });

    it('paginates with stable ordering', async () => {
      const p1 = await http()
        .get(`${API}?limit=2&page=1&sort=name`)
        .set('Cookie', dev)
        .expect(200);
      const p3 = await http()
        .get(`${API}?limit=2&page=3&sort=name`)
        .set('Cookie', dev)
        .expect(200);
      expect(p1.body.data.map((s: Service) => s.name)).toEqual([
        'alpha',
        'bravo',
      ]);
      expect(p3.body.data.map((s: Service) => s.name)).toEqual(['echo']);
      expect(p3.body.meta.totalPages).toBe(3);
    });

    it('validates query parameters', async () => {
      for (const qs of [
        'environment=QA',
        'healthStatus=OK',
        'sort=random',
        'limit=0',
        'monitoringEnabled=maybe',
      ]) {
        await http().get(`${API}?${qs}`).set('Cookie', dev).expect(400);
      }
    });

    it('stats are real counts', async () => {
      const res = await http()
        .get(`${API}/stats`)
        .set('Cookie', dev)
        .expect(200);
      expect(res.body).toEqual({
        total: 5,
        byEnvironment: { DEVELOPMENT: 1, STAGING: 2, PRODUCTION: 2 },
        byHealth: { HEALTHY: 2, DEGRADED: 1, UNHEALTHY: 1, UNKNOWN: 1 },
      });
    });
  });

  describe('get, update, monitoring toggle', () => {
    let id: number;
    beforeEach(async () => {
      id = (await create(svc()).expect(201)).body.id;
    });

    it('404 for unknown ids, 400 for non-numeric', async () => {
      await http().get(`${API}/999999`).set('Cookie', dev).expect(404);
      await http().get(`${API}/abc`).set('Cookie', dev).expect(400);
    });

    it('developer cannot edit', () =>
      http()
        .patch(`${API}/${id}`)
        .set('Cookie', dev)
        .send({ name: 'x-api' })
        .expect(403));

    it('changing the URL resets health to UNKNOWN; unsafe URLs are refused', async () => {
      await db
        .getRepository(Service)
        .update(
          { id },
          { healthStatus: HealthStatus.Healthy, lastResponseTimeMs: 120 },
        );
      const res = await http()
        .patch(`${API}/${id}`)
        .set('Cookie', admin)
        .send({ url: 'https://payments-v2.test-public.dev/health' })
        .expect(200);
      expect(res.body).toMatchObject({
        healthStatus: 'UNKNOWN',
        lastResponseTimeMs: null,
      });
      await http()
        .patch(`${API}/${id}`)
        .set('Cookie', admin)
        .send({ url: 'http://10.0.0.1/' })
        .expect(400);
    });

    it('pause and resume monitoring are audited as such', async () => {
      await http()
        .patch(`${API}/${id}`)
        .set('Cookie', admin)
        .send({ monitoringEnabled: false })
        .expect(200);
      await http()
        .patch(`${API}/${id}`)
        .set('Cookie', admin)
        .send({ monitoringEnabled: true })
        .expect(200);
      const actions = (
        await db.getRepository(AuditLog).find({ order: { id: 'ASC' } })
      ).map((a) => a.action);
      expect(actions).toEqual(
        expect.arrayContaining(['MONITORING_PAUSED', 'MONITORING_RESUMED']),
      );
    });

    it('a no-op update changes nothing and writes no audit entry', async () => {
      await http()
        .patch(`${API}/${id}`)
        .set('Cookie', admin)
        .send({ name: 'payments-api' })
        .expect(200);
      expect(
        await db.getRepository(AuditLog).countBy({ action: 'SERVICE_UPDATED' }),
      ).toBe(0);
    });

    it('renaming into an existing name in the same environment is 409', async () => {
      await create(
        svc({ name: 'other-api', url: 'https://other.test-public.dev/' }),
      ).expect(201);
      await http()
        .patch(`${API}/${id}`)
        .set('Cookie', admin)
        .send({ name: 'other-api' })
        .expect(409);
    });
  });

  describe('delete', () => {
    let id: number;
    beforeEach(async () => {
      id = (await create(svc()).expect(201)).body.id;
    });

    it('soft-deletes: gone from the API, row kept, name reusable', async () => {
      await http().delete(`${API}/${id}`).set('Cookie', dev).expect(403);
      await http().delete(`${API}/${id}`).set('Cookie', admin).expect(204);
      await http().get(`${API}/${id}`).set('Cookie', admin).expect(404);
      const raw = await db
        .getRepository(Service)
        .findOne({ where: { id }, withDeleted: true });
      expect(raw?.deletedAt).not.toBeNull();
      await create(svc()).expect(201); // same name, same environment: allowed again
      await http().delete(`${API}/${id}`).set('Cookie', admin).expect(404);
    });

    it('is refused while an incident is unresolved, allowed after resolution', async () => {
      const incidents = db.getRepository(Incident);
      const { identifiers } = await incidents.insert({
        serviceId: id,
        title: 'Health checks failing',
        severity: IncidentSeverity.High,
      });
      const res = await http()
        .delete(`${API}/${id}`)
        .set('Cookie', admin)
        .expect(409);
      expect(res.body.message).toMatch(/open incident/);
      await incidents.update(
        { id: identifiers[0].id as number },
        { status: IncidentStatus.Resolved },
      );
      await http().delete(`${API}/${id}`).set('Cookie', admin).expect(204);
    });
  });
});
