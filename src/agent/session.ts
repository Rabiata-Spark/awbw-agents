// A game as an agent sees it: the engine state, plus a stable number for every unit so the model
// can refer to "unit 7" across a turn while units move, and a record of what the other side did.
import { applyAction } from '../engine';
import type { Action, ActionResult, GameState, Rng } from '../engine';

export class Session {
  /** Tile index -> unit number. */
  private readonly ids = new Map<number, number>();
  private nextId = 1;
  /** Per player: what has happened since they last looked, in order. */
  private readonly news: string[][] = [[], []];

  constructor(readonly state: GameState, private readonly rng: Rng = Math.random) {
    state.units.forEach((u, tile) => { if (u) this.ids.set(tile, this.nextId++); });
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
  apply(action: Action): ActionResult {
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
    this.news[1 - mover].push(...result.events);
    return result;
  }

  /** What the other side has done since this player last asked. Asking clears it. */
  takeNews(player: number): string[] {
    return this.news[player].splice(0);
  }
}
