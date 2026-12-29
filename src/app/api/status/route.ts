import { respond } from '@/lib/respond';
import { getStatus } from '@/lib/tables';

export const dynamic = 'force-dynamic'; // always ask the database, never a saved answer

export const GET = () => respond('status', getStatus);
