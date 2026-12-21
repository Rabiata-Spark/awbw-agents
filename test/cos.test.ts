import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  T, UNIT, applyAction, calcDamage, canUsePower, dispHp, finishMap, makeState, powerPrice, rangeOf, reach, targetsFrom,
} from '../src/engine';
import type { GameState, PowerState, Weather } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import { checkReplay, expandSnapshot, formatReport, readPosition, recordGame, snapshotFromState, toWire } from '../src/awbw';
import { MAPS } from '../src/engine';

// A strip of tiles to stage fights on: plain, plain, mountain, wood.
const TILES = [T.PLAIN, T.PLAIN, T.MOUNTAIN, T.WOOD];
const stage = (cos: (string | null)[], power: PowerState[] = ['N', 'N'], weather: Weather = 'C'): GameState =>
  makeState(finishMap(TILES.length, 1, TILES, TILES.map(() => -1)), { funds: [0, 0], turn: 0, day: 5, units: [], cos, power, weather });

test('damage matches AWBW\'s own calculator, with and without CO effects', () => {
  // Each row was answered by AWBW's damage calculator on 2026-12-21:
  // attacker CO, power, unit, HP; defender CO, power, unit, HP, tile; lowest and highest damage %.
  const cases: [string, PowerState, string, number, string, PowerState, string, number, number, number, number][] = [
    ['Andy', 'N', 'Tank', 10, 'Andy', 'N', 'Tank', 10, 0, 49, 57],
    ['Andy', 'N', 'Infantry', 7, 'Andy', 'N', 'Infantry', 10, 2, 23, 26],
    ['Andy', 'Y', 'Tank', 10, 'Andy', 'N', 'Tank', 10, 0, 54, 62],
    ['Andy', 'S', 'Tank', 10, 'Andy', 'N', 'Tank', 10, 0, 59, 67],
    ['Andy', 'N', 'Tank', 10, 'Andy', 'Y', 'Tank', 10, 0, 44, 51],
    ['Max', 'N', 'Tank', 10, 'Andy', 'N', 'Tank', 10, 0, 59, 67],
    ['Max', 'N', 'Infantry', 10, 'Andy', 'N', 'Infantry', 10, 0, 49, 57],
    ['Max', 'N', 'Artillery', 10, 'Andy', 'N', 'Tank', 10, 0, 56, 64],
    ['Max', 'Y', 'Tank', 10, 'Andy', 'N', 'Tank', 10, 0, 69, 77],
    ['Max', 'S', 'Tank', 10, 'Andy', 'N', 'Tank', 10, 0, 79, 87],
    ['Max', 'Y', 'Artillery', 10, 'Andy', 'N', 'Tank', 10, 0, 63, 71],
    ['Max', 'N', 'B-Copter', 10, 'Andy', 'N', 'Tank', 10, 0, 59, 67],
    ['Olaf', 'Y', 'Tank', 10, 'Andy', 'N', 'Tank', 10, 0, 54, 62],
    ['Andy', 'N', 'Tank', 5, 'Andy', 'N', 'Tank', 8, 3, 23, 26],
  ];
  for (const [aCo, aPower, aUnit, aHp, dCo, dPower, dUnit, dHp, tile, lo, hi] of cases) {
    const s = stage([aCo, dCo], [aPower, dPower]);
    const roll = (luck: number) => calcDamage(s, UNIT[aUnit], aHp, UNIT[dUnit], dHp, tile, luck, Infinity, 0, 1);
    const label = aCo + ' ' + aPower + ' ' + aUnit + ' ' + aHp + ' vs ' + dCo + ' ' + dPower + ' ' + dUnit + ' ' + dHp;
    assert.equal(roll(0), lo, label + ' (worst luck)');
    assert.equal(roll(9), hi, label + ' (best luck)');
  }
});

test('Max: indirect units lose a tile of range, direct units move further on a power', () => {
  const s = stage(['Max', 'Andy']);
  assert.deepEqual([...rangeOf(s, UNIT['Artillery'], 0)], [2, 2]);
  assert.deepEqual([...rangeOf(s, UNIT['Artillery'], 1)], [2, 3]);
  assert.deepEqual([...rangeOf(s, UNIT['Tank'], 0)], [1, 1]);
  const road = finishMap(10, 1, new Array(10).fill(T.ROAD), new Array(10).fill(-1));
  const far = (power: PowerState, unit: string) => {
    const g = makeState(road, { funds: [0, 0], turn: 0, day: 5, cos: ['Max', null], power: [power, 'N'],
      units: [{ at: 0, type: UNIT[unit], owner: 0, hp: 100, fuel: 99, moved: false }] });
    return reach(g, 0).filter(c => c >= 0).length - 1;
  };
  assert.equal(far('N', 'Tank'), 6);
  assert.equal(far('Y', 'Tank'), 7);
  assert.equal(far('S', 'Tank'), 8);
  assert.equal(far('S', 'Infantry'), 3, 'foot soldiers get nothing');
  assert.equal(far('S', 'Artillery'), 5, 'nor do indirect units');
});

test('weather changes movement costs, and Olaf is at home in snow', () => {
  const plains = finishMap(8, 1, new Array(8).fill(T.PLAIN), new Array(8).fill(-1));
  const far = (weather: Weather, co: string | null, unit: string) => {
    const g = makeState(plains, { funds: [0, 0], turn: 0, day: 5, cos: [co, null], weather,
      units: [{ at: 0, type: UNIT[unit], owner: 0, hp: 100, fuel: 99, moved: false }] });
    return reach(g, 0).filter(c => c >= 0).length - 1;
  };
  assert.equal(far('C', 'Andy', 'Tank'), 6);
  assert.equal(far('R', 'Andy', 'Tank'), 3, 'rain: treads pay 2 on plains');
  assert.equal(far('S', 'Andy', 'Tank'), 3, 'snow: treads pay 2 on plains');
  assert.equal(far('C', 'Andy', 'Infantry'), 3);
  assert.equal(far('S', 'Andy', 'Infantry'), 1, 'snow: infantry pay 2 on plains');
  assert.equal(far('S', 'Olaf', 'Infantry'), 3, 'Olaf ignores snow');
  assert.equal(far('R', 'Olaf', 'Infantry'), 1, 'rain slows Olaf like snow');
});

test('the power meter fills from damage, caps at the super power, and powers cost more each time', () => {
  const s = makeState(finishMap(2, 1, [T.ROAD, T.ROAD], [-1, -1]), { funds: [0, 0], turn: 0, day: 5, cos: ['Andy', 'Max'],
    units: [{ at: 0, type: UNIT['Md.Tank'], owner: 0, hp: 100, fuel: 50, moved: false }, { at: 1, type: UNIT['Tank'], owner: 1, hp: 100, fuel: 50, moved: false }] });
  assert.equal(powerPrice(s, 0, 'cop'), 27000);
  assert.equal(powerPrice(s, 0, 'scop'), 54000);
  assert.ok(applyAction(s, { type: 'unit', from: 0, to: 0, act: 'attack', target: 1 }, () => 0).ok);
  // 85% to the tank: it drops from 10 to 2 HP, worth 5600; its counter does 1% and takes no HP.
  assert.equal(dispHp(s.units[1]!), 2);
  assert.equal(s.meter[1], 5600, 'the side that lost the HP gains its full value');
  assert.equal(s.meter[0], 2800, 'the side that dealt it gains half');
  s.meter[0] = 53000;
  s.units[0]!.moved = false; s.units[1]!.hp = 100;
  applyAction(s, { type: 'unit', from: 0, to: 0, act: 'attack', target: 1 }, () => 0);
  assert.equal(s.meter[0], 54000, 'capped at the super power');
});

test('powers: Andy repairs, Olaf brings snow and hurts, and they end on the next turn', () => {
  const road = finishMap(4, 1, new Array(4).fill(T.ROAD), new Array(4).fill(-1));
  const unit = (at: number, owner: number, hp: number) => ({ at, type: UNIT['Tank'], owner, hp, fuel: 50, moved: false });
  const s = makeState(road, { funds: [0, 0], turn: 0, day: 5, cos: ['Andy', 'Olaf'], meter: [27000, 63000], units: [unit(0, 0, 55), unit(3, 1, 100)] });
  assert.ok(!canUsePower(s, 'scop'));
  assert.ok(applyAction(s, { type: 'power', kind: 'cop' }).ok);
  assert.equal(s.units[0]!.hp, 75, '+2 HP');
  assert.equal(s.meter[0], 0);
  assert.equal(s.power[0], 'Y');
  assert.equal(powerPrice(s, 0, 'cop'), 32400, 'a fifth dearer after one use');
  assert.ok(!applyAction(s, { type: 'power', kind: 'cop' }).ok, 'not twice in a turn');

  applyAction(s, { type: 'end' });
  assert.ok(applyAction(s, { type: 'power', kind: 'scop' }).ok);
  assert.equal(s.units[0]!.hp, 55, 'Winter Fury: enemy units lose 2 HP');
  assert.equal(s.weather, 'S');
  applyAction(s, { type: 'end' });
  assert.equal(s.power[0], 'N', 'Andy\'s power ended at the start of his turn');
  assert.equal(s.weather, 'S', 'the snow lasts through the opponent\'s turn');
  applyAction(s, { type: 'end' });
  assert.equal(s.weather, 'C', 'and clears when Olaf\'s next turn starts');
  assert.equal(s.power[1], 'N');
});

test('a game page\'s COs, meters and weather are read, and a power becomes AWBW\'s message', () => {
  const s = stage(['Max', 'Olaf'], ['N', 'Y'], 'S');
  s.meter = [30000, 1200]; s.powerUses = [1, 2];
  const snap = snapshotFromState(s, new Map());
  const page = expandSnapshot(snap);
  const pos = readPosition(page);
  assert.ok(!pos.problems, (pos.problems ?? []).join(' '));
  const { state, ids } = pos;
  assert.deepEqual(state.co.map(c => c.name), ['Max', 'Olaf']);
  assert.deepEqual(state.meter, [30000, 1200]);
  assert.deepEqual(state.power, ['N', 'Y']);
  assert.deepEqual(state.powerUses, [1, 2]);
  assert.equal(state.weather, 'S');
  assert.deepEqual(toWire(state, ids, { type: 'power', kind: 'scop' }, page.genericUnits),
    { action: 'Power', coName: 'Max', coPower: 'S', playerID: 1 });
});

test('games with COs record and check out, powers included', () => {
  const replay = recordGame(MAPS[1], s => nextAction(s, 'hard'), { maxDays: 22, cos: ['Max', 'Andy'], rng: (() => { let x = 5; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); })() });
  const report = checkReplay(replay);
  assert.equal(report.stopped, undefined, report.stopped);
  assert.deepEqual(Object.entries(report.checks).filter(([, c]) => c.bad).map(([n]) => n), [], formatReport(report));
  assert.ok(report.checks['power meter']?.ok > 20, 'meters were compared');
  assert.ok(replay.turns.flat().some(a => a[0] === 'P'), 'a power was used');
  assert.ok(report.checks['power']?.ok, 'and it checked out');
});

test('attack range comes from the owner\'s CO', () => {
  const s = stage(['Max', 'Andy']);
  s.units[0] = { type: UNIT['Artillery'], owner: 0, hp: 100, fuel: 50, ammo: 9, moved: false };
  s.units[3] = { type: UNIT['Tank'], owner: 1, hp: 100, fuel: 50, ammo: 9, moved: false };
  assert.deepEqual(targetsFrom(s, UNIT['Artillery'], 0, 0, 9), [], 'three tiles away is out of Max\'s artillery range');
  s.co = [s.co[1], s.co[0]];
  assert.deepEqual(targetsFrom(s, UNIT['Artillery'], 0, 0, 9), [3]);
});
