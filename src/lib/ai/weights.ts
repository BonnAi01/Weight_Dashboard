// Runs queries on the weights, with limits that protect the live database.
import sql from 'mssql';
import { query, queryTable } from '../db';
import type { QueryResult, WeightSummary } from '../types';
import { withSources } from './sources';
import { checkSql, QueryProblem } from './sql-guard';

export const ROW_LIMIT = 200;
const TIME_LIMIT_MS = 25_000;

/** Runs a query written by the AI. */
export async function runWeightQuery(text: string, signal: AbortSignal): Promise<QueryResult> {
  const select = checkSql(text);
  const started = performance.now();
  try {
    const { columns, rows } = await runOnSources(select, signal);
    if (columns.some((c) => !c.name)) throw new QueryProblem('Give every calculated column a name starting with x_.');
    return {
      columns: columns.map((c) => c.name),
      rows: rows.slice(0, ROW_LIMIT).map((row) => row.map((value, i) => toPlain(value, columns[i].type))),
      more: rows.length > ROW_LIMIT,
      ms: Math.round(performance.now() - started),
      runnableSql: `${READ_GENTLY}\n${fullQuery(select)};`,
    };
  } catch (err) {
    if (!(err instanceof sql.RequestError) || signal.aborted) throw err;
    if (err.code === 'ETIMEOUT') throw new QueryProblem(`The query took longer than ${TIME_LIMIT_MS / 1000} seconds and was stopped. Put fixed start and end dates on x_weighed_at, and use a shorter period.`);
    throw new QueryProblem(`The database refused the query: ${err.message}`);
  }
}

// Reading without locks and on at most two processors keeps the weighing work on this server
// from slowing down.
const READ_GENTLY = 'SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;';
const fullQuery = (select: string) => `${withSources(select)}\nOPTION (MAXDOP 2)`;

// One extra row shows whether there was more.
const runOnSources = (select: string, signal: AbortSignal) =>
  queryTable(`SET ROWCOUNT ${ROW_LIMIT + 1}; SET LOCK_TIMEOUT 5000; ${READ_GENTLY}\n${fullQuery(select)}`, { timeoutMs: TIME_LIMIT_MS, signal });

function toPlain(value: unknown, type: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  if (type === sql.BigInt) return Number(value);
  if (value instanceof Date) {
    const text = value.toISOString().replace('T', ' ');
    if (type === sql.Date) return text.slice(0, 10);
    return type === sql.Time ? text.slice(11, 19) : text.slice(0, 19); // as stored in the database
  }
  return String(value);
}

/** Live figures for the start page. */
export async function getWeightSummary(): Promise<Omit<WeightSummary, 'aiReady'>> {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // 2026-12-28
  const [[latest], [{ savedRows }], todayCount] = await Promise.all([
    // Late uploads can put old weighings last, so look for the newest one among the last 200,000 rows.
    query<{ kg: number; code: string; name: string | null; weighedAt: Date }>(`
      SELECT TOP 1 w.WgtPrdWeight AS kg, w.WgtPrdCode AS code, w.WgtCreatedOnApp AS weighedAt,
             (SELECT TOP 1 m.PrdName FROM dbo.PrdMstB10 m
              WHERE CAST(m.PrdCode AS nvarchar(6)) = w.WgtPrdCode ORDER BY m.PrdActive DESC, m.Id DESC) AS name
      FROM dbo.PrdWeightData w
      WHERE w.WgtAid > (SELECT MAX(WgtAid) - 200000 FROM dbo.PrdWeightData)
      ORDER BY w.WgtCreatedOnApp DESC, w.WgtAid DESC`),
    query<{ savedRows: string }>(`
      SELECT SUM(p.rows) AS savedRows FROM sys.partitions p
      WHERE p.object_id = OBJECT_ID('dbo.PrdWeightData') AND p.index_id IN (0, 1)`),
    runOnSources(`SELECT COUNT(*) AS x_items FROM x_weights WHERE x_weighed_at >= '${today}'`, new AbortController().signal),
  ]);
  return {
    latest: { kg: latest.kg, product: latest.name ? `${latest.name} (${latest.code})` : `Product ${latest.code}`, weighedAt: latest.weighedAt.toISOString().slice(0, 19) },
    today: Number(todayCount.rows[0][0]),
    savedRows: Number(savedRows),
  };
}
