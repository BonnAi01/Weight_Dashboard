import type { NextRequest } from 'next/server';
import { getDashboard } from '@/lib/dashboard';
import { respond } from '@/lib/respond';

export const dynamic = 'force-dynamic';

export const GET = (request: NextRequest) => {
  const p = request.nextUrl.searchParams;
  const filter = { from: p.get('from') ?? '', to: p.get('to') ?? '', product: p.get('product') ?? '', employee: p.get('employee') ?? '' };
  return respond('dashboard', () => getDashboard(filter, p.has('fresh')));
};
