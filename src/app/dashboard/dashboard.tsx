'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { Dashboard, DashboardFilter, ProductRow, Totals } from '@/lib/types';
import { Columns, Shares, number, percent } from './charts';
import { DataTable, type Column } from './data-table';
import { Query, QueryInput } from './query';
import type { Kpi } from '@/lib/kpi-sql';
import { earliestDate, presets, todayInIndia as today } from '@/lib/period';
import styles from './dashboard.module.css';

const day = (date: string) => new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortPeriod = (p: string) =>
  new Date(p).toLocaleDateString('en-IN', p.length === 7 ? { month: 'short', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
const moment = (at: string) => new Date(`${at.replace(' ', 'T')}Z`).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
const weight = (kg: number | null) => (kg === null ? '–' : kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(3)} kg`);
const kilos = (kg: number) => `${kg.toLocaleString('en-IN', { maximumFractionDigits: 1 })} kg`;
const share = (part: number, whole: number) => (whole ? Math.round((1000 * part) / whole) / 10 : null);
const pct = (v: number | null) => (v === null ? '–' : `${v}%`);
const round = (v: number | null, places: number) => (v === null ? null : Number(v.toFixed(places)));

export function DashboardView() {
  const [filter, setFilter] = useState<DashboardFilter | null>(null);
  const [data, setData] = useState<Dashboard | null>(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  // Set after the first display, because "today" on the server and in the browser can differ.
  useEffect(() => setFilter({ ...presets()[4], product: '', employee: '' }), []);

  useEffect(() => {
    if (!filter) return;
    const stop = new AbortController();
    const query = new URLSearchParams({ from: filter.from, to: filter.to, product: filter.product, employee: filter.employee });
    if (reload) query.set('fresh', String(reload));
    setLoading(true);
    fetch(`/api/dashboard?${query}`, { signal: stop.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        setData(body);
        setProblem('');
        setLoading(false);
      })
      .catch((err: Error) => {
        if (stop.signal.aborted) return;
        setProblem(err.message);
        setLoading(false);
      });
    return () => stop.abort();
  }, [filter, reload]);

  if (!filter) return <div className={styles.page} />;
  const change = (part: Partial<DashboardFilter>) => { setReload(0); setFilter({ ...filter, ...part }); };

  return (
    <div className={styles.page}>
      <div className={styles.filters}>
        <div className={styles.presets} role="group" aria-label="Period">
          {presets().map((p) => (
            <button key={p.label} aria-pressed={p.from === filter.from && p.to === filter.to} onClick={() => change({ from: p.from, to: p.to })}>{p.label}</button>
          ))}
        </div>
        <label>From <input type="date" value={filter.from} min={earliestDate()} max={filter.to} onChange={(e) => e.target.value && change({ from: e.target.value })} /></label>
        <label>To <input type="date" value={filter.to} min={filter.from} max={today()} onChange={(e) => e.target.value && change({ to: e.target.value })} /></label>
        <select aria-label="Product" value={filter.product} onChange={(e) => change({ product: e.target.value })}>
          <option value="">All products</option>
          {filter.product && !data?.options.products.some((p) => p.key === filter.product) && <option value={filter.product}>Product {filter.product.split('|')[0]}</option>}
          {data?.options.products.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <select aria-label="Employee code" value={filter.employee} onChange={(e) => change({ employee: e.target.value })}>
          <option value="">All employee codes</option>
          {filter.employee && !data?.options.employees.includes(filter.employee) && <option>{filter.employee}</option>}
          {data?.options.employees.map((code) => <option key={code}>{code}</option>)}
        </select>
        <button className={styles.refresh} onClick={() => setReload(Date.now())} disabled={loading}>{loading ? 'Reading…' : 'Refresh'}</button>
      </div>

      {problem && <p className={styles.problem} role="alert">Couldn&apos;t load the dashboard. {problem}</p>}
      {!data && loading && <p className={styles.wait}>Reading the weights. A month takes a few seconds.</p>}
      {data && <Report data={data} stale={loading || !!problem} change={change} />}
    </div>
  );
}

function Report({ data, stale, change }: { data: Dashboard; stale: boolean; change: (part: Partial<DashboardFilter>) => void }) {
  const { current: now, previous: before, filter } = data;
  const period = filter.from === filter.to ? day(filter.from) : `${day(filter.from)} to ${day(filter.to)}`;
  const unit = data.trendBy === 'day' ? 'day' : 'month';

  if (!now.items) return <p className={styles.wait}>No weighings for {period} with these filters.</p>;

  const input = { ...filter, upTo: data.upTo, byMonth: data.trendBy === 'month' };

  return (
    <QueryInput.Provider value={input}>
    <div className={stale ? styles.stale : undefined}>
      <p className={styles.caption}>
        <strong>{period}</strong>. Repeat copies are removed. Under and over weight are compared with the pack size. Compared with the {data.days === 1 ? 'day' : `${data.days} days`} before
        {filter.to >= today() ? ' (today is not finished yet)' : ''}. Read in {(data.ms / 1000).toFixed(1)} s.
      </p>

      <dl className={styles.tiles}>
        <Tile kpi="items" label="Items weighed" value={number(now.items)} note={versus(now.items, before.items)} />
        <Tile kpi="under" label="Underweight" value={`${number(now.under)} items`} extra={`${kilos(now.underKg)} short`} note={`${percent(now.under, now.compared)} of items. ${points(now, before, 'under')}`} />
        <Tile kpi="over" label="Overweight" value={`${number(now.over)} items`} extra={`${kilos(now.overKg)} extra`} note={`${percent(now.over, now.compared)} of items. ${points(now, before, 'over')}`} />
        <Tile kpi="belowTarget" label="Below target weight" value={percent(now.belowTarget, now.compared)} note={points(now, before, 'belowTarget')} />
        <Tile kpi="products" label="Products" value={number(now.products)} note={`${number(now.employees)} employee codes`} />
      </dl>

      <div className={styles.cards}>
        <Card kpi="trendItems" title={`Items weighed each ${unit}`}>
          <Columns name={`Items weighed each ${unit}`} bars={data.trend.map((t) => ({ key: t.period, label: shortPeriod(t.period), value: t.items, tip: `${shortPeriod(t.period)}: ${number(t.items)} items` }))} />
        </Card>
        <Card kpi="trendUnder" title={`Underweight share each ${unit}`}>
          <Columns name={`Underweight share each ${unit}`} format={(v) => `${Number(v.toFixed(2))}%`}
            bars={data.trend.map((t) => ({ key: t.period, label: shortPeriod(t.period), value: share(t.under, t.compared) ?? 0, low: true, tip: `${shortPeriod(t.period)}: ${percent(t.under, t.compared)} (${number(t.under)} of ${number(t.compared)})` }))} />
        </Card>
        <Card kpi="trendGrams" title={`Average extra grams per item each ${unit}`}>
          <Columns name={`Average grams over pack size each ${unit}`} format={(v) => `${Number(v.toFixed(1))} g`}
            bars={data.trend.map((t) => ({ key: t.period, label: shortPeriod(t.period), value: Math.max(0, t.extraG ?? 0), tip: `${shortPeriod(t.period)}: ${t.extraG === null ? 'no items' : `${t.extraG.toFixed(1)} g per item`}` }))} />
        </Card>
        <Card kpi="spread" title="How far under or over weight" note="Grams from the pack size. Orange bars are underweight. The end bars include everything further out.">
          <Columns name="Items by grams above or below pack size" bars={spreadBars(data.spread)} />
        </Card>
        <Card kpi="hourItems" title="Items by hour of day">
          <Columns name="Items by hour of day" bars={hourly(data.hours).map((h, hour) => ({ key: String(hour), label: `${hour}h`, value: h.items, tip: `${hour}:00 to ${hour}:59: ${number(h.items)} items` }))} />
        </Card>
        <Card kpi="hourUnder" title="Underweight share by hour of day">
          <Columns name="Share under pack size by hour of day" format={(v) => `${Number(v.toFixed(2))}%`}
            bars={hourly(data.hours).map((h, hour) => ({ key: String(hour), label: `${hour}h`, value: share(h.under, h.compared) ?? 0, low: true, tip: `${hour}:00 to ${hour}:59: ${percent(h.under, h.compared)} of ${number(h.compared)} items` }))} />
        </Card>
        <Card kpi="week" title="Busy hours in the week" note="Darker means more items. Point at a square for the number." wide>
          <Heatmap hours={data.hours} />
        </Card>
        <Card kpi="productTable" title="Products" note="Click a product to see the whole dashboard for it. Click a column name to sort." wide>
          <DataTable file={`products-${filter.from}-to-${filter.to}`} rows={data.products} columns={PRODUCT_COLUMNS} onPick={(p) => change({ product: p.key })} />
        </Card>
        <Card kpi="employeeTable" title="Employee codes" note="The code shows who recorded the weight, not who made the item, and several people may share one code. Click a code to filter." wide>
          <DataTable file={`employees-${filter.from}-to-${filter.to}`} rows={data.employees} onPick={(e) => e.code && change({ employee: e.code })}
            columns={[
              { title: 'Code', text: true, value: (e) => e.code || '(empty)' },
              { title: 'Items', value: (e) => e.items, show: (e) => number(e.items) },
              { title: 'Underweight %', value: (e) => share(e.under, e.compared), show: (e) => pct(share(e.under, e.compared)) },
              { title: 'Products', value: (e) => e.products },
              { title: 'Days active', value: (e) => e.days },
              { title: 'Wrong entries', value: (e) => e.wrong },
              { title: 'First', value: (e) => e.first, show: (e) => moment(e.first) },
              { title: 'Last', value: (e) => e.last, show: (e) => moment(e.last) },
            ]} />
        </Card>
        <Card kpi="batchTable" title="Largest batches" note="The 100 batch labels with the most items. Labels are typed by hand." wide>
          <DataTable file={`batches-${filter.from}-to-${filter.to}`} rows={data.batches}
            columns={[
              { title: 'Batch', text: true, value: (b) => b.batch },
              { title: 'Product', text: true, value: (b) => b.product },
              { title: 'Items', value: (b) => b.items, show: (b) => number(b.items) },
              { title: 'Average', value: (b) => round(b.averageKg, 3), show: (b) => weight(b.averageKg) },
              { title: 'Underweight %', value: (b) => share(b.under, b.compared), show: (b) => pct(share(b.under, b.compared)) },
              { title: 'First', value: (b) => b.first, show: (b) => moment(b.first) },
              { title: 'Last', value: (b) => b.last, show: (b) => moment(b.last) },
            ]} />
        </Card>
        <Card kpi="delays" title="Time from weighing to saving" note="How long each weighing took to reach the database.">
          <Shares rows={['Within a minute', 'Within an hour', 'Within a day', 'More than a day'].map((label, step) => ({ label, items: data.delays.find((d) => d.step === step)?.items ?? 0 }))} />
        </Card>
        <Card kpi="battery" title="Device battery when weighing" note="From a field that looks like the battery level. This is not confirmed.">
          <Shares rows={['0 to 20%', '21 to 40%', '41 to 60%', '61 to 80%', '81 to 100%'].map((label, step) => ({ label, items: data.battery.find((b) => b.step === step)?.items ?? 0 }))} />
        </Card>
        <Card kpi="wrongTable" title="Wrong entries" note="The newest 100 weights of 0 kg or over 5 kg. They are left out of weights and averages." wide>
          <DataTable file={`wrong-entries-${filter.from}-to-${filter.to}`} rows={data.wrongEntries} columns={ENTRY_COLUMNS} />
        </Card>
        <Card kpi="latestTable" title="Latest weighings" note="The newest 50 in this period." wide>
          <DataTable file={`latest-${filter.from}-to-${filter.to}`} rows={data.recent} columns={ENTRY_COLUMNS} />
        </Card>
      </div>
    </div>
    </QueryInput.Provider>
  );
}

function Tile({ kpi, label, value, extra, note }: { kpi: Kpi; label: string; value: string; extra?: string; note?: string }) {
  return (
    <div>
      <dt>{label}</dt><dd>{value}</dd>
      {extra && <dd className={styles.extra}>{extra}</dd>}
      {note && <dd className={styles.note}>{note}</dd>}
      <dd className={styles.note}><Query kpi={kpi} title={label} /></dd>
    </div>
  );
}

function Card({ kpi, title, note, wide, children }: { kpi: Kpi; title: string; note?: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={wide ? `${styles.card} ${styles.wide}` : styles.card}>
      <h2>{title}</h2>
      {note && <p className={styles.note}>{note}</p>}
      {children}
      <Query kpi={kpi} title={title} />
    </section>
  );
}

const versus = (now: number, before: number) =>
  before ? `${now >= before ? '▲' : '▼'} ${Math.abs((100 * (now - before)) / before).toFixed(1)}% on before` : 'nothing before to compare';

function points(now: Totals, before: Totals, key: 'under' | 'over' | 'belowTarget') {
  if (!now.compared || !before.compared) return '';
  const diff = (100 * now[key]) / now.compared - (100 * before[key]) / before.compared;
  return `${diff >= 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(1)} points on before`;
}

function spreadBars(spread: Dashboard['spread']) {
  return Array.from({ length: 44 }, (_, i) => {
    const fromG = -65 + i * 5;
    const items = spread.find((s) => s.fromG === fromG)?.items ?? 0;
    const range = fromG === -65 ? 'More than 60 g under' : fromG === 150 ? '150 g or more over' : fromG < 0 ? `${-fromG - 5} to ${-fromG} g under` : `${fromG} to ${fromG + 5} g over`;
    return { key: String(fromG), label: `${fromG} g`, value: items, low: fromG < 0, tip: `${range}: ${number(items)} items` };
  });
}

function hourly(hours: Dashboard['hours']) {
  return Array.from({ length: 24 }, (_, hour) =>
    hours.filter((h) => h.hour === hour).reduce((sum, h) => ({ items: sum.items + h.items, compared: sum.compared + h.compared, under: sum.under + h.under }), { items: 0, compared: 0, under: 0 }));
}

function Heatmap({ hours }: { hours: Dashboard['hours'] }) {
  const max = Math.max(1, ...hours.map((h) => h.items));
  return (
    <div className={styles.heat}>
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, weekday) => (
        <div key={name}>
          <span>{name}</span>
          {Array.from({ length: 24 }, (_, hour) => {
            const items = hours.find((h) => h.weekday === weekday && h.hour === hour)?.items ?? 0;
            const tip = `${name} ${hour}:00: ${number(items)} items`;
            return <i key={hour} role="img" aria-label={tip} title={tip} style={items ? { background: `color-mix(in srgb, var(--accent) ${15 + (85 * items) / max}%, white)` } : undefined} />;
          })}
        </div>
      ))}
      <div aria-hidden="true"><span />{Array.from({ length: 24 }, (_, hour) => <b key={hour}>{hour % 3 === 0 ? hour : ''}</b>)}</div>
    </div>
  );
}

const PRODUCT_COLUMNS: Column<ProductRow>[] = [
  { title: 'Product', text: true, value: (p) => `${p.name || 'Product'} (${p.code})` },
  { title: 'Type', text: true, value: (p) => p.type || '–' },
  { title: 'Items', value: (p) => p.items, show: (p) => number(p.items) },
  { title: 'Pack', value: (p) => p.packKg, show: (p) => weight(p.packKg) },
  { title: 'Target', value: (p) => p.targetKg, show: (p) => weight(p.targetKg) },
  { title: 'Average', value: (p) => round(p.averageKg, 3), show: (p) => weight(p.averageKg) },
  { title: 'Lightest', value: (p) => p.minKg, show: (p) => weight(p.minKg) },
  { title: 'Heaviest', value: (p) => p.maxKg, show: (p) => weight(p.maxKg) },
  { title: 'Variation (g)', value: (p) => round(p.spreadG, 1) },
  { title: 'Underweight', value: (p) => p.under, show: (p) => number(p.under) },
  { title: 'Underweight %', value: (p) => share(p.under, p.compared), show: (p) => pct(share(p.under, p.compared)) },
  { title: 'Short (kg)', value: (p) => round(p.underKg, 1) },
  { title: 'Overweight', value: (p) => p.over, show: (p) => number(p.over) },
  { title: 'Extra (kg)', value: (p) => round(p.overKg, 1) },
  { title: 'Below target', value: (p) => share(p.belowTarget, p.compared), show: (p) => pct(share(p.belowTarget, p.compared)) },
  { title: 'Wrong', value: (p) => p.wrong },
];

type Entry = Dashboard['wrongEntries'][number];
const ENTRY_COLUMNS: Column<Entry>[] = [
  { title: 'Weighed', text: true, value: (e) => e.at, show: (e) => moment(e.at) },
  { title: 'Product', text: true, value: (e) => e.product },
  { title: 'Weight (kg)', value: (e) => e.kg, show: (e) => e.kg.toFixed(3) },
  { title: 'Batch', text: true, value: (e) => e.batch },
  { title: 'Employee code', text: true, value: (e) => e.employee },
];
