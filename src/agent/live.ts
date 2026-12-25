// A game played on AWBW. It looks to an agent exactly like a local game: the same state, the same
// unit numbers, the same apply(). Underneath, every action is checked by the rules engine, sent to
// AWBW, and the local copy is brought up to date with what AWBW answered.
//
// To stay light on the site, the game page is read once when a turn starts and once when it ends.
// In between, the local copy follows the engine for everything that has one possible outcome
// (moves, captures, builds, powers) and takes the real numbers from AWBW's answer for attacks.
import { TERRAIN, UNITS, allied, applyAction, clone, dispHp, removeUnit, xy } from '../engine';
import type { Action, ActionResult, GameState } from '../engine';
import { describeAction, readPosition, toWire } from '../awbw/position';
import type { PageIds } from '../awbw/position';
import type { AwbwConnection, LivePage, ServerReply } from '../awbw/client';
import { join } from 'node:path';
import { hasTeamMates } from './session';
import type { GameSession } from './session';
import { FileChannel } from './teamchat';
import type { TeamChannel } from './teamchat';

/** Refusals in a row after which a game is left alone. One or two can happen when the board has changed. */
const MAX_REFUSALS = 3;

interface Seen {
  units: Map<number, { type: number; owner: number; hp: number; tile: number }>;
  owner: number[];
  capture: number[];
}

interface FireResult {
  /** In fog the server sends '?' for a side the viewer cannot see. */
  attacker?: { units_hit_points?: number; units_ammo?: number } | string;
  defender?: { units_hit_points?: number; units_ammo?: number } | string;
  copValues?: Record<string, { playerId?: number | string; copValue?: number } | undefined>;
}

export class LiveSession implements GameSession {
  readonly state: GameState;
  /** The engine player this account is. */
  readonly me: number;
  /** True once AWBW says the game is over. */
  ended = false;
  private page: LivePage;
  private ids: PageIds;
  /** AWBW unit id -> the small number the agent sees. Units built this turn have a negative id until the page is read again. */
  private readonly numbers = new Map<number, number>();
  private nextNumber = 1;
  private nextTemp = -1;
  /** Units left where they are this turn, which AWBW is never told about. */
  private readonly parked = new Set<number>();
  /** The board as it stood when this account last ended a turn. */
  private before: Seen | null = null;

  private channel: TeamChannel | null = null;
  /** Actions AWBW has refused, or not answered, since it last accepted one. */
  private refusals = 0;
  private lastRefusal = '';

  private constructor(private readonly conn: AwbwConnection, readonly gameId: number, page: LivePage, private readonly stateDir: string) {
    const pos = readPosition(page);
    if (pos.problems) throw new Error(pos.problems.join(' '));
    const me = pos.ids.pids.findIndex(p => String(p) === String(page.viewerPId));
    if (me < 0) throw new Error('"' + conn.username + '" is not a player in game ' + gameId + '.');
    this.state = pos.state; this.ids = pos.ids; this.page = page; this.me = me;
    this.adopt(page, pos.state, pos.ids, new Map());
  }

  /**
   * Opens a game. `stateDir` is where the agents of one team leave each other messages; agents
   * that should hear each other must run with the same one.
   */
  static async open(conn: AwbwConnection, gameId: number, stateDir = '.agent-state'): Promise<LiveSession> {
    return new LiveSession(conn, gameId, await conn.gamePage(gameId), stateDir);
  }

  teamChannel(player: number): TeamChannel | null {
    if (player !== this.me || !hasTeamMates(this.state, player)) return null;
    this.channel ??= new FileChannel(join(this.stateDir, 'team-' + this.gameId + '-' + this.state.team[player] + '.json'));
    return this.channel;
  }

  get stalled(): string | null {
    return this.refusals < MAX_REFUSALS ? null : 'AWBW did not accept ' + this.refusals + ' actions in a row. The last answer was: ' + this.lastRefusal;
  }

  get name(): string { return this.page.name; }
  /** This account's player id on AWBW. */
  get playerId(): number | string { return this.ids.pids[this.me]; }
  /** This account's CO in the game, as AWBW has it. */
  get co(): string { return this.state.co[this.me].name; }

  /** Reads the game page again and replaces the local copy with it. */
  async refresh(): Promise<void> {
    const page = await this.conn.gamePage(this.gameId);
    const pos = readPosition(page);
    if (pos.problems) throw new Error(pos.problems.join(' '));
    // Units built this turn were numbered before AWBW's id for them was known. Keep their numbers.
    const built = new Map<number, number>();
    for (const [tile, id] of Object.entries(this.ids.unit)) if (id < 0) built.set(Number(tile), this.numbers.get(id)!);
    this.adopt(page, pos.state, pos.ids, built);
  }

  private adopt(page: LivePage, state: GameState, ids: PageIds, built: Map<number, number>): void {
    Object.assign(this.state, state);
    this.page = page; this.ids = ids;
    for (const [tile, id] of Object.entries(ids.unit)) {
      if (this.numbers.has(id)) continue;
      const kept = built.get(Number(tile));
      this.numbers.set(id, kept ?? this.nextNumber++);
    }
    if (this.state.turn !== this.me) this.parked.clear();
    for (const [tile, id] of Object.entries(ids.unit)) if (this.parked.has(id)) this.state.units[Number(tile)]!.moved = true;
    if (page.gameEndDate) {
      this.ended = true;
      const left = new Set(this.state.team.filter((_, p) => this.state.alive[p]));
      if (left.size === 1) this.state.winner = [...left][0];
    }
  }

  idAt(tile: number): number | undefined {
    const id = this.ids.unit[tile];
    return id === undefined ? undefined : this.numbers.get(id);
  }

  tileOf(number: number): number | undefined {
    for (const [tile, id] of Object.entries(this.ids.unit)) if (this.numbers.get(id) === number) return Number(tile);
    return undefined;
  }

  async apply(a: Action): Promise<ActionResult> {
    const s = this.state;
    // The rules engine decides first, on a copy, so AWBW is never sent something it would refuse.
    const check = applyAction(clone(s), a, () => 0.5);
    if (!check.ok) return check;
    const line = describeAction(s, a);
    const wire = toWire(s, this.ids, a, this.page.genericUnits);
    if (!wire) {
      // A unit that stays put: AWBW needs no message, so it is only remembered here.
      if (a.type === 'unit') { s.units[a.from]!.moved = true; this.parked.add(this.ids.unit[a.from]); }
      return { ok: true, events: [] };
    }

    let reply: ServerReply;
    try {
      reply = await this.conn.send(this.gameId, wire);
    } catch (e) {
      this.refusals++;
      this.lastRefusal = e instanceof Error ? e.message : String(e);
      // Whatever went wrong, find out where the game really stands before going on.
      await this.refresh().catch(() => undefined);
      return { ok: false, error: this.lastRefusal, events: [] };
    }
    this.refusals = 0;

    if (a.type === 'end') {
      await this.refresh();
      this.before = this.see();
      return { ok: true, events: ['Turn ended.'] };
    }
    // Some answers change more than the action itself: a player knocked out, the game ending, or,
    // in fog, a move stopped by a hidden unit or one that brought new enemies into view. Then the
    // page is read again instead of guessing.
    const trapped = reply.some(r => r.trapped);
    const found = (r: Record<string, unknown>) => {
      const d = r.discovered as { units?: unknown[]; buildings?: unknown[] } | undefined;
      return !!d && ((d.units?.length ?? 0) > 0 || (d.buildings?.length ?? 0) > 0);
    };
    if (trapped || reply.some(r => r.action === 'Elimination' || r.action === 'GameOver' || found(r))) {
      const unit = a.type === 'unit' ? this.ids.unit[a.from] : undefined;
      await this.refresh();
      if (!trapped) return { ok: true, events: [line + '.'] };
      const now = Object.entries(this.ids.unit).find(([, id]) => id === unit)?.[0];
      return { ok: true, events: [line + ', but a hidden enemy unit was in the way: it was stopped' + (now === undefined ? '' : ' at ' + xy(s, Number(now))) + ' and its turn is over.'] };
    }
    if (a.type === 'build') {
      applyAction(s, a);
      const temp = this.nextTemp--;
      this.ids.unit[a.at] = temp;
      this.numbers.set(temp, this.nextNumber++);
      return { ok: true, events: [line + '.'] };
    }
    if (a.type === 'power') {
      return { ok: true, events: applyAction(s, a).events };
    }
    if (a.act !== 'attack') {
      const result = applyAction(s, a);
      this.moveId(a.from, a.to);
      return { ok: true, events: result.events };
    }

    // An attack. Move the attacker with the engine, then take the damage from AWBW's answer,
    // because only AWBW knows how the dice fell.
    const fire = reply.find(r => r.action === 'Fire') as FireResult | undefined;
    if (!fire || typeof fire.attacker !== 'object' || typeof fire.defender !== 'object') {
      await this.refresh();
      return { ok: true, events: [line + '.'] };
    }
    const target = a.target!;
    if (a.to === a.from) s.units[a.from]!.moved = true;
    else applyAction(s, { type: 'unit', from: a.from, to: a.to, act: 'wait', path: a.path });
    this.moveId(a.from, a.to);
    for (const [tile, result] of [[a.to, fire.attacker], [target, fire.defender]] as const) {
      const unit = s.units[tile]!, hp = Number(result.units_hit_points) || 0;
      if (hp <= 0) { removeUnit(s, tile); delete this.ids.unit[tile]; continue; }
      if (dispHp(unit) !== hp) unit.hp = hp * 10;
      if (result.units_ammo !== undefined) unit.ammo = Number(result.units_ammo);
    }
    for (const side of Object.values(fire.copValues ?? {})) {
      const p = this.ids.pids.findIndex(pid => String(pid) === String(side?.playerId));
      if (p >= 0 && side?.copValue !== undefined) s.meter[p] = Number(side.copValue) / 10;
    }
    return { ok: true, events: [line + '.'] };
  }

  private moveId(from: number, to: number): void {
    if (from === to) return;
    this.ids.unit[to] = this.ids.unit[from];
    delete this.ids.unit[from];
  }

  private see(): Seen {
    const s = this.state, units: Seen['units'] = new Map();
    for (const [tile, id] of Object.entries(this.ids.unit)) {
      const u = s.units[Number(tile)];
      if (u) units.set(id, { type: u.type, owner: u.owner, hp: dispHp(u), tile: Number(tile) });
    }
    return { units, owner: s.owner.slice(), capture: s.capture.slice() };
  }

  /** What changed while the other players moved, worked out by comparing the board then and now. */
  takeNews(player: number): string[] {
    if (player !== this.me || !this.before) return [];
    const s = this.state, was = this.before, now = this.see(), news: string[] = [];
    this.before = null;
    const friend = (owner: number) => owner >= 0 && allied(s, owner, this.me);
    const whose = (owner: number) => (owner === this.me ? 'Your' : friend(owner) ? 'Your team mate\'s' : 'Enemy');
    for (const [id, u] of was.units) {
      const cur = now.units.get(id);
      // In fog an enemy unit that is gone may only have moved out of sight.
      if (!cur) news.push(whose(u.owner) + ' ' + UNITS[u.type].name + ' at ' + xy(s, u.tile) + (s.fog && !friend(u.owner) ? ' is no longer in sight.' : ' was destroyed.'));
      else if (cur.hp !== u.hp) news.push(whose(u.owner) + ' ' + UNITS[u.type].name + ' at ' + xy(s, cur.tile) + ' went from ' + u.hp + ' to ' + cur.hp + ' HP.');
    }
    for (const [id, u] of now.units) {
      if (was.units.has(id) || u.owner === this.me) continue;
      news.push(friend(u.owner) ? 'Your team mate built a ' + UNITS[u.type].name + ', now at ' + xy(s, u.tile) + '.'
        : s.fog ? 'An enemy ' + UNITS[u.type].name + ' came into sight at ' + xy(s, u.tile) + '.'
        : 'Enemy built a ' + UNITS[u.type].name + ', now at ' + xy(s, u.tile) + '.');
    }
    for (let i = 0; i < now.owner.length; i++) {
      const name = TERRAIN[s.terrain[i]].name + ' at ' + xy(s, i);
      if (now.owner[i] !== was.owner[i]) {
        const from = was.owner[i] === this.me ? 'your ' : friend(was.owner[i]) ? 'your team mate\'s ' : was.owner[i] < 0 ? 'the neutral ' : 'the enemy\'s ';
        news.push(now.owner[i] === this.me ? 'You now own the ' + name + '.'
          : now.owner[i] < 0 ? 'The ' + name + ' is neutral again.'
          : (friend(now.owner[i]) ? 'Your team mate captured ' : 'The enemy captured ') + from + name + '.');
      } else if (now.capture[i] < was.capture[i] && now.owner[i] === this.me) {
        news.push('The enemy is capturing your ' + name + ': ' + now.capture[i] + ' points left.');
      }
    }
    return news;
  }
}
