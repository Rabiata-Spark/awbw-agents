// Replays: checking the engine against games that were really played.
//
// AWBW serves every finished turn of a game as a list of actions with their results. checkReplay
// walks such a game through the engine and compares what the engine says should happen with what
// did happen: where units could move, fuel burned, capture points, damage, ammo, funds and repairs.
// It is how the rules are verified, and it is the regression test for every rules change.
import {
  CAPTURE_MAX, TERRAIN, UNIT, UNITS,
  applyAction, baseDamage, calcDamage, chargeForDamage, dispHp, dist, income, isIndirect, newGame, pathCost, pathTo, powerPrice, removeUnit,
  targetsFrom, usesPrimary, xy,
} from '../engine';
import type { Action, GameMap, GameOptions, GameState, Rng, Unit, Weather } from '../engine';
import { readPosition } from './position';
import { expandSnapshot } from './snapshot';
import type { CoRow, PlayerRow, Snapshot } from './snapshot';

/**
 * One recorded action and its result. Tiles are indexes (y * width + x); units and players are
 * referred to by the ids used in the replay's snapshot; HP is the displayed 0-10 value.
 */
export type ReplayAction =
  | ['M', unit: number, path: number[], fuelAfter: number]
  | ['C', tile: number, captureAfter: number, ownerAfter: number]
  | ['F', attacker: number, attackerHp: number, attackerAmmo: number, defender: number, defenderHp: number, defenderAmmo: number,
      /** Both power meters after the fight, in funds of damage. */ attackerMeter?: number, defenderMeter?: number]
  | ['B', unitName: string, tile: number, unit: number]
  | ['N', day: number, nextPlayer: number, nextFunds: number, repaired: [unit: number, hp: number][], weather?: string]
  | ['P', player: number, power: 'Y' | 'S']
  | ['?', actionName: string];

export interface Replay {
  /** The position before the first recorded action. */
  snapshot: Snapshot;
  /** Actions per turn, in order. A move followed by a capture or attack is two entries. */
  turns: ReplayAction[][];
}

export interface ReplayReport {
  turns: number;
  actions: number;
  /** Per kind of check: how often the engine agreed with the replay and how often it did not. */
  checks: Record<string, { ok: number; bad: number }>;
  /** The first disagreements, one line each. */
  mismatches: string[];
  /** Why checking stopped before the end, if it did. */
  stopped?: string;
}

const MAX_MISMATCH_LINES = 50;

/** Displayed HP values a unit can be left with by an attack, over every luck roll and hidden HP. */
function outcomes(s: GameState, attType: number, attDisp: number, attAmmo: number, attOwner: number, def: Unit, defTile: number): Set<number> {
  const out = new Set<number>(), disp = dispHp(def);
  for (let luck = 0; luck <= 9; luck++) {
    const dmg = calcDamage(s, attType, attDisp, def.type, disp, defTile, luck, attAmmo, attOwner, def.owner);
    // The replay only shows displayed HP, so the unit's true HP is anywhere in that band of ten.
    for (let hp = (disp - 1) * 10 + 1; hp <= disp * 10; hp++) out.add(Math.max(0, Math.ceil((hp - dmg) / 10)));
  }
  return out;
}

/** Walks a replay through the engine and reports where the two disagree. */
export function checkReplay(replay: Replay): ReplayReport {
  const report: ReplayReport = { turns: 0, actions: 0, checks: {}, mismatches: [] };
  const pos = readPosition(expandSnapshot(replay.snapshot));
  if (pos.problems) return { ...report, stopped: pos.problems.join(' ') };
  const { state: s, ids } = pos;
  s.banned = null;
  const where = new Map<number, number>();
  for (const [tile, id] of Object.entries(ids.unit)) where.set(id, Number(tile));
  const side = (pid: number) => ids.pids.findIndex(p => String(p) === String(pid));

  let label = '';
  const tally = (check: string, ok: boolean, detail: () => string) => {
    const c = (report.checks[check] ??= { ok: 0, bad: 0 });
    if (ok) { c.ok++; return; }
    c.bad++;
    if (report.mismatches.length < MAX_MISMATCH_LINES) report.mismatches.push(label + check + ': ' + detail());
  };
  const unitOf = (id: number): { tile: number; unit: Unit } | null => {
    const tile = where.get(id);
    const unit = tile === undefined ? null : s.units[tile];
    return unit ? { tile: tile!, unit } : null;
  };

  outer: for (let t = 0; t < replay.turns.length; t++) {
    report.turns = t + 1;
    const acts = replay.turns[t];
    for (let i = 0; i < acts.length; i++) {
      const act = acts[i];
      report.actions++;
      label = 'turn ' + (t + 1) + ', action ' + (i + 1) + ', ';

      if (act[0] === 'M') {
        const [, id, path, fuel] = act;
        const u = unitOf(id);
        if (!u) { report.stopped = label + 'the moving unit is not on the board'; break outer; }
        const to = path[path.length - 1];
        tally('move start', u.tile === path[0], () => 'engine has the unit at ' + xy(s, u.tile) + ', replay at ' + xy(s, path[0]));
        const res = applyAction(s, { type: 'unit', from: u.tile, to, act: 'wait', path: u.tile === path[0] ? path : undefined });
        tally('move legal', res.ok, () => UNITS[u.unit.type].name + ' ' + xy(s, u.tile) + ' -> ' + xy(s, to) + ': ' + res.error);
        if (!res.ok && to !== u.tile) {
          // Follow the replay so that one disagreement does not cascade.
          s.units[u.tile] = null; s.capture[u.tile] = CAPTURE_MAX; s.units[to] = u.unit;
        }
        where.set(id, to);
        tally('fuel', u.unit.fuel === fuel, () => UNITS[u.unit.type].name + ' at ' + xy(s, to) + ': engine ' + u.unit.fuel + ', replay ' + fuel);
        u.unit.fuel = fuel;
        u.unit.moved = true;
      } else if (act[0] === 'C') {
        const [, tile, cap, ownerPid] = act;
        const unit = s.units[tile];
        if (!unit) { report.stopped = label + 'no unit on the tile being captured'; break outer; }
        unit.moved = false;
        const res = applyAction(s, { type: 'unit', from: tile, to: tile, act: 'capture' });
        // AWBW only reports the owner once a capture completes; until then the old owner stands.
        const owner = cap < CAPTURE_MAX ? s.owner[tile] : ownerPid ? side(ownerPid) : -1;
        tally('capture', res.ok && s.capture[tile] === cap && s.owner[tile] === owner,
          () => TERRAIN[s.terrain[tile]].name + ' at ' + xy(s, tile) + ': engine ' + (res.ok ? s.capture[tile] + ' points, owner ' + s.owner[tile] : res.error) + '; replay ' + cap + ' points, owner ' + owner);
        s.capture[tile] = cap; s.owner[tile] = owner; unit.moved = true;
        if (s.winner !== null) break outer;
      } else if (act[0] === 'F') {
        const [, attId, attHp, attAmmo, defId, defHp, defAmmo, attMeter, defMeter] = act;
        const a = unitOf(attId), d = unitOf(defId);
        if (!a || !d) { report.stopped = label + 'a unit in the attack is not on the board'; break outer; }
        const A = UNITS[a.unit.type], D = UNITS[d.unit.type];
        const who = A.name + ' at ' + xy(s, a.tile) + ' on ' + D.name + ' at ' + xy(s, d.tile);
        tally('attack legal', targetsFrom(s, a.unit.type, a.unit.owner, a.tile, a.unit.ammo).includes(d.tile), () => who);
        const attDisp = dispHp(a.unit), defDisp = dispHp(d.unit);
        const hits = outcomes(s, a.unit.type, attDisp, a.unit.ammo, a.unit.owner, d.unit, d.tile);
        tally('damage', hits.has(defHp), () => who + ': defender ' + defDisp + ' -> ' + defHp + ' HP, engine allows ' + [...hits].sort((x, y) => x - y).join('/'));
        const attSpent = usesPrimary(a.unit.type, d.unit.type, a.unit.ammo) ? 1 : 0;
        // A destroyed unit is reported with no ammo, so only survivors are compared.
        if (attHp > 0) tally('ammo', a.unit.ammo - attSpent === attAmmo, () => who + ': attacker ammo engine ' + (a.unit.ammo - attSpent) + ', replay ' + attAmmo);
        const counters = defHp > 0 && !isIndirect(a.unit.type) && !isIndirect(d.unit.type) && dist(s, a.tile, d.tile) === 1 &&
          baseDamage(d.unit.type, a.unit.type, d.unit.ammo) > 0;
        if (counters) {
          const back = outcomes(s, d.unit.type, defHp, d.unit.ammo, d.unit.owner, a.unit, a.tile);
          tally('counterattack', back.has(attHp), () => who + ': attacker ' + attDisp + ' -> ' + attHp + ' HP, engine allows ' + [...back].sort((x, y) => x - y).join('/'));
          const defSpent = usesPrimary(d.unit.type, a.unit.type, d.unit.ammo) ? 1 : 0;
          if (attHp > 0 || defSpent === 0 || defAmmo > 0) tally('ammo', d.unit.ammo - defSpent === defAmmo, () => who + ': defender ammo engine ' + (d.unit.ammo - defSpent) + ', replay ' + defAmmo);
        } else {
          tally('counterattack', attHp === attDisp, () => who + ': engine expects no counterattack, replay attacker ' + attDisp + ' -> ' + attHp + ' HP');
        }
        if (attMeter !== undefined && defMeter !== undefined) {
          const mine = a.unit.owner, theirs = d.unit.owner;
          chargeForDamage(s, theirs, mine, d.unit.type, defDisp - defHp);
          chargeForDamage(s, mine, theirs, a.unit.type, attDisp - attHp);
          tally('power meter', s.meter[mine] === attMeter && s.meter[theirs] === defMeter,
            () => who + ': engine ' + s.meter[mine] + ' / ' + s.meter[theirs] + ', replay ' + attMeter + ' / ' + defMeter);
          s.meter[mine] = attMeter; s.meter[theirs] = defMeter;
        }
        // Take the real result, whatever the dice were.
        if (attHp > 0) a.unit.ammo = attAmmo;
        if (defHp > 0) d.unit.ammo = defAmmo;
        a.unit.moved = true;
        for (const [x, hp, id] of [[a, attHp, attId], [d, defHp, defId]] as const) {
          if (hp <= 0) { removeUnit(s, x.tile); where.delete(id); }
          else if (dispHp(x.unit) !== hp) x.unit.hp = hp * 10;
        }
      } else if (act[0] === 'B') {
        const [, name, tile, id] = act;
        const type = UNIT[name];
        if (type === undefined) { report.stopped = label + 'unknown unit ' + name; break outer; }
        const U = UNITS[type];
        const res = U.noBuild ? null : applyAction(s, { type: 'build', at: tile, unit: type });
        if (res) tally('build', res.ok, () => name + ' at ' + xy(s, tile) + ': ' + res.error);
        if (!res || !res.ok) {
          s.units[tile] = { type, owner: s.turn, hp: 100, fuel: U.fuel, ammo: U.ammo, moved: true };
          s.funds[s.turn] -= U.cost;
        }
        where.set(id, tile);
      } else if (act[0] === 'N') {
        const [, day, nextPid, funds, repaired, weather] = act;
        applyAction(s, { type: 'end' });
        // Random weather is the site's dice, so it is taken from the replay.
        if (weather === 'C' || weather === 'R' || weather === 'S') s.weather = weather;
        tally('turn order', s.turn === side(nextPid) && s.day === day, () => 'engine player ' + s.turn + ' day ' + s.day + ', replay player ' + side(nextPid) + ' day ' + day);
        tally('funds', s.funds[s.turn] === funds, () => 'start of day ' + day + ' for player ' + (s.turn + 1) + ': engine ' + s.funds[s.turn] + ', replay ' + funds);
        s.funds[s.turn] = funds;
        for (const [id, hp] of repaired) {
          const u = unitOf(id);
          if (!u) continue;
          tally('repair', dispHp(u.unit) === hp, () => UNITS[u.unit.type].name + ' at ' + xy(s, u.tile) + ': engine ' + dispHp(u.unit) + ' HP, replay ' + hp);
          if (dispHp(u.unit) !== hp) u.unit.hp = hp * 10;
        }
        for (const [id, tile] of where) if (!s.units[tile]) where.delete(id);
      } else if (act[0] === 'P') {
        const [, pid, kind] = act;
        const p = side(pid);
        if (s.co[p].modelled) {
          const res = applyAction(s, { type: 'power', kind: kind === 'S' ? 'scop' : 'cop' });
          tally('power', res.ok && p === s.turn, () => s.co[p].name + ': ' + (res.error ?? 'used out of turn'));
          if (!res.ok) { s.power[p] = kind; s.powerUses[p]++; s.meter[p] = 0; }
        } else {
          // A CO whose power is not modelled: record that it is active, and carry on.
          s.power[p] = kind; s.powerUses[p]++;
          s.meter[p] = kind === 'S' ? 0 : Math.max(0, s.meter[p] - powerPrice(s, p, 'cop'));
        }
      } else {
        report.stopped = label + 'the action "' + act[1] + '" is not supported yet';
        break outer;
      }
    }
  }
  return report;
}

/** One paragraph per check, for printing. */
export function formatReport(r: ReplayReport): string {
  const lines = ['Checked ' + r.actions + ' actions over ' + r.turns + ' turns.'];
  for (const [name, c] of Object.entries(r.checks)) {
    lines.push('  ' + name.padEnd(14) + String(c.ok).padStart(5) + ' agree' + (c.bad ? String(c.bad).padStart(5) + ' DISAGREE' : ''));
  }
  if (r.stopped) lines.push('Stopped early: ' + r.stopped);
  if (r.mismatches.length) lines.push('', 'Disagreements:', ...r.mismatches.map(m => '  ' + m));
  return lines.join('\n');
}

/** A Snapshot of an engine state, with the given unit ids. Players are numbered 1 and 2. */
export function snapshotFromState(s: GameState, unitIds: Map<number, number>): Snapshot {
  const names: string[] = [], rows: string[] = [], bl: string[] = [], ul: string[] = [];
  for (let y = 0; y < s.h; y++) {
    const row: string[] = [];
    for (let x = 0; x < s.w; x++) {
      const i = y * s.w + x, terr = TERRAIN[s.terrain[i]];
      if (terr.prop) {
        const o = s.owner[i];
        bl.push([x, y, (o < 0 ? 'Neutral ' : 'Player' + (o + 1) + ' ') + terr.name, o + 1, s.capture[i], bl.length + 1].join(';'));
        row.push('b');
      } else {
        let n = names.indexOf(terr.name);
        if (n < 0) n = names.push(terr.name) - 1;
        row.push(String(n));
      }
    }
    rows.push(row.join(' '));
  }
  s.units.forEach((u, i) => {
    if (u) ul.push([unitIds.get(i), u.owner + 1, UNITS[u.type].name, i % s.w, (i / s.w) | 0, dispHp(u), u.fuel, u.moved ? 1 : 0, 'N', u.ammo].join(';'));
  });
  // Power values are written the way the page holds them: funds of damage times ten.
  const co: Record<string, CoRow> = {};
  const everyone = s.funds.map((_, p) => p);
  for (const p of everyone) {
    const c = s.co[p];
    co[p + 1] = [c.name, s.meter[p] * 10, s.power[p], powerPrice(s, p, 'cop') * 10, powerPrice(s, p, 'scop') * 10, c.copStars * 90000, c.scopStars * 90000];
  }
  return {
    maxX: s.w, maxY: s.h, gameDay: s.day, currentTurn: s.turn + 1, playerKeys: everyone.map(p => p + 1), co, weather: s.weather,
    fog: s.fog ? 'Y' : 'N',
    pl: everyone.map((p): PlayerRow => [p + 1, p + 1, s.funds[p], s.alive[p] ? 'N' : 'Y', String.fromCharCode(65 + s.team[p]), income(s, p)]),
    names, grid: rows.join('|') + '|', bl, ul,
  };
}

/** Plays a game in the engine and records it in the replay format. */
export function recordGame(
  map: GameMap, choose: (s: GameState) => Action, opts: { maxDays?: number; rng?: Rng } & GameOptions = {},
): Replay {
  const s = newGame(map, opts), rng = opts.rng ?? Math.random;
  const idAt = new Map<number, number>();
  let nextId = 1;
  s.units.forEach((u, i) => { if (u) idAt.set(i, nextId++); });
  const snapshot = snapshotFromState(s, idAt);
  const turns: ReplayAction[][] = [[]];

  while (s.winner === null && s.day <= (opts.maxDays ?? 40)) {
    const a = choose(s), cur = turns[turns.length - 1];
    if (a.type === 'end') {
      const before = new Map<number, number>();
      s.units.forEach((u, i) => { if (u) before.set(i, dispHp(u)); });
      applyAction(s, a, rng);
      const repaired: [number, number][] = [];
      for (const [tile, id] of [...idAt]) {
        const u = s.units[tile];
        if (!u) idAt.delete(tile);
        else if (dispHp(u) !== before.get(tile)) repaired.push([id, dispHp(u)]);
      }
      cur.push(['N', s.day, s.turn + 1, s.funds[s.turn], repaired, s.weather as Weather]);
      turns.push([]);
    } else if (a.type === 'power') {
      const p = s.turn;
      if (!applyAction(s, a, rng).ok) throw new Error('The engine refused its own power.');
      cur.push(['P', p + 1, a.kind === 'scop' ? 'S' : 'Y']);
    } else if (a.type === 'build') {
      if (!applyAction(s, a, rng).ok) throw new Error('The engine refused its own build.');
      idAt.set(a.at, nextId);
      cur.push(['B', UNITS[a.unit].name, a.at, nextId++]);
    } else {
      const id = idAt.get(a.from)!, mover = s.units[a.from]!;
      const path = a.path ?? pathTo(s, a.from, a.to)!;
      const fuelAfter = mover.fuel - (pathCost(s, path) ?? 0);
      const targetId = a.target === undefined ? 0 : idAt.get(a.target)!;
      if (!applyAction(s, { ...a, path }, rng).ok) throw new Error('The engine refused its own action.');
      idAt.delete(a.from);
      if (a.to !== a.from) cur.push(['M', id, path, fuelAfter]);
      const me = s.units[a.to] === mover ? mover : null;
      if (me) idAt.set(a.to, id);
      if (a.act === 'capture') cur.push(['C', a.to, s.capture[a.to], s.owner[a.to] + 1]);
      if (a.act === 'attack') {
        const d = s.units[a.target!];
        cur.push(['F', id, me ? dispHp(me) : 0, me ? me.ammo : 0, targetId, d ? dispHp(d) : 0, d ? d.ammo : 0, s.meter[s.turn], s.meter[1 - s.turn]]);
        if (!d) idAt.delete(a.target!);
      }
    }
  }
  return { snapshot, turns };
}

/**
 * The expression to evaluate on an AWBW game page to record the first `turns` turns of that game
 * as a Replay (a JSON string). It asks the site for one turn at a time, half a second apart, and
 * replaces every player and unit id with a small number.
 */
export function dumpReplayJs(turns: number): string {
  return `(async n=>{
const order=playerKeys.slice().sort((a,b)=>playersInfo[a].players_order-playersInfo[b].players_order);
const q=(turn,initial)=>axios.post('api/game/load_replay.php',{gameId:+gameId,turn,turnPId:order[turn%order.length],turnDay:Math.floor(turn/order.length)+1,initial}).then(r=>r.data);
const uid=new Map(),U=id=>{id=+id;if(!uid.has(id))uid.set(id,uid.size+1);return uid.get(id)};
const P=id=>order.findIndex(p=>String(p)===String(id))+1,tile=(x,y)=>y*maxX+x;
const r0=await q(0,true),gs=r0.gameState,names=[],ni=s=>{let i=names.indexOf(s);if(i<0){i=names.length;names.push(s)}return i};
let grid='';for(let y=0;y<maxY;y++){const row=[];for(let x=0;x<maxX;x++){const b=buildingsInfo[x]&&buildingsInfo[x][y],t=terrainInfo[x]&&terrainInfo[x][y];row.push(b?'b':(t?ni(t.terrain_name):'_'))}grid+=row.join(' ')+'|'}
const bl=Object.values(gs.buildings).flatMap(c=>Object.values(c)).map((b,i)=>[b.buildings_x,b.buildings_y,b.terrain_name,P(b.buildings_players_id),b.buildings_capture,i+1].join(';'));
const ul=Object.values(gs.units).map(u=>[U(u.units_id),P(u.units_players_id),u.units_name,u.units_x,u.units_y,u.units_hit_points,u.units_fuel,0,u.units_carried,u.units_ammo].join(';'));
const co={};order.forEach((p,i)=>{const x=gs.players[p]||{},y=playersInfo[p];co[i+1]=[y.co_name,+x.players_co_power||0,x.players_co_power_on||'N',+x.players_co_max_power||+y.co_max_power,+x.players_co_max_spower||+y.co_max_spower,+y.co_max_power,+y.co_max_spower]});
const snapshot={maxX,maxY,gameDay:1,currentTurn:1,playerKeys:order.map((p,i)=>i+1),ban:banUnits,co,weather:(gs.gameWeather&&gs.gameWeather.code)||'C',pl:order.map((p,i)=>[i+1,i+1,gs.players[p].players_funds]),names,grid,bl,ul};
const out=[];for(let t=0;t<n;t++){let r=r0;if(t){await new Promise(z=>setTimeout(z,500));try{r=await q(t,false)}catch(e){break}}if(!r||!r.actions||!r.actions.length)break;
out.push(r.actions.map(a=>{a=typeof a==='string'?JSON.parse(a):a;switch(a.action){
case'Move':return['M',U(a.unit.units_id),a.path.map(p=>tile(p.x,p.y)),a.unit.units_fuel];
case'Capt':{const b=a.buildingInfo;return['C',tile(b.buildings_x,b.buildings_y),b.buildings_capture,P(b.buildings_players_id)]}
case'Fire':return['F',U(a.attacker.units_id),a.attacker.units_hit_points,a.attacker.units_ammo,U(a.defender.units_id),a.defender.units_hit_points,a.defender.units_ammo,a.copValues?a.copValues.attacker.copValue/10:undefined,a.copValues?a.copValues.defender.copValue/10:undefined];
case'Build':{const u=a.newUnit;return['B',u.units_name,tile(u.units_x,u.units_y),U(u.units_id)]}
case'NextTurn':return['N',a.day,P(a.nextPId),a.nextFunds,(a.repaired||[]).map(x=>[U(x.units_id),x.units_hit_points]),a.nextWeather];
case'Power':return['P',P(a.playerId),a.coPower];
default:return['?',a.action]}}))}
return JSON.stringify({snapshot,turns:out})})(${Math.max(1, Math.floor(turns))})`;
}
