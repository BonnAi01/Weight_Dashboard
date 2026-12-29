// Reads the list of tables and sample rows from the database.
import { query } from './db';
import type { Preview, Status, TableInfo } from './types';

const SECRET_COLUMN = /pwd|password|tokenkey/i; // values never leave the server

// Tables the page may open: id -> quoted name, taken from the database's own list.
// No text from the browser ever becomes part of the SQL.
// On globalThis because Next.js can load this file separately for each route.
const shared = globalThis as typeof globalThis & { tableNames?: Map<number, string> };

export async function getStatus(): Promise<Status> {
  const started = performance.now();
  const [row] = await query<{ database: string; canWrite: number }>(`
    SELECT DB_NAME() AS [database], HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'INSERT') AS canWrite`);
  return { database: row.database, canWrite: row.canWrite === 1, ms: Math.round(performance.now() - started) };
}

export async function getTables(): Promise<TableInfo[]> {
  const rows = await query<{ id: number; name: string; isView: number; fullName: string; rowCount: string | null }>(`
    SELECT o.object_id AS id, o.name, CASE o.type WHEN 'V' THEN 1 ELSE 0 END AS isView,
           QUOTENAME(s.name) + '.' + QUOTENAME(o.name) AS fullName,
           (SELECT SUM(p.rows) FROM sys.partitions p
            WHERE p.object_id = o.object_id AND p.index_id IN (0, 1)) AS [rowCount]
    FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id
    WHERE o.type IN ('U', 'V') AND o.is_ms_shipped = 0`);
  shared.tableNames = new Map(rows.map((r) => [r.id, r.fullName]));
  return rows
    .map((r) => ({ id: r.id, name: r.name, isView: r.isView === 1, rowCount: r.rowCount === null ? null : Number(r.rowCount) }))
    .sort((a, b) => (b.rowCount ?? -1) - (a.rowCount ?? -1));
}

export async function getPreview(id: number): Promise<Preview> {
  if (!shared.tableNames?.has(id)) await getTables(); // the app was restarted while the page stayed open
  const fullName = shared.tableNames?.get(id);
  if (!fullName) throw new Error('This table is no longer in the list. Click "Check again" to refresh it.');
  const rows = await query(`SELECT TOP 20 * FROM ${fullName}`);
  const columns = Object.keys(rows.columns);
  return { columns, rows: rows.map((row) => columns.map((c) => display(c, row[c]))) };
}

function display(column: string, value: unknown): string | null {
  if (value === null) return null;
  if (SECRET_COLUMN.test(column)) return '(hidden)';
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace('T', ' '); // as stored in the database
  if (Buffer.isBuffer(value)) return '(binary)';
  return String(value);
}
