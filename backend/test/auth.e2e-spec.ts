import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AuditLog } from '../src/audit-logs/audit-log.entity.js';
import { RefreshToken } from '../src/auth/refresh-token.entity.js';
import { User, UserRole } from '../src/users/user.entity.js';
import {
  PASSWORD,
  cookieValue,
  cookiesFrom,
  createTestApp,
  insertUser,
  login,
  resetDb,
} from './utils.js';

const API = '/api/v1';

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, db } = await createTestApp());
  });
  beforeEach(() => resetDb(db));
  afterAll(() => app.close());

  describe('POST /auth/register', () => {
    const valid = {
      email: 'New.User@Example.com ',
      fullName: 'New User',
      password: PASSWORD,
    };

    it('creates a DEVELOPER, normalizes the email, signs in, never returns the hash', async () => {
      const res = await http()
        .post(`${API}/auth/register`)
        .send(valid)
        .expect(201);
      expect(res.body.lastLoginAt).not.toBeNull(); // registration signs in
      expect(res.body).toMatchObject({
        email: 'new.user@example.com',
        role: 'DEVELOPER',
      });
      expect(res.body).not.toHaveProperty('passwordHash');
      expect(res.body).not.toHaveProperty('password');

      const stored = await db
        .getRepository(User)
        .createQueryBuilder('u')
        .addSelect('u.passwordHash')
        .getOneOrFail();
      expect(stored.passwordHash).toMatch(/^\$2[aby]\$/); // bcrypt, not plaintext
      expect(stored.passwordHash).not.toContain(PASSWORD);
      expect(Math.abs(stored.createdAt.getTime() - Date.now())).toBeLessThan(
        10_000,
      ); // DB default, read back as UTC

      const cookie = cookiesFrom(res.headers['set-cookie']);
      await http().get(`${API}/auth/me`).set('Cookie', cookie).expect(200);
    });

    it('rejects a request that tries to set its own role (mass assignment)', async () => {
      const res = await http()
        .post(`${API}/auth/register`)
        .send({ ...valid, role: UserRole.Admin })
        .expect(400);
      expect(res.body.message).toEqual(
        expect.arrayContaining(['property role should not exist']),
      );
      expect(await db.getRepository(User).count()).toBe(0);
    });

    it.each([
      ['too short', 'Ab1-short'],
      ['no digit', 'only-letters-here'],
      ['no letter', '1234567890123'],
      ['over 72 chars', `a1${'x'.repeat(71)}`],
    ])('rejects a weak password (%s)', async (_label, password) => {
      await http()
        .post(`${API}/auth/register`)
        .send({ ...valid, password })
        .expect(400);
    });

    it('rejects an invalid email', async () => {
      await http()
        .post(`${API}/auth/register`)
        .send({ ...valid, email: 'not-an-email' })
        .expect(400);
    });

    it('answers 409 for a duplicate email, even for concurrent requests', async () => {
      const results = await Promise.all([
        http().post(`${API}/auth/register`).send(valid),
        http().post(`${API}/auth/register`).send(valid),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
      expect(await db.getRepository(User).count()).toBe(1);
    });
  });

  describe('POST /auth/login', () => {
    beforeEach(() => insertUser(db, { email: 'dev@test.local' }));

    it('sets HttpOnly, SameSite=Strict cookies and returns no token in the body', async () => {
      const res = await http()
        .post(`${API}/auth/login`)
        .send({ email: 'DEV@test.local', password: PASSWORD })
        .expect(200);
      const setCookie = res.headers['set-cookie'] as unknown as string[];
      const access = setCookie.find((c) => c.startsWith('access_token='))!;
      const refresh = setCookie.find((c) => c.startsWith('refresh_token='))!;
      for (const c of [access, refresh]) {
        expect(c).toMatch(/HttpOnly/);
        expect(c).toMatch(/SameSite=Strict/);
      }
      expect(access).toMatch(/Path=\//);
      expect(refresh).toMatch(/Path=\/api\/v1\/auth/);
      expect(JSON.stringify(res.body)).not.toMatch(/token/i);
      expect(res.body.lastLoginAt).not.toBeNull();
    });

    it('gives the same 401 for a wrong password and an unknown email', async () => {
      const wrong = await http()
        .post(`${API}/auth/login`)
        .send({ email: 'dev@test.local', password: 'Wrong-pass-123' })
        .expect(401);
      const unknown = await http()
        .post(`${API}/auth/login`)
        .send({ email: 'nobody@test.local', password: 'Wrong-pass-123' })
        .expect(401);
      expect(wrong.body.message).toBe('Invalid email or password');
      expect(unknown.body.message).toBe(wrong.body.message);
    });

    it('refuses a deactivated account with the same generic message', async () => {
      await insertUser(db, { email: 'gone@test.local', isActive: false });
      const res = await http()
        .post(`${API}/auth/login`)
        .send({ email: 'gone@test.local', password: PASSWORD })
        .expect(401);
      expect(res.body.message).toBe('Invalid email or password');
    });

    it('records the login in the audit log', async () => {
      await login(app, 'dev@test.local');
      const logs = await db
        .getRepository(AuditLog)
        .findBy({ action: 'USER_LOGIN' });
      expect(logs).toHaveLength(1);
    });
  });

  describe('protected routes', () => {
    it('401 without a token', () => http().get(`${API}/auth/me`).expect(401));

    it('401 with a forged token', () =>
      http()
        .get(`${API}/auth/me`)
        .set('Authorization', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjF9.forged')
        .expect(401));

    it('accepts the access token as a Bearer header too', async () => {
      await insertUser(db, { email: 'dev@test.local' });
      const cookie = await login(app, 'dev@test.local');
      const token = cookieValue(cookie, 'access_token')!;
      await http()
        .get(`${API}/auth/me`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    });

    it('a deactivated user is locked out immediately, even with a valid token', async () => {
      const user = await insertUser(db, { email: 'dev@test.local' });
      const cookie = await login(app, 'dev@test.local');
      await db.getRepository(User).update({ id: user.id }, { isActive: false });
      await http().get(`${API}/auth/me`).set('Cookie', cookie).expect(401);
    });
  });

  describe('refresh and logout', () => {
    beforeEach(() => insertUser(db, { email: 'dev@test.local' }));

    it('rotates: new tokens issued, old refresh token revoked', async () => {
      const cookie = await login(app, 'dev@test.local');
      const res = await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .expect(200);
      const next = cookiesFrom(res.headers['set-cookie']);
      expect(cookieValue(next, 'refresh_token')).not.toBe(
        cookieValue(cookie, 'refresh_token'),
      );
      await http().get(`${API}/auth/me`).set('Cookie', next).expect(200);

      const oldId = cookieValue(cookie, 'refresh_token')!.split('.')[0];
      const old = await db
        .getRepository(RefreshToken)
        .findOneByOrFail({ id: oldId });
      expect(old.revokedAt).not.toBeNull();
      expect(old.replacedById).not.toBeNull();
    });

    it('a rotated token reused within the grace window fails without killing other sessions', async () => {
      const cookie = await login(app, 'dev@test.local');
      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .expect(200);
      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .expect(401);
      const active = await db
        .getRepository(RefreshToken)
        .createQueryBuilder('t')
        .where('t.revokedAt IS NULL')
        .getCount();
      expect(active).toBe(1);
    });

    it('reusing a logged-out token revokes every session of that user (theft detection)', async () => {
      const stolen = await login(app, 'dev@test.local');
      const otherDevice = await login(app, 'dev@test.local');
      await http().post(`${API}/auth/logout`).set('Cookie', stolen).expect(204);

      const res = await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', stolen)
        .expect(401);
      expect(res.body.message).toMatch(/revoked/i);
      const other = await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', otherDevice)
        .expect(401);
      // The victim's other device is told its session expired, not flagged as theft.
      expect(other.body.message).toMatch(/expired/i);
      expect(
        await db
          .getRepository(AuditLog)
          .countBy({ action: 'REFRESH_TOKEN_REUSE_DETECTED' }),
      ).toBe(1);
    });

    it('rejects a tampered refresh token', async () => {
      const cookie = await login(app, 'dev@test.local');
      const tampered = cookie.replace(
        /refresh_token=([^.]+)\.[^;]+/,
        'refresh_token=$1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      );
      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', tampered)
        .expect(401);
    });

    it('logout clears both cookies and revokes the session', async () => {
      const cookie = await login(app, 'dev@test.local');
      const res = await http()
        .post(`${API}/auth/logout`)
        .set('Cookie', cookie)
        .expect(204);
      const cleared = (res.headers['set-cookie'] as unknown as string[]).join(
        '\n',
      );
      expect(cleared).toMatch(/access_token=;/);
      expect(cleared).toMatch(/refresh_token=;/);
      await http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', cookie)
        .expect(401);
    });
  });
});
