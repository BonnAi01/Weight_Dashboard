'use client';

import { createContext, useContext, useRef, useState } from 'react';
import { kpiSql, type Kpi, type KpiSqlInput } from '@/lib/kpi-sql';
import styles from './dashboard.module.css';

export const QueryInput = createContext<KpiSqlInput | null>(null);

/** The "SQL query" link under a dashboard figure. */
export function Query({ kpi, title }: { kpi: Kpi; title: string }) {
  const input = useContext(QueryInput);
  return input ? <SqlLink title={title} sql={() => kpiSql(kpi, input)} /> : null;
}

/** A link that opens a box with a query and a copy button. */
export function SqlLink({ title, sql: make }: { title: string; sql: () => string }) {
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState('');
  const sql = open ? make() : '';
  const copy = () =>
    navigator.clipboard.writeText(sql).then(() => setCopied('Copied'), () => setCopied('Could not copy. Select the text and copy it.'));

  return (
    <>
      <button className={styles.queryLink} aria-label={`SQL query for ${title}`} onClick={() => { setOpen(true); setCopied(''); box.current?.showModal(); }}>SQL query</button>
      <dialog ref={box} className={styles.query} aria-label={`SQL query for ${title}`} onClose={() => setOpen(false)}>
        <h3>{title}</h3>
        <p>Paste this into a SQL Server query window on IonQtyApp and run it. It uses the dates and filters on screen.</p>
        <div className={styles.queryButtons}>
          <button onClick={copy}>Copy query</button>
          <button onClick={() => box.current?.close()}>Close</button>
          <span role="status">{copied}</span>
        </div>
        <pre tabIndex={0}>{sql}</pre>
      </dialog>
    </>
  );
}
