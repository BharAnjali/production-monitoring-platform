import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import {
  DNS_LOOKUP,
  type DnsLookup,
} from '../src/common/url-safety/url-safety.service.js';
import { User, UserRole } from '../src/users/user.entity.js';

/** Fake DNS for e2e tests. Any *.test-public.dev name is public; some names resolve to private IPs. */
export const fakeDnsLookup: DnsLookup = async (host) => {
  const fixed: Record<string, string> = {
    'internal-looking.test-public.dev': '10.0.0.8',
    'metadata.test-public.dev': '169.254.169.254',
  };
  if (fixed[host]) return [{ address: fixed[host], family: 4 }];
  if (host.endsWith('.test-public.dev'))
    return [{ address: '93.184.216.34', family: 4 }];
  throw new Error('ENOTFOUND');
};

export const PASSWORD = 'Test-pass-2026';

export type TestAppOptions = {
  /** Replace providers, e.g. the HTTP probe with a fake. */
  overrides?: Array<{ provide: unknown; useValue: unknown }>;
};

export async function createTestApp(opts: TestAppOptions = {}): Promise<{
  app: INestApplication<App>;
  db: DataSource;
}> {
  const builder = Test.createTestingModule({
    imports: [AppModule],
  })
    // Deterministic DNS: tests never depend on the network.
    .overrideProvider(DNS_LOOKUP)
    .useValue(fakeDnsLookup);
  for (const o of opts.overrides ?? [])
    builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({
    logger: false,
  });
  configureApp(app);
  await app.init();
  const db = app.get(DataSource);
  if (!db.options.database?.toString().endsWith('_test')) {
    throw new Error('E2E tests must run against the _test database');
  }
  return { app, db };
}

/** Empties every table (FK checks off for the truncate only). */
export async function resetDb(db: DataSource) {
  const tables = [
    'audit_logs',
    'alerts',
    'incident_notes',
    'incidents',
    'health_checks',
    'services',
    'refresh_tokens',
    'users',
  ];
  await db.transaction(async (m) => {
    await m.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of tables) await m.query(`TRUNCATE TABLE \`${t}\``);
    await m.query('SET FOREIGN_KEY_CHECKS = 1');
  });
}

export async function insertUser(
  db: DataSource,
  u: { email: string; role?: UserRole; isActive?: boolean; fullName?: string },
): Promise<User> {
  const repo = db.getRepository(User);
  const { identifiers } = await repo.insert({
    email: u.email,
    fullName: u.fullName ?? 'Test User',
    role: u.role ?? UserRole.Developer,
    isActive: u.isActive ?? true,
    passwordHash: await bcrypt.hash(PASSWORD, 4),
  });
  return repo.findOneByOrFail({ id: identifiers[0].id as number });
}

/** Logs in and returns the Set-Cookie values to send on later requests. */
export async function login(
  app: INestApplication<App>,
  email: string,
  password = PASSWORD,
) {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password })
    .expect(200);
  return cookiesFrom(res.headers['set-cookie']);
}

/** Turns Set-Cookie headers into a Cookie header value (name=value; ...). */
export function cookiesFrom(setCookie: string[] | string | undefined): string {
  const list = Array.isArray(setCookie)
    ? setCookie
    : setCookie
      ? [setCookie]
      : [];
  return list
    .map((c) => c.split(';')[0])
    .filter((pair) => !pair.endsWith('=')) // cleared cookies
    .join('; ');
}

export function cookieValue(
  cookieHeader: string,
  name: string,
): string | undefined {
  return cookieHeader
    .split('; ')
    .find((p) => p.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}
