// The raw data page: saved rows exactly as they are in the database, with filters.
import { queryMany } from './db';
import { periodProblem } from './period';
import { rawRows, rawSetup, SHOW, type RawFilter, type Show } from './raw-sql';
import type { RawData, RawRow } from './types';

export const PAGE_SIZE = 100;
export const CSV_LIMIT = 100_000;

export function readFilter(p: URLSearchParams): RawFilter {
  const get = (name: string) => (p.get(name) ?? '').trim();
  const filter = {
    from: get('from'), to: get('to'), product: get('product'), employee: get('employee'),
    batch: get('batch'), minKg: get('minKg'), maxKg: get('maxKg'), show: (get('show') || 'all') as Show,
  };
  const problem = periodProblem(filter.from, filter.to);
  if (problem) throw new Error(problem);
  if (filter.product && !/^\d{1,6}\|[A-Za-z]?$/.test(filter.product)) throw new Error('Unknown product.');
  if (filter.employee && !/^[\w -]{1,20}$/.test(filter.employee)) throw new Error('Unknown employee code.');
  if (filter.batch && !/^[\w .:()/&,+-]{1,40}$/.test(filter.batch)) throw new Error('Search the batch with letters, numbers, spaces and . : ( ) / - only.');
  for (const kg of [filter.minKg, filter.maxKg]) if (kg && !/^\d{1,5}(\.\d{1,3})?$/.test(kg)) throw new Error('Weights must be numbers in kg, such as 0.4');
  if (!Object.hasOwn(SHOW, filter.show)) throw new Error('Unknown choice of rows.');
  return filter;
}

type Row = Record<string, any>;
const time = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' '); // as stored in the database
const toRow = (r: Row): RawRow => ({
  id: r.row_id, weighed: time(r.weighed), saved: time(r.saved), code: r.code ?? '', product: r.product ?? '', kg: r.weight_kg,
  packKg: r.pack_kg, batch: r.batch ?? '', employee: r.employee_code ?? '', battery: r.battery, copyNo: Number(r.copy_no), timesSaved: r.times_saved,
});

async function newest(): Promise<number> {
  const [[{ upTo }]] = await queryMany('SELECT MAX(WgtAid) AS upTo FROM dbo.PrdWeightData', {}, 30_000);
  return upTo as number;
}

export async function getRawData(filter: RawFilter, page: number): Promise<RawData> {
  const started = performance.now();
  const upTo = await newest();
  const keys = Object.keys(SHOW) as Show[];
  const counts = keys.map((k) => `SUM(CASE WHEN ${SHOW[k].when} THEN 1 ELSE 0 END) AS [${k}]`).join(', ');
  const sets = (await queryMany(`${rawSetup(filter, upTo)}
SELECT ${counts} FROM #raw;
${rawRows(filter.show, `\nOFFSET ${(page - 1) * PAGE_SIZE} ROWS FETCH NEXT ${PAGE_SIZE} ROWS ONLY`)}
SELECT r.code, r.type, p.PrdName AS name
FROM (SELECT DISTINCT WgtPrdCode AS code, ISNULL(WgtPrdType, '') AS type FROM #rows) AS r
OUTER APPLY (SELECT TOP 1 PrdName FROM dbo.PrdMstB10 AS m
             WHERE CAST(m.PrdCode AS nvarchar(6)) COLLATE DATABASE_DEFAULT = r.code COLLATE DATABASE_DEFAULT
             ORDER BY CASE WHEN m.PrdActive = 'Y' THEN 0 ELSE 1 END, m.Id DESC) AS p;
SELECT DISTINCT WgtEmpCode AS code FROM #rows WHERE WgtEmpCode <> '';
DROP TABLE #rows, #raw;`, {}, 90_000)) as Row[][];
  const [[sums], rows, products, employees] = sets;
  return {
    upTo,
    page,
    pageSize: PAGE_SIZE,
    counts: Object.fromEntries(keys.map((k) => [k, sums[k] ?? 0])) as Record<Show, number>,
    rows: rows.map(toRow),
    options: {
      products: products.map((r) => ({ key: `${r.code}|${r.type}`, label: `${r.name ? `${r.name} (${r.code})` : `Product ${r.code}`}${r.type === 'F' || !r.type ? '' : ` [${r.type}]`}` })).sort((a, b) => a.label.localeCompare(b.label)),
      employees: employees.map((r) => r.code as string).sort(),
    },
    ms: Math.round(performance.now() - started),
  };
}

export async function getRawCsv(filter: RawFilter): Promise<string> {
  const upTo = await newest();
  const sets = await queryMany(`${rawSetup(filter, upTo)}
SET ROWCOUNT ${CSV_LIMIT};
${rawRows(filter.show)}
SET ROWCOUNT 0;
DROP TABLE #rows, #raw;`, {}, 90_000);
  const head = ['Row id', 'Weighed', 'Saved', 'Product code', 'Product', 'Weight kg', 'Pack kg', 'Batch', 'Employee code', 'Battery', 'Copy number', 'Times saved'];
  // A leading = + - @ would be run as a formula by a spreadsheet, so typed text gets a quote mark.
  const cell = (v: unknown) => {
    const s = v instanceof Date ? time(v) : typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '');
    return `"${s.replaceAll('"', '""')}"`;
  };
  const lines = [head, ...(sets[0] as Row[]).map((r) => Object.values(r))].map((line) => line.map(cell).join(','));
  return `﻿${lines.join('\r\n')}`;
}
