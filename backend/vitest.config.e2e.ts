import { defineConfig } from 'vitest/config';

/**
 * E2E tests run the real app against a separate MySQL database. Values here
 * override backend/.env (process env wins over the .env file), so the dev
 * database is never touched.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false, // files share one database
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DB_NAME: 'production_monitoring_test',
      BCRYPT_ROUNDS: '4', // fast hashing in tests only
      MONITOR_ENABLED: 'false', // tests trigger runs explicitly
      MONITOR_FAILURE_THRESHOLD: '3',
      MONITOR_RECOVERY_THRESHOLD: '2',
      MONITOR_DEGRADED_MS: '2000',
      MONITOR_INTERVAL_SECONDS: '60',
      AUTH_THROTTLE_LIMIT: '1000',
      GLOBAL_THROTTLE_LIMIT: '10000',
      ALLOW_REGISTRATION: 'true',
    },
  },
});
