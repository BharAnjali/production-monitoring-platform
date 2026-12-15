/**
 * Sets up the PUBLIC DEMO on a hosted database (allowed in production):
 * - one read-only demo account (DEMO_USER_EMAIL / DEMO_USER_PASSWORD). Its
 *   email must also be listed in DEMO_READONLY_EMAILS on the backend, so it
 *   can look at everything and change nothing;
 * - the demo services (public test endpoints).
 * No synthetic history: on the hosted demo every check shown is real.
 *
 *   npm run seed:demo -- --confirm
 */
import bcrypt from 'bcrypt';
import dataSource from '../data-source.js';
import { Service } from '../../services/service.entity.js';
import { User, UserRole } from '../../users/user.entity.js';
import { SEED_SERVICES } from './demo-data.js';

async function main() {
  if (!process.argv.includes('--confirm')) {
    throw new Error(
      'This writes demo data to the configured database. Re-run with --confirm',
    );
  }
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_USER_PASSWORD ?? '';
  if (!email || password.length < 10) {
    throw new Error(
      'Set DEMO_USER_EMAIL and DEMO_USER_PASSWORD (10+ characters)',
    );
  }
  const readOnly = (process.env.DEMO_READONLY_EMAILS ?? '')
    .toLowerCase()
    .split(',')
    .map((e) => e.trim());
  if (!readOnly.includes(email)) {
    throw new Error(
      `Add ${email} to DEMO_READONLY_EMAILS first, or the public demo account could change data`,
    );
  }

  await dataSource.initialize();
  try {
    const users = dataSource.getRepository(User);
    if (await users.existsBy({ email })) {
      console.log(`  = ${email} (exists, unchanged)`);
    } else {
      await users.insert({
        email,
        fullName: 'Demo Visitor',
        role: UserRole.Developer,
        passwordHash: await bcrypt.hash(
          password,
          Number(process.env.BCRYPT_ROUNDS ?? 12),
        ),
      });
      console.log(`  + ${email} (read-only demo account)`);
    }
    const admin = await users.findOne({
      where: { role: UserRole.Admin },
      order: { id: 'ASC' },
    });
    const services = dataSource.getRepository(Service);
    for (const s of SEED_SERVICES) {
      if (await services.existsBy({ name: s.name, environment: s.environment }))
        continue;
      await services.insert({ ...s, createdById: admin?.id ?? null });
      console.log(`  + service ${s.name}`);
    }
    console.log('Demo seed complete.');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((err: unknown) => {
  console.error('Demo seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
