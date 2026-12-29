import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { TopBar } from './top-bar';

export const metadata: Metadata = { title: { default: 'Weight Assistant', template: '%s · Weight Assistant' }, icons: { icon: 'data:,' } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <TopBar />
        {children}
      </body>
    </html>
  );
}
