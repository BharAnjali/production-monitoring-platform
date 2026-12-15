/**
 * Development seed data. Usage: npm run seed
 *
 * - Refuses to run when NODE_ENV=production.
 * - Idempotent: existing rows (matched by email) are left untouched, so
 *   re-running never overwrites passwords or roles you changed.
 * - Later phases extend this with services, health checks and incidents.
 */
import bcrypt from 'bcrypt';
import dataSource from '../data-source.js';
import {
  Service,
  ServiceEnvironment as Env,
} from '../../services/service.entity.js';
import { User, UserRole } from '../../users/user.entity.js';

const SEED_USERS: Array<Pick<User, 'email' | 'fullName' | 'role'>> = [
  { email: 'admin@pmp.local', fullName: 'Asha Admin', role: UserRole.Admin },
  { email: 'dev@pmp.local', fullName: 'Dev Kumar', role: UserRole.Developer },
  {
    email: 'oncall@pmp.local',
    fullName: 'Neha Oncall',
    role: UserRole.Developer,
  },
];

/**
 * Real, public endpoints made for testing, so the monitor (Phase 4) has live
 * targets with predictable behaviour: OK, slow, and failing. Health stays
 * UNKNOWN until real checks run; nothing here pretends to be a check result.
 */
const SEED_SERVICES: Array<
  Pick<
    Service,
    'name' | 'description' | 'environment' | 'url' | 'monitoringEnabled'
  >
> = [
  {
    name: 'public-website',
    description: 'Marketing site front page',
    environment: Env.Production,
    url: 'https://example.com/',
    monitoringEnabled: true,
  },
  {
    name: 'connectivity-probe',
    description: 'Returns 204 when outbound internet works',
    environment: Env.Production,
    url: 'https://www.google.com/generate_204',
    monitoringEnabled: true,
  },
  {
    name: 'echo-ok',
    description: 'Always answers 200',
    environment: Env.Staging,
    url: 'https://httpbin.org/status/200',
    monitoringEnabled: true,
  },
  {
    name: 'echo-slow',
    description: 'Answers after 3 seconds: expect DEGRADED',
    environment: Env.Staging,
    url: 'https://httpbin.org/delay/3',
    monitoringEnabled: true,
  },
  {
    name: 'echo-failing',
    description: 'Always answers 503: expect an incident',
    environment: Env.Development,
    url: 'https://httpbin.org/status/503',
    monitoringEnabled: true,
  },
  {
    name: 'edge-trace',
    description: 'Paused example',
    environment: Env.Development,
    url: 'https://www.cloudflare.com/cdn-cgi/trace',
    monitoringEnabled: false,
  },
];

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed: NODE_ENV is production.');
  }
  const password = process.env.SEED_DEFAULT_PASSWORD;
  if (!password || password.length < 10) {
    throw new Error(
      'Set SEED_DEFAULT_PASSWORD (10+ characters) in backend/.env first.',
    );
  }

  await dataSource.initialize();
  try {
    const users = dataSource.getRepository(User);
    const hash = await bcrypt.hash(
      password,
      Number(process.env.BCRYPT_ROUNDS ?? 12),
    );
    for (const u of SEED_USERS) {
      const exists = await users.existsBy({ email: u.email });
      if (exists) {
        console.log(`  = ${u.email} (exists, unchanged)`);
        continue;
      }
      await users.insert({ ...u, passwordHash: hash });
      console.log(`  + ${u.email} (${u.role})`);
    }

    const services = dataSource.getRepository(Service);
    const admin = await users.findOneByOrFail({ email: 'admin@pmp.local' });
    for (const s of SEED_SERVICES) {
      if (
        await services.existsBy({ name: s.name, environment: s.environment })
      ) {
        console.log(`  = service ${s.name} (exists, unchanged)`);
        continue;
      }
      await services.insert({ ...s, createdById: admin.id });
      console.log(`  + service ${s.name} (${s.environment})`);
    }

    console.log(
      'Seed complete. Password: SEED_DEFAULT_PASSWORD in backend/.env',
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((err: unknown) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
