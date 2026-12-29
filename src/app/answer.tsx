import { useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { QueryResult } from '@/lib/types';
import styles from './answer.module.css';

type Step = { id: string; title: string; sql: string; result?: QueryResult; show?: boolean; failed?: string };
export type Turn = { question: string; steps: Step[]; text: string; state: 'working' | 'done' | 'stopped' | 'failed'; problem?: string; forgotten?: boolean };

export function Answer({ turn, onRetry }: { turn: Turn; onRetry?: () => void }) {
  const reading = turn.steps.filter((s) => !s.result && !s.failed);
  const tables = turn.steps.filter((s) => s.show && s.result && s.result.rows.length > 0);
  const text = turn.text.trim();

  return (
    <article className={styles.turn}>
      <h2 className={styles.question}>{turn.question}</h2>
      {turn.forgotten && <p className={styles.quiet}>The app was restarted, so earlier questions in this chat are forgotten.</p>}
      {text && <div className={styles.text}><Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown></div>}
      {turn.state === 'working' && (
        <p className={styles.working} role="status">
          <span className={styles.pulse} aria-hidden="true" />
          {reading.length ? `Reading the data: ${reading.map((s) => s.title).join('; ')}` : text ? 'Writing…' : 'Thinking…'}
        </p>
      )}
      {turn.state === 'stopped' && <p className={styles.quiet}>Stopped.</p>}
      {turn.state === 'failed' && <p className={styles.problem} role="alert">{turn.problem}</p>}
      {(turn.state === 'stopped' || turn.state === 'failed') && onRetry && <button className={styles.retry} onClick={onRetry}>Ask again</button>}
      {tables.map((s) => <ResultTable key={s.id} title={s.title} result={s.result!} />)}
      {turn.steps.length > 0 && turn.state !== 'working' && <Details steps={turn.steps} />}
    </article>
  );
}

function ResultTable({ title, result: { columns, rows, more } }: { title: string; result: QueryResult }) {
  const isNumber = columns.map((_, i) => rows.some((r) => typeof r[i] === 'number'));
  const decimals = columns.map((c, i) => (rows.every((r) => typeof r[i] !== 'number' || Number.isInteger(r[i])) ? 0 : /kg|weight/i.test(c) ? 3 : 1));
  return (
    <figure className={styles.table}>
      <figcaption>{title}<span>{more ? `First ${rows.length} rows` : `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`}</span></figcaption>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label={title}>
        <table>
          <thead><tr>{columns.map((c, i) => <th key={i} className={isNumber[i] ? styles.number : undefined}>{heading(c)}</th>)}</tr></thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>{row.map((v, j) => <td key={j} className={isNumber[j] ? styles.number : undefined}>{cell(v, columns[j], decimals[j])}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function Details({ steps }: { steps: Step[] }) {
  return (
    <details className={styles.details}>
      <summary>How this was worked out</summary>
      {steps.map((s) => (
        <div key={s.id}>
          <p>{s.title}<span>{s.failed ? 'Not used' : s.result ? `${s.result.rows.length} rows in ${(s.result.ms / 1000).toFixed(1)} s` : 'Stopped'}</span></p>
          {s.failed && <p className={styles.quiet}>{s.failed}</p>}
          <pre>{s.sql}</pre>
          {s.result && <CopySql sql={s.result.runnableSql} />}
        </div>
      ))}
    </details>
  );
}

// Browsers allow copying by script only on localhost or https. Elsewhere the text is shown to copy by hand.
function CopySql({ sql }: { sql: string }) {
  const [state, setState] = useState<'ready' | 'copied' | 'manual'>('ready');
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(sql)).then(() => setState('copied'), () => setState('manual'));
  return (
    <>
      <button className={styles.copy} onClick={copy}>{state === 'copied' ? 'Copied' : 'Copy full SQL to check'}</button>
      {state === 'manual' && <pre>{sql}</pre>}
    </>
  );
}

function heading(column: string): string {
  const words = column.replace(/^x_/, '').replaceAll('_', ' ').replace(/ (kg|g|percent|pct)$/, (_, unit) => ` (${unit.startsWith('p') ? '%' : unit})`);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function cell(value: string | number | null, column: string, decimals: number): string {
  if (value === null) return '–';
  if (typeof value === 'string') return value;
  // 2026 is a year, not 2,026
  if (Number.isInteger(value) && /(year|month|week|day|hour|code|row_number)$/i.test(column)) return String(value);
  return value.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
