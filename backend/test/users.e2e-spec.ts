import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { RefreshToken } from '../src/auth/refresh-token.entity.js';
import { UserRole } from '../src/users/user.entity.js';
import {
  PASSWORD,
  createTestApp,
  insertUser,
  login,
  resetDb,
} from './utils.js';

const API = '/api/v1/users';

describe('Users admin API + RBAC (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let adminCookie: string;
  let devCookie: string;
  let adminId: number;
  let devId: number;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });
  beforeEach(async () => {
    await resetDb(db);
    adminId = (
      await insertUser(db, { email: 'admin@test.local', role: UserRole.Admin })
    ).id;
    devId = (
      await insertUser(db, { email: 'dev@test.local', fullName: 'Dev One' })
    ).id;
    adminCookie = await login(app, 'admin@test.local');
    devCookie = await login(app, 'dev@test.local');
  });
  afterAll(() => app.close());

  it('401 without a session, 403 for a DEVELOPER, 200 for an ADMIN', async () => {
    await http().get(API).expect(401);
    await http().get(API).set('Cookie', devCookie).expect(403);
    await http().get(API).set('Cookie', adminCookie).expect(200);
  });

  it('paginates with metadata', async () => {
    for (let i = 0; i < 5; i++)
      await insertUser(db, { email: `u${i}@test.local` });
    const res = await http()
      .get(`${API}?page=2&limit=3`)
      .set('Cookie', adminCookie)
      .expect(200);
    expect(res.body.meta).toEqual({
      page: 2,
      limit: 3,
      total: 7,
      totalPages: 3,
    });
    expect(res.body.data).toHaveLength(3);
    expect(res.body.data[0]).not.toHaveProperty('passwordHash');
  });

  it('filters by search and role; treats LIKE wildcards literally', async () => {
    const byName = await http()
      .get(`${API}?search=Dev%20One`)
      .set('Cookie', adminCookie)
      .expect(200);
    expect(byName.body.data.map((u: { email: string }) => u.email)).toEqual([
      'dev@test.local',
    ]);
    const wildcard = await http()
      .get(`${API}?search=%25`)
      .set('Cookie', adminCookie)
      .expect(200);
    expect(wildcard.body.meta.total).toBe(0);
    const admins = await http()
      .get(`${API}?role=ADMIN`)
      .set('Cookie', adminCookie)
      .expect(200);
    expect(admins.body.meta.total).toBe(1);
  });

  it('validates query parameters', async () => {
    await http().get(`${API}?limit=500`).set('Cookie', adminCookie).expect(400);
    await http().get(`${API}?page=0`).set('Cookie', adminCookie).expect(400);
    await http().get(`${API}?role=ROOT`).set('Cookie', adminCookie).expect(400);
  });

  it('admin creates a user with a role; duplicate email is 409', async () => {
    const body = {
      email: 'lead@test.local',
      fullName: 'Lead',
      password: PASSWORD,
      role: 'ADMIN',
    };
    const res = await http()
      .post(API)
      .set('Cookie', adminCookie)
      .send(body)
      .expect(201);
    expect(res.body.role).toBe('ADMIN');
    await http().post(API).set('Cookie', adminCookie).send(body).expect(409);
    await http()
      .post(API)
      .set('Cookie', devCookie)
      .send({ ...body, email: 'x@test.local' })
      .expect(403);
  });

  it('role change takes effect on the very next request', async () => {
    await http().get(API).set('Cookie', devCookie).expect(403);
    await http()
      .patch(`${API}/${devId}`)
      .set('Cookie', adminCookie)
      .send({ role: 'ADMIN' })
      .expect(200);
    await http().get(API).set('Cookie', devCookie).expect(200); // same token, new role
  });

  it('deactivating a user revokes their sessions', async () => {
    await http()
      .patch(`${API}/${devId}`)
      .set('Cookie', adminCookie)
      .send({ isActive: false })
      .expect(200);
    await http().get('/api/v1/auth/me').set('Cookie', devCookie).expect(401);
    const live = await db
      .getRepository(RefreshToken)
      .createQueryBuilder('t')
      .where('t.userId = :devId AND t.revokedAt IS NULL', { devId })
      .getCount();
    expect(live).toBe(0);
  });

  it('an admin cannot change their own role or status', async () => {
    await http()
      .patch(`${API}/${adminId}`)
      .set('Cookie', adminCookie)
      .send({ role: 'DEVELOPER' })
      .expect(400);
    await http()
      .patch(`${API}/${adminId}`)
      .set('Cookie', adminCookie)
      .send({ isActive: false })
      .expect(400);
  });

  it('the last active admin cannot be demoted, even by two admins at once', async () => {
    const second = await insertUser(db, {
      email: 'admin2@test.local',
      role: UserRole.Admin,
    });
    const secondCookie = await login(app, 'admin2@test.local');
    // Each admin demotes the other at the same moment: only one may succeed.
    const results = await Promise.all([
      http()
        .patch(`${API}/${second.id}`)
        .set('Cookie', adminCookie)
        .send({ role: 'DEVELOPER' }),
      http()
        .patch(`${API}/${adminId}`)
        .set('Cookie', secondCookie)
        .send({ role: 'DEVELOPER' }),
    ]);
    const statuses = results.map((r) => r.status).sort((a, b) => a - b);
    // One succeeds. The other is refused: 409 (would remove the last admin)
    // or 403 (its caller was demoted a moment earlier). Never a 500.
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    const remaining: Array<{ n: string | number }> = await db.query(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN' AND is_active = 1",
    );
    expect(Number(remaining[0].n)).toBe(1);
  });

  it('404 for an unknown user, 400 for a non-numeric id', async () => {
    await http().get(`${API}/999999`).set('Cookie', adminCookie).expect(404);
    await http().get(`${API}/abc`).set('Cookie', adminCookie).expect(400);
  });
});
