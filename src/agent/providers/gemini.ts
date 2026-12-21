// Gemini, through the Interactions API (POST /v1beta/interactions), which Google's documentation
// now recommends over the older generateContent.
//
// Written from Google's documentation in December 2026 and tested against recorded shapes only:
// it has not been run against the live API. Unlike the other two adapters this one is stateful:
// each step names the previous interaction and Google keeps the conversation, which is how the
// docs show tool results being returned and how the model's thought signatures stay intact.
// That means Google stores each turn's conversation under its normal retention.
import { ProviderError } from './openai';
import type { Fetch } from './openai';
import { parseArguments } from '../types';
import type { Conversation, ConversationOptions, ModelProvider, ModelReply, StopReason, ToolCall, TurnInput } from '../types';

interface Step {
  type: string;
  id?: string;
  name?: string;
  arguments?: unknown;
  content?: { type: string; text?: string }[];
}

interface InteractionBody {
  id?: string;
  status?: string;
  steps?: Step[];
  // The docs read for this adapter do not show the usage object, so several likely names are tried.
  usage?: Record<string, number | undefined>;
}

const API_REVISION = '2026-05-20';

export function geminiProvider(model: string, options: { apiKey?: string; fetch?: Fetch; baseUrl?: string } = {}): ModelProvider {
  return {
    name: 'gemini',
    model,
    start(o: ConversationOptions): Conversation {
      const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
      if (!apiKey) throw new Error('GEMINI_API_KEY is not set.');
      const doFetch = options.fetch ?? (globalThis.fetch as unknown as Fetch);
      const url = (options.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta') + '/interactions';
      const tools = o.tools.map(t => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters }));
      let previous: string | undefined;

      return {
        async send(input: TurnInput): Promise<ModelReply> {
          const steps: unknown[] = [];
          for (const r of input.toolResults ?? []) {
            steps.push({ type: 'function_result', name: r.name, call_id: r.id, result: [{ type: 'text', text: r.text }] });
          }
          if (input.text) steps.push({ type: 'user_input', content: [{ type: 'text', text: input.text }] });

          const res = await doFetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey, 'Api-Revision': API_REVISION },
            body: JSON.stringify({
              model,
              system_instruction: o.system,
              input: steps,
              tools,
              generation_config: { max_output_tokens: o.maxOutputTokens, ...(o.effort ? { thinking_level: o.effort } : {}) },
              ...(previous ? { previous_interaction_id: previous } : {}),
            }),
          });
          const raw = await res.text();
          if (!res.ok) throw new ProviderError('Gemini', res.status, raw);
          const body = JSON.parse(raw) as InteractionBody;
          if (body.id) previous = body.id;

          let text = '';
          const toolCalls: ToolCall[] = [];
          for (const step of body.steps ?? []) {
            if (step.type === 'function_call' && step.id && step.name) {
              toolCalls.push({ id: step.id, name: step.name, input: parseArguments(step.arguments) });
            } else if (step.type === 'model_output') {
              for (const part of step.content ?? []) if (part.type === 'text' && part.text) text += part.text;
            }
          }
          const status = (body.status ?? '').toLowerCase();
          let stop: StopReason = toolCalls.length ? 'tool_use' : 'end';
          if (status && !['completed', 'requires_action', 'requires_continuation'].includes(status)) stop = status.includes('max') ? 'max_tokens' : 'other';
          const u = body.usage ?? {};
          return {
            text,
            toolCalls,
            stop,
            usage: {
              input: u.total_input_tokens ?? u.input_tokens ?? u.prompt_tokens ?? 0,
              output: u.total_output_tokens ?? u.output_tokens ?? u.candidates_tokens ?? 0,
              cachedInput: u.total_cached_tokens ?? u.cached_tokens ?? 0,
            },
          };
        },
      };
    },
  };
}
