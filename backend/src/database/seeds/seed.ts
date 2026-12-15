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
