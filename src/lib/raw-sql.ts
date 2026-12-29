// The SQL behind the raw data page. The page runs it and also shows it, so both always agree.
// Only checked values reach it: see raw.ts.

export const SHOW = {
  all: { label: 'All saved rows', when: '1 = 1' },
  unique: { label: 'Without repeat copies', when: 'copy_no = 1' },
  repeated: { label: 'Repeated rows', when: 'times_saved > 1' },
  copies: { label: 'Extra copies only', when: 'copy_no > 1' },
  wrong: { label: 'Wrong entries', when: 'copy_no = 1 AND (WgtPrdWeight <= 0 OR WgtPrdWeight > 5)' },
  under: { label: 'Underweight', when: 'copy_no = 1 AND WgtPrdWeight > 0 AND WgtPrdWeight <= 5 AND WgtPrdWeight < pack_kg' },
  over: { label: 'Overweight', when: 'copy_no = 1 AND WgtPrdWeight > 0 AND WgtPrdWeight <= 5 AND WgtPrdWeight > pack_kg' },
  late: { label: 'Saved over a day late', when: 'copy_no = 1 AND DATEDIFF(minute, WgtCreatedOnApp, WgtCreatedOn) > 1440' },
} as const;

export type Show = keyof typeof SHOW;

export type RawFilter = {
  from: string; to: string; // inclusive
  product: string; employee: string; batch: string; minKg: string; maxKg: string; // '' means any
  show: Show;
};

const quote = (s: string) => `N'${s.replaceAll("'", "''")}'`;

/** Fills #raw with every saved row that fits the filters other than "show". */
export function rawSetup({ from, to, product, employee, batch, minKg, maxKg }: RawFilter, upTo: number): string {
  const [code, type] = product.split('|');
  const only = [
    product && `WgtPrdCode = ${quote(code)} AND ISNULL(WgtPrdType, '') = ${quote(type)}`,
    employee && `WgtEmpCode = ${quote(employee)}`,
    batch && `CHARINDEX(${quote(batch)}, WgtPrdBatch) > 0`,
    minKg && `WgtPrdWeight >= ${Number(minKg)}`,
    maxKg && `WgtPrdWeight <= ${Number(maxKg)}`,
  ].filter(Boolean);
  return `SET NOCOUNT ON; SET LOCK_TIMEOUT 5000;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;   -- do not block the weighing work

IF OBJECT_ID('tempdb..#rows') IS NOT NULL DROP TABLE #rows;
IF OBJECT_ID('tempdb..#raw')  IS NOT NULL DROP TABLE #raw;

-- every saved row of the period; copy_no = 1 is the first save, higher numbers are repeat copies
SELECT WgtAid, WgtEmpCode, WgtPrdCode, WgtPrdType, WgtPrdBatch, WgtPrdWeight, WgtCreatedOnApp, WgtCreatedOn, BtryPer,
       RANK()   OVER (PARTITION BY WgtCreatedOnApp, WgtPrdCode, WgtPrdWeight, WgtPrdBatch, WgtEmpCode ORDER BY WgtAid) AS copy_no,
       COUNT(*) OVER (PARTITION BY WgtCreatedOnApp, WgtPrdCode, WgtPrdWeight, WgtPrdBatch, WgtEmpCode) AS times_saved
INTO #rows
FROM dbo.PrdWeightData
WHERE WgtCreatedOnApp >= '${from}' AND WgtCreatedOnApp < DATEADD(day, 1, CAST('${to}' AS date))
  AND WgtAid <= ${Math.trunc(upTo)}
OPTION (MAXDOP 2);

-- with product name and pack size
SELECT r.*, p.PrdName, p.pack_kg
INTO #raw
FROM #rows AS r
LEFT JOIN (SELECT CAST(PrdCode AS nvarchar(6)) AS code, PrdType, PrdName,
                  CASE WHEN Prd1KgGEq > 0 AND Prd1KgGEq <= 5 THEN Prd1KgGEq END AS pack_kg,
                  ROW_NUMBER() OVER (PARTITION BY PrdCode, PrdType
                                     ORDER BY CASE WHEN PrdActive = 'Y' THEN 0 ELSE 1 END, Id DESC) AS place
           FROM dbo.PrdMstB10) AS p
       ON p.code = r.WgtPrdCode AND p.PrdType = r.WgtPrdType AND p.place = 1${only.length ? `\nWHERE ${only.map((c) => c.replace(/^Wgt/, 'r.Wgt')).join('\n  AND ')}` : ''};`;
}

/** The rows themselves, newest first, with the copies of one weighing next to each other. */
export const rawRows = (show: Show, page = '') => `SELECT WgtAid AS row_id, WgtCreatedOnApp AS weighed, WgtCreatedOn AS saved, WgtPrdCode AS code, PrdName AS product,
       WgtPrdWeight AS weight_kg, pack_kg, WgtPrdBatch AS batch, WgtEmpCode AS employee_code, BtryPer AS battery,
       copy_no, times_saved
FROM #raw
WHERE ${SHOW[show].when}
ORDER BY WgtCreatedOnApp DESC, WgtPrdCode, WgtPrdWeight, WgtPrdBatch, WgtEmpCode, WgtAid${page};`;
