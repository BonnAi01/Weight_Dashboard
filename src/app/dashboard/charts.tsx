'use client';

import { useState } from 'react';
import styles from './dashboard.module.css';

export const number = (n: number) => Math.round(n).toLocaleString('en-IN');
export const percent = (part: number, whole: number) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : '–');

export type Bar = { key: string; label: string; value: number; tip: string; low?: boolean };

/** Upright bars with a value scale. Point at a bar, or tab to it, to read it. */
export function Columns({ bars, format = number, name }: { bars: Bar[]; format?: (n: number) => string; name: string }) {
  const [at, setAt] = useState<number | null>(null);
  if (!bars.some((b) => b.value)) return <p className={styles.none}>Nothing to show.</p>;
  const top = niceTop(Math.max(...bars.map((b) => b.value)));
  const every = Math.ceil(bars.length / 8);
  return (
    <div className={styles.chart} role="group" aria-label={name}>
      <div className={styles.scale} aria-hidden="true">{[top, top / 2, 0].map((v) => <span key={v}>{format(v)}</span>)}</div>
      <div className={styles.plot} onMouseLeave={() => setAt(null)}>
        {bars.map((bar, i) => (
          <div key={bar.key} className={styles.slot} tabIndex={0} aria-label={bar.tip} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
            <div className={bar.low ? styles.low : styles.bar} style={{ height: `${(100 * bar.value) / top}%` }} />
          </div>
        ))}
        {at !== null && bars[at] && (
          <div className={styles.tip} style={{ left: `${((at + 0.5) / bars.length) * 100}%`, transform: `translateX(-${((at + 0.5) / bars.length) * 100}%)` }}>{bars[at].tip}</div>
        )}
      </div>
      <div className={styles.axis} aria-hidden="true">
        {bars.map((bar, i) => <span key={bar.key}>{i % every === 0 ? <b>{bar.label}</b> : null}</span>)}
      </div>
    </div>
  );
}

function niceTop(max: number): number {
  const step = 10 ** Math.floor(Math.log10(max || 1));
  return [1, 2, 4, 6, 8, 10].map((n) => n * step).find((n) => n >= max) ?? 10 * step;
}

/** Level bars for a few named groups, with the number written beside each. */
export function Shares({ rows }: { rows: { label: string; items: number }[] }) {
  const total = rows.reduce((sum, r) => sum + r.items, 0);
  if (!total) return <p className={styles.none}>Nothing to show.</p>;
  const max = Math.max(...rows.map((r) => r.items));
  return (
    <ul className={styles.shares}>
      {rows.map((r) => (
        <li key={r.label}>
          <span>{r.label}</span>
          <span className={styles.track}><span style={{ width: `${(100 * r.items) / max}%` }} /></span>
          <span>{number(r.items)} <small>{percent(r.items, total)}</small></span>
        </li>
      ))}
    </ul>
  );
}
