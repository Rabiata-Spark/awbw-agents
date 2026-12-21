// The heuristic bot: a fast, model-free player. The agent harness uses it as the fallback when a
// model fails or runs over budget, and as the baseline that skill-guided agents must beat.
//
// It is stateless: nextAction(state, level) looks at the position and returns the single best next
// action for the player to move. Call it repeatedly until it returns { type: 'end' }.
//
// Each call scores every action of every ready unit (wait / capture / attack on every reachable
// tile) and plays the one that gains most over standing still. When no unit is left, it builds.
import {
  CAPTURE_MAX, DMG, T, TERRAIN, TREADS, UNITS,
  allied, baseDamage, buildOptions, calcDamage, canCapture, canUsePower, dispHp, dist, distMap, income, isIndirect, rangeOf, reach, targetsFrom,
} from '../engine';
import type { Action, GameState, Unit, UnitAction } from '../engine';

export interface Level {
  /** Random noise added to action scores. */
  noise: number;
  /** How much expected enemy retaliation counts against a tile; 0 ignores danger. */
  threat: number;
  /** Random noise added to build scores. */
  buildNoise: number;
}

export type LevelName = 'easy' | 'normal' | 'hard';

export const LEVELS: Record<LevelName, Level> = {
  easy: { noise: 700, threat: 0, buildNoise: 25 },
  normal: { noise: 250, threat: 0.3, buildNoise: 8 },
  hard: { noise: 0, threat: 0.5, buildNoise: 0 },
};

/** Expected luck roll, rounded down. */
const LUCK = 4;

interface Ctx {
  s: GameState;
  cfg: Level;
  me: number;
  n: number;
  mine: number[];
  /** Tiles of enemy units. Team mates' units are in neither list. */
  enemies: number[];
  /** Per enemy: the tiles it can hit on its next turn. */
  cover: Uint8Array[];
  /** Cached distance maps. */
  dm: (key: string, mt: number, sources: number[]) => number[];
  /** Capturing unit tile -> the property it is heading for. */
  assigned: Map<number, number>;
  /** Where my home is: my HQ, or failing that my properties, or my units. */
  home: number[];
  /** The same for every enemy still in the game, together. */
  enemyHome: number[];
}

function makeCtx(s: GameState, cfg: Level): Ctx {
  const me = s.turn, n = s.w * s.h;
  const mine: number[] = [], enemies: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = s.units[i];
    if (!u) continue;
    if (u.owner === me) mine.push(i);
    else if (!allied(s, u.owner, me)) enemies.push(i);
  }
  const cover = enemies.map(i => {
    const u = s.units[i]!, c = new Uint8Array(n);
    if (isIndirect(u.type)) {
      const [lo, hi] = rangeOf(s, u.type, u.owner);
      for (let t = 0; t < n; t++) { const d = dist(s, i, t); if (d >= lo && d <= hi) c[t] = 1; }
    } else {
      const r = reach(s, i);
      for (let t = 0; t < n; t++) if (r[t] >= 0) for (const j of s.nb[t]) c[j] = 1;
    }
    return c;
  });
  const maps = new Map<string, number[]>();
  const dm = (key: string, mt: number, sources: number[]): number[] => {
    const k = key + mt;
    let m = maps.get(k);
    if (!m) { m = distMap(s, mt, sources); maps.set(k, m); }
    return m;
  };
  // Not every map has an HQ for each side (some use labs), so a home is never assumed.
  const homeOf = (p: number): number[] => {
    // The HQ, while that player still holds it.
    const hq = s.terrain.findIndex((t, i) => t === T.HQ && s.owner[i] === p);
    if (hq >= 0) return [hq];
    return s.owner.flatMap((o, i) => (o === p && TERRAIN[s.terrain[i]].prop ? [i] : []));
  };
  const foes = s.alive.flatMap((alive, p) => (alive && !allied(s, p, me) ? [p] : []));
  let home = homeOf(me), enemyHome = foes.flatMap(homeOf);
  if (!home.length) home = mine;
  if (!enemyHome.length) enemyHome = enemies;
  const ctx: Ctx = { s, cfg, me, n, mine, enemies, cover, dm, assigned: new Map(), home, enemyHome };
  assignCaptures(ctx);
  return ctx;
}

/** Give each capturing unit its own property to walk to, nearest pairs first. */
function assignCaptures(ctx: Ctx): void {
  const { s, me } = ctx;
  const capturers = ctx.mine.filter(i => UNITS[s.units[i]!.type].capture);
  const props: number[] = [];
  for (let i = 0; i < ctx.n; i++) {
    if (!TERRAIN[s.terrain[i]].prop || (s.owner[i] >= 0 && s.alive[s.owner[i]] && allied(s, s.owner[i], me))) continue;
    const o = s.units[i];
    if (o && o.owner === me && !UNITS[o.type].capture) continue;
    props.push(i);
  }
  const pairs: [number, number, number][] = [];
  for (const p of props) {
    for (const c of capturers) {
      const d = ctx.dm('p' + p + '_', UNITS[s.units[c]!.type].mt, [p])[c];
      if (d < Infinity) pairs.push([d - (s.terrain[p] === T.BASE ? 1 : 0), c, p]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const takenProp = new Set<number>();
  for (const [, c, p] of pairs) {
    if (ctx.assigned.has(c) || takenProp.has(p)) continue;
    ctx.assigned.set(c, p); takenProp.add(p);
  }
}

/** Distance-to-goal map for the unit standing on idx. */
function goalMap(ctx: Ctx, idx: number): number[] {
  const { s, me } = ctx, u = s.units[idx]!, U = UNITS[u.type];
  if (U.capture) {
    const p = ctx.assigned.get(idx);
    return p !== undefined ? ctx.dm('p' + p + '_', U.mt, [p]) : ctx.dm('ehq', U.mt, ctx.enemyHome);
  }
  if (dispHp(u) <= 3) {
    const want = U.domain, homes: number[] = [];
    for (let i = 0; i < ctx.n; i++) {
      if (s.owner[i] === me && TERRAIN[s.terrain[i]].repair === want && (!s.units[i] || i === idx)) homes.push(i);
    }
    if (homes.length) return ctx.dm('home' + want, U.mt, homes);
  }
  const prey = ctx.enemies.filter(i => baseDamage(u.type, s.units[i]!.type, u.ammo) > 0);
  if (prey.length) return ctx.dm('prey' + u.type + '_', U.mt, prey);
  const onlyAir = DMG[u.type][0] === 0;
  return onlyAir ? ctx.dm('mhq', U.mt, ctx.home) : ctx.dm('ehq', U.mt, ctx.enemyHome);
}

/** Expected value lost on the enemy's next turn if this unit ends on tile t. */
function threat(ctx: Ctx, u: Unit, t: number): number {
  const { s } = ctx;
  let dmg = 0;
  for (let k = 0; k < ctx.enemies.length; k++) {
    if (!ctx.cover[k][t]) continue;
    const e = s.units[ctx.enemies[k]];
    if (!e) continue;
    dmg += calcDamage(s, e.type, dispHp(e), u.type, dispHp(u), t, LUCK, e.ammo, e.owner, u.owner);
  }
  return Math.min(dmg, u.hp) / 100 * UNITS[u.type].cost;
}

function bestForUnit(ctx: Ctx, idx: number): { action: UnitAction; gain: number } {
  const { s, cfg, me } = ctx, u = s.units[idx]!, U = UNITS[u.type];
  const r = reach(s, idx), D = goalMap(ctx, idx);
  const indirect = isIndirect(u.type), hp = dispHp(u);
  const noise = () => (cfg.noise ? (Math.random() - 0.5) * cfg.noise : 0);
  let best: { action: UnitAction; score: number } | null = null, stay = 0;

  for (let t = 0; t < ctx.n; t++) {
    if (r[t] < 0 || (t !== idx && s.units[t])) continue;
    const terr = TERRAIN[s.terrain[t]];
    let d = D[t] === Infinity ? 60 : D[t];
    if (indirect) d = Math.max(0, d - 2);
    const risk = cfg.threat ? threat(ctx, u, t) : 0;
    let pos = -d * 120 + (U.air ? 0 : terr.stars * 25) - risk * cfg.threat * (indirect ? 1.6 : 1);
    if (indirect) pos += 150 * targetsFrom(s, u.type, me, t, u.ammo).length;
    // Do not park on our own factories.
    if (terr.build && s.owner[t] === me) pos -= 600;

    const consider = (action: UnitAction, score: number) => {
      score += noise();
      if (t === idx && action.act === 'wait') stay = score;
      if (!best || score > best.score) best = { action, score };
    };
    consider({ type: 'unit', from: idx, to: t, act: 'wait' }, pos);

    if (canCapture(s, u, t)) {
      const left = s.capture[t] - hp, done = left <= 0, isHq = s.terrain[t] === T.HQ;
      let bonus = 2500 + (CAPTURE_MAX - Math.max(left, 0)) * 80 + (done ? 3000 : 0);
      if (isHq) bonus += done ? 1e6 : 5000;
      if (s.terrain[t] === T.BASE || s.terrain[t] === T.AIRPORT) bonus += 1500;
      // A unit that is mid-capture accepts more danger to finish the job.
      consider({ type: 'unit', from: idx, to: t, act: 'capture' }, pos + bonus + risk * cfg.threat * 0.6);
    }

    if (!indirect || t === idx) {
      for (const target of targetsFrom(s, u.type, me, t, u.ammo)) {
        const e = s.units[target]!, EU = UNITS[e.type];
        const dealt = Math.min(e.hp, calcDamage(s, u.type, hp, e.type, dispHp(e), target, LUCK, u.ammo, me, e.owner));
        const kill = dealt >= e.hp;
        const val = dealt / 100 * EU.cost;
        let loss = 0;
        if (!kill && !indirect && !isIndirect(e.type) && baseDamage(e.type, u.type, e.ammo)) {
          const back = calcDamage(s, e.type, Math.ceil((e.hp - dealt) / 10), u.type, hp, t, LUCK, e.ammo, e.owner, me);
          loss = Math.min(back, u.hp) / 100 * U.cost;
        }
        let bonus = 100 + val - 0.9 * loss + (kill ? 400 + 0.2 * EU.cost : 0);
        const capturing = s.capture[target] < CAPTURE_MAX;
        if (capturing) bonus += 1500 + val * 0.5 + (s.terrain[target] === T.HQ ? 50000 : 0);
        else if (val < loss * 0.7) bonus -= 500;
        consider({ type: 'unit', from: idx, to: t, act: 'attack', target }, pos + bonus);
      }
    }
  }
  // The unit's own tile is always reachable, so `best` is set.
  const chosen = best!;
  return { action: chosen.action, gain: chosen.score - stay };
}

function chooseBuild(ctx: Ctx): Action | null {
  const { s, cfg, me } = ctx;
  const funds = s.funds[me], inc = income(s, me);
  const bases: number[] = [], airports: number[] = [];
  const toFront = ctx.dm('ehq', TREADS, ctx.enemyHome);
  for (let i = 0; i < ctx.n; i++) {
    if (!buildOptions(s, i).length) continue;
    if (s.terrain[i] === T.AIRPORT) airports.push(i);
    else if (s.terrain[i] === T.BASE) bases.push(i);
  }
  const front = (tile: number) => (toFront[tile] === Infinity ? 1e6 : toFront[tile]);
  bases.sort((a, b) => front(a) - front(b));
  if (!bases.length && !airports.length) return null;

  const count = new Array<number>(UNITS.length).fill(0);
  for (const i of ctx.mine) count[s.units[i]!.type]++;
  const capturers = count[0] + count[1];
  let propsLeft = 0;
  for (let i = 0; i < ctx.n; i++) if (TERRAIN[s.terrain[i]].prop && (s.owner[i] < 0 || !allied(s, s.owner[i], me))) propsLeft++;
  const banned = (t: number) => !!(s.banned && s.banned.has(t));
  const infantry: Action | null = bases.length && funds >= 1000 && !banned(0) ? { type: 'build', at: bases[0], unit: 0 } : null;
  const needInfantry = infantry !== null && capturers < Math.min(5, 2 + propsLeft / 3);

  // Pick the unit type that trades best against what the enemy has on the board.
  const foes = ctx.enemies.map(i => s.units[i]!);
  let indirects = 0, directs = 0;
  UNITS.forEach((U, t) => {
    if (U.capture) return;
    if (isIndirect(t)) indirects += count[t]; else directs += count[t];
  });
  const budget = Math.max(funds, inc * 2);
  let want: { score: number; unit: number; at: number; cost: number } | null = null;
  UNITS.forEach((U, t) => {
    // Ships are left to the model-driven agents: this bot does not know how to use them.
    if (t === 0 || U.noBuild || U.sea || U.cost > budget || banned(t)) return;
    const site = U.air ? airports[0] : bases[0];
    if (site === undefined) return;
    let score: number;
    if (!foes.length) score = t === 3 ? 20 : 0;
    else {
      let off = 0, def = 0;
      for (const e of foes) {
        off += DMG[t][e.type] / 100 * UNITS[e.type].cost * (e.hp / 100);
        def += DMG[e.type][t] / 100 * U.cost;
      }
      score = (off - 0.6 * def) / foes.length / Math.sqrt(U.cost);
    }
    score -= 6 * count[t];
    if (isIndirect(t) && indirects * 2 >= directs) score -= 30;
    score += (Math.random() - 0.5) * cfg.buildNoise;
    if (score > 0 && (!want || score > want.score)) want = { score, unit: t, at: site, cost: U.cost };
  });
  const pick = want as { score: number; unit: number; at: number; cost: number } | null;

  // Foot soldiers come first while money is tight; once there is real money, a combat unit takes
  // the front base and infantry fills whatever is left.
  const rich = pick !== null && pick.cost <= funds && funds >= 15000;
  if (needInfantry && !(rich && capturers >= 2)) return infantry;
  if (pick && pick.cost <= funds) return { type: 'build', at: pick.at, unit: pick.unit };
  // Saving up for something bigger: only add infantry if it does not delay the purchase.
  if (infantry && capturers < 8 && (!pick || funds - 1000 + inc >= pick.cost)) return infantry;
  return null;
}

/** Whether to use a power now. The super power is used as soon as it is ready. */
function choosePower(ctx: Ctx): Action | null {
  const { s, me } = ctx;
  if (canUsePower(s, 'scop')) return { type: 'power', kind: 'scop' };
  if (!canUsePower(s, 'cop')) return null;
  const co = s.co[me].name;
  if (co === 'Andy') {
    // Worth it once the army is missing a fair amount of health.
    let missing = 0;
    for (const i of ctx.mine) missing += Math.min(2, 10 - dispHp(s.units[i]!));
    return missing >= 6 ? { type: 'power', kind: 'cop' } : null;
  }
  if (co === 'Max') {
    // Worth it when several of the units it boosts can attack this turn.
    let ready = 0;
    for (const i of ctx.mine) {
      const u = s.units[i]!;
      if (u.moved || isIndirect(u.type) || UNITS[u.type].capture) continue;
      const r = reach(s, i);
      if (r.some((c, t) => c >= 0 && (t === i || !s.units[t]) && targetsFrom(s, u.type, me, t, u.ammo).length > 0)) ready++;
    }
    return ready >= 2 ? { type: 'power', kind: 'cop' } : null;
  }
  // Olaf's CO power only brings snow; the bot saves the meter for his super power.
  return null;
}

/** The single best next action for the player to move. */
export function nextAction(s: GameState, level: LevelName | Level = 'normal'): Action {
  const cfg = typeof level === 'string' ? LEVELS[level] ?? LEVELS.normal : level;
  const ctx = makeCtx(s, cfg);
  const power = choosePower(ctx);
  if (power) return power;
  let best: { action: UnitAction; gain: number } | null = null;
  for (const idx of ctx.mine) {
    if (s.units[idx]!.moved) continue;
    const r = bestForUnit(ctx, idx);
    if (!best || r.gain > best.gain) best = r;
  }
  if (best) return best.action;
  return chooseBuild(ctx) ?? { type: 'end' };
}
