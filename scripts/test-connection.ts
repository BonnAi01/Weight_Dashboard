// Checks the database connection. Run with: npm run db:test
import { close, query } from '../src/lib/db.ts';

try {
  const [info] = await query(`
    SELECT DB_NAME() AS [database],
           SUSER_SNAME() AS [login],
           CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(50)) AS serverVersion,
           (SELECT COUNT(*) FROM sys.tables) AS [tables],
           (SELECT COUNT(*) FROM sys.views) AS [views],
           HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'SELECT') AS canRead,
           HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'INSERT') AS canWrite`);
  console.log('Database connection OK');
  console.table(info);
} catch (err) {
  const { message, code } = err as Error & { code?: string };
  console.error(`Database connection FAILED: ${message}${code ? ` (${code})` : ''}`);
  process.exitCode = 1;
} finally {
  await close();
}
