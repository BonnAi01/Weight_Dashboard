// All the dashboard's figures, from one pass over the weights of the chosen period.
import { sources } from './ai/sources';
import { queryMany } from './db';
import { periodProblem, shift, todayInIndia } from './period';
import type { Dashboard, DashboardFilter, ProductRow, Totals } from './types';

const DAY = 86_400_000;
const TIME_LIMIT_MS = 90_000;

export class FilterProblem extends Error {}

export function checkFilter({ from, to, product, employee }: DashboardFilter): number {
  const problem = periodProblem(from, to);
  if (problem) throw new FilterProblem(problem);
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  if (product && !/^\d{1,6}\|[A-Za-z]?$/.test(product)) throw new FilterProblem('Unknown product.');
  if (employee && !/^[\w -]{1,20}$/.test(employee)) throw new FilterProblem('Unknown employee code.');
  return days;
}

// An answer is kept for a short while, and the same question asked twice at once is read once.
// A period that includes today changes all the time, so it is kept for one minute only.
const shared = globalThis as typeof globalThis & { dashboards?: Map<string, { until: number; answer: Promise<Dashboard> }> };

export function getDashboard(filter: DashboardFilter, fresh = false): Promise<Dashboard> {
  const days = checkFilter(filter);
  const kept = (shared.dashboards ??= new Map());
  const key = JSON.stringify(filter);
  const hit = kept.get(key);
  if (hit && !fresh && hit.until > Date.now()) return hit.answer;
  const answer = read(filter, days);
  const entry = { until: Date.now() + TIME_LIMIT_MS, answer };
  kept.delete(key);
  kept.set(key, entry);
  if (kept.size > 30) kept.delete(kept.keys().next().value!);
  answer.then(
    () => { entry.until = Date.now() + (filter.to >= todayInIndia() ? 60_000 : 600_000); },
    () => { if (kept.get(key) === entry) kept.delete(key); },
  );
  return answer;
}

// Weights above 5 kg are typing or device mistakes, so they count as wrong entries only.
const VALID = 'x_weight_kg > 0 AND x_weight_kg <= 5';
const COMPARED = `${VALID} AND x_pack_kg IS NOT NULL`;
const count = (when: string) => `SUM(CASE WHEN ${when} THEN 1 ELSE 0 END)`;
const UNDER = `${count(`${COMPARED} AND x_weight_kg < x_pack_kg`)} AS under_`;
const BASE = `COUNT(*) AS items, ${count(COMPARED)} AS compared, ${UNDER}`;
const OVER = `${count(`${COMPARED} AND x_weight_kg > x_pack_kg`)} AS over_`;
const UNDER_KG = `SUM(CASE WHEN ${COMPARED} AND x_weight_kg < x_pack_kg THEN x_pack_kg - x_weight_kg END) AS underKg`;
const OVER_KG = `SUM(CASE WHEN ${COMPARED} AND x_weight_kg > x_pack_kg THEN x_weight_kg - x_pack_kg END) AS overKg`;

function statements(from: string, previousFrom: string, end: string, trendBy: 'day' | 'month'): string {
  // Only checked dates are written into the SQL; product and employee are passed as parameters.
  const period = trendBy === 'day' ? 'CONVERT(char(10), x_weighed_at, 23)' : 'CONVERT(char(7), x_weighed_at, 23)';
  const d = sources(true); // the dashboard stays on this PC, so it always has the employee codes
  return `
SET NOCOUNT ON; SET LOCK_TIMEOUT 5000; SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;

-- only rows saved so far, so that the queries shown on the page give the same figures later
DECLARE @upTo int = (SELECT MAX(WgtAid) FROM dbo.PrdWeightData);

WITH ${d}
SELECT * INTO #s FROM x_saved_rows
WHERE x_weighed_at >= '${previousFrom}' AND x_weighed_at < '${end}' AND x_row_number <= @upTo OPTION (MAXDOP 2);

WITH ${d}
SELECT * INTO #p FROM x_products;

SELECT s.*, p.x_product_name, p.x_pack_kg, p.x_standard_kg,
       CASE WHEN s.x_weighed_at >= '${from}' THEN 1 ELSE 0 END AS x_now
INTO #w
FROM #s AS s LEFT JOIN #p AS p ON p.x_product_code = s.x_product_code AND p.x_product_type = s.x_product_type;

SELECT @upTo AS upTo;
-- 0, 1: what can be chosen (before the product and employee filters)
SELECT x_product_code AS code, ISNULL(x_product_type, '') AS type, MAX(x_product_name) AS name
FROM #w WHERE x_now = 1 AND x_save_place = 1 GROUP BY x_product_code, ISNULL(x_product_type, '');
SELECT DISTINCT ISNULL(x_employee_code, '') AS code FROM #w WHERE x_now = 1 AND x_save_place = 1;

DELETE FROM #w WHERE (@code IS NOT NULL AND (ISNULL(x_product_code, '') <> @code OR ISNULL(x_product_type, '') <> @type))
                  OR (@employee IS NOT NULL AND ISNULL(x_employee_code, '') <> @employee);

-- 2: totals of this period and the one before
SELECT x_now AS now_, ${count('x_save_place = 1')} AS items,
       ${count(`x_save_place = 1 AND ${COMPARED}`)} AS compared,
       ${count(`x_save_place = 1 AND ${COMPARED} AND x_weight_kg < x_pack_kg`)} AS under_,
       ${count(`x_save_place = 1 AND ${VALID} AND x_weight_kg < x_standard_kg`)} AS belowTarget,
       ${count(`x_save_place = 1 AND ${COMPARED} AND x_weight_kg > x_pack_kg`)} AS over_,
       SUM(CASE WHEN x_save_place = 1 AND ${COMPARED} AND x_weight_kg < x_pack_kg THEN x_pack_kg - x_weight_kg END) AS underKg,
       SUM(CASE WHEN x_save_place = 1 AND ${COMPARED} AND x_weight_kg > x_pack_kg THEN x_weight_kg - x_pack_kg END) AS overKg,
       COUNT(DISTINCT CASE WHEN x_save_place = 1 THEN x_product_code END) AS products,
       COUNT(DISTINCT CASE WHEN x_save_place = 1 THEN NULLIF(x_employee_code, '') END) AS employees
FROM #w GROUP BY x_now;

DELETE FROM #w WHERE x_now = 0 OR x_save_place > 1;

-- 3: over time
SELECT ${period} AS period, ${BASE}, AVG(CASE WHEN ${COMPARED} THEN (x_weight_kg - x_pack_kg) * 1000 END) AS extraG
FROM #w GROUP BY ${period};
-- 4: weekday and hour
SELECT DATEDIFF(day, '19000101', x_weighed_at) % 7 AS weekday, DATEPART(hour, x_weighed_at) AS hour, ${BASE}
FROM #w GROUP BY DATEDIFF(day, '19000101', x_weighed_at) % 7, DATEPART(hour, x_weighed_at);
-- 5: grams above or below the pack size
SELECT x_b.fromG, COUNT(*) AS items FROM #w
CROSS APPLY (SELECT CASE WHEN g < -60 THEN -65 WHEN g >= 150 THEN 150 ELSE CAST(FLOOR(g / 5) * 5 AS int) END AS fromG
             FROM (SELECT (x_weight_kg - x_pack_kg) * 1000 AS g) AS x_g) AS x_b
WHERE ${COMPARED} GROUP BY x_b.fromG;
-- 6: products
SELECT x_product_code AS code, ISNULL(x_product_type, '') AS type, MAX(x_product_name) AS name,
       MAX(x_pack_kg) AS packKg, MAX(x_standard_kg) AS targetKg, ${BASE},
       AVG(CASE WHEN ${VALID} THEN x_weight_kg END) AS averageKg,
       MIN(CASE WHEN ${VALID} THEN x_weight_kg END) AS minKg, MAX(CASE WHEN ${VALID} THEN x_weight_kg END) AS maxKg,
       STDEV(CASE WHEN ${VALID} THEN x_weight_kg * 1000 END) AS spreadG,
       ${count(`${VALID} AND x_weight_kg < x_standard_kg`)} AS belowTarget, ${OVER}, ${UNDER_KG}, ${OVER_KG}, ${count(`NOT (${VALID})`)} AS wrong
FROM #w GROUP BY x_product_code, ISNULL(x_product_type, '');
-- 7: employee codes
SELECT ISNULL(x_employee_code, '') AS code, ${BASE}, COUNT(DISTINCT x_product_code) AS products,
       COUNT(DISTINCT CAST(x_weighed_at AS date)) AS days, MIN(x_weighed_at) AS first, MAX(x_weighed_at) AS last,
       ${count(`NOT (${VALID})`)} AS wrong
FROM #w GROUP BY ISNULL(x_employee_code, '');
-- 8: the largest batches
SELECT TOP 100 x_batch AS batch, x_product_code AS code, MAX(x_product_name) AS name, ${BASE},
       AVG(CASE WHEN ${VALID} THEN x_weight_kg END) AS averageKg, MIN(x_weighed_at) AS first, MAX(x_weighed_at) AS last
FROM #w WHERE x_batch <> '' GROUP BY x_batch, x_product_code ORDER BY COUNT(*) DESC, x_batch, x_product_code;
-- 9: how long after weighing the row was saved
SELECT x_d.step, COUNT(*) AS items FROM #w
CROSS APPLY (SELECT DATEDIFF(minute, x_weighed_at, x_saved_at) AS m) AS x_m
CROSS APPLY (SELECT CASE WHEN x_m.m <= 1 THEN 0 WHEN x_m.m <= 60 THEN 1 WHEN x_m.m <= 1440 THEN 2 ELSE 3 END AS step) AS x_d
GROUP BY x_d.step;
-- 10: battery of the device
SELECT x_b.step, COUNT(*) AS items FROM #w
CROSS APPLY (SELECT CASE WHEN x_battery_percent <= 20 THEN 0 ELSE (x_battery_percent - 1) / 20 END AS step) AS x_b
WHERE x_battery_percent BETWEEN 0 AND 100 GROUP BY x_b.step;
-- 11: newest wrong entries
SELECT TOP 100 x_weighed_at AS at, x_product_code AS code, x_product_name AS name, x_weight_kg AS kg, x_batch AS batch, x_employee_code AS employee
FROM #w WHERE NOT (${VALID}) ORDER BY x_weighed_at DESC, x_row_number DESC;
-- 12: newest weighings
SELECT TOP 50 x_weighed_at AS at, x_product_code AS code, x_product_name AS name, x_weight_kg AS kg, x_pack_kg AS packKg, x_batch AS batch, x_employee_code AS employee
FROM #w ORDER BY x_weighed_at DESC, x_row_number DESC;

DROP TABLE #s, #p, #w;`;
}

type Row = Record<string, any>;
const time = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' '); // as stored in the database
const label = (r: Row) => (r.name ? `${r.name} (${r.code})` : `Product ${r.code ?? '?'}`);

function totals(r: Row | undefined): Totals {
  return {
    items: r?.items ?? 0, compared: r?.compared ?? 0, under: r?.under_ ?? 0, over: r?.over_ ?? 0,
    underKg: r?.underKg ?? 0, overKg: r?.overKg ?? 0, belowTarget: r?.belowTarget ?? 0,
    products: r?.products ?? 0, employees: r?.employees ?? 0,
  };
}

/** Every day (or month) of the period, so that days without weighings show as gaps. */
function periods(from: string, to: string, by: 'day' | 'month'): string[] {
  const all: string[] = [];
  const last = to < todayInIndia() ? to : todayInIndia();
  for (let d = from; d <= last; d = shift(d, 1)) all.push(by === 'day' ? d : d.slice(0, 7));
  return [...new Set(all)];
}

async function read(filter: DashboardFilter, days: number): Promise<Dashboard> {
  const started = performance.now();
  const { from, to, product, employee } = filter;
  const trendBy = days > 92 ? 'month' : 'day';
  const [code, type] = product ? product.split('|') : [null, null];
  const sets = await queryMany(statements(from, shift(from, -days), shift(to, 1), trendBy), { code, type, employee: employee || null }, TIME_LIMIT_MS);
  const [[{ upTo }], productList, employeeList, sums, trend, hours, spread, products, employees, batches, delays, battery, wrong, recent] = sets as Row[][];
  const byPeriod = new Map(trend.map((r) => [r.period, r]));
  const entry = (r: Row) => ({ at: time(r.at), product: label(r), kg: r.kg, batch: r.batch ?? '', employee: r.employee ?? '' });

  return {
    filter,
    days,
    upTo,
    current: totals(sums.find((r) => r.now_ === 1)),
    previous: totals(sums.find((r) => r.now_ === 0)),
    trendBy,
    trend: periods(from, to, trendBy).map((period) => {
      const r = byPeriod.get(period);
      return { period, items: r?.items ?? 0, compared: r?.compared ?? 0, under: r?.under_ ?? 0, extraG: r?.extraG ?? null };
    }),
    hours: hours.map((r) => ({ weekday: r.weekday, hour: r.hour, items: r.items, compared: r.compared, under: r.under_ })),
    spread: spread.map((r) => ({ fromG: r.fromG, items: r.items })),
    products: products.map((r): ProductRow => ({
      key: `${r.code}|${r.type}`, code: r.code, type: r.type, name: r.name ?? '', packKg: r.packKg, targetKg: r.targetKg,
      items: r.items, averageKg: r.averageKg, minKg: r.minKg, maxKg: r.maxKg, spreadG: r.spreadG,
      compared: r.compared, under: r.under_, belowTarget: r.belowTarget, over: r.over_, underKg: r.underKg ?? 0, overKg: r.overKg ?? 0, wrong: r.wrong,
    })).sort((a, b) => b.items - a.items),
    employees: employees.map((r) => ({
      code: r.code, items: r.items, compared: r.compared, under: r.under_, products: r.products, days: r.days,
      first: time(r.first), last: time(r.last), wrong: r.wrong,
    })).sort((a, b) => b.items - a.items),
    batches: batches.map((r) => ({
      batch: r.batch, product: label(r), items: r.items, averageKg: r.averageKg, compared: r.compared, under: r.under_,
      first: time(r.first), last: time(r.last),
    })),
    delays: delays.map((r) => ({ step: r.step, items: r.items })),
    battery: battery.map((r) => ({ step: r.step, items: r.items })),
    wrongEntries: wrong.map(entry),
    recent: recent.map((r) => ({ ...entry(r), packKg: r.packKg })),
    options: {
      products: productList.map((r) => ({ key: `${r.code}|${r.type}`, label: `${label(r)}${r.type === 'F' || !r.type ? '' : ` [${r.type}]`}` })).sort((a, b) => a.label.localeCompare(b.label)),
      employees: employeeList.map((r) => r.code as string).filter(Boolean).sort(),
    },
    ms: Math.round(performance.now() - started),
    madeAt: new Date().toISOString(),
  };
}
