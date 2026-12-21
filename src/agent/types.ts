// The one interface every model provider is used through.
//
// A provider turns a model into a Conversation: you send it text or tool results, it replies with
// text and tool calls. Each adapter keeps the conversation in its provider's own format, so
// provider-specific content (Claude's thinking blocks, OpenAI's reasoning items, Gemini's
// server-side interaction) is carried exactly as that provider requires.

export interface ToolDef {
  name: string;
  description: string;
  /** JSON Schema for the tool's input: an object with properties, all of them required. */
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties: false;
  };
}

export interface ToolCall {
  /** The provider's id for this call; the result must be returned under the same id. */
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResult {
  id: string;
  name: string;
  text: string;
  isError?: boolean;
}

export interface Usage {
  /** All input tokens, cached or not. */
  input: number;
  output: number;
  /** The part of `input` served from the provider's prompt cache. */
  cachedInput: number;
}

export type StopReason = 'tool_use' | 'end' | 'max_tokens' | 'refusal' | 'other';

export interface ModelReply {
  text: string;
  toolCalls: ToolCall[];
  usage: Usage;
  stop: StopReason;
}

export type Effort = 'low' | 'medium' | 'high';

export interface ConversationOptions {
  /** Stable instructions: rules, skills, personality. Sent first so providers can cache it. */
  system: string;
  tools: ToolDef[];
  maxOutputTokens: number;
  /** How hard the model should think, where the provider supports it. */
  effort?: Effort;
  /** A stable label for this agent, which providers can use to route requests to a warm prompt cache. */
  cacheKey?: string;
}

/** What is sent to the model on one step: new text, the results of its tool calls, or both. */
export interface TurnInput {
  text?: string;
  toolResults?: ToolResult[];
}

export interface Conversation {
  send(input: TurnInput): Promise<ModelReply>;
}

export interface ModelProvider {
  /** 'anthropic', 'openai', 'gemini' or 'scripted'. */
  readonly name: string;
  readonly model: string;
  start(options: ConversationOptions): Conversation;
}

export const NO_USAGE: Usage = { input: 0, output: 0, cachedInput: 0 };

export function addUsage(a: Usage, b: Usage): Usage {
  return { input: a.input + b.input, output: a.output + b.output, cachedInput: a.cachedInput + b.cachedInput };
}

/** Parses a tool call's JSON arguments; a model can produce invalid JSON, which becomes an empty input. */
export function parseArguments(json: unknown): Record<string, unknown> {
  if (json && typeof json === 'object') return json as Record<string, unknown>;
  if (typeof json !== 'string' || !json.trim()) return {};
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
