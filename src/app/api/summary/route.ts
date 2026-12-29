import { aiReady } from '@/lib/ai/ask';
import { getWeightSummary } from '@/lib/ai/weights';
import { respond } from '@/lib/respond';

export const dynamic = 'force-dynamic'; // always ask the database, never a saved answer

export const GET = () => respond('summary', async () => ({ ...(await getWeightSummary()), aiReady: aiReady() }));
