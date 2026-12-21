import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DMG, MAPS, T, TREADS, UNIT, UNITS,
  applyAction, buildOptions, calcDamage, distMap, income, newGame, parseAwbwMap, pathTo, reach,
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
