/**
 * Creates the first ADMIN on any database, including production (the dev
 * seed refuses production). Run it from your machine with the hosted
 * database's settings in the environment.
 *
 *   ADMIN_PASSWORD='...' npm run user:create-admin -- --email you@example.com --name "Your Name"
 *
 * The password comes from the environment (never from the command line, which
 * ends up in shell history) and must pass the app's password policy.
 */
import bcrypt from 'bcrypt';
import dataSource from '../data-source.js';
import { User, UserRole } from '../../users/user.entity.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg('email')?.trim().toLowerCase();
  const fullName = arg('name')?.trim();
  const password = process.env.ADMIN_PASSWORD ?? '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error('Pass --email with a valid address');
  if (!fullName || fullName.length < 2)
    throw new Error('Pass --name "Full Name"');
  if (
    password.length < 10 ||
    password.length > 72 ||
    !/[A-Za-z]/.test(password) ||
    !/\d/.test(password)
  ) {
    throw new Error(
      'Set ADMIN_PASSWORD: 10-72 characters with at least one letter and one digit',
    );
  }

  await dataSource.initialize();
  try {
    const users = dataSource.getRepository(User);
    if (await users.existsBy({ email }))
      throw new Error(`A user with email ${email} already exists`);
    await users.insert({
      email,
      fullName,
      role: UserRole.Admin,
      passwordHash: await bcrypt.hash(
        password,
        Number(process.env.BCRYPT_ROUNDS ?? 12),
      ),
    });
    console.log(`Admin ${email} created.`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((err: unknown) => {
  console.error(
    'create-admin failed:',
    err instanceof Error ? err.message : err,
  );
  process.exit(1);
});
