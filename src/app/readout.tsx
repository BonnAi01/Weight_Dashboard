import type { WeightSummary } from '@/lib/types';
import styles from './readout.module.css';

const number = (n: number) => n.toLocaleString('en-IN');
const when = (weighedAt: string) => new Date(weighedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** The newest weighing, shown like the display of a scale. */
export function Readout({ summary }: { summary: WeightSummary | { error: string } | null }) {
  if (summary && 'error' in summary) {
    return <div className={styles.panel}><p className={styles.problem}>Can&apos;t read the database. {summary.error}</p></div>;
  }
  return (
    <div className={styles.panel} aria-busy={!summary}>
      <div>
        <div className={styles.label}>Latest weighing</div>
        <div className={styles.digits}>{summary ? summary.latest.kg.toFixed(3) : '-.---'}<span>kg</span></div>
        <div className={styles.label}>{summary ? `${summary.latest.product}, ${when(summary.latest.weighedAt)}` : 'Reading the database…'}</div>
      </div>
      <dl className={styles.counts}>
        <div><dt>Weighed today</dt><dd>{summary ? number(summary.today) : '–'}</dd></div>
        <div><dt>Rows saved since 2018</dt><dd>{summary ? number(summary.savedRows) : '–'}</dd></div>
      </dl>
    </div>
  );
}
