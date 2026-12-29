import { respond } from '@/lib/respond';
import { getTables } from '@/lib/tables';

export const dynamic = 'force-dynamic'; // always ask the database, never a saved answer

export const GET = () => respond('tables', getTables);
