import type { NextRequest } from 'next/server';
import { respond } from '@/lib/respond';
import { getPreview } from '@/lib/tables';

export const GET = (request: NextRequest) => {
  const id = Number(request.nextUrl.searchParams.get('id'));
  return respond(`preview ${id}`, () => getPreview(id));
};
