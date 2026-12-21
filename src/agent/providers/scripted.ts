// A provider with no model behind it: a function decides each reply. It exists so the harness can
// be run and tested end to end without an API key or any cost.
import { nextAction } from '../../bot/heuristic';
import type { LevelName } from '../../bot/heuristic';
import type { GameSession as Session } from '../session';
import { actionToCall } from '../tools';
import { NO_USAGE } from '../types';
import type { ConversationOptions, ModelProvider, ModelReply, TurnInput } from '../types';

export type Script = (input: TurnInput, step: number, options: ConversationOptions) => ModelReply | Promise<ModelReply>;

export function scriptedProvider(script: Script, model = 'scripted'): ModelProvider {
  return {
    name: 'scripted',
    model,
    start(options) {
      let step = 0;
      return { send: async input => script(input, step++, options) };
    },
  };
}

/** A reply that calls one tool. */
export function callReply(name: string, input: Record<string, unknown> = {}, id = 'call_' + name): ModelReply {
  return { text: '', toolCalls: [{ id, name, input }], usage: NO_USAGE, stop: 'tool_use' };
}

/** A script that plays the built-in bot's moves through the agent's tools, one call per reply. */
export function botScript(session: Session, level: LevelName = 'hard'): Script {
  let n = 0;
  return () => {
    const call = actionToCall(session, nextAction(session.state, level));
    return callReply(call.name, call.input, 'call_' + n++);
  };
}
