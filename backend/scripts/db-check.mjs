// Verifies MySQL connectivity with the credentials in backend/.env.
// Usage: npm run db:check   (prints server version and database name, never the password)
import mysql from 'mysql2/promise';

const { DB_HOST, DB_PORT = '3306', DB_USERNAME, DB_PASSWORD = '', DB_NAME, DB_SOCKET_PATH } = process.env;
try {
  const conn = await mysql.createConnection({
    host: DB_HOST,
    port: Number(DB_PORT),
    user: DB_USERNAME,
    password: DB_PASSWORD,
    database: DB_NAME,
    ...(DB_SOCKET_PATH ? { socketPath: DB_SOCKET_PATH } : {}),
  });
  const [rows] = await conn.query('SELECT VERSION() AS version, DATABASE() AS db');
  console.log(`MySQL OK -> server ${rows[0].version}, database "${rows[0].db}" as user "${DB_USERNAME}" via ${DB_SOCKET_PATH ? 'socket' : 'TCP'}`);
  await conn.end();
} catch (err) {
  console.error(`MySQL connection FAILED (${err.code ?? 'error'}): ${err.message}`);
  process.exit(1);
}
