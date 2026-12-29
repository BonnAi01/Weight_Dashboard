SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
WITH 
x_products AS (
  SELECT x_product_code, x_product_type, x_product_name, x_pack_kg, x_standard_kg, x_active
  FROM (SELECT CAST(PrdCode AS nvarchar(6)) AS x_product_code, PrdType AS x_product_type, PrdName AS x_product_name,
               -- two products have a pack size of 50 and 80 kg by mistake
               CASE WHEN Prd1KgGEq > 0 AND Prd1KgGEq <= 5 THEN Prd1KgGEq END AS x_pack_kg,
               CASE WHEN ThWeight > 0 AND ThWeight <= 5 THEN ThWeight END AS x_standard_kg,
               PrdActive AS x_active,
               -- a few products are listed twice: keep the active one, then the newest
               ROW_NUMBER() OVER (PARTITION BY PrdCode, PrdType ORDER BY CASE WHEN PrdActive = 'Y' THEN 0 ELSE 1 END, Id DESC) AS x_place
        FROM dbo.PrdMstB10) AS x_listed
  WHERE x_place = 1),
x_saved_rows AS (
  SELECT WgtAid AS x_row_number, WgtCreatedOnApp AS x_weighed_at, WgtCreatedOn AS x_saved_at, WgtPrdCode AS x_product_code,
         WgtPrdType AS x_product_type, WgtPrdBatch AS x_batch, WgtPrdWeight AS x_weight_kg, WgtEmpCode AS x_employee_code, BtryPer AS x_battery_percent,
         RANK() OVER (PARTITION BY WgtCreatedOnApp, WgtPrdCode, WgtPrdWeight, WgtPrdBatch, WgtEmpCode
                      ORDER BY CASE WHEN WgtCreatedOnApp >= '2022-02-01' THEN WgtAid
                                    ELSE DATEDIFF(minute, '2018-01-01', WgtCreatedOn) END) AS x_save_place
  FROM dbo.PrdWeightData),
x_weights AS (
  SELECT x_s.x_row_number, x_s.x_weighed_at, x_s.x_saved_at, x_s.x_product_code, x_s.x_product_type, x_p.x_product_name,
         x_s.x_batch, x_s.x_weight_kg, x_p.x_pack_kg, x_p.x_standard_kg, x_s.x_employee_code, x_s.x_battery_percent
  FROM x_saved_rows AS x_s
  LEFT JOIN x_products AS x_p ON x_p.x_product_code = x_s.x_product_code AND x_p.x_product_type = x_s.x_product_type
  WHERE x_s.x_save_place = 1)
SELECT TOP 20 x_product_name AS x_product, x_product_code AS x_code, x_pack_kg AS x_pack_size_kg, COUNT(*) AS x_items_weighed, SUM(CASE WHEN x_weight_kg < 0.8 * x_pack_kg THEN 1 ELSE 0 END) AS x_below_80_percent_of_pack, SUM(CASE WHEN x_weight_kg > 1.25 * x_pack_kg THEN 1 ELSE 0 END) AS x_above_125_percent_of_pack, ROUND(100.0 * SUM(CASE WHEN x_weight_kg < 0.8 * x_pack_kg OR x_weight_kg > 1.25 * x_pack_kg THEN 1 ELSE 0 END) / COUNT(*), 1) AS x_unusual_percent, ROUND(AVG(CASE WHEN x_weight_kg <= 5 THEN x_weight_kg END), 3) AS x_average_weight_kg FROM x_weights WHERE x_weighed_at >= '2026-12-01' AND x_weighed_at < '2026-12-30' AND x_pack_kg > 0 GROUP BY x_product_name, x_product_code, x_pack_kg HAVING SUM(CASE WHEN x_weight_kg < 0.8 * x_pack_kg OR x_weight_kg > 1.25 * x_pack_kg THEN 1 ELSE 0 END) > 0 ORDER BY SUM(CASE WHEN x_weight_kg < 0.8 * x_pack_kg OR x_weight_kg > 1.25 * x_pack_kg THEN 1 ELSE 0 END) DESC
OPTION (MAXDOP 2);