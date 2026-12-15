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
import { HealthCheck } from '../../health-checks/health-check.entity.js';
import {
  classify,
  nextHealth,
  ServiceHealthState,
} from '../../monitoring/health-rules.js';
import { HealthStatus } from '../../services/service.entity.js';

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

    if (process.env.SEED_HISTORY !== 'false') await seedHistory(services);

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

/**
 * SYNTHETIC development history: 24 h of checks every 5 minutes for seed
 * services that have no real checks yet. Values mimic each endpoint's real
 * behaviour (ok / slow / failing). The service's status is then derived with
 * the same rules the engine uses, so the data is internally consistent.
 * Real monitoring keeps appending real results on top. Skip with SEED_HISTORY=false.
 */
async function seedHistory(
  services: ReturnType<typeof dataSource.getRepository<Service>>,
) {
  const checks = dataSource.getRepository(HealthCheck);
  const thresholds = {
    degradedMs: Number(process.env.MONITOR_DEGRADED_MS ?? 2000),
    failureThreshold: Number(process.env.MONITOR_FAILURE_THRESHOLD ?? 3),
    recoveryThreshold: Number(process.env.MONITOR_RECOVERY_THRESHOLD ?? 2),
  };
  let seed = 42; // deterministic pseudo-random, so re-seeding looks the same
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;

  for (const def of SEED_SERVICES) {
    if (!def.monitoringEnabled) continue;
    const svc = await services.findOneByOrFail({
      name: def.name,
      environment: def.environment,
    });
    if ((await checks.countBy({ serviceId: svc.id })) > 0) continue;

    let state: ServiceHealthState = {
      status: HealthStatus.Unknown,
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
    };
    const rows: Array<Partial<HealthCheck>> = [];
    const now = Date.now();
    for (let i = 288; i >= 1; i--) {
      const checkedAt = new Date(now - i * 5 * 60_000);
      const outcome = synthetic(def.url, rand, i);
      const result = classify(outcome, thresholds);
      state = nextHealth(state, result, thresholds);
      rows.push({
        serviceId: svc.id,
        checkedAt,
        result,
        statusCode: outcome.statusCode,
        responseTimeMs: outcome.responseTimeMs,
        errorMessage: outcome.error,
      });
    }
    for (let i = 0; i < rows.length; i += 100)
      await checks.insert(rows.slice(i, i + 100));
    const last = rows[rows.length - 1];
    await services.update(
      { id: svc.id },
      {
        healthStatus: state.status,
        consecutiveFailures: state.consecutiveFailures,
        consecutiveSuccesses: state.consecutiveSuccesses,
        lastCheckedAt: last.checkedAt,
        lastResponseTimeMs: last.responseTimeMs ?? null,
        nextCheckAt: null, // real monitoring takes over right away
      },
    );
    console.log(`  + 24h synthetic history for ${def.name} -> ${state.status}`);
  }
}

function synthetic(url: string, rand: () => number, i: number) {
  if (url.includes('/status/503'))
    return {
      statusCode: 503,
      responseTimeMs: 60 + Math.round(rand() * 80),
      error: null,
    };
  if (url.includes('/delay/3'))
    return {
      statusCode: 200,
      responseTimeMs: 3050 + Math.round(rand() * 400),
      error: null,
    };
  // A short outage about 9 hours ago on the connectivity probe, so charts show a real dip.
  if (url.includes('generate_204') && i >= 104 && i <= 109) {
    return {
      statusCode: null,
      responseTimeMs: null,
      error: 'Timed out after 10000 ms',
    };
  }
  const base = url.includes('httpbin') ? 380 : 90;
  return {
    statusCode: url.includes('generate_204') ? 204 : 200,
    responseTimeMs: base + Math.round(rand() * base * 0.8),
    error: null,
  };
}
