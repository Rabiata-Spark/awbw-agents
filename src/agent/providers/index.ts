import type { AgentConfig } from '../config';
import type { GameSession as Session } from '../session';
import type { ModelProvider } from '../types';
import { anthropicProvider } from './anthropic';
import { geminiProvider } from './gemini';
import { openaiProvider } from './openai';
import { botScript, scriptedProvider } from './scripted';

export * from './anthropic';
export * from './gemini';
export * from './openai';
export * from './scripted';

/**
 * The provider an agent's config asks for. API keys are read from the environment
 * (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY), never from the config.
 * The 'scripted' provider needs the session it will play in.
 */
export function createProvider(config: AgentConfig, session?: Session): ModelProvider {
  switch (config.provider) {
    case 'anthropic': return anthropicProvider(config.model);
    case 'openai': return openaiProvider(config.model!);
    case 'gemini': return geminiProvider(config.model!);
    case 'scripted':
      if (!session) throw new Error('The scripted provider needs a session.');
      return scriptedProvider(botScript(session, config.fallback));
  }
}
