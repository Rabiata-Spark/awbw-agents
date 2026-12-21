// An agent's configuration: who it is, which model it thinks with, and its limits.
import { readFileSync } from 'node:fs';
import { CO_NAMES } from '../engine';
import type { LevelName } from '../bot/heuristic';
import type { Effort } from './types';

export type ProviderName = 'anthropic' | 'openai' | 'gemini' | 'scripted';

export interface AgentLimits {
  /** Model requests in one turn before the built-in bot finishes the turn. */
  maxStepsPerTurn: number;
  /** Output tokens allowed per model request. */
  maxOutputTokens: number;
  /** Input plus output tokens allowed in one game; past this the built-in bot plays on alone. */
  maxTokensPerGame: number;
}

export interface AgentConfig {
  name: string;
  /** The CO this agent plays: Andy, Olaf or Max. */
  co: string;
  provider: ProviderName;
  /** The model id. Required for openai and gemini; defaults to claude-opus-5-5 for anthropic. */
  model?: string;
  effort?: Effort;
  /** Skills to load from skills/. Defaults to the general CO skill and this agent's CO. */
  skills: string[];
  /** A sentence or two on how this agent likes to play. */
  personality?: string;
  /** Strength of the built-in bot that takes over when the model fails or a limit is reached. */
  fallback: LevelName;
  limits: AgentLimits;
  /** The AWBW bot account this agent plays as. Not used until agents can sign in to AWBW. */
  account?: string;
}

export const DEFAULT_LIMITS: AgentLimits = { maxStepsPerTurn: 30, maxOutputTokens: 16000, maxTokensPerGame: 3_000_000 };

const PROVIDERS: ProviderName[] = ['anthropic', 'openai', 'gemini', 'scripted'];
const EFFORTS: Effort[] = ['low', 'medium', 'high'];
const LEVELS: LevelName[] = ['easy', 'normal', 'hard'];

// The last problem found, kept so that it can be reported without passing a caught error around.
let lastProblem = '';
const bad = (message: string): Error => { lastProblem = message; return new Error(message); };

/** The first problem with a config object, in plain words, or null if it is valid. */
export function agentConfigProblem(value: unknown): string | null {
  lastProblem = '';
  try { parseAgentConfig(value); return null; } catch { return lastProblem || 'The agent file is not valid.'; }
}

/** Checks a config object and fills in defaults. Throws with a plain message on the first problem. */
export function parseAgentConfig(value: unknown): AgentConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad('An agent config must be a JSON object.');
  const v = value as Record<string, unknown>;
  const text = (key: string): string | undefined => {
    if (v[key] === undefined) return undefined;
    if (typeof v[key] !== 'string' || !(v[key] as string).trim()) throw bad('"' + key + '" must be a non-empty string.');
    return (v[key] as string).trim();
  };
  const oneOf = <K extends string>(key: string, allowed: readonly K[], fallback?: K): K => {
    const got = text(key) ?? fallback;
    if (got === undefined || !allowed.includes(got as K)) throw bad('"' + key + '" must be one of: ' + allowed.join(', ') + '.');
    return got as K;
  };
  for (const key of ['apiKey', 'api_key', 'password', 'token', 'secret']) {
    if (key in v) throw bad('Remove "' + key + '" from the agent config: secrets belong in your environment, never in a file kept with the project.');
  }

  const name = text('name');
  if (!name) throw bad('"name" is required.');
  const co = oneOf('co', CO_NAMES);
  const provider = oneOf('provider', PROVIDERS);
  const model = text('model');
  if (!model && (provider === 'openai' || provider === 'gemini')) throw bad('"model" is required for ' + provider + '.');

  let skills = ['co', co.toLowerCase()];
  if (v.skills !== undefined) {
    if (!Array.isArray(v.skills) || v.skills.some(s => typeof s !== 'string')) throw bad('"skills" must be a list of skill names.');
    skills = v.skills as string[];
  }

  const limits = { ...DEFAULT_LIMITS };
  if (v.limits !== undefined) {
    if (!v.limits || typeof v.limits !== 'object') throw bad('"limits" must be an object.');
    for (const [key, n] of Object.entries(v.limits as Record<string, unknown>)) {
      if (!(key in limits)) throw bad('Unknown limit "' + key + '". Known limits: ' + Object.keys(limits).join(', ') + '.');
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) throw bad('Limit "' + key + '" must be a whole number above zero.');
      limits[key as keyof AgentLimits] = n;
    }
  }

  return {
    name, co, provider, model, skills, limits,
    effort: v.effort === undefined ? undefined : oneOf('effort', EFFORTS),
    personality: text('personality'),
    fallback: oneOf('fallback', LEVELS, 'hard'),
    account: text('account'),
  };
}

export function loadAgentConfig(file: string): AgentConfig {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw bad('Could not read the agent config ' + file + ': ' + (e instanceof Error ? e.message : String(e)));
  }
  return parseAgentConfig(value);
}
