import type { Metadata } from 'next';
import { RawView } from './raw';

export const metadata: Metadata = { title: 'Raw data' };

export default function Page() {
  return <RawView />;
}
