'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from './top-bar.module.css';

const LINKS = [{ href: '/', label: 'Ask' }, { href: '/dashboard', label: 'Dashboard' }, { href: '/raw', label: 'Raw data' }, { href: '/data', label: 'All tables' }];

export function TopBar() {
  const path = usePathname();
  return (
    <div className={styles.bar}>
      <div className={styles.name}>
        <svg className={styles.mark} viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 7h18M13 7v3M5 22a8 8 0 0 1 16 0zM13 22l3-4.5" />
        </svg>
        Weight Assistant
      </div>
      <nav className={styles.links} aria-label="Pages">
        {LINKS.map(({ href, label }) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}
      </nav>
    </div>
  );
}
