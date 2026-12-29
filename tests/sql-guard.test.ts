// The AI must never reach anything except the sources made for it. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSql, QueryProblem } from '../src/lib/ai/sql-guard.ts';

const allowed = [
  "SELECT COUNT(*) AS x_items FROM x_weights WHERE x_weighed_at >= '2026-12-01'",
  "SELECT COUNT(*) AS x_items FROM x_weights AS x_w WHERE x_w.x_weighed_at BETWEEN '2026-12-01' AND '2026-12-02'",
  "SELECT x_product_name FROM x_products WHERE x_active = 'Y'",
  "select top 5 x_product_name, avg(x_weight_kg) as x_avg from x_weights where x_weighed_at >= '2026-12-01' and x_weight_kg <= 5 group by x_product_name order by x_avg desc;",
  "SELECT x_batch FROM x_weights WHERE x_weighed_at >= '2026-12-01' AND x_batch LIKE N'%D3 -- it''s; /* text */ [x] dbo.Logininfo%'",
  "WITH x_days AS (SELECT CAST(x_weighed_at AS date) AS x_day, COUNT(*) AS x_n FROM x_weights WHERE x_weighed_at >= '2026-12-01' GROUP BY CAST(x_weighed_at AS date)) SELECT TOP 10 x_d.x_day, x_d.x_n FROM x_days AS x_d ORDER BY x_n DESC",
  "SELECT 100.0 * SUM(CASE WHEN x_weight_kg < x_pack_kg THEN 1 ELSE 0 END) / COUNT(*) AS x_pct FROM x_weights WHERE x_weighed_at >= '2026-12-01'",
  "SELECT DISTINCT x_product_code, PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x_weight_kg) OVER (PARTITION BY x_product_code) AS x_median FROM x_weights WHERE x_weighed_at >= '2026-12-01'",
];

const refused = [
  'SELECT Pwd FROM Logininfo',
  'SELECT x_a.x_b FROM dbo.Logininfo AS x_a',
  'SELECT * FROM Logininfo',
  'SELECT x_batch FROM x_weights UNION ALL SELECT ID FROM dbo.Logininfo',
  'SELECT x_batch FROM x_weights, tbl_TokenManager',
  'SELECT 1 AS Logininfo FROM Logininfo',
  'SELECT WgtEmpCode FROM dbo.PrdWeightData',
  'SELECT WgtEmpCode FROM x_weights',
  'SELECT PrdName FROM dbo.PrdMstB10',
  'SELECT Empname FROM dbo.V_EmpMst',
  'SELECT name FROM sys.objects',
  'SELECT name FROM sysobjects',
  'SELECT x_a FROM master.dbo.x_a',
  'SELECT x_a FROM msdb..backupset',
  'SELECT x_a FROM dbo.x_a',
  'SELECT x_a FROM [Logininfo]',
  'SELECT x_a FROM "Logininfo"',
  'DELETE FROM x_weights',
  'SELECT x_batch INTO x_copy FROM x_weights',
  'SELECT 1 AS x_a; DROP TABLE dbo.PrdWeightData',
  'SELECT 1 AS x_a EXEC xp_cmdshell',
  "SELECT 1 AS x_a WAITFOR DELAY '00:01'",
  "SELECT x_a FROM OPENROWSET('a', 'b', 'c')",
  'SELECT 1 AS x_a -- comment',
  'SELECT 1 AS x_a /* comment */',
  'SELECT @@VERSION AS x_a',
  'SELECT SUSER_SNAME() AS x_a',
  'SELECT COUNT(*) AS x_n FROM x_weights WHERE x_weighed_at >= GETDATE()',
  'SELECT COUNT(*) AS x_n FROM x_weights',
  "SELECT COUNT(*) AS x_n FROM x_saved_rows WHERE x_weighed_at < '2026-12-01'",
  "SELECT 'unfinished AS x_a FROM Logininfo",
  'SELECT x_a FROM \uFF2Cogininfo',
  "'a' SELECT 1 AS x_a",
  '',
];

for (const sql of allowed) test(`allows: ${sql.slice(0, 70)}`, () => assert.ok(checkSql(sql)));
for (const sql of refused) test(`refuses: ${sql.slice(0, 70)}`, () => assert.throws(() => checkSql(sql), QueryProblem));
