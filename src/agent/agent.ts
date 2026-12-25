// An agent, and the loop that plays one of its turns.
//
// The loop gives the model the board, runs the tools it calls, and feeds the results back until it
// ends the turn. When the model errors, stalls, refuses or runs past a limit, the built-in bot
// plays whatever is left of the turn. Only when the site itself keeps refusing actions is the turn
// left open, because repeating them would load the site and cost model requests for nothing.
import { nextAction } from '../bot/heuristic';
import type { AgentConfig } from './config';
import { buildSystemPrompt } from './prompt';
import type { GameSession as Session } from './session';
import { loadSkills } from './skills';
import { TOOLS, runTool } from './tools';
import { NO_USAGE, addUsage } from './types';
import type { ModelProvider, ModelReply, ToolResult, Usage } from './types';
import { describeBoard, playerName } from './view';

export interface Agent {
  config: AgentConfig;
  provider: ModelProvider;
  /** The agent's standing instructions. */
  system: string;
  /** Skills the config asked for that are not written yet. */
  missingSkills: string[];
  /** The note the model left itself for its next turn. */
  note: string;
  /** Tokens used so far in this game. */
  usage: Usage;
}

export function createAgent(config: AgentConfig, provider: ModelProvider, options: { skillsDir?: string } = {}): Agent {
  const skills = loadSkills(config.skills, options.skillsDir);
  return { config, provider, system: buildSystemPrompt(config, skills.text), missingSkills: skills.missing, note: '', usage: NO_USAGE };
}

export type TurnEnd =
  /** The model ended the turn itself. */
  | 'model'
  /** The model won the game mid-turn. */
  | 'won'
  /** The built-in bot finished the turn; `reason` says why. */
  | 'fallback'
  /** Nobody could: the site kept refusing actions, so the turn is still open. `reason` says why. */
  | 'stalled';

export interface TurnReport {
  day: number;
  endedBy: TurnEnd;
  /** Why the built-in bot took over, or why the turn was left open. */
  reason?: string;
  /** Requests made to the model. */
  steps: number;
  /** Tool calls that changed the game, as "name {input}". */
  actions: string[];
  /** Tool calls the rules rejected. */
  rejected: number;
  /** Actions the built-in bot played to finish the turn. */
  fallbackActions: number;
  usage: Usage;
  /** What the model wrote outside its tool calls. */
  commentary: string[];
}

export interface TurnHooks {
  /** Called after every tool call. */
  onTool?(name: string, input: Record<string, unknown>, result: string, isError: boolean): void;
}

const ACTION_TOOLS = new Set(['move', 'attack', 'capture', 'build', 'use_power', 'end_turn']);

/** Plays the turn of the player to move. */
export async function playTurn(agent: Agent, session: Session, hooks: TurnHooks = {}): Promise<TurnReport> {
  const s = session.state, me = s.turn, limits = agent.config.limits;
  const report: TurnReport = { day: s.day, endedBy: 'fallback', steps: 0, actions: [], rejected: 0, fallbackActions: 0, usage: NO_USAGE, commentary: [] };
  const spent = () => agent.usage.input + agent.usage.output;
  const myTurn = () => s.winner === null && s.turn === me;

  const news = session.takeNews(me);
  const mail = session.teamChannel(me)?.unread(me) ?? [];
  const briefing = [
    agent.note ? 'Your note from last turn:\n' + agent.note : 'This is your first turn; you have no note yet.',
    news.length ? 'Since your last turn:\n' + news.map(n => '- ' + n).join('\n') : '',
    // What team mates wrote is another player's view, not an order: the agent weighs it.
    mail.length ? 'Messages from your team mates (their view of the game, for you to weigh):\n' + mail.map(m => '- ' + playerName(s, m.from) + ', day ' + m.day + ': ' + m.text.replace(/\s+/g, ' ')).join('\n') : '',
    describeBoard(session, me),
    'It is your turn.',
  ].filter(Boolean).join('\n\n');

  if (spent() >= limits.maxTokensPerGame) {
    report.reason = 'the game\'s token limit was reached';
  } else {
    try {
      const conversation = agent.provider.start({
        system: agent.system, tools: TOOLS, maxOutputTokens: limits.maxOutputTokens, effort: agent.config.effort,
        cacheKey: 'awbw-agents-' + agent.config.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      let reply: ModelReply = await conversation.send({ text: briefing });
      let nudged = false;
      for (;;) {
        report.steps++;
        report.usage = addUsage(report.usage, reply.usage);
        agent.usage = addUsage(agent.usage, reply.usage);
        if (reply.text.trim()) report.commentary.push(reply.text.trim());

        const results: ToolResult[] = [];
        for (const call of reply.toolCalls) {
          const outcome = await runTool(session, me, call.name, call.input);
          results.push({ id: call.id, name: call.name, text: outcome.text, isError: outcome.isError });
          hooks.onTool?.(call.name, call.input, outcome.text, !!outcome.isError);
          if (outcome.note !== undefined) agent.note = outcome.note;
          if (outcome.isError) report.rejected++;
          else if (ACTION_TOOLS.has(call.name)) report.actions.push(call.name + ' ' + JSON.stringify(call.input));
          if (session.stalled) break;
        }
        if (!myTurn() || session.stalled) break;

        if (reply.stop === 'refusal') { report.reason = 'the model declined to continue'; break; }
        if (reply.stop === 'max_tokens') { report.reason = 'the model ran out of output tokens mid-reply'; break; }
        if (report.steps >= limits.maxStepsPerTurn) { report.reason = 'the turn reached its limit of ' + limits.maxStepsPerTurn + ' model requests'; break; }
        if (spent() >= limits.maxTokensPerGame) { report.reason = 'the game\'s token limit was reached'; break; }
        if (!results.length) {
          // The model answered without acting. Ask once; if it still does not act, move on.
          if (nudged) { report.reason = 'the model stopped calling tools without ending its turn'; break; }
          nudged = true;
          reply = await conversation.send({ text: 'Your turn is still open. Use the tools to act, and call end_turn when you are done.' });
          continue;
        }
        reply = await conversation.send({ toolResults: results });
      }
    } catch (e) {
      report.reason = 'the model request failed: ' + (e instanceof Error ? e.message : String(e));
    }
  }

  if (s.winner !== null) {
    report.endedBy = 'won';
    report.reason = undefined;
  } else if (s.turn !== me) {
    report.endedBy = 'model';
    report.reason = undefined;
  } else {
    // Finish the turn with the built-in bot so the game moves on.
    for (let guard = 0; myTurn() && !session.stalled && guard < 500; guard++) {
      if (!(await session.apply(nextAction(s, agent.config.fallback))).ok && !session.stalled) await session.apply({ type: 'end' });
      report.fallbackActions++;
    }
    if (myTurn()) {
      report.endedBy = 'stalled';
      report.reason = session.stalled ?? 'the built-in bot could not end the turn';
    }
  }
  return report;
}
