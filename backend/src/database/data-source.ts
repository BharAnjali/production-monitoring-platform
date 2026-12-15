import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { validateEnv } from '../config/env.validation.js';
import { buildTypeOrmOptions } from './typeorm.options.js';

/**
 * Used only by the TypeORM CLI (migration:generate / run / revert).
 * The npm scripts load .env with `node --env-file`, then this file validates it.
 */
const env = validateEnv(process.env);

export default new DataSource({
  ...buildTypeOrmOptions(env),
  entities: [`${import.meta.dirname}/../**/*.entity.js`],
});
