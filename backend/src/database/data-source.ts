import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { validateEnv } from '../config/env.validation.js';
import { buildTypeOrmOptions } from './typeorm.options.js';

/**
 * Used only by the TypeORM CLI (migration:generate / run / revert).
 * The npm scripts load .env with `node --env-file`, then this file validates it.
 */
// The CLI never signs tokens, so it must not require the JWT secret
// (e.g. running migrations from a laptop against the hosted database).
const env = validateEnv({
  JWT_ACCESS_SECRET: 'not-used-by-the-migration-cli-placeholder-0000',
  ...process.env,
});

export default new DataSource({
  ...buildTypeOrmOptions(env),
  entities: [`${import.meta.dirname}/../**/*.entity.js`],
});
