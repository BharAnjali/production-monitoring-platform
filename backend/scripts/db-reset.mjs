// Rebuilds the DEVELOPMENT database: drop all tables, run migrations, seed.
// Usage: npm run db:reset -- --confirm <database-name>
// Guards: refuses NODE_ENV=production, and needs the exact database name,
// so it cannot wipe the wrong database by accident.
import { execSync } from 'node:child_process';

const db = process.env.DB_NAME;
const confirm = process.argv[process.argv.indexOf('--confirm') + 1];

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing: NODE_ENV is production.');
  process.exit(1);
}
if (!process.argv.includes('--confirm') || confirm !== db) {
  console.error(`This deletes ALL data in "${db}". Re-run with: npm run db:reset -- --confirm ${db}`);
  process.exit(1);
}

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
console.log(`Resetting database "${db}"...`);
run('npx nest build');
run('node --env-file-if-exists=.env node_modules/typeorm/cli.js -d dist/database/data-source.js schema:drop');
run('node --env-file-if-exists=.env node_modules/typeorm/cli.js -d dist/database/data-source.js migration:run');
run('node --env-file-if-exists=.env dist/database/seeds/seed.js');
console.log('Done. Restart the backend if it was running, so in-memory state starts clean.');
