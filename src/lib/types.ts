// Shapes of the data the server sends to the pages.
export type Status = { database: string; canWrite: boolean; ms: number };
export type TableInfo = { id: number; name: string; isView: boolean; rowCount: number | null };
export type Preview = { columns: string[]; rows: (string | null)[][] };

export type WeightSummary = {
  aiReady: boolean;
  latest: { kg: number; product: string; weighedAt: string };
  today: number;
  savedRows: number; // includes repeat copies
};

export type QueryResult = {
  columns: string[];
  rows: (string | number | null)[][];
  more: boolean;
  ms: number;
  runnableSql: string; // the full query, ready to run in a SQL tool
};

/** Sent one per line while a question is being answered. */
export type AskEvent =
  | { type: 'forgotten' } // the app restarted, so earlier questions are gone
  | { type: 'step'; id: string; title: string; sql: string }
  | { type: 'step-done'; id: string; result: QueryResult; show: boolean }
  | { type: 'step-failed'; id: string; reason: string }
  | { type: 'text'; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string };

export type DashboardFilter = { from: string; to: string; product: string; employee: string }; // dates are inclusive; '' means all

export type Totals = {
  items: number;
  compared: number; // items with a known pack size
  under: number; over: number; // below or above the pack size
  underKg: number; overKg: number; // how much they are short, or extra, in total
  belowTarget: number; products: number; employees: number;
};

export type ProductRow = {
  key: string; code: string; type: string; name: string; packKg: number | null; targetKg: number | null;
  items: number; averageKg: number | null; minKg: number | null; maxKg: number | null; spreadG: number | null;
  compared: number; under: number; over: number; underKg: number; overKg: number; belowTarget: number; wrong: number;
};

export type Dashboard = {
  filter: DashboardFilter;
  days: number;
  upTo: number; // the last row saved when this was read
  current: Totals;
  previous: Totals;
  trendBy: 'day' | 'month';
  trend: { period: string; items: number; compared: number; under: number; extraG: number | null }[];
  hours: { weekday: number; hour: number; items: number; compared: number; under: number }[]; // weekday 0 = Monday
  spread: { fromG: number; items: number }[]; // grams above or below the pack size, in steps of 5
  products: ProductRow[];
  employees: { code: string; items: number; compared: number; under: number; products: number; days: number; first: string; last: string; wrong: number }[];
  batches: { batch: string; product: string; items: number; averageKg: number | null; compared: number; under: number; first: string; last: string }[];
  delays: { step: number; items: number }[]; // 0: within a minute, 1: an hour, 2: a day, 3: later
  battery: { step: number; items: number }[]; // 0: 0-20%, 1: 21-40% ... 4: 81-100%
  wrongEntries: { at: string; product: string; kg: number; batch: string; employee: string }[];
  recent: { at: string; product: string; kg: number; packKg: number | null; batch: string; employee: string }[];
  options: { products: { key: string; label: string }[]; employees: string[] };
  ms: number;
  madeAt: string;
};

export type RawRow = {
  id: number; weighed: string; saved: string; code: string; product: string; kg: number; packKg: number | null;
  batch: string; employee: string; battery: number | null; copyNo: number; timesSaved: number;
};

export type RawData = {
  upTo: number; page: number; pageSize: number;
  counts: Record<import('./raw-sql').Show, number>; // rows for each choice, with the other filters
  rows: RawRow[];
  options: { products: { key: string; label: string }[]; employees: string[] };
  ms: number;
};
