import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { createTestApp } from './utils.js';

describe('Health probes (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    ({ app } = await createTestApp());
  });
  afterAll(() => app.close());

  it('GET /health -> 200 without authentication', () =>
    request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect((res) => expect(res.body.status).toBe('ok')));

  it('GET /ready -> 200 with database up', () =>
    request(app.getHttpServer())
      .get('/ready')
      .expect(200)
      .expect((res) => expect(res.body.database.up).toBe(true)));

  it('database sessions run in UTC, so DB-defaulted timestamps are correct', async () => {
    const db = app.get(DataSource);
    const [row] = await db.query(
      'SELECT @@session.time_zone AS tz, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()) AS drift',
    );
    expect(row.tz).toBe('+00:00');
    expect(Number(row.drift)).toBe(0);
    const [{ at }] = await db.query('SELECT CURRENT_TIMESTAMP(3) AS at');
    expect(Math.abs((at as Date).getTime() - Date.now())).toBeLessThan(5000);
  });

  it('unknown routes answer the standard error shape', () =>
    request(app.getHttpServer())
      .get('/api/v1/does-not-exist')
      .expect(404) // Nest resolves routes before guards run
      .expect((res) =>
        expect(Object.keys(res.body).sort()).toEqual(
          ['error', 'message', 'path', 'statusCode', 'timestamp'].sort(),
        ),
      ));
});
