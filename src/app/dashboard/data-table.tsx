'use client';

import { useState, type ReactNode } from 'react';
import styles from './dashboard.module.css';

export type Column<T> = {
  title: string;
  value: (row: T) => string | number | null; // used to sort and to download
  show?: (row: T) => ReactNode;
  text?: boolean; // left aligned
};

/** A table that sorts by any column, can be searched and can be downloaded as CSV. */
export function DataTable<T>({ rows, columns, file, onPick }: { rows: T[]; columns: Column<T>[]; file: string; onPick?: (row: T) => void }) {
  const [sort, setSort] = useState<{ column: number; down: boolean } | null>(null);
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const wanted = find.trim().toLowerCase();
  let shown = wanted ? rows.filter((r) => columns.some((c) => String(c.value(r) ?? '').toLowerCase().includes(wanted))) : rows;
  if (sort) {
    const { value } = columns[sort.column];
    shown = [...shown].sort((a, b) => compare(value(a), value(b), sort.down));
  }
  const visible = all ? shown : shown.slice(0, 15);
  if (!rows.length) return <p className={styles.none}>Nothing to show.</p>;
  return (
    <>
      <div className={styles.tools}>
        <input type="search" placeholder="Search" aria-label={`Search ${file}`} value={find} onChange={(e) => setFind(e.target.value)} />
        <button onClick={() => download(file, columns, shown)}>Download CSV</button>
      </div>
      <div className={styles.grid}>
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={c.title} className={c.text ? styles.text : undefined} aria-sort={sort?.column === i ? (sort.down ? 'descending' : 'ascending') : undefined}>
                  <button onClick={() => setSort({ column: i, down: sort?.column === i ? !sort.down : !c.text })}>
                    {c.title}{sort?.column === i ? (sort.down ? ' ↓' : ' ↑') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, r) => (
              <tr key={r}>
                {columns.map((c, i) => {
                  const content = c.show ? c.show(row) : (c.value(row) ?? '–');
                  return (
                    <td key={c.title} className={c.text ? styles.text : undefined}>
                      {i === 0 && onPick ? <button className={styles.pick} onClick={() => onPick(row)}>{content}</button> : content}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > 15 && <button className={styles.more} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${shown.length}`}</button>}
    </>
  );
}

function compare(a: string | number | null, b: string | number | null, down: boolean): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1; // empty always last
  const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
  return down ? -order : order;
}

function download<T>(file: string, columns: Column<T>[], rows: T[]) {
  // A leading = + - @ would be run as a formula by a spreadsheet, so typed text gets a quote mark.
  const cell = (v: string | number | null) => {
    const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '');
    return `"${s.replaceAll('"', '""')}"`;
  };
  const text = [columns.map((c) => cell(c.title)), ...rows.map((r) => columns.map((c) => cell(c.value(r))))].map((line) => line.join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv' }));
  link.download = `${file}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}
