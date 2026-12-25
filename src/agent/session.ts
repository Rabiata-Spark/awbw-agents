// A game as an agent sees it: the engine state, plus a stable number for every unit so the model
// can refer to "unit 7" across a turn while units move, and a record of what the other side did.
import { applyAction } from '../engine';
import type { Action, ActionResult, GameState, Rng } from '../engine';
import { MemoryChannel } from './teamchat';
import type { TeamChannel } from './teamchat';

/**
 * A game an agent can play in. The local Session below runs on the rules engine; LiveSession
 * (live.ts) plays the same way through AWBW.
 */
export interface GameSession {
  /** The current position. The object stays the same for the whole game and is updated in place. */
  readonly state: GameState;
  /** The number of the unit on a tile. */
  idAt(tile: number): number | undefined;
  /** The tile a unit stands on, or undefined once it is gone. */
  tileOf(id: number): number | undefined;
  /** Performs an action for the player to move. */
  apply(action: Action): Promise<ActionResult>;
  /**
   * Set once the site has refused so many actions in a row that going on would only repeat them:
   * a sentence saying what happened. A local game never sets it.
   */
  readonly stalled?: string | null;
  /** What the other players have done since this player last asked. Asking clears it. */
  takeNews(player: number): string[];
  /** Where this player's team leaves each other messages, or null if it has no team mates. */
  teamChannel(player: number): TeamChannel | null;
}

/** Whether a player has a team mate still in the game. */
export function hasTeamMates(s: GameState, player: number): boolean {
  return s.team.some((t, p) => p !== player && t === s.team[player] && s.alive[p]);
}

export class Session implements GameSession {
  /** Tile index -> unit number. */
  private readonly ids = new Map<number, number>();
  private nextId = 1;
  /** Per player: what has happened since they last looked, in order. */
  private readonly news: string[][];
  private readonly channels = new Map<number, TeamChannel>();

  constructor(readonly state: GameState, private readonly rng: Rng = Math.random) {
    state.units.forEach((u, tile) => { if (u) this.ids.set(tile, this.nextId++); });
    this.news = state.funds.map(() => []);
  }

  /** The number of the unit on a tile. */
  idAt(tile: number): number | undefined {
    return this.ids.get(tile);
  }

  /** The tile a unit stands on, or undefined once it is gone. */
  tileOf(id: number): number | undefined {
    for (const [tile, unit] of this.ids) if (unit === id) return tile;
    return undefined;
  }

  /** Applies an action for the player to move and keeps unit numbers in step with the board. */
  async apply(action: Action): Promise<ActionResult> {
    return this.applyNow(action);
  }

  /** The same, without waiting: the local engine answers at once. */
  applyNow(action: Action): ActionResult {
    const s = this.state, mover = s.turn;
    const result = applyAction(s, action, this.rng);
    if (!result.ok) return result;
    if (action.type === 'unit' && action.to !== action.from) {
      const id = this.ids.get(action.from);
      this.ids.delete(action.from);
      if (id !== undefined && s.units[action.to]) this.ids.set(action.to, id);
    }
    if (action.type === 'build') this.ids.set(action.at, this.nextId++);
    // Units destroyed in a fight, or lost to fuel when a turn starts.
    for (const tile of [...this.ids.keys()]) if (!s.units[tile]) this.ids.delete(tile);
    this.news.forEach((list, p) => { if (p !== mover) list.push(...result.events); });
    return result;
  }

  /** What the other side has done since this player last asked. Asking clears it. */
  takeNews(player: number): string[] {
    return this.news[player].splice(0);
  }

  teamChannel(player: number): TeamChannel | null {
    if (!hasTeamMates(this.state, player)) return null;
    const team = this.state.team[player];
    if (!this.channels.has(team)) this.channels.set(team, new MemoryChannel());
    return this.channels.get(team)!;
  }
}
