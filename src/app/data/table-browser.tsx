'use client';

import { useEffect, useRef, useState } from 'react';
import type { Preview, Status, TableInfo } from '@/lib/types';
import styles from './table-browser.module.css';

type Failed = { error: string };

const number = (n: number) => n.toLocaleString('en-IN');
const addressOf = (table: TableInfo) => `#${encodeURIComponent(table.name)}`;

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' }).catch(() => null);
  if (!res) throw new Error('The app is not running. Start it with: npm run dev');
  const data = await res.json().catch(() => ({ error: `The app returned an error (${res.status}).` }));
  if (!res.ok) throw new Error(data.error);
  return data;
}

const failed = (err: unknown): Failed => ({ error: err instanceof Error ? err.message : String(err) });

export function TableBrowser() {
  const [status, setStatus] = useState<(Status & { checkedAt: string }) | Failed | null>(null); // null: checking
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [find, setFind] = useState('');
  const [selected, setSelected] = useState<TableInfo | null>(null);
  const [preview, setPreview] = useState<Preview | Failed | null>(null); // null: loading
  const latest = useRef(0);

  async function open(table: TableInfo) {
    const mine = ++latest.current;
    setSelected(table);
    setPreview(null);
    const result = await get<Preview>(`/api/preview?id=${table.id}`).catch(failed);
    if (latest.current === mine) setPreview(result); // otherwise another table was chosen meanwhile
  }

  function openFromAddress(list: TableInfo[]) {
    const table = list.find((t) => addressOf(t) === location.hash);
    if (table) open(table);
  }

  async function check() {
    setStatus(null);
    try {
      const result = await get<Status>('/api/status');
      const list = await get<TableInfo[]>('/api/tables');
      setTables(list);
      setStatus({ ...result, checkedAt: new Date().toLocaleTimeString() });
      openFromAddress(list);
    } catch (err) {
      setStatus(failed(err));
    }
  }

  function choose(table: TableInfo) {
    if (location.hash === addressOf(table)) open(table); // same table again: reload it
    else location.hash = addressOf(table);
  }

  useEffect(() => {
    check();
  }, []);

  useEffect(() => {
    const onChange = () => openFromAddress(tables);
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, [tables]);

  const found = tables.filter((t) => t.name.toLowerCase().includes(find.trim().toLowerCase()));

  return (
    <div className={styles.browser}>
      <StatusBar status={status} tables={tables} onCheck={check} />
      <main>
        <nav aria-label="Tables">
          <input type="search" placeholder="Find a table" aria-label="Find a table" value={find} onChange={(e) => setFind(e.target.value)} />
          <div className="list">
            {found.map((t) => (
              <button key={t.id} aria-current={t.id === selected?.id} onClick={() => choose(t)}>
                <span>{t.name}</span>
                <span>{t.rowCount === null ? 'view' : number(t.rowCount)}</span>
              </button>
            ))}
            {tables.length > 0 && found.length === 0 && <p className="empty">No table matches.</p>}
          </div>
        </nav>
        <section>
          <h2>{selected?.name ?? 'Choose a table'}</h2>
          {selected ? <Rows table={selected} preview={preview} /> : <p className="note">Pick any table on the left to see real rows from the database.</p>}
        </section>
      </main>
    </div>
  );
}

function StatusBar({ status, tables, onCheck }: { status: (Status & { checkedAt: string }) | Failed | null; tables: TableInfo[]; onCheck: () => void }) {
  let look = '';
  let title = 'Checking connection…';
  let facts = '';
  if (status && 'error' in status) {
    look = 'bad';
    title = 'Not connected';
    facts = status.error;
  } else if (status) {
    const views = tables.filter((t) => t.isView).length;
    look = 'ok';
    title = 'Connected';
    facts = [
      status.database,
      `${tables.length - views} tables, ${views} views`,
      status.canWrite ? 'Read and write' : 'Read-only',
      `Answered in ${status.ms} ms`,
      `Checked at ${status.checkedAt}`,
    ].join('  ·  ');
  }
  return (
    <header>
      <h1 className={look} role="status">{title}</h1>
      <div className="facts">{facts}</div>
      <button className="check" onClick={onCheck} disabled={!status}>Check again</button>
    </header>
  );
}

function Rows({ table, preview }: { table: TableInfo; preview: Preview | Failed | null }) {
  if (!preview) return <p className="note">Loading…</p>;
  if ('error' in preview) return <p className="note bad">{preview.error}</p>;
  const { columns, rows } = preview;
  const total = table.rowCount === null ? '' : ` of ${number(table.rowCount)}`;
  return (
    <>
      <p className="note">{rows.length ? `Showing ${rows.length}${total} rows` : 'This table is empty.'}</p>
      <div className="grid">
        <table>
          <thead>
            <tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((value, j) => (value === null ? <td key={j} className="empty">empty</td> : <td key={j} title={value}>{value}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
