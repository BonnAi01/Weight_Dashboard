// Shared SQL Server connection for the whole app. Server code only.
//
//   import { query } from '@/lib/db';
//   const rows = await query('SELECT * FROM dbo.SomeTable WHERE Code = @code', { code: 'A1' });
//
// Always pass values as parameters (@code), never by joining them into the SQL text.
import sql from 'mssql';

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing setting ${name}. Copy .env.example to .env and fill it in.`);
  return value;
}

function createPool(): sql.ConnectionPool {
  const pool = new sql.ConnectionPool({
    server: setting('DB_SERVER'),
    port: Number(setting('DB_PORT')),
    database: setting('DB_NAME'),
    user: setting('DB_USER'),
    password: setting('DB_PASSWORD'),
    connectionTimeout: 20_000,
    requestTimeout: 30_000,
    pool: { min: 0, max: 10, idleTimeoutMillis: 30_000 },
    options: {
      encrypt: true,
      // The server uses a self-signed certificate, so traffic is encrypted but the server's
      // identity is not checked. Set to false once it has a certificate from a trusted authority.
      trustServerCertificate: true,
      appName: 'connectivity',
    },
  });
  pool.on('error', (err: Error) => console.error('SQL pool error:', err.message));
  return pool;
}

// Kept on globalThis so every route, and every hot reload in development, shares one pool.
const shared = globalThis as typeof globalThis & { dbPool?: sql.ConnectionPool };

async function newRequest(options?: { requestTimeout: number }): Promise<sql.Request> {
  const pool = (shared.dbPool ??= createPool());
  await pool.connect(); // returns at once if already connected, tries again if it failed before
  // mssql accepts options here, but its type definitions don't list them yet.
  return (pool as unknown as { request(o?: object): sql.Request }).request(options);
}

export async function query<T = Record<string, unknown>>(
  text: string,
  params: Record<string, unknown> = {},
): Promise<sql.IRecordSet<T>> {
  const request = await newRequest();
  for (const [name, value] of Object.entries(params)) request.input(name, value);
  const result = await request.query<T>(text);
  return result.recordset;
}

/** Runs a query with its own time limit and returns plain rows. It can be cancelled with `signal`. */
export async function queryTable(
  text: string,
  { timeoutMs, signal }: { timeoutMs: number; signal: AbortSignal },
): Promise<{ columns: { name: string; type: unknown }[]; rows: unknown[][] }> {
  const request = await newRequest({ requestTimeout: timeoutMs });
  request.arrayRowMode = true;
  signal.throwIfAborted();
  const cancel = () => request.cancel();
  signal.addEventListener('abort', cancel);
  try {
    const result = (await request.query(text)) as unknown as { recordset: unknown[][]; columns: { name: string; type: unknown }[][] };
    return { columns: result.columns[0], rows: result.recordset };
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export async function close(): Promise<void> {
  await shared.dbPool?.close();
}

/** Runs a batch that returns several results, with its own time limit. */
export async function queryMany(
  text: string,
  params: Record<string, unknown>,
  timeoutMs: number,
): Promise<Record<string, unknown>[][]> {
  const request = await newRequest({ requestTimeout: timeoutMs });
  for (const [name, value] of Object.entries(params)) request.input(name, sql.NVarChar(20), value);
  const result = await request.query(text);
  return result.recordsets as unknown as Record<string, unknown>[][];
}
