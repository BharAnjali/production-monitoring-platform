import type { DataSourceOptions } from 'typeorm';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';
import { utcMysqlDriver } from './utc-mysql-driver.js';

type DbEnv = {
  DB_HOST: string;
  DB_PORT: number;
  DB_USERNAME: string;
  DB_PASSWORD: string;
  DB_NAME: string;
  DB_SOCKET_PATH?: string;
  DB_SSL?: boolean;
};

/**
 * Single source of truth for the MySQL connection, shared by the Nest app
 * (TypeOrmModule) and the TypeORM CLI (data-source.ts), so migrations always
 * run against exactly the same settings as the app.
 */
export function buildTypeOrmOptions(env: DbEnv): DataSourceOptions {
  return {
    type: 'mysql',
    driver: utcMysqlDriver, // every session runs in UTC (see utc-mysql-driver.ts)
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    // mysql2 ignores host/port when socketPath is set.
    ...(env.DB_SOCKET_PATH ? { socketPath: env.DB_SOCKET_PATH } : {}),
    // TLS with certificate verification (system CAs). Hosted MySQL such as
    // TiDB Cloud requires it; it also lets MySQL 8 auth work over TCP.
    ...(env.DB_SSL
      ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } }
      : {}),
    charset: 'utf8mb4',
    timezone: 'Z', // store and read every DATETIME as UTC
    // Never let TypeORM alter the schema on its own: schema changes go
    // through reviewed migration files only.
    synchronize: false,
    namingStrategy: new SnakeNamingStrategy(),
    migrations: [`${import.meta.dirname}/migrations/*.js`],
    migrationsTableName: 'typeorm_migrations',
  };
}
