import type { Metadata } from 'next';
import { TableBrowser } from './table-browser';

export const metadata: Metadata = { title: 'All tables' };

export default function Page() {
  return <TableBrowser />;
}
