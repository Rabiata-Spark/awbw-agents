import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DMG, MAPS, T, TREADS, UNIT, UNITS,
  applyAction, baseDamage, buildOptions, calcDamage, distMap, finishMap, income, makeState, newGame, parseAwbwMap, pathCost, pathTo, reach,
  usesPrimary,
} from '../src/engine';

test('built-in maps are symmetric and both HQs are connected by land', () => {
  for (const m of MAPS) {
    const n = m.w * m.h;
    for (let i = 0; i < n; i++) {
      const j = n - 1 - i;
      assert.equal(m.terrain[i], m.terrain[j], m.name + ' terrain');
      const o = m.owner[i], p = m.owner[j];
      assert.ok((o === -1 && p === -1) || o + p === 1, m.name + ' owners');
    }
    assert.ok(distMap(newGame(m), TREADS, [m.hq[0]])[m.hq[1]] < Infinity, m.name + ' HQs connected');
  }
});

test('the damage chart is square and covers every unit', () => {
  assert.equal(DMG.length, UNITS.length);
  for (const row of DMG) assert.equal(row.length, UNITS.length);
});

test('damage formula: terrain stars, attacker HP and rounding', () => {
  const s = newGame(MAPS[0]);
  const road = s.terrain.indexOf(T.ROAD), city = s.terrain.indexOf(T.CITY);
  const tank = UNIT['Tank'], inf = UNIT['Infantry'], bomber = UNIT['Bomber'];
  assert.equal(calcDamage(s, tank, 10, inf, 10, road, 0), 75);
  assert.equal(calcDamage(s, tank, 10, inf, 10, city, 0), 52); // 75 * 0.7 = 52.5 -> 52
  assert.equal(calcDamage(s, inf, 10, bomber, 10, road, 9), 0); // infantry cannot hit bombers
  assert.equal(calcDamage(s, tank, 5, tank, 10, road, 0), 27); // half strength: 27.5 -> 27
});

test('income, building and capturing', () => {
  const s = newGame(MAPS[0]);
  assert.equal(s.funds[0], income(s, 0));
  assert.equal(s.units.filter(Boolean).length, 1, 'second player starts with one infantry');
  const base = s.terrain.findIndex((t, i) => t === T.BASE && s.owner[i] === 0);
  assert.ok(applyAction(s, { type: 'build', at: base, unit: 0 }).ok);
  assert.ok(!applyAction(s, { type: 'build', at: base, unit: 0 }).ok, 'occupied base');
  applyAction(s, { type: 'end' }); applyAction(s, { type: 'end' });
  const r = reach(s, base);
  const city = s.terrain.findIndex((t, i) => t === T.CITY && s.owner[i] === -1 && r[i] >= 0);
  assert.ok(city >= 0, 'a city is in reach');
  const path = pathTo(s, base, city)!;
  assert.equal(path[0], base); assert.equal(path[path.length - 1], city);
  assert.ok(applyAction(s, { type: 'unit', from: base, to: city, act: 'capture' }).ok);
  assert.equal(s.capture[city], 10);
  applyAction(s, { type: 'end' }); applyAction(s, { type: 'end' });
  assert.ok(applyAction(s, { type: 'unit', from: city, to: city, act: 'capture' }).ok);
  assert.equal(s.owner[city], 0);
});

test('units that cannot be built are never offered, and bans are respected', () => {
  const s = newGame(MAPS[0]);
  const base = s.terrain.findIndex((t, i) => t === T.BASE && s.owner[i] === 0);
  const options = buildOptions(s, base);
  assert.ok(options.includes(UNIT['Tank']));
  for (const t of options) assert.ok(!UNITS[t].noBuild && !UNITS[t].air);
  s.banned = new Set([UNIT['Tank']]);
  assert.ok(!buildOptions(s, base).includes(UNIT['Tank']));
});

test('AWBW map text import', () => {
  const m = parseAwbwMap('42,39,1,34\n34,1,44,47');
  assert.equal(m.w, 4);
  assert.deepEqual(m.owner, [0, 0, -1, -1, -1, -1, 1, 1]);
  assert.throws(() => parseAwbwMap('42,1\n1,1'));
});

test('unit data comes from AWBW: both weapons and ammo', () => {
  const { Mech, Tank, Infantry, Artillery } = UNIT;
  assert.equal(UNITS.length, 25);
  assert.equal(UNITS[UNIT['Md.Tank']].cost, 16000);
  assert.equal(baseDamage(Mech, Tank, 3), 55, 'bazooka');
  assert.equal(baseDamage(Mech, Tank, 0), 6, 'machine gun once the bazooka is empty');
  assert.equal(baseDamage(Mech, Infantry, 3), 65, 'the machine gun is used on infantry even with ammo');
  assert.equal(usesPrimary(Mech, Infantry, 3), false);
  assert.equal(baseDamage(Artillery, Tank, 0), 0, 'no secondary weapon');
});

test('attacking with the primary weapon spends ammo, and an empty unit cannot fire it', () => {
  const map = finishMap(3, 1, [T.ROAD, T.ROAD, T.ROAD], [-1, -1, -1]);
  const unit = (at: number, type: number, owner: number, ammo?: number) => ({ at, type, owner, hp: 100, fuel: 50, ammo, moved: false });
  const s = makeState(map, { funds: [0, 0], turn: 0, day: 3, units: [unit(0, UNIT['Artillery'], 0, 1), unit(2, UNIT['Tank'], 1)] });
  assert.ok(applyAction(s, { type: 'unit', from: 0, to: 0, act: 'attack', target: 2 }, () => 0).ok);
  assert.equal(s.units[0]!.ammo, 0);
  assert.equal(s.units[2]!.hp, 30, 'artillery does 70% to a tank on a road');
  s.units[0]!.moved = false;
  assert.ok(!applyAction(s, { type: 'unit', from: 0, to: 0, act: 'attack', target: 2 }).ok, 'out of ammo');
});

test('ships are built at ports and stay on the water', () => {
  // port, sea, sea, shoal, plain
  const map = finishMap(5, 1, [T.PORT, T.SEA, T.SEA, T.SHOAL, T.PLAIN], [0, -1, -1, -1, -1]);
  const s = makeState(map, { funds: [50000, 0], turn: 0, day: 3, units: [] });
  const options = buildOptions(s, 0);
  assert.ok(options.includes(UNIT['Battleship']) && !options.includes(UNIT['Tank']));
  assert.ok(!options.includes(UNIT['Lander']), 'transports are not offered until loading is implemented');
  assert.ok(applyAction(s, { type: 'build', at: 0, unit: UNIT['Cruiser'] }).ok);
  s.units[0]!.moved = false;
  const r = reach(s, 0);
  assert.deepEqual([...r], [0, 1, 2, -1, -1], 'a cruiser cannot enter a shoal or land');
});

test('a move can follow an exact path, which costs more fuel than the shortest one', () => {
  const map = finishMap(3, 2, [T.ROAD, T.ROAD, T.ROAD, T.ROAD, T.ROAD, T.ROAD], [-1, -1, -1, -1, -1, -1]);
  const tank = { at: 0, type: UNIT['Tank'], owner: 0, hp: 100, fuel: 50, moved: false };
  const far = { at: 5, type: UNIT['Infantry'], owner: 1, hp: 100, fuel: 50, moved: false };
  const s = makeState(map, { funds: [0, 0], turn: 0, day: 3, units: [tank, far] });
  assert.equal(pathCost(s, [0, 3, 4, 1]), 3);
  assert.equal(pathCost(s, [0, 4]), null, 'steps must be adjacent');
  assert.equal(pathCost(s, [0, 3, 4, 5]), null, 'cannot walk through an enemy');
  assert.ok(applyAction(s, { type: 'unit', from: 0, to: 1, act: 'wait', path: [0, 3, 4, 1] }).ok);
  assert.equal(s.units[1]!.fuel, 47);
});

test('a player who has not built yet is not routed for having no units', () => {
  const s = makeState(MAPS[0], { funds: [3000, 0], turn: 0, day: 1, units: [] });
  applyAction(s, { type: 'end' });
  assert.equal(s.winner, null);
});

test('repairs add exactly 2 HP and do not round up', () => {
  const map = finishMap(2, 1, [T.CITY, T.CITY], [0, 0]);
  const tank = (at: number, hp: number) => ({ at, type: UNIT['Tank'], owner: 0, hp, fuel: 20, ammo: 1, moved: false });
  const s = makeState(map, { funds: [3000, 0], turn: 1, day: 3, units: [tank(0, 75), tank(1, 12)] });
  applyAction(s, { type: 'end' });
  assert.equal(s.units[0]!.hp, 95, '75 becomes 95, not 100');
  assert.equal(s.units[1]!.hp, 32);
  assert.equal(s.units[0]!.fuel, 70, 'and the unit is resupplied');
  assert.equal(s.units[0]!.ammo, 9);
  assert.equal(s.funds[0], 3000 + 2000 - 2 * 1400, 'each repair of 2 HP costs a fifth of the unit');
});
