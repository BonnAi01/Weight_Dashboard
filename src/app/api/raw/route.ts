import type { NextRequest } from 'next/server';
import { getRawCsv, getRawData, readFilter } from '@/lib/raw';
import { respond } from '@/lib/respond';

export const dynamic = 'force-dynamic';

export const GET = async (request: NextRequest) => {
  const p = request.nextUrl.searchParams;
  if (!p.has('csv')) return respond('raw data', () => getRawData(readFilter(p), Math.min(100_000, Math.max(1, Math.trunc(Number(p.get('page')) || 1)))));
  try {
    const filter = readFilter(p);
    return new Response(await getRawCsv(filter), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="raw-${filter.show}-${filter.from}-to-${filter.to}.csv"` },
    });
  } catch (err) {
    return new Response(err instanceof Error ? err.message : String(err), { status: 500 });
  }
};
