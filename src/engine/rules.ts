// Game rules: AWBW-style standard play for two or more players, with or without teams.
// Fog of war is not simulated: the engine works on whatever units it is given, and visibleTo()
// says which tiles a team can see.
// Pure logic with no I/O, so the same code runs in Node, in the practice page and in the userscript.
import { CAPTURE_MAX, T, TERRAIN, UNIT_LIMIT, UNITS, baseDamage, usesPrimary } from './data';
import type { Weather } from './data';
import { attackPercent, coInfo, defensePercent, moveBonus, powerCost, rangeFor, weatherFor } from './cos';
import type { CoInfo, PowerState } from './cos';
import type { GameMap } from './maps';

export interface Unit {
  /** Index into UNITS. */
  type: number;
  owner: number;
  /** 1..100; the HP shown in game is ceil(hp / 10). */
  hp: number;
  fuel: number;
  /** Shots left for the primary weapon. */
  ammo: number;
  moved: boolean;
}

export interface GameState {
  map: GameMap;
  w: number;
  h: number;
  terrain: number[];
  nb: number[][];
  /** Current owner per tile: -1 neutral. */
  owner: number[];
  /** Capture points left per tile. */
  capture: number[];
  units: (Unit | null)[];
  funds: number[];
  /** Player to move. */
  turn: number;
  day: number;
  /**
   * The team that has won, or null while the game goes on. When no teams are set, each player's
   * team is their own number, so in a plain two-player game this is the winning player.
   */
  winner: number | null;
  /** The team each player is on. Team mates cannot attack each other, can pass through each other's units and share vision. */
  team: number[];
  /** Players still in the game. */
  alive: boolean[];
  /** Funds each income property pays its owner per day. */
  fundsPerProperty: number;
  /** Whether the game is played with fog of war. */
  fog: boolean;
  /** Whether each player has ever had a unit (a player with none left after that loses). */
  hadUnits: boolean[];
  /** Unit types that may not be built in this game. */
  banned: Set<number> | null;
  /** Each player's commanding officer. */
  co: CoInfo[];
  /** The power each player has active; it lasts until the start of their next turn. */
  power: PowerState[];
  /** Each player's power meter, in funds of damage. */
  meter: number[];
  /** How many powers each player has used; every use makes the next one dearer. */
  powerUses: number[];
  weather: Weather;
  /** The weather to return to when a power's weather ends. */
  baseWeather: Weather;
  /** The player whose power changed the weather, or -1. It reverts at the start of their next turn. */
  weatherBy: number;
}

export interface UnitAction {
  type: 'unit';
  from: number;
  to: number;
  act: 'wait' | 'capture' | 'attack';
  /** Tile of the unit to attack, for act 'attack'. */
  target?: number;
  /**
   * The exact route walked, start and end included. Left out, the cheapest route is used. It
   * matters for fuel: a longer route burns more.
   */
  path?: number[];
}
export interface BuildAction { type: 'build'; at: number; unit: number }
export interface EndAction { type: 'end' }
/** Uses the CO power ('cop') or the super CO power ('scop'). */
export interface PowerAction { type: 'power'; kind: 'cop' | 'scop' }
export type Action = UnitAction | BuildAction | PowerAction | EndAction;

export interface ActionResult {
  ok: boolean;
  error?: string;
  /** Human-readable log lines for what happened. */
  events: string[];
}

/** Returns a number in [0, 1); used for luck. */
export type Rng = () => number;

export interface GameOptions {
  /** CO name per player; a missing or unknown name plays without CO effects. */
  cos?: (string | null)[];
  weather?: Weather;
  /** The team of each player; left out, everyone plays for themselves. */
  teams?: number[];
  /** Funds per income property per day; 1000 unless set. */
  fundsPerProperty?: number;
}

const each = <V>(players: number, value: (p: number) => V): V[] => Array.from({ length: players }, (_, p) => value(p));

const coFields = (players: number, cos: (string | null | undefined)[] = [], weather: Weather = 'C') => ({
  co: each(players, p => coInfo(cos[p])), power: each(players, (): PowerState => 'N'), meter: each(players, () => 0), powerUses: each(players, () => 0),
  weather, baseWeather: weather, weatherBy: -1,
});

/** Whether two players are on the same team. */
export const allied = (s: GameState, a: number, b: number): boolean => s.team[a] === s.team[b];
/** Whether that player's team has won. */
export const hasWon = (s: GameState, p: number): boolean => s.winner !== null && s.winner === s.team[p];

export function newGame(map: GameMap, opts: GameOptions = {}): GameState {
  const n = map.w * map.h, players = Math.max(2, ...map.owner.map(o => o + 1));
  const state: GameState = {
    map, w: map.w, h: map.h, terrain: map.terrain, nb: map.nb,
    owner: map.owner.slice(), capture: new Array<number>(n).fill(CAPTURE_MAX), units: new Array<Unit | null>(n).fill(null),
    funds: each(players, () => 0), turn: 0, day: 1, winner: null, hadUnits: each(players, () => false), banned: null,
    team: opts.teams?.slice() ?? each(players, p => p), alive: each(players, () => true),
    fundsPerProperty: opts.fundsPerProperty ?? 1000, fog: false,
    ...coFields(players, opts.cos, opts.weather),
  };
  // In a two-player game the player moving second starts with one infantry, the usual counter to
  // first-turn advantage.
  const base = players === 2 ? state.terrain.findIndex((t, i) => t === T.BASE && state.owner[i] === 1) : -1;
  if (base >= 0) {
    state.units[base] = { type: 0, owner: 1, hp: 100, fuel: UNITS[0].fuel, ammo: UNITS[0].ammo, moved: false };
    state.hadUnits[1] = true;
  }
  startTurn(state, []);
  return state;
}

/** A unit to place on the board; ammo defaults to a full load. */
export interface UnitPlacement extends Omit<Unit, 'ammo'> { at: number; ammo?: number }

/** Builds a state from a position that already exists (used to mirror a game played elsewhere). */
export function makeState(map: GameMap, o: {
  units: UnitPlacement[];
  funds: number[];
  turn: number;
  day: number;
  captures?: Record<number, number>;
  banned?: Set<number> | null;
  /** A CO name, or a full description for a CO this engine does not know. */
  cos?: (string | CoInfo | null)[];
  power?: PowerState[];
  meter?: number[];
  powerUses?: number[];
  weather?: Weather;
  teams?: number[];
  alive?: boolean[];
  fundsPerProperty?: number;
  fog?: boolean;
}): GameState {
  const n = map.w * map.h, players = o.funds.length;
  const s: GameState = {
    map, w: map.w, h: map.h, terrain: map.terrain, nb: map.nb,
    owner: map.owner.slice(), capture: new Array<number>(n).fill(CAPTURE_MAX), units: new Array<Unit | null>(n).fill(null),
    funds: o.funds.slice(), turn: o.turn, day: o.day, winner: null, hadUnits: each(players, () => true), banned: o.banned ?? null,
    team: o.teams?.slice() ?? each(players, p => p), alive: o.alive?.slice() ?? each(players, () => true),
    fundsPerProperty: o.fundsPerProperty ?? 1000, fog: !!o.fog,
    ...coFields(players, [], o.weather),
  };
  if (o.cos) s.co = each(players, p => { const c = o.cos![p]; return typeof c === 'object' && c ? c : coInfo(c); });
  if (o.power) s.power = o.power.slice();
  if (o.meter) s.meter = o.meter.slice();
  if (o.powerUses) s.powerUses = o.powerUses.slice();
  for (const u of o.units) s.units[u.at] = { type: u.type, owner: u.owner, hp: u.hp, fuel: u.fuel, ammo: u.ammo ?? UNITS[u.type].ammo, moved: !!u.moved };
  // A player who has not fielded a unit yet (day 1, nothing built) is not routed for having none.
  s.hadUnits = each(players, p => o.day > 1 || o.units.some(u => u.owner === p));
  for (const k in o.captures) s.capture[Number(k)] = o.captures[Number(k)]!;
  return s;
}

export function clone(s: GameState): GameState {
  return {
    ...s,
    owner: s.owner.slice(), capture: s.capture.slice(), funds: s.funds.slice(), hadUnits: s.hadUnits.slice(), alive: s.alive.slice(),
    power: s.power.slice(), meter: s.meter.slice(), powerUses: s.powerUses.slice(),
    units: s.units.map(u => (u ? { ...u } : null)),
  };
}

export const dispHp = (u: Unit): number => Math.ceil(u.hp / 10);
export const dist = (s: GameState, a: number, b: number): number =>
  Math.abs((a % s.w) - (b % s.w)) + Math.abs(((a / s.w) | 0) - ((b / s.w) | 0));
export const xy = (s: GameState, i: number): string => '(' + (i % s.w) + ',' + ((i / s.w) | 0) + ')';
export const isIndirect = (type: number): boolean => UNITS[type].range[1] > 1;

/** Movement points a unit has this turn: its move (plus any CO bonus), limited by fuel. */
export function movePoints(s: GameState, u: Unit): number {
  return Math.min(UNITS[u.type].move + moveBonus(s.co[u.owner], s.power[u.owner], u.type), u.fuel);
}

/** Attack range [min, max] of a unit type for the given player. */
export function rangeOf(s: GameState, type: number, owner: number): readonly [number, number] {
  return rangeFor(s.co[owner], type);
}

/** Meter charge the player needs for a power right now. */
export function powerPrice(s: GameState, p: number, kind: 'cop' | 'scop'): number {
  return powerCost(s.co[p], s.powerUses[p], kind === 'cop' ? 'Y' : 'S');
}

/** Whether the player to move can use that power now. */
export function canUsePower(s: GameState, kind: 'cop' | 'scop'): boolean {
  const p = s.turn;
  return s.co[p].modelled && s.power[p] === 'N' && s.meter[p] >= powerPrice(s, p, kind);
}

/** Adds to a player's meter. Nothing charges while their own power is active. */
function charge(s: GameState, p: number, amount: number): void {
  if (s.power[p] !== 'N' || !s.co[p].scopStars) return;
  s.meter[p] = Math.min(powerPrice(s, p, 'scop'), s.meter[p] + amount);
}

/**
 * Fills both meters for damage done to `loser`'s unit: the funds value of the displayed HP lost,
 * in full for the side that lost it and by half for the side that dealt it.
 */
export function chargeForDamage(s: GameState, loser: number, dealer: number, unitType: number, hpLost: number): void {
  const value = UNITS[unitType].cost * hpLost / 10;
  charge(s, loser, value);
  charge(s, dealer, value / 2);
}

export function income(s: GameState, p: number): number {
  let c = 0;
  for (let i = 0; i < s.owner.length; i++) if (s.owner[i] === p && TERRAIN[s.terrain[i]].income) c++;
  return c * s.fundsPerProperty;
}

export function countUnits(s: GameState, p: number): number {
  let c = 0;
  for (const u of s.units) if (u && u.owner === p) c++;
  return c;
}

/**
 * Tiles the unit at idx can get to this turn: move cost per tile, -1 if unreachable. Reachable
 * tiles may hold a unit of its own team (pass-through only); check before stopping there.
 * Pass an array as prevOut to also get each tile's predecessor (see pathTo).
 */
export function reach(s: GameState, idx: number, prevOut?: number[]): Int16Array {
  const u = s.units[idx]!, U = UNITS[u.type];
  const w = weatherFor(s.co[u.owner], s.weather);
  const cost = new Int16Array(s.w * s.h).fill(-1);
  const mp = movePoints(s, u);
  const buckets: number[][] = [];
  for (let i = 0; i <= mp; i++) buckets.push([]);
  cost[idx] = 0; buckets[0].push(idx);
  for (let c = 0; c <= mp; c++) {
    const bucket = buckets[c];
    for (let b = 0; b < bucket.length; b++) {
      const i = bucket[b];
      if (cost[i] !== c) continue;
      for (const j of s.nb[i]) {
        const tc = TERRAIN[s.terrain[j]].costIn[w][U.mt];
        if (!tc) continue;
        const o = s.units[j];
        if (o && !allied(s, o.owner, u.owner)) continue;
        const nc = c + tc;
        if (nc > mp) continue;
        if (cost[j] === -1 || nc < cost[j]) {
          cost[j] = nc; buckets[nc].push(j);
          if (prevOut) prevOut[j] = i;
        }
      }
    }
  }
  return cost;
}

/** Tile-by-tile route (start and end included) for the unit on `from` to walk to `to`. */
export function pathTo(s: GameState, from: number, to: number): number[] | null {
  const prev: number[] = [], cost = reach(s, from, prev);
  if (cost[to] < 0) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev[path[0]]);
  return path;
}

/**
 * Move cost of walking `path` with the unit on its first tile, or null if the route is not legal:
 * steps must be adjacent and passable, must not cross an enemy, and must fit the unit's move and fuel.
 */
export function pathCost(s: GameState, path: number[]): number | null {
  const u = s.units[path[0]];
  if (!u) return null;
  const U = UNITS[u.type];
  const w = weatherFor(s.co[u.owner], s.weather);
  let total = 0;
  for (let k = 1; k < path.length; k++) {
    const j = path[k];
    if (!s.nb[path[k - 1]].includes(j)) return null;
    const tc = TERRAIN[s.terrain[j]].costIn[w][U.mt];
    const o = s.units[j];
    if (!tc || (o && !allied(s, o.owner, u.owner))) return null;
    total += tc;
  }
  return total <= movePoints(s, u) ? total : null;
}

/** Travel cost from the nearest source for a movement type in the current weather, ignoring units and COs. Infinity if cut off. */
export function distMap(s: GameState, mt: number, sources: number[]): number[] {
  const d = new Array<number>(s.w * s.h).fill(Infinity);
  const q: number[] = [];
  for (const i of sources) { d[i] = 0; q.push(i); }
  for (let k = 0; k < q.length; k++) {
    const i = q[k];
    for (const j of s.nb[i]) {
      const tc = TERRAIN[s.terrain[j]].costIn[s.weather][mt];
      if (!tc) continue;
      if (d[i] + tc < d[j]) { d[j] = d[i] + tc; q.push(j); }
    }
  }
  return d;
}

/**
 * Damage % dealt, given both units' displayed HP (1-10), the defender's tile and a luck roll 0-9.
 * `attAmmo` is the attacker's remaining primary ammo; left out, it is assumed to have some.
 * `attOwner` and `defOwner` bring in each side's CO and power; left out, no CO effect applies.
 */
export function calcDamage(
  s: GameState, attType: number, attDisp: number, defType: number, defDisp: number, defIdx: number, luck: number,
  attAmmo = Infinity, attOwner = -1, defOwner = -1,
): number {
  const b = baseDamage(attType, defType, attAmmo);
  if (!b) return 0;
  const stars = UNITS[defType].air ? 0 : TERRAIN[s.terrain[defIdx]].stars;
  const att = attOwner < 0 ? 100 : attackPercent(s.co[attOwner], s.power[attOwner], attType);
  const def = defOwner < 0 ? 100 : defensePercent(s.co[defOwner], s.power[defOwner]);
  const raw = Math.max(0, (b * att / 100 + luck) * (attDisp / 10) * (200 - (def + stars * defDisp)) / 100);
  return Math.floor(Math.ceil(raw * 20 - 1e-9) / 20);
}

/** Enemy tiles a unit of `type` owned by `owner` (with `ammo` shots left) could attack when standing on `from`. */
export function targetsFrom(s: GameState, type: number, owner: number, from: number, ammo = Infinity): number[] {
  const [lo, hi] = rangeOf(s, type, owner), out: number[] = [];
  for (let i = 0; i < s.units.length; i++) {
    const e = s.units[i];
    if (!e || allied(s, e.owner, owner) || !baseDamage(type, e.type, ammo)) continue;
    const d = dist(s, from, i);
    if (d >= lo && d <= hi) out.push(i);
  }
  return out;
}

export function canCapture(s: GameState, unit: Unit, idx: number): boolean {
  const owner = s.owner[idx];
  // A property of a player who is out of the game is open to everyone, their team mates included.
  return !!UNITS[unit.type].capture && !!TERRAIN[s.terrain[idx]].prop && owner !== unit.owner && (owner < 0 || !s.alive[owner] || !allied(s, owner, unit.owner));
}

/** Unit types the player to move can build on tile idx right now (ignoring funds). */
export function buildOptions(s: GameState, idx: number): number[] {
  const kind = TERRAIN[s.terrain[idx]].build;
  if (!kind || s.owner[idx] !== s.turn || s.units[idx] || countUnits(s, s.turn) >= UNIT_LIMIT) return [];
  const out: number[] = [];
  UNITS.forEach((U, t) => {
    if (!U.noBuild && U.domain === kind && !(s.banned && s.banned.has(t))) out.push(t);
  });
  return out;
}

/** Takes a unit off the board; any capture it had in progress is lost. */
export function removeUnit(s: GameState, idx: number): void {
  s.units[idx] = null;
  s.capture[idx] = CAPTURE_MAX;
}

/**
 * Takes a player out of the game. Their units go. Their properties pass to `heir`, the player
 * who took their HQ; a player who is routed instead keeps them on the map in their colour, there
 * for anyone, team mates included, to capture one by one. The game ends once only one team is left.
 */
function eliminate(s: GameState, p: number, heir: number): void {
  s.alive[p] = false;
  for (let i = 0; i < s.units.length; i++) {
    if (s.units[i]?.owner === p) removeUnit(s, i);
    if (s.owner[i] === p && heir >= 0) { s.owner[i] = heir; s.capture[i] = CAPTURE_MAX; }
  }
  const left = new Set(s.team.filter((_, q) => s.alive[q]));
  if (left.size === 1) s.winner = [...left][0];
}

function checkRout(s: GameState, events: string[]): void {
  for (let p = 0; p < s.alive.length && s.winner === null; p++) {
    if (s.alive[p] && s.hadUnits[p] && countUnits(s, p) === 0) {
      events.push('Player ' + (p + 1) + ' has no units left.');
      eliminate(s, p, -1);
    }
  }
}

/** Passes the turn to the next player still in the game. A new day starts when the order wraps round. */
function nextTurn(s: GameState, events: string[]): void {
  do {
    do {
      s.turn = (s.turn + 1) % s.alive.length;
      if (s.turn === 0) s.day++;
    } while (!s.alive[s.turn]);
    startTurn(s, events);
    // A player whose last unit ran out of fuel as their turn began is out, and play moves on.
  } while (s.winner === null && !s.alive[s.turn]);
}

/**
 * The tiles a team can see in fog: around each of its units as far as the unit's vision, and its
 * own properties. Woods and reefs hide what is in them unless a unit is next to them. Infantry
 * and Mech see 3 further from a mountain, and rain shortens everyone's sight by 1.
 */
export function visibleTo(s: GameState, team: number): boolean[] {
  const seen = new Array<boolean>(s.w * s.h).fill(false);
  for (let i = 0; i < seen.length; i++) {
    if (s.owner[i] >= 0 && s.team[s.owner[i]] === team) seen[i] = true;
    const u = s.units[i];
    if (!u || s.team[u.owner] !== team) continue;
    const U = UNITS[u.type];
    let range = U.vision + (U.capture && s.terrain[i] === T.MOUNTAIN ? 3 : 0);
    if (s.weather === 'R') range = Math.max(1, range - 1);
    const x0 = i % s.w, y0 = (i / s.w) | 0;
    for (let y = Math.max(0, y0 - range); y <= Math.min(s.h - 1, y0 + range); y++) {
      const span = range - Math.abs(y - y0);
      for (let x = Math.max(0, x0 - span); x <= Math.min(s.w - 1, x0 + span); x++) {
        const t = y * s.w + x, d = Math.abs(x - x0) + Math.abs(y - y0);
        if (d > 1 && (s.terrain[t] === T.WOOD || s.terrain[t] === T.REEF)) continue;
        seen[t] = true;
      }
    }
  }
  return seen;
}

function startTurn(s: GameState, events: string[]): void {
  const p = s.turn;
  // A power lasts until its owner's next turn; so does the weather it brought.
  s.power[p] = 'N';
  if (s.weatherBy === p) { s.weather = s.baseWeather; s.weatherBy = -1; }
  s.funds[p] += income(s, p);
  for (let i = 0; i < s.units.length; i++) {
    const u = s.units[i];
    if (!u || u.owner !== p) continue;
    u.moved = false;
    const U = UNITS[u.type], terr = TERRAIN[s.terrain[i]];
    const serviced = s.owner[i] === p && terr.repair === U.domain;
    if (serviced) {
      u.fuel = U.fuel;
      u.ammo = U.ammo;
      const d = dispHp(u);
      let steps = Math.min(2, 10 - d);
      while (steps > 0 && s.funds[p] < steps * U.cost / 10) steps--;
      if (steps > 0) {
        s.funds[p] -= steps * U.cost / 10;
        // AWBW repairs exactly 10 HP per step and does not round up to a whole displayed HP.
        u.hp = Math.min(100, u.hp + steps * 10);
      }
    } else if (U.burn && (U.air || U.sea)) {
      u.fuel -= U.burn;
      if (u.fuel <= 0) {
        removeUnit(s, i);
        events.push(U.name + ' at ' + xy(s, i) + ' ran out of fuel and ' + (U.sea ? 'sank.' : 'crashed.'));
      }
    }
  }
  checkRout(s, events);
}

/** Applies an action for the player to move. Mutates the state; on failure nothing changes. */
export function applyAction(s: GameState, a: Action, rng: Rng = Math.random): ActionResult {
  const events: string[] = [];
  const fail = (error: string): ActionResult => ({ ok: false, error, events });
  if (s.winner !== null) return fail('The game is over.');
  const me = s.turn;

  if (a.type === 'end') {
    nextTurn(s, events);
    return { ok: true, events };
  }

  if (a.type === 'build') {
    if (!buildOptions(s, a.at).includes(a.unit)) return fail('Cannot build that there.');
    const U = UNITS[a.unit];
    if (s.funds[me] < U.cost) return fail('Not enough funds.');
    s.funds[me] -= U.cost;
    s.units[a.at] = { type: a.unit, owner: me, hp: 100, fuel: U.fuel, ammo: U.ammo, moved: true };
    s.hadUnits[me] = true;
    events.push('Player ' + (me + 1) + ' builds ' + U.name + ' at ' + xy(s, a.at) + '.');
    return { ok: true, events };
  }

  if (a.type === 'power') {
    if (!s.co[me].modelled) return fail('That CO is not modelled.');
    if (!canUsePower(s, a.kind)) return fail('The power is not ready.');
    const co = s.co[me], sup = a.kind === 'scop';
    // The CO power spends its own cost; the super power empties the meter.
    s.meter[me] = sup ? 0 : s.meter[me] - powerPrice(s, me, 'cop');
    s.powerUses[me]++;
    s.power[me] = sup ? 'S' : 'Y';
    if (co.name === 'Andy') {
      for (const x of s.units) if (x && x.owner === me) x.hp = Math.min(100, x.hp + (sup ? 50 : 20));
    } else if (co.name === 'Olaf') {
      if (sup) for (const x of s.units) if (x && !allied(s, x.owner, me)) x.hp = Math.max(1, x.hp - 20);
      if (s.weatherBy < 0) s.baseWeather = s.weather;
      s.weather = 'S'; s.weatherBy = me;
    }
    events.push('Player ' + (me + 1) + ' (' + co.name + ') uses the ' + (sup ? 'super CO power' : 'CO power') + '.');
    return { ok: true, events };
  }

  const u = s.units[a.from];
  if (!u || u.owner !== me || u.moved) return fail('No ready unit there.');
  const U = UNITS[u.type];
  let cost: number | null | undefined;
  if (a.path) {
    if (a.path[0] !== a.from || a.path[a.path.length - 1] !== a.to) return fail('The path does not match the move.');
    cost = pathCost(s, a.path);
    if (cost === null) return fail('That path is not legal.');
  } else {
    cost = reach(s, a.from)[a.to];
  }
  if (cost === undefined || cost < 0) return fail('Out of reach.');
  if (a.to !== a.from && s.units[a.to]) return fail('Tile is occupied.');
  if (a.act === 'capture' && !canCapture(s, u, a.to)) return fail('Cannot capture there.');
  if (a.act === 'attack') {
    if (isIndirect(u.type) && a.to !== a.from) return fail('Indirect units cannot move and fire.');
    if (a.target === undefined || !targetsFrom(s, u.type, me, a.to, u.ammo).includes(a.target)) return fail('Invalid target.');
  }

  if (a.to !== a.from) {
    s.units[a.from] = null;
    s.capture[a.from] = CAPTURE_MAX;
    s.units[a.to] = u;
    u.fuel -= cost;
  }
  u.moved = true;
  const who = 'P' + (me + 1) + ' ' + U.name;

  if (a.act === 'capture') {
    s.capture[a.to] -= dispHp(u);
    const terr = TERRAIN[s.terrain[a.to]];
    if (s.capture[a.to] <= 0) {
      const loser = s.owner[a.to];
      s.capture[a.to] = CAPTURE_MAX;
      s.owner[a.to] = me;
      events.push(who + ' captures the ' + terr.name + ' at ' + xy(s, a.to) + '.');
      if (s.terrain[a.to] === T.HQ) {
        // Taking an HQ puts its owner out of the game and hands their properties to the captor.
        events.push('HQ captured.' + (loser >= 0 && s.alive.length > 2 ? ' Player ' + (loser + 1) + ' is out of the game.' : ''));
        if (loser >= 0) eliminate(s, loser, me);
        else s.winner = s.team[me];
      }
    } else {
      events.push(who + ' is capturing the ' + terr.name + ' at ' + xy(s, a.to) + ' (' + s.capture[a.to] + ' left).');
    }
  } else if (a.act === 'attack') {
    const target = a.target!;
    const d = s.units[target]!, D = UNITS[d.type], foe = d.owner;
    const defBefore = dispHp(d), attBefore = dispHp(u);
    const dmg = calcDamage(s, u.type, attBefore, d.type, defBefore, target, Math.floor(rng() * 10), u.ammo, me, foe);
    if (usesPrimary(u.type, d.type, u.ammo)) u.ammo--;
    d.hp -= dmg;
    chargeForDamage(s, foe, me, d.type, defBefore - Math.max(0, dispHp(d)));
    let line = who + ' hits ' + D.name + ' at ' + xy(s, target) + ' for ' + dmg + '%';
    if (d.hp <= 0) {
      removeUnit(s, target);
      line += ', destroying it';
    } else if (!isIndirect(u.type) && !isIndirect(d.type) && baseDamage(d.type, u.type, d.ammo)) {
      const back = calcDamage(s, d.type, dispHp(d), u.type, attBefore, a.to, Math.floor(rng() * 10), d.ammo, foe, me);
      if (usesPrimary(d.type, u.type, d.ammo)) d.ammo--;
      u.hp -= back;
      chargeForDamage(s, me, foe, u.type, attBefore - Math.max(0, dispHp(u)));
      line += '; takes ' + back + '% back';
      if (u.hp <= 0) { removeUnit(s, a.to); line += ' and is destroyed'; }
    }
    events.push(line + '.');
    checkRout(s, events);
    // Losing its last unit in its own attack puts the mover out; play passes on.
    if (s.winner === null && !s.alive[me]) nextTurn(s, events);
  } else if (a.to !== a.from) {
    events.push(who + ' moves to ' + xy(s, a.to) + '.');
  }
  return { ok: true, events };
}
