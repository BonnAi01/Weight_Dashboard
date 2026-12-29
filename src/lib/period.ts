// How far back the dashboard and raw data pages can go: the 1st of last month.
const DAY = 86_400_000;

export const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // 2026-12-28
export const shift = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
export const earliestDate = () => `${shift(`${todayInIndia().slice(0, 7)}-01`, -1).slice(0, 7)}-01`;

export function presets(): { label: string; from: string; to: string }[] {
  const t = todayInIndia();
  const month = `${t.slice(0, 7)}-01`;
  const first = earliestDate();
  const back = (days: number) => (shift(t, -days) < first ? first : shift(t, -days));
  return [
    { label: 'Today', from: t, to: t },
    { label: 'Yesterday', from: back(1), to: back(1) },
    { label: '7 days', from: back(6), to: t },
    { label: '30 days', from: back(29), to: t },
    { label: 'This month', from: month, to: t },
    { label: 'Last month', from: first, to: shift(month, -1) },
  ];
}

/** What is wrong with a chosen period, or '' if it can be read. */
export function periodProblem(from: string, to: string): string {
  const isDate = (s: string) => /^20\d\d-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && shift(s, 0) === s;
  if (!isDate(from) || !isDate(to)) return 'Pick a start date and an end date.';
  if (from > to) return 'The start date is after the end date.';
  if (from < earliestDate()) return `Pick dates from ${earliestDate()} onwards.`;
  if (to > todayInIndia()) return 'The end date is in the future.';
  return '';
}
