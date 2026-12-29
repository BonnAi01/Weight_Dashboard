'use client';

import { useEffect, useRef, useState } from 'react';
import type { AskEvent, WeightSummary } from '@/lib/types';
import { Answer, type Turn } from './answer';
import styles from './chat.module.css';
import { Readout } from './readout';

const EXAMPLES = [
  'How many items were weighed today?',
  'Average weight of each product this week',
  'Which products had the most uneven weights this month?',
  'Compare this month with last month',
  'Which hours of the day are the busiest?',
  'Find wrong or unusual weights from this month',
];

export function Chat() {
  const [summary, setSummary] = useState<WeightSummary | { error: string } | null>(null); // null: loading
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const conversation = useRef('');
  const running = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = turns.at(-1)?.state === 'working';

  useEffect(() => {
    fetch('/api/summary', { cache: 'no-store' })
      .then((res) => res.json())
      .catch(() => ({ error: 'The app is not running. Start it with: npm run dev' }))
      .then(setSummary);
  }, []);

  const update = (change: (turn: Turn) => Turn) => setTurns((all) => [...all.slice(0, -1), change(all[all.length - 1])]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    if (!turns.length) conversation.current = crypto.randomUUID();
    const stop = new AbortController();
    running.current = stop;
    setDraft('');
    setTurns((all) => [...all, { question, steps: [], text: '', state: 'working' }]);
    requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }));

    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversation: conversation.current, followUp: turns.some((t) => t.state === 'done'), question }),
        signal: stop.signal,
      });
      if (!res.ok || !res.body) throw new Error(`The app returned an error (${res.status}).`);
      let finished = false;
      for await (const event of readEvents(res.body)) {
        finished ||= event.type === 'done' || event.type === 'error';
        update((turn) => apply(turn, event));
        follow();
      }
      if (!finished) throw new Error('The answer was cut off. Please ask again.');
    } catch (err) {
      if (stop.signal.aborted) update((turn) => ({ ...turn, state: 'stopped' }));
      else update((turn) => ({ ...turn, state: 'failed', problem: err instanceof TypeError ? 'The connection to the app was lost. Check that it is running, then ask again.' : (err as Error).message }));
    }
    follow();
    input.current?.focus();
  }

  // Keep the newest text in view, unless the person has scrolled up to read.
  function follow() {
    const box = scroller.current;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 160) requestAnimationFrame(() => box.scrollTo({ top: box.scrollHeight }));
  }

  function startOver() {
    running.current?.abort();
    setTurns([]);
    input.current?.focus();
  }

  const needsKey = summary !== null && 'aiReady' in summary && !summary.aiReady;

  return (
    <div className={styles.page}>
      <div className={styles.scroller} ref={scroller}>
        <div className={styles.column}>
          {turns.length === 0 ? (
            <div className={styles.start}>
              <h1>Ask anything about your weight data</h1>
              <Readout summary={summary} />
              {needsKey && (
                <p className={styles.setup}>
                  <strong>One step left:</strong> open the <code>.env</code> file, paste your Claude API key between the quotes after <code>ANTHROPIC_API_KEY=</code>, save it, and refresh this page.
                </p>
              )}
              <div className={styles.examples}>
                {EXAMPLES.map((e) => <button key={e} onClick={() => send(e)} disabled={needsKey}>{e}</button>)}
              </div>
            </div>
          ) : (
            turns.map((turn, i) => <Answer key={i} turn={turn} onRetry={i === turns.length - 1 && !busy ? () => send(turn.question) : undefined} />)
          )}
        </div>
      </div>

      <form className={styles.composer} onSubmit={(e) => { e.preventDefault(); send(draft); }}>
        <div className={styles.box}>
          <textarea
            ref={input}
            rows={1}
            autoFocus
            maxLength={2000}
            placeholder={turns.length ? 'Ask a follow-up question' : 'Type your question'}
            aria-label="Your question"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(draft);
              }
            }}
          />
          {busy
            ? <button type="button" className={styles.stop} onClick={() => running.current?.abort()}>Stop</button>
            : <button type="submit" className={styles.send} disabled={!draft.trim() || needsKey}>Ask</button>}
        </div>
        <div className={styles.under}>
          <span>AI can make mistakes, so check important numbers. Repeat copies of a weighing are counted once.</span>
          {turns.length > 0 && <button type="button" onClick={startOver}>New chat</button>}
        </div>
      </form>
    </div>
  );
}

function apply(turn: Turn, event: AskEvent): Turn {
  switch (event.type) {
    case 'forgotten': return { ...turn, forgotten: true };
    case 'text': return { ...turn, text: turn.text + event.text };
    case 'step': return { ...turn, steps: [...turn.steps, { id: event.id, title: event.title, sql: event.sql }] };
    case 'step-done': return { ...turn, steps: turn.steps.map((s) => (s.id === event.id ? { ...s, result: event.result, show: event.show } : s)) };
    case 'step-failed': return { ...turn, steps: turn.steps.map((s) => (s.id === event.id ? { ...s, failed: event.reason } : s)) };
    case 'done': return { ...turn, state: 'done' };
    case 'error': return { ...turn, state: 'failed', problem: event.message };
  }
}

async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AskEvent> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
  let waiting = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (waiting + value).split('\n');
    waiting = lines.pop()!;
    for (const line of lines) yield JSON.parse(line);
  }
}
