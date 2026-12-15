import { execSync } from 'node:child_process';

/**
 * Before the e2e run: compile, then rebuild the TEST database from migrations,
 * so tests always run against the exact schema production gets.
 */
export default function setup() {
  const env = {
    ...process.env,
    DB_NAME: 'production_monitoring_test',
    NODE_ENV: 'test',
  };
  if (!env.DB_NAME.endsWith('_test'))
    throw new Error('Refusing to reset a non-test database');
  const run = (cmd: string) => execSync(cmd, { stdio: 'pipe', env });
  run('npx nest build');
  run(
    'node --env-file-if-exists=.env node_modules/typeorm/cli.js -d dist/database/data-source.js schema:drop',
  );
  run(
    'node --env-file-if-exists=.env node_modules/typeorm/cli.js -d dist/database/data-source.js migration:run',
  );
}
