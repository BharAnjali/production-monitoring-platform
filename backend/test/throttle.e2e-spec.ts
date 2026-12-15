import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './utils.js';

describe('Rate limiting on auth endpoints (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    process.env.AUTH_THROTTLE_LIMIT = '3'; // read by the @Throttle resolver at request time
    ({ app } = await createTestApp());
  });
  afterAll(async () => {
    process.env.AUTH_THROTTLE_LIMIT = '1000';
    await app.close();
  });

  it('answers 429 with Retry-After once the per-IP login limit is exceeded', async () => {
    const attempt = () =>
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'x@test.local', password: 'Wrong-pass-123' });
    for (let i = 0; i < 3; i++) expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.body.statusCode).toBe(429);
  });

  it('does not throttle health probes', async () => {
    for (let i = 0; i < 10; i++)
      await request(app.getHttpServer()).get('/health').expect(200);
  });
});
