// OpenAI, through the Responses API (POST /v1/responses), which its current models require for
// tool calling.
//
// Written from OpenAI's documentation and run against the live API in December 2026 (gpt-6.2-sol).
// The conversation is kept on this side and resent each
// step with `store: false`, so nothing is retained by OpenAI beyond the request; reasoning items
// come back encrypted and are replayed unchanged, as the docs require for stateless use.
import { parseArguments } from '../types';
import type { Conversation, ConversationOptions, ModelProvider, ModelReply, StopReason, ToolCall, TurnInput } from '../types';

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean; status: number; text(): Promise<string>;
}>;

interface OutputItem {
  type: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: { type: string; text?: string }[];
}

interface ResponseBody {
  status?: string;
  output?: OutputItem[];
  incomplete_details?: { reason?: string } | null;
  usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } };
}

export class ProviderError extends Error {
  constructor(readonly provider: string, readonly status: number, detail: string) {
    super(provider + ' API error ' + status + ': ' + detail.slice(0, 500));
  }
}

export function openaiProvider(model: string, options: { apiKey?: string; fetch?: Fetch; baseUrl?: string } = {}): ModelProvider {
  return {
    name: 'openai',
    model,
    start(o: ConversationOptions): Conversation {
      const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
      if (!apiKey) throw new Error('OPENAI_API_KEY is not set.');
      const doFetch = options.fetch ?? (globalThis.fetch as unknown as Fetch);
      const url = (options.baseUrl ?? 'https://api.openai.com/v1') + '/responses';
      const tools = o.tools.map(t => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters }));
      // Everything exchanged so far, in the API's own item format. The instructions go first as a
      // developer message, not in the top-level `instructions` field: measured on the live API, the
      // field is never served from the prompt cache, while a leading message is cached almost entirely.
      const items: unknown[] = [{ role: 'developer', content: o.system }];

      return {
        async send(input: TurnInput): Promise<ModelReply> {
          for (const r of input.toolResults ?? []) items.push({ type: 'function_call_output', call_id: r.id, output: r.text });
          if (input.text) items.push({ role: 'user', content: input.text });

          const res = await doFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
            body: JSON.stringify({
              model,
              input: items,
              tools,
              store: false,
              include: ['reasoning.encrypted_content'],
              max_output_tokens: o.maxOutputTokens,
              ...(o.effort ? { reasoning: { effort: o.effort } } : {}),
              // Sends this agent's requests to the same cache, so the instructions are not billed in full each time.
              ...(o.cacheKey ? { prompt_cache_key: o.cacheKey } : {}),
            }),
          });
          const raw = await res.text();
          if (!res.ok) throw new ProviderError('OpenAI', res.status, raw);
          const body = JSON.parse(raw) as ResponseBody;

          // Every output item is replayed next time: reasoning, messages and calls alike.
          const output = body.output ?? [];
          items.push(...output);

          let text = '';
          const toolCalls: ToolCall[] = [];
          for (const item of output) {
            if (item.type === 'function_call' && item.call_id && item.name) {
              toolCalls.push({ id: item.call_id, name: item.name, input: parseArguments(item.arguments) });
            } else if (item.type === 'message') {
              for (const part of item.content ?? []) if (part.type === 'output_text' && part.text) text += part.text;
            }
          }
          let stop: StopReason = toolCalls.length ? 'tool_use' : 'end';
          if (body.status === 'incomplete') stop = body.incomplete_details?.reason === 'max_output_tokens' ? 'max_tokens' : 'other';
          else if (body.status && body.status !== 'completed') stop = 'other';
          return {
            text,
            toolCalls,
            stop,
            usage: {
              input: body.usage?.input_tokens ?? 0,
              output: body.usage?.output_tokens ?? 0,
              cachedInput: body.usage?.input_tokens_details?.cached_tokens ?? 0,
            },
          };
        },
      };
    },
  };
}
