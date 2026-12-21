// Turns the bot's choices for a position into the messages to send to AWBW.
import { applyAction } from '../engine';
import type { Action, GameState } from '../engine';
import { describeAction, toWire } from './position';
import type { PageData, PageIds, WireMessage } from './position';

export interface PlannedTurn {
  /** One readable line per action considered, including units that stay put. */
  lines: string[];
  /** Messages to send, in order. */
  messages: WireMessage[];
}

export interface PlanOptions {
  /** Picks the next action for the player to move. */
  choose: (state: GameState) => Action;
  /**
   * 'turn' plans to the end of the turn on the local copy.
   * 'batch' stops after the first attack, because the real damage is random and the rest of the
   * turn should be planned from the true result; the End message is only ever sent on its own.
   */
  mode: 'turn' | 'batch';
  /** Safety cap on actions. */
  maxActions?: number;
}

/**
 * Plans from `state` for the player to move, applying each action to the local copy as it goes.
 * Mutates `state` and `ids`.
 */
export function planTurn(state: GameState, ids: PageIds, genericUnits: PageData['genericUnits'], opts: PlanOptions): PlannedTurn {
  const lines: string[] = [], messages: WireMessage[] = [];
  const start = state.turn;
  for (let n = 0; n < (opts.maxActions ?? 300) && state.turn === start && state.winner === null; n++) {
    const a = opts.choose(state);
    if (opts.mode === 'batch' && a.type === 'end' && messages.length) break;
    const wire = toWire(state, ids, a, genericUnits);
    lines.push(describeAction(state, a) + (wire ? '' : ' (nothing sent)'));
    if (wire) messages.push(wire);
    // Unit ids travel with the units, as they will once the page has applied the action.
    if (a.type === 'unit' && a.to !== a.from) { ids.unit[a.to] = ids.unit[a.from]; delete ids.unit[a.from]; }
    if (!applyAction(state, a).ok) { lines.push('The local engine rejected that action; stopping.'); break; }
    if (opts.mode === 'batch' && (a.type === 'end' || (a.type === 'unit' && a.act === 'attack'))) break;
  }
  return { lines, messages };
}
