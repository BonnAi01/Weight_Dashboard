// The only data the AI can query. These definitions are added in front of each of its queries, so
// it works with clean names that all start with x_ and never touches the tables behind them.

export const shareEmployeeCodes = () => process.env.AI_SHARE_EMPLOYEE_CODES === 'yes';

// The weighing app often sends a batch again, seconds or months later: 59% of the rows saved in
// December 2026 were copies. A copy has the same employee, product, batch, weight and weighing time.
// x_weights keeps the first one. Until January 2022 the app often gave a whole batch the same time,
// so equal weights there can be different items: for those, only rows saved in a later minute are copies.
//
// A period must be given as fixed dates on x_weighed_at. Then the database can pick out the period
// before it looks for copies, which takes a second or two instead of most of a minute.
export function sources(withEmployee = shareEmployeeCodes()): string {
  const employee = withEmployee ? 'WgtEmpCode AS x_employee_code,' : '';
  return `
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
         WgtPrdType AS x_product_type, WgtPrdBatch AS x_batch, WgtPrdWeight AS x_weight_kg, ${employee} BtryPer AS x_battery_percent,
         RANK() OVER (PARTITION BY WgtCreatedOnApp, WgtPrdCode, WgtPrdWeight, WgtPrdBatch, WgtEmpCode
                      ORDER BY CASE WHEN WgtCreatedOnApp >= '2022-02-01' THEN WgtAid
                                    ELSE DATEDIFF(minute, '2018-01-01', WgtCreatedOn) END) AS x_save_place
  FROM dbo.PrdWeightData),
x_weights AS (
  SELECT x_s.x_row_number, x_s.x_weighed_at, x_s.x_saved_at, x_s.x_product_code, x_s.x_product_type, x_p.x_product_name,
         x_s.x_batch, x_s.x_weight_kg, x_p.x_pack_kg, x_p.x_standard_kg, ${employee && 'x_s.x_employee_code,'} x_s.x_battery_percent
  FROM x_saved_rows AS x_s
  LEFT JOIN x_products AS x_p ON x_p.x_product_code = x_s.x_product_code AND x_p.x_product_type = x_s.x_product_type
  WHERE x_s.x_save_place = 1)`;
}

/** Puts the definitions in front of a checked query. */
export const withSources = (select: string) => `WITH ${sources()}${/^with\b/i.test(select) ? `,\n${select.slice(4)}` : `\n${select}`}`;
