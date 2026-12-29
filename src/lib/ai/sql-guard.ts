// Checks SQL written by the AI before it reaches the database.
//
// The database account can read every table, so the rule here is "only what is on the list":
// each word in the query must be a listed SQL word or function, or a name starting with x_. No
// database object starts with x_, so the only data a query can name is what sources.ts defines,
// whatever the query looks like.

export const FUNCTIONS = `COUNT COUNT_BIG SUM AVG MIN MAX STDEV STDEVP VAR VARP ROUND ABS CEILING FLOOR SQRT POWER SIGN
  CAST CONVERT TRY_CAST TRY_CONVERT DATEPART DATENAME DATEADD DATEDIFF DATEFROMPARTS EOMONTH DAY MONTH YEAR
  LEFT RIGHT SUBSTRING LEN LTRIM RTRIM TRIM UPPER LOWER REPLACE CHARINDEX PATINDEX CONCAT COALESCE ISNULL NULLIF IIF
  ROW_NUMBER RANK DENSE_RANK NTILE LAG LEAD FIRST_VALUE LAST_VALUE PERCENTILE_CONT PERCENTILE_DISC STRING_AGG`.split(/\s+/);

const KEYWORDS = `SELECT DISTINCT TOP PERCENT WITH TIES AS FROM WHERE AND OR NOT IN BETWEEN LIKE IS NULL EXISTS GROUP BY HAVING
  ORDER ASC DESC OFFSET ROWS ROW FETCH NEXT FIRST ONLY UNION ALL EXCEPT INTERSECT JOIN INNER LEFT RIGHT FULL OUTER CROSS
  APPLY ON CASE WHEN THEN ELSE END OVER PARTITION RANGE UNBOUNDED PRECEDING FOLLOWING CURRENT WITHIN`.split(/\s+/);

const TYPES_AND_DATE_PARTS = `INT BIGINT SMALLINT DECIMAL NUMERIC FLOAT DATE DATETIME DATETIME2 TIME CHAR VARCHAR NVARCHAR
  YEAR QUARTER MONTH WEEK ISO_WEEK DAY DAYOFYEAR WEEKDAY HOUR MINUTE SECOND`.split(/\s+/);

const ALLOWED = new Set([...KEYWORDS, ...FUNCTIONS, ...TYPES_AND_DATE_PARTS]);

// Text in quotes, numbers, words, then operators. Anything else (brackets, comments, ;, @, #) is refused.
const TOKEN = /\s+|N?'(?:[^']|'')*'|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|<>|<=|>=|!=|[(),.+\-*/%=<>]/y;

/** A problem the AI can fix by writing the query differently. */
export class QueryProblem extends Error {}

/** Returns the query, or throws a QueryProblem that says what to change. */
export function checkSql(input: string): string {
  const sql = input.trim().replace(/;$/, '').trim();
  if (sql.length > 6000) throw new QueryProblem('The query is too long. Keep it under 6000 characters.');
  if (/[^\t\n\r\x20-\x7e]/.test(sql)) throw new QueryProblem('Use plain English letters and symbols only.');

  const words: string[] = [];
  for (let at = 0; at < sql.length; ) {
    if (sql.startsWith('--', at) || sql.startsWith('/*', at)) throw new QueryProblem('Comments are not allowed.');
    TOKEN.lastIndex = at;
    const found = TOKEN.exec(sql)?.[0];
    if (!found) throw new QueryProblem(`"${sql[at]}" is not allowed. Write one plain SELECT, without brackets, double quotes, variables or semicolons.`);
    if (/^[a-z_]\w*$/i.test(found)) words.push(found);
    at += found.length;
  }

  if (!/^(select|with)$/i.test(words[0] ?? '') || !/^[sw]/i.test(sql)) throw new QueryProblem('The query must start with SELECT or WITH.');
  for (const word of words) {
    if (/^getdate$/i.test(word)) throw new QueryProblem("Write dates as fixed text such as '2026-12-28'. The time now is given with the question.");
    if (!ALLOWED.has(word.toUpperCase()) && !/^x_\w+$/i.test(word)) {
      throw new QueryProblem(`"${word}" is not allowed. Use only x_weights, x_saved_rows, x_products, their columns, the listed functions, and your own names starting with x_.`);
    }
  }
  // Without a period the database would sort all the years, on a server that is also used for weighing.
  if (/\bx_(weights|saved_rows)\b/i.test(sql) && !/\bx_weighed_at\s*(>=?|=|between)\s*'\d{4}-/i.test(sql)) {
    throw new QueryProblem("Limit the period with a fixed start date written directly on x_weighed_at, such as x_weighed_at >= '2026-12-01'.");
  }
  return sql;
}
