import mysql from 'mysql2';

type PoolConnection = { query: (sql: string) => unknown };
type Pool = {
  on: (event: 'connection', cb: (c: PoolConnection) => void) => void;
};

/**
 * mysql2, with every pooled connection switched to UTC the moment it is
 * created, before it runs any query.
 *
 * Why: DB-side defaults such as `created_at DEFAULT CURRENT_TIMESTAMP(6)` and
 * `ON UPDATE CURRENT_TIMESTAMP` use the SESSION time zone. If the server runs
 * in local time (IST on the dev machine) while the app reads DATETIMEs as UTC
 * (`timezone: 'Z'`), those columns come back hours in the future. Setting the
 * session to UTC makes the app correct whatever the server's own zone is,
 * without touching global MySQL settings shared with other applications.
 */
export const utcMysqlDriver: Record<string, unknown> = {
  ...mysql,
  createPool(config: unknown) {
    const pool = (mysql.createPool as (c: unknown) => Pool)(config);
    // Commands on one connection run in order, so this SET precedes every query.
    pool.on('connection', (connection) => {
      connection.query("SET time_zone = '+00:00'");
    });
    return pool;
  },
};
