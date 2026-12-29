/* ============================================================================
   One query for every figure on the dashboard. Database: IonQtyApp. Reads only.

   HOW TO USE
   1. Set the two dates in STEP 1 to the same "From" and "To" as on the dashboard.
   2. Run STEP 1 once. It takes a few seconds.
   3. Highlight any query below and run it. Stay in the same query window.
      (Running the whole file also works.)
   4. On the dashboard, choose "All products" and "All employee codes",
      then click Refresh, so both read the data at the same moment.
   Run STEP 1 again after changing the dates.

   RULES THE DASHBOARD FOLLOWS
   - The date is WgtCreatedOnApp (when weighed), not WgtCreatedOn (when saved).
   - A repeat copy (same employee, product, batch, weight and weighing time) counts once.
   - A wrong entry is a weight of 0 kg or less, or over 5 kg. It still counts as an
     item, but is left out of weights, averages and percentages.
   - "Under pack size" and "below target" count only products with a known pack size.
   - Pack size is PrdMstB10.Prd1KgGEq and target is ThWeight. Values above 5 are ignored.
   ============================================================================ */

/* ---------------------------------------------------------------- STEP 1 --- */
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;   -- do not block the weighing work

DECLARE @from date = '2026-12-01';
DECLARE @to   date = '2026-12-28';                  -- this day is included

DECLARE @end    date = DATEADD(day, 1, @to);
DECLARE @before date = DATEADD(day, -DATEDIFF(day, @from, @end), @from);  -- same length, just before

IF OBJECT_ID('tempdb..#rows')     IS NOT NULL DROP TABLE #rows;
IF OBJECT_ID('tempdb..#products') IS NOT NULL DROP TABLE #products;
IF OBJECT_ID('tempdb..#items')    IS NOT NULL DROP TABLE #items;

-- every saved row of both periods, numbered so that copy_no = 1 is the first save
SELECT WgtAid, WgtEmpCode, WgtPrdCode, WgtPrdType, WgtPrdBatch, WgtPrdWeight, WgtCreatedOnApp, WgtCreatedOn, BtryPer,
       CASE WHEN WgtCreatedOnApp >= @from THEN 'chosen' ELSE 'before' END AS period,
       RANK() OVER (PARTITION BY WgtCreatedOnApp, WgtPrdCode, WgtPrdWeight, WgtPrdBatch, WgtEmpCode
                    -- before Feb 2022 a whole batch often had one time: only later saves are copies
                    ORDER BY CASE WHEN WgtCreatedOnApp >= '2022-02-01' THEN WgtAid
                                  ELSE DATEDIFF(minute, '2018-01-01', WgtCreatedOn) END) AS copy_no
INTO #rows
FROM dbo.PrdWeightData
WHERE WgtCreatedOnApp >= @before AND WgtCreatedOnApp < @end
OPTION (MAXDOP 2);

-- one line per product (a few are listed twice: the active one, then the newest, is used)
SELECT code, PrdType, PrdName, pack_kg, target_kg
INTO #products
FROM (SELECT CAST(PrdCode AS nvarchar(6)) AS code, PrdType, PrdName,
             CASE WHEN Prd1KgGEq > 0 AND Prd1KgGEq <= 5 THEN Prd1KgGEq END AS pack_kg,
             CASE WHEN ThWeight  > 0 AND ThWeight  <= 5 THEN ThWeight  END AS target_kg,
             ROW_NUMBER() OVER (PARTITION BY PrdCode, PrdType
                                ORDER BY CASE WHEN PrdActive = 'Y' THEN 0 ELSE 1 END, Id DESC) AS place
      FROM dbo.PrdMstB10) AS listed
WHERE place = 1;

-- the items: copies removed, with product name, pack size and target
SELECT r.*, p.PrdName, p.pack_kg, p.target_kg,
       CASE WHEN r.WgtPrdWeight > 0 AND r.WgtPrdWeight <= 5 THEN 1 ELSE 0 END AS ok,
       CASE WHEN r.WgtPrdWeight > 0 AND r.WgtPrdWeight <= 5 AND p.pack_kg IS NOT NULL THEN 1 ELSE 0 END AS compared
INTO #items
FROM #rows AS r
LEFT JOIN #products AS p ON p.code = r.WgtPrdCode AND p.PrdType = r.WgtPrdType
WHERE r.copy_no = 1;
GO

/* =================================================  THE BOXES AT THE TOP ===
   Each shows "chosen" (the figure on the box) and "before" (used for the arrow). */

-- Items weighed
SELECT period, COUNT(*) AS items_weighed FROM #items GROUP BY period;

-- Underweight: items below the pack size, and the kg they are short
SELECT period,
       SUM(CASE WHEN WgtPrdWeight < pack_kg THEN 1 ELSE 0 END) AS underweight_items,
       SUM(CASE WHEN WgtPrdWeight < pack_kg THEN pack_kg - WgtPrdWeight ELSE 0 END) AS kg_short
FROM #items WHERE compared = 1 GROUP BY period;

-- Overweight: items above the pack size, and the extra kg
SELECT period,
       SUM(CASE WHEN WgtPrdWeight > pack_kg THEN 1 ELSE 0 END) AS overweight_items,
       SUM(CASE WHEN WgtPrdWeight > pack_kg THEN WgtPrdWeight - pack_kg ELSE 0 END) AS kg_extra
FROM #items WHERE compared = 1 GROUP BY period;

-- Below target weight (%)
SELECT period,
       SUM(CASE WHEN WgtPrdWeight < target_kg THEN 1 ELSE 0 END) AS below_target_items,
       CAST(100.0 * SUM(CASE WHEN WgtPrdWeight < target_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS below_target_pct
FROM #items WHERE ok = 1 GROUP BY period;

-- Products, and employee codes (an empty code is not counted)
SELECT period,
       COUNT(DISTINCT WgtPrdCode) AS products,
       COUNT(DISTINCT NULLIF(WgtEmpCode, '')) AS employee_codes
FROM #items GROUP BY period;

/* ============================================================  THE CHARTS === */

-- Each day: items, share under pack size, average grams over pack size
-- (for periods over 92 days the dashboard shows the same figures by month)
SELECT CAST(WgtCreatedOnApp AS date) AS day,
       COUNT(*) AS items,
       CAST(100.0 * SUM(CASE WHEN compared = 1 AND WgtPrdWeight < pack_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS under_pct,
       CAST(AVG(CASE WHEN compared = 1 THEN (WgtPrdWeight - pack_kg) * 1000 END) AS decimal(9,1)) AS avg_grams_over
FROM #items WHERE period = 'chosen'
GROUP BY CAST(WgtCreatedOnApp AS date) ORDER BY day;

-- Grams above or below pack size (from_g -65 = more than 60 g under, 150 = 150 g or more over)
SELECT b.from_g, COUNT(*) AS items
FROM #items AS i
CROSS APPLY (SELECT (i.WgtPrdWeight - i.pack_kg) * 1000 AS g) AS x
CROSS APPLY (SELECT CASE WHEN x.g < -60 THEN -65 WHEN x.g >= 150 THEN 150
                         ELSE CAST(FLOOR(x.g / 5) * 5 AS int) END AS from_g) AS b
WHERE i.period = 'chosen' AND i.compared = 1
GROUP BY b.from_g ORDER BY b.from_g;

-- By hour of day: items and share under pack size
SELECT DATEPART(hour, WgtCreatedOnApp) AS hour_of_day,
       COUNT(*) AS items,
       CAST(100.0 * SUM(CASE WHEN compared = 1 AND WgtPrdWeight < pack_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS under_pct
FROM #items WHERE period = 'chosen'
GROUP BY DATEPART(hour, WgtCreatedOnApp) ORDER BY hour_of_day;

-- Busy hours in the week (weekday_no 1 = Monday)
SELECT DATEDIFF(day, '19000101', WgtCreatedOnApp) % 7 + 1 AS weekday_no,
       DATEPART(hour, WgtCreatedOnApp) AS hour_of_day,
       COUNT(*) AS items
FROM #items WHERE period = 'chosen'
GROUP BY DATEDIFF(day, '19000101', WgtCreatedOnApp) % 7, DATEPART(hour, WgtCreatedOnApp)
ORDER BY weekday_no, hour_of_day;

/* ============================================================  THE TABLES === */

-- Products
SELECT WgtPrdCode AS code, WgtPrdType AS type, MAX(PrdName) AS product,
       COUNT(*) AS items, MAX(pack_kg) AS pack_kg, MAX(target_kg) AS target_kg,
       CAST(AVG(CASE WHEN ok = 1 THEN WgtPrdWeight END) AS decimal(9,3)) AS average_kg,
       MIN(CASE WHEN ok = 1 THEN WgtPrdWeight END) AS lightest_kg,
       MAX(CASE WHEN ok = 1 THEN WgtPrdWeight END) AS heaviest_kg,
       CAST(STDEV(CASE WHEN ok = 1 THEN WgtPrdWeight * 1000 END) AS decimal(9,1)) AS variation_g,
       CAST(100.0 * SUM(CASE WHEN compared = 1 AND WgtPrdWeight < pack_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS under_pct,
       CAST(100.0 * SUM(CASE WHEN ok = 1 AND WgtPrdWeight < target_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS below_target_pct,
       CAST(SUM(CASE WHEN compared = 1 THEN WgtPrdWeight - pack_kg END) AS decimal(12,1)) AS net_over_kg,
       SUM(1 - ok) AS wrong_entries
FROM #items WHERE period = 'chosen'
GROUP BY WgtPrdCode, WgtPrdType ORDER BY items DESC;

-- Employee codes
SELECT WgtEmpCode AS employee_code, COUNT(*) AS items,
       CAST(100.0 * SUM(CASE WHEN compared = 1 AND WgtPrdWeight < pack_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS under_pct,
       COUNT(DISTINCT WgtPrdCode) AS products,
       COUNT(DISTINCT CAST(WgtCreatedOnApp AS date)) AS days_active,
       SUM(1 - ok) AS wrong_entries,
       MIN(WgtCreatedOnApp) AS first_weighing, MAX(WgtCreatedOnApp) AS last_weighing
FROM #items WHERE period = 'chosen'
GROUP BY WgtEmpCode ORDER BY items DESC;

-- Largest batches
SELECT TOP 100 WgtPrdBatch AS batch, WgtPrdCode AS code, MAX(PrdName) AS product, COUNT(*) AS items,
       CAST(AVG(CASE WHEN ok = 1 THEN WgtPrdWeight END) AS decimal(9,3)) AS average_kg,
       CAST(100.0 * SUM(CASE WHEN compared = 1 AND WgtPrdWeight < pack_kg THEN 1 ELSE 0 END)
            / NULLIF(SUM(compared), 0) AS decimal(5,1)) AS under_pct,
       MIN(WgtCreatedOnApp) AS first_weighing, MAX(WgtCreatedOnApp) AS last_weighing
FROM #items WHERE period = 'chosen' AND WgtPrdBatch <> ''
GROUP BY WgtPrdBatch, WgtPrdCode ORDER BY COUNT(*) DESC, WgtPrdBatch, WgtPrdCode;

-- Time from weighing to saving
SELECT s.step, COUNT(*) AS items
FROM #items AS i
CROSS APPLY (SELECT DATEDIFF(minute, i.WgtCreatedOnApp, i.WgtCreatedOn) AS m) AS x
CROSS APPLY (SELECT CASE WHEN x.m <= 1 THEN '1. Within a minute' WHEN x.m <= 60 THEN '2. Within an hour'
                         WHEN x.m <= 1440 THEN '3. Within a day' ELSE '4. More than a day' END AS step) AS s
WHERE i.period = 'chosen'
GROUP BY s.step ORDER BY s.step;

-- Device battery when weighing
SELECT b.battery, COUNT(*) AS items
FROM #items AS i
CROSS APPLY (SELECT CASE WHEN i.BtryPer <= 20 THEN '0 to 20%' WHEN i.BtryPer <= 40 THEN '21 to 40%'
                         WHEN i.BtryPer <= 60 THEN '41 to 60%' WHEN i.BtryPer <= 80 THEN '61 to 80%'
                         ELSE '81 to 100%' END AS battery) AS b
WHERE i.period = 'chosen' AND i.BtryPer BETWEEN 0 AND 100
GROUP BY b.battery ORDER BY b.battery;

-- Wrong entries (newest 100)
SELECT TOP 100 WgtCreatedOnApp AS weighed, WgtPrdCode AS code, PrdName AS product, WgtPrdWeight AS weight_kg,
       WgtPrdBatch AS batch, WgtEmpCode AS employee_code
FROM #items WHERE period = 'chosen' AND ok = 0 ORDER BY WgtCreatedOnApp DESC, WgtAid DESC;

-- Latest weighings (newest 50)
SELECT TOP 50 WgtCreatedOnApp AS weighed, WgtPrdCode AS code, PrdName AS product, WgtPrdWeight AS weight_kg,
       WgtPrdBatch AS batch, WgtEmpCode AS employee_code
FROM #items WHERE period = 'chosen' ORDER BY WgtCreatedOnApp DESC, WgtAid DESC;

/* =============================================  WHY A PLAIN COUNT IS HIGHER ===
   Counting the table directly includes the repeat copies, so it is more than
   "Items weighed". It should equal "saved_rows" above. Put in your own dates. */
SELECT COUNT(*) AS plain_row_count
FROM dbo.PrdWeightData
WHERE WgtCreatedOnApp >= '2026-12-01' AND WgtCreatedOnApp < '2026-12-29';
