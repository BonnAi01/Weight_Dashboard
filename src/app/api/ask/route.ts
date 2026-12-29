// Answers one question. The reply is a stream of AskEvent objects, one JSON object per line.
import { ask, explain } from '@/lib/ai/ask';
import type { AskEvent } from '@/lib/types';

const MAX_QUESTION = 2000;

export async function POST(request: Request) {
  // Other websites can't send this content type without permission, so they can't spend the API credit.
  if (!request.headers.get('content-type')?.startsWith('application/json')) return new Response('Send JSON', { status: 415 });
  const { conversation, followUp, question } = (await request.json().catch(() => null)) ?? {};
  if (typeof conversation !== 'string' || !/^[\w-]{8,64}$/.test(conversation)) return new Response('Missing conversation', { status: 400 });
  if (typeof question !== 'string' || !question.trim() || question.length > MAX_QUESTION) return new Response('Missing or too long question', { status: 400 });

  const stopped = new AbortController(); // the person pressed Stop or closed the page
  request.signal.addEventListener('abort', () => stopped.abort());
  const encoder = new TextEncoder();

  const body = new ReadableStream({
    async start(controller) {
      const send = (event: AskEvent) => {
        if (!stopped.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        for await (const event of ask(conversation, followUp === true, question.trim(), stopped.signal)) send(event);
        send({ type: 'done' });
      } catch (err) {
        if (!stopped.signal.aborted) {
          console.error(`${new Date().toLocaleString()} ask:`, err instanceof Error ? err.message : err);
          send({ type: 'error', message: explain(err) });
        }
      }
      if (!stopped.signal.aborted) controller.close();
    },
    cancel: () => stopped.abort(),
  });
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' } });
}
