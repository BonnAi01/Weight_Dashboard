'use client';

import { useEffect, useState } from 'react';
import { earliestDate, presets, todayInIndia } from '@/lib/period';
import { rawRows, rawSetup, SHOW, type RawFilter, type Show } from '@/lib/raw-sql';
import type { RawData } from '@/lib/types';
import { SqlLink } from '../dashboard/query';
import styles from '../dashboard/dashboard.module.css';

const number = (n: number) => n.toLocaleString('en-IN');
const moment = (at: string) => new Date(`${at.replace(' ', 'T')}Z`).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'UTC' });

export function RawView() {
  const [filter, setFilter] = useState<RawFilter | null>(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<RawData | null>(null);
  const [problem, setProblem] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => setFilter({ ...presets()[0], product: '', employee: '', batch: '', minKg: '', maxKg: '', show: 'all' }), []);

  useEffect(() => {
    if (!filter) return;
    const stop = new AbortController();
    setLoading(true);
    fetch(`/api/raw?${new URLSearchParams({ ...filter, page: String(page) })}`, { signal: stop.signal })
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
  }, [filter, page, reload]);

  if (!filter) return <div className={styles.page} />;
  const change = (part: Partial<RawFilter>) => { setPage(1); setFilter({ ...filter, ...part }); };
  const total = data?.counts[filter.show] ?? 0;
  const pages = data ? Math.max(1, Math.ceil(total / data.pageSize)) : 1;
  const sql = () => `${rawSetup(filter, data!.upTo)}\n\n-- the rows\n${rawRows(filter.show)}\n`;

  return (
    <div className={styles.page}>
      <div className={styles.filters}>
        <div className={styles.presets} role="group" aria-label="Period">
          {presets().map((p) => (
            <button key={p.label} aria-pressed={p.from === filter.from && p.to === filter.to} onClick={() => change({ from: p.from, to: p.to })}>{p.label}</button>
          ))}
        </div>
        <label>From <input type="date" value={filter.from} min={earliestDate()} max={filter.to} onChange={(e) => e.target.value && change({ from: e.target.value })} /></label>
        <label>To <input type="date" value={filter.to} min={filter.from} max={todayInIndia()} onChange={(e) => e.target.value && change({ to: e.target.value })} /></label>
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
        {/* typed filters apply on Enter, so that each key press doesn't read the database */}
        <form className={styles.typed} onSubmit={(e) => {
          e.preventDefault();
          const typed = new FormData(e.currentTarget);
          change({ batch: String(typed.get('batch')).trim(), minKg: String(typed.get('minKg')), maxKg: String(typed.get('maxKg')) });
        }}>
          <input name="batch" placeholder="Batch contains" aria-label="Batch contains" maxLength={40} />
          <input name="minKg" type="number" step="0.001" min="0" placeholder="Min kg" aria-label="Lowest weight in kg" />
          <input name="maxKg" type="number" step="0.001" min="0" placeholder="Max kg" aria-label="Highest weight in kg" />
          <button>Apply</button>
        </form>
        <button className={styles.refresh} onClick={() => setReload(reload + 1)} disabled={loading}>{loading ? 'Reading…' : 'Refresh'}</button>
      </div>

      <div className={styles.chips} role="group" aria-label="Rows to show">
        {(Object.keys(SHOW) as Show[]).map((key) => (
          <button key={key} aria-pressed={filter.show === key} onClick={() => change({ show: key })}>
            {SHOW[key].label}{data && <b>{number(data.counts[key])}</b>}
          </button>
        ))}
      </div>

      {problem && <p className={styles.problem} role="alert">Couldn&apos;t load the rows. {problem}</p>}
      {!data && loading && <p className={styles.wait}>Reading the rows…</p>}
      {data && (
        <div className={loading || problem ? `${styles.card} ${styles.stale}` : styles.card}>
          <div className={styles.tools}>
            <span>{number(total)} rows, newest first. Read in {(data.ms / 1000).toFixed(1)} s.</span>
            <span className={styles.actions}>
              <SqlLink title="Raw data rows" sql={sql} />
              <a href={`/api/raw?${new URLSearchParams({ ...filter, csv: '1' })}`} download>Download CSV{total > 100_000 ? ' (first 1,00,000)' : ''}</a>
            </span>
          </div>
          {data.rows.length === 0 ? <p className={styles.none}>No rows with these filters.</p> : (
            <div className={`${styles.grid} ${styles.tall}`}>
              <table>
                <thead>
                  <tr>
                    <th>Row id</th><th className={styles.text}>Weighed</th><th className={styles.text}>Saved</th><th className={styles.text}>Product</th>
                    <th>Weight (kg)</th><th>Pack (kg)</th><th className={styles.text}>Batch</th><th className={styles.text}>Employee code</th><th>Battery</th><th className={styles.text}>Copy</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.id} className={r.copyNo > 1 ? styles.copy : undefined}>
                      <td>{r.id}</td>
                      <td className={styles.text}>{moment(r.weighed)}</td>
                      <td className={styles.text}>{moment(r.saved)}</td>
                      <td className={styles.text}>{r.product ? `${r.product} (${r.code})` : `Product ${r.code}`}</td>
                      <td>{r.kg.toFixed(3)}</td>
                      <td>{r.packKg?.toFixed(3) ?? '–'}</td>
                      <td className={styles.text}>{r.batch}</td>
                      <td className={styles.text}>{r.employee || '–'}</td>
                      <td>{r.battery ?? '–'}</td>
                      <td className={styles.text}>{r.timesSaved === 1 ? '–' : r.copyNo === 1 ? `First of ${r.timesSaved}` : `Repeat ${r.copyNo} of ${r.timesSaved}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className={styles.pager}>
            <button disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</button>
            <span>Page {number(page)} of {number(pages)}</span>
            <button disabled={page >= pages || loading} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
