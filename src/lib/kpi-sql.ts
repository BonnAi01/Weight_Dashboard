// The SQL that the dashboard shows under each figure, to run in SQL Server and get the same result.
// It reads the tables directly, so anyone can check it. It follows the same rules as dashboard.ts:
// change the two together.

export type KpiSqlInput = {
  from: string; to: string; // inclusive
  product: string; employee: string; // '' means all
  upTo: number; // the last row saved when the dashboard was read
  byMonth: boolean;
};

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;

function setup({ from, to, product, employee, upTo }: KpiSqlInput): string {
  const [code, type] = product.split('|');
  const only = [
    product && `  AND WgtPrdCode = ${quote(code)} AND ISNULL(WgtPrdType, '') = ${quote(type)}   -- the chosen product\n`,
    employee && `  AND WgtEmpCode = ${quote(employee)}   -- the chosen employee code\n`,
  ].join('');
  // left out if the page holds figures without it: the query must still run
  const savedBy = Number.isInteger(upTo) ? `  AND WgtAid <= ${upTo}   -- rows saved up to when the dashboard was read\n` : '';
  return `SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;   -- do not block the weighing work

DECLARE @from date = '${from}';
DECLARE @to   date = '${to}';   -- this day is included

DECLARE @end    date = DATEADD(day, 1, @to);
DECLARE @before date = DATEADD(day, -DATEDIFF(day, @from, @end), @from);  -- same length, just before

IF OBJECT_ID('tempdb..#rows')  IS NOT NULL DROP TABLE #rows;
IF OBJECT_ID('tempdb..#items') IS NOT NULL DROP TABLE #items;

-- every saved row of both periods; copy_no = 1 is the first save, higher numbers are repeat copies
SELECT WgtAid, WgtEmpCode, WgtPrdCode, WgtPrdType, WgtPrdBatch, WgtPrdWeight, WgtCreatedOnApp, WgtCreatedOn, BtryPer,
       CASE WHEN WgtCreatedOnApp >= @from THEN 'chosen' ELSE 'before' END AS period,
       RANK() OVER (PARTITION BY WgtCreatedOnApp, WgtPrdCode, WgtPrdWeight, WgtPrdBatch, WgtEmpCode
                    -- before Feb 2022 a whole batch often had one time: only later saves are copies
                    ORDER BY CASE WHEN WgtCreatedOnApp >= '2022-02-01' THEN WgtAid
                                  ELSE DATEDIFF(minute, '2018-01-01', WgtCreatedOn) END) AS copy_no
INTO #rows
FROM dbo.PrdWeightData
WHERE WgtCreatedOnApp >= @before AND WgtCreatedOnApp < @end
${savedBy}${only}OPTION (MAXDOP 2);

-- the items: copies removed, with product name, pack size and target weight
SELECT r.*, p.PrdName, p.pack_kg, p.target_kg,
       CASE WHEN r.WgtPrdWeight > 0 AND r.WgtPrdWeight <= 5 THEN 1 ELSE 0 END AS ok,   -- else a wrong entry
       CASE WHEN r.WgtPrdWeight > 0 AND r.WgtPrdWeight <= 5 AND p.pack_kg IS NOT NULL THEN 1 ELSE 0 END AS compared
INTO #items
FROM #rows AS r
LEFT JOIN (SELECT CAST(PrdCode AS nvarchar(6)) AS code, PrdType, PrdName,
                  CASE WHEN Prd1KgGEq > 0 AND Prd1KgGEq <= 5 THEN Prd1KgGEq END AS pack_kg,
                  CASE WHEN ThWeight  > 0 AND ThWeight  <= 5 THEN ThWeight  END AS target_kg,
                  -- a few products are listed twice: the active one, then the newest, is used
                  ROW_NUMBER() OVER (PARTITION BY PrdCode, PrdType
                                     ORDER BY CASE WHEN PrdActive = 'Y' THEN 0 ELSE 1 END, Id DESC) AS place
           FROM dbo.PrdMstB10) AS p
       ON p.code = r.WgtPrdCode AND p.PrdType = r.WgtPrdType AND p.place = 1
WHERE r.copy_no = 1;`;
}

const UNDER_PCT = `CAST(100.0 * SUM(CASE WHEN compared = 1 AND WgtPrdWeight < pack_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS under_pct`;
const HOUR = 'DATEPART(hour, WgtCreatedOnApp)';
const ENTRY = `WgtCreatedOnApp AS weighed, WgtPrdCode AS code, PrdName AS product, WgtPrdWeight AS weight_kg,
       WgtPrdBatch AS batch, WgtEmpCode AS employee_code`;

/** One chart line per day, or per month for long periods. */
function overTime(byMonth: boolean, figures: string): string {
  const period = byMonth ? 'CONVERT(char(7), WgtCreatedOnApp, 23)' : 'CAST(WgtCreatedOnApp AS date)';
  return `SELECT ${period} AS ${byMonth ? 'month' : 'day'},
       ${figures}
FROM #items WHERE period = 'chosen'
GROUP BY ${period}
ORDER BY ${period};`;
}

const QUERIES = {
  items: () => `SELECT period, COUNT(*) AS items_weighed FROM #items GROUP BY period;`,
  under: () => `SELECT period,
       SUM(CASE WHEN WgtPrdWeight < pack_kg THEN 1 ELSE 0 END) AS underweight_items,
       SUM(CASE WHEN WgtPrdWeight < pack_kg THEN pack_kg - WgtPrdWeight ELSE 0 END) AS kg_short,
       CAST(100.0 * SUM(CASE WHEN WgtPrdWeight < pack_kg THEN 1 ELSE 0 END) / COUNT(*) AS decimal(5,1)) AS under_pct
FROM #items WHERE compared = 1 GROUP BY period;`,
  over: () => `SELECT period,
       SUM(CASE WHEN WgtPrdWeight > pack_kg THEN 1 ELSE 0 END) AS overweight_items,
       SUM(CASE WHEN WgtPrdWeight > pack_kg THEN WgtPrdWeight - pack_kg ELSE 0 END) AS kg_extra,
       CAST(100.0 * SUM(CASE WHEN WgtPrdWeight > pack_kg THEN 1 ELSE 0 END) / COUNT(*) AS decimal(5,1)) AS over_pct
FROM #items WHERE compared = 1 GROUP BY period;`,
  belowTarget: () => `SELECT period,
       SUM(CASE WHEN WgtPrdWeight < target_kg THEN 1 ELSE 0 END) AS below_target_items,
       SUM(compared) AS compared_items,
       CAST(100.0 * SUM(CASE WHEN WgtPrdWeight < target_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS below_target_pct
FROM #items WHERE ok = 1 GROUP BY period;`,
  products: () => `SELECT period,
       COUNT(DISTINCT WgtPrdCode) AS products,
       COUNT(DISTINCT NULLIF(WgtEmpCode, '')) AS employee_codes
FROM #items GROUP BY period;`,
  trendItems: (i) => overTime(i.byMonth, 'COUNT(*) AS items'),
  trendUnder: (i) => overTime(i.byMonth, UNDER_PCT),
  trendGrams: (i) => overTime(i.byMonth, 'CAST(AVG(CASE WHEN compared = 1 THEN (WgtPrdWeight - pack_kg) * 1000 END) AS decimal(9,1)) AS avg_grams_over'),
  spread: () => `-- from_g -65 means more than 60 g under, 150 means 150 g or more over
SELECT b.from_g, COUNT(*) AS items
FROM #items AS i
CROSS APPLY (SELECT (i.WgtPrdWeight - i.pack_kg) * 1000 AS g) AS x
CROSS APPLY (SELECT CASE WHEN x.g < -60 THEN -65 WHEN x.g >= 150 THEN 150
                         ELSE CAST(FLOOR(x.g / 5) * 5 AS int) END AS from_g) AS b
WHERE i.period = 'chosen' AND i.compared = 1
GROUP BY b.from_g ORDER BY b.from_g;`,
  hourItems: () => `SELECT ${HOUR} AS hour_of_day, COUNT(*) AS items
FROM #items WHERE period = 'chosen'
GROUP BY ${HOUR} ORDER BY hour_of_day;`,
  hourUnder: () => `SELECT ${HOUR} AS hour_of_day,
       ${UNDER_PCT}
FROM #items WHERE period = 'chosen'
GROUP BY ${HOUR} ORDER BY hour_of_day;`,
  week: () => `-- weekday_no 1 is Monday
SELECT DATEDIFF(day, '19000101', WgtCreatedOnApp) % 7 + 1 AS weekday_no, ${HOUR} AS hour_of_day, COUNT(*) AS items
FROM #items WHERE period = 'chosen'
GROUP BY DATEDIFF(day, '19000101', WgtCreatedOnApp) % 7, ${HOUR}
ORDER BY weekday_no, hour_of_day;`,

  productTable: () => `SELECT WgtPrdCode AS code, WgtPrdType AS type, MAX(PrdName) AS product,
       COUNT(*) AS items, MAX(pack_kg) AS pack_kg, MAX(target_kg) AS target_kg,
       CAST(AVG(CASE WHEN ok = 1 THEN WgtPrdWeight END) AS decimal(9,3)) AS average_kg,
       MIN(CASE WHEN ok = 1 THEN WgtPrdWeight END) AS lightest_kg,
       MAX(CASE WHEN ok = 1 THEN WgtPrdWeight END) AS heaviest_kg,
       CAST(STDEV(CASE WHEN ok = 1 THEN WgtPrdWeight * 1000 END) AS decimal(9,1)) AS variation_g,
       ${UNDER_PCT},
       CAST(100.0 * SUM(CASE WHEN ok = 1 AND WgtPrdWeight < target_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS below_target_pct,
       SUM(CASE WHEN compared = 1 AND WgtPrdWeight < pack_kg THEN 1 ELSE 0 END) AS underweight_items,
       SUM(CASE WHEN compared = 1 AND WgtPrdWeight < pack_kg THEN pack_kg - WgtPrdWeight ELSE 0 END) AS kg_short,
       SUM(CASE WHEN compared = 1 AND WgtPrdWeight > pack_kg THEN 1 ELSE 0 END) AS overweight_items,
       SUM(CASE WHEN compared = 1 AND WgtPrdWeight > pack_kg THEN WgtPrdWeight - pack_kg ELSE 0 END) AS kg_extra,
       SUM(1 - ok) AS wrong_entries
FROM #items WHERE period = 'chosen'
GROUP BY WgtPrdCode, WgtPrdType ORDER BY items DESC;`,
  employeeTable: () => `SELECT WgtEmpCode AS employee_code, COUNT(*) AS items,
       ${UNDER_PCT},
       COUNT(DISTINCT WgtPrdCode) AS products,
       COUNT(DISTINCT CAST(WgtCreatedOnApp AS date)) AS days_active,
       SUM(1 - ok) AS wrong_entries,
       MIN(WgtCreatedOnApp) AS first_weighing, MAX(WgtCreatedOnApp) AS last_weighing
FROM #items WHERE period = 'chosen'
GROUP BY WgtEmpCode ORDER BY items DESC;`,
  batchTable: () => `SELECT TOP 100 WgtPrdBatch AS batch, WgtPrdCode AS code, MAX(PrdName) AS product, COUNT(*) AS items,
       CAST(AVG(CASE WHEN ok = 1 THEN WgtPrdWeight END) AS decimal(9,3)) AS average_kg,
       ${UNDER_PCT},
       MIN(WgtCreatedOnApp) AS first_weighing, MAX(WgtCreatedOnApp) AS last_weighing
FROM #items WHERE period = 'chosen' AND WgtPrdBatch <> ''
GROUP BY WgtPrdBatch, WgtPrdCode ORDER BY COUNT(*) DESC, WgtPrdBatch, WgtPrdCode;`,
  delays: () => `SELECT s.step, COUNT(*) AS items
FROM #items AS i
CROSS APPLY (SELECT DATEDIFF(minute, i.WgtCreatedOnApp, i.WgtCreatedOn) AS m) AS x
CROSS APPLY (SELECT CASE WHEN x.m <= 1 THEN '1. Within a minute' WHEN x.m <= 60 THEN '2. Within an hour'
                         WHEN x.m <= 1440 THEN '3. Within a day' ELSE '4. More than a day' END AS step) AS s
WHERE i.period = 'chosen'
GROUP BY s.step ORDER BY s.step;`,
  battery: () => `SELECT b.battery, COUNT(*) AS items
FROM #items AS i
CROSS APPLY (SELECT CASE WHEN i.BtryPer <= 20 THEN '0 to 20%' WHEN i.BtryPer <= 40 THEN '21 to 40%'
                         WHEN i.BtryPer <= 60 THEN '41 to 60%' WHEN i.BtryPer <= 80 THEN '61 to 80%'
                         ELSE '81 to 100%' END AS battery) AS b
WHERE i.period = 'chosen' AND i.BtryPer BETWEEN 0 AND 100
GROUP BY b.battery ORDER BY b.battery;`,
  wrongTable: () => `SELECT TOP 100 ${ENTRY}
FROM #items WHERE period = 'chosen' AND ok = 0 ORDER BY WgtCreatedOnApp DESC, WgtAid DESC;`,
  latestTable: () => `SELECT TOP 50 ${ENTRY}
FROM #items WHERE period = 'chosen' ORDER BY WgtCreatedOnApp DESC, WgtAid DESC;`,
} satisfies Record<string, (input: KpiSqlInput) => string>;

export type Kpi = keyof typeof QUERIES;
export const KPIS = Object.keys(QUERIES) as Kpi[];

/** A complete query for one figure: paste it into SQL Server and run it. */
export const kpiSql = (kpi: Kpi, input: KpiSqlInput) => `${setup(input)}\n\n-- the figure\n${QUERIES[kpi](input)}\n`;
