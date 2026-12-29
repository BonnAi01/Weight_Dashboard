// The conversation with Claude. This is the only file that calls the AI provider.
import Anthropic from '@anthropic-ai/sdk';
import type { AskEvent, QueryResult } from '../types';
import { systemPrompt } from './prompt';
import { QueryProblem } from './sql-guard';
import { runWeightQuery } from './weights';

const MODEL = 'claude-opus-5-6';
const MAX_QUERIES = 10; // per question
const MAX_ROUNDS = 12; // replies from Claude per question

const TOOL: Anthropic.Tool = {
  name: 'query_weights',
  description: 'Runs one read-only SELECT on the weights and the product list and returns the rows. Several can be called at once when they do not depend on each other.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'What this looks up, in a few plain words and in the language of the question, such as "Average weight per product, last 7 days". The person sees it.' },
      sql: { type: 'string', description: 'The SELECT to run.' },
      show_table: { type: 'boolean', description: 'True if the person should see these rows as a table. False for a check of your own, or a single number that you will write in the answer.' },
    },
    required: ['title', 'sql', 'show_table'],
    additionalProperties: false,
  },
};

/** A message that can be shown to the person as it is. */
export class AskProblem extends Error {}

export const aiReady = () => Boolean(process.env.ANTHROPIC_API_KEY);

// Conversations stay in this program's memory, so they are forgotten when the app restarts.
// Claude's replies must go back to it unchanged: only ever add to the end of `messages`.
type Conversation = { messages: Anthropic.MessageParam[]; system: string; usedAt: number };
const shared = globalThis as typeof globalThis & { conversations?: Map<string, Conversation> };
const conversations = (shared.conversations ??= new Map());
const KEEP_MS = 4 * 60 * 60 * 1000;

function openConversation(id: string): Conversation {
  for (const [key, c] of conversations) if (Date.now() - c.usedAt > KEEP_MS) conversations.delete(key);
  const conversation = conversations.get(id) ?? { messages: [], system: systemPrompt(), usedAt: 0 };
  conversation.usedAt = Date.now();
  conversations.set(id, conversation);
  return conversation;
}

export async function* ask(conversationId: string, isFollowUp: boolean, question: string, signal: AbortSignal): AsyncGenerator<AskEvent> {
  if (!aiReady()) throw new AskProblem('The Claude API key is not set yet. Add it to the .env file as ANTHROPIC_API_KEY.');
  const client = new Anthropic();
  const conversation = openConversation(conversationId);
  if (isFollowUp && conversation.messages.length === 0) yield { type: 'forgotten' };

  const now = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'short' });
  const messages: Anthropic.MessageParam[] = [...conversation.messages, { role: 'user', content: `Time now: ${now}\n\n${question}` }];
  const used = { queries: 0, input: 0, cached: 0, output: 0, started: Date.now() };

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const stream = client.messages.stream(
      {
        model: MODEL,
        max_tokens: 16_000,
        output_config: { effort: 'medium' },
        cache_control: { type: 'ephemeral' }, // repeated parts of the conversation cost about a tenth
        system: conversation.system,
        tools: [TOOL],
        messages,
      },
      { signal },
    );
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield { type: 'text', text: event.delta.text };
    }
    const reply = await stream.finalMessage();
    messages.push({ role: 'assistant', content: reply.content });
    used.input += reply.usage.input_tokens + (reply.usage.cache_creation_input_tokens ?? 0);
    used.cached += reply.usage.cache_read_input_tokens ?? 0;
    used.output += reply.usage.output_tokens;

    if (reply.stop_reason === 'end_turn') {
      conversation.messages = messages; // saved only when complete, so a stopped question leaves no trace
      console.log(`AI answer: ${used.queries} queries, ${used.input} new + ${used.cached} cached tokens in, ${used.output} out, ${((Date.now() - used.started) / 1000).toFixed(1)} s`);
      return;
    }
    if (reply.stop_reason === 'refusal') throw new AskProblem('Claude declined to answer this question. Try asking it in a different way.');
    if (reply.stop_reason === 'max_tokens') throw new AskProblem('The answer was too long and got cut off. Try a narrower question.');
    if (reply.stop_reason !== 'tool_use') throw new AskProblem('Claude stopped before finishing. Please ask again.');

    const calls = reply.content.filter((block) => block.type === 'tool_use').map((block) => ({ id: block.id, input: readInput(block.input) }));
    for (const { id, input } of calls) if (input) yield { type: 'step', id, title: input.title, sql: input.sql };

    const outcomes = await Promise.all(calls.map(async ({ input }) => {
      if (!input) return new QueryProblem('title, sql and show_table are all required.');
      if (++used.queries > MAX_QUERIES) return new QueryProblem('No more queries for this question. Answer with what you have.');
      return runWeightQuery(input.sql, signal).catch((err: unknown) => {
        if (err instanceof QueryProblem) return err;
        throw err;
      });
    }));

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const [i, { id, input }] of calls.entries()) {
      const outcome = outcomes[i];
      if (outcome instanceof QueryProblem) {
        yield { type: 'step-failed', id, reason: outcome.message };
        results.push({ type: 'tool_result', tool_use_id: id, content: outcome.message, is_error: true });
      } else {
        yield { type: 'step-done', id, result: outcome, show: input!.show_table };
        results.push({ type: 'tool_result', tool_use_id: id, content: asText(outcome) });
      }
    }
    messages.push({ role: 'user', content: results });
    yield { type: 'text', text: '\n\n' };
  }
  throw new AskProblem('This question needed too many steps. Try asking for one thing at a time.');
}

function readInput(input: unknown): { title: string; sql: string; show_table: boolean } | null {
  const { title, sql, show_table } = (input ?? {}) as Record<string, unknown>;
  return typeof title === 'string' && typeof sql === 'string' && typeof show_table === 'boolean' ? { title, sql, show_table } : null;
}

function asText({ columns, rows, more }: QueryResult): string {
  if (!rows.length) return 'No rows.';
  const lines = rows.map((row) => row.map((v) => v ?? '(empty)').join(' | '));
  return [columns.join(' | '), ...lines, more ? `(Only the first ${rows.length} rows. There are more.)` : `(${rows.length} rows, complete.)`].join('\n');
}

/** Turns any failure into a sentence the person can act on. */
export function explain(err: unknown): string {
  if (err instanceof AskProblem) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return 'Claude did not accept the API key. Check ANTHROPIC_API_KEY in the .env file.';
  if (err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) return `This API key can't use the model ${MODEL}. Check the key's workspace at platform.claude.com.`;
  if (err instanceof Anthropic.RateLimitError) return 'Claude is limiting requests, or the spending limit is reached. Wait a minute and try again.';
  if (err instanceof Anthropic.APIConnectionError) return "Can't reach Claude. Check the internet connection and try again.";
  if (err instanceof Anthropic.APIError) {
    if ((err.status ?? 0) >= 500) return 'Claude is busy right now. Try again in a minute.';
    const detail = (err.error as { error?: { message?: string } } | undefined)?.error?.message ?? err.message;
    return `Claude could not process this: ${detail}`;
  }
  return `Something went wrong: ${err instanceof Error ? err.message : String(err)}`;
}
