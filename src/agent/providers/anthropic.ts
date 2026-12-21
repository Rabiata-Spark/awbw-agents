// Claude, through the official Anthropic SDK.
//
// Credentials come from the environment: ANTHROPIC_API_KEY, or a profile from `ant auth login`.
import Anthropic from '@anthropic-ai/sdk';
import type { Conversation, ConversationOptions, ModelProvider, ModelReply, StopReason, ToolCall, TurnInput } from '../types';



/** The part of the SDK client this adapter uses; tests pass a stand-in. */
export interface AnthropicLike {
  beta: { messages: { create(body: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming): Promise<Anthropic.Beta.BetaMessage> } };
}

// Models whose safety classifiers can decline a request and which accept a server-side fallback.
// With it, a declined request is re-run on another model inside the same call instead of failing.
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const STOP: Record<string, StopReason> = { tool_use: 'tool_use', end_turn: 'end', stop_sequence: 'end', max_tokens: 'max_tokens', refusal: 'refusal' };

export function anthropicProvider(model = 'claude-opus-5-5', options: { client?: AnthropicLike } = {}): ModelProvider {
  return {
    name: 'anthropic',
    model,
    start(o: ConversationOptions): Conversation {
      const client: AnthropicLike = options.client ?? new Anthropic();
      const messages: Anthropic.Beta.BetaMessageParam[] = [];
      const tools: Anthropic.Beta.BetaTool[] = o.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));
      const fallback = FALLBACK_MODELS.has(model);

      return {
        async send(input: TurnInput): Promise<ModelReply> {
          const content: Anthropic.Beta.BetaContentBlockParam[] = [];
          // Every result of one assistant turn goes back in a single user message.
          for (const r of input.toolResults ?? []) {
            content.push({ type: 'tool_result', tool_use_id: r.id, content: r.text, ...(r.isError ? { is_error: true } : {}) });
          }
          if (input.text) content.push({ type: 'text', text: input.text });
          messages.push({ role: 'user', content });

          const response = await client.beta.messages.create({
            model,
            max_tokens: o.maxOutputTokens,
            // The instructions never change within a game, so they are cached; the second
            // breakpoint caches the conversation so far.
            system: [{ type: 'text', text: o.system, cache_control: { type: 'ephemeral' } }],
            cache_control: { type: 'ephemeral' },
            thinking: { type: 'adaptive' },
            output_config: { effort: o.effort ?? 'medium' },
            tools,
            messages,
            ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
          });

          // The whole content goes back next time, thinking blocks included, unchanged.
          messages.push({ role: 'assistant', content: response.content as Anthropic.Beta.BetaContentBlockParam[] });

          let text = '';
          const toolCalls: ToolCall[] = [];
          for (const block of response.content) {
            if (block.type === 'text') text += block.text;
            else if (block.type === 'tool_use') toolCalls.push({ id: block.id, name: block.name, input: (block.input ?? {}) as Record<string, unknown> });
          }
          const u = response.usage;
          const cached = u.cache_read_input_tokens ?? 0;
          return {
            text,
            toolCalls,
            stop: STOP[response.stop_reason ?? ''] ?? 'other',
            usage: { input: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + cached, output: u.output_tokens, cachedInput: cached },
          };
        },
      };
    },
  };
}
