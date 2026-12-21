import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync, gzipSync } from 'node:zlib';
import { PhpParseError, unserialize } from '../src/study/php';
import { parseActionLine, readReplay, readZip } from '../src/study/replay-file';
import { summarise } from '../src/study/summarise';
import { aggregate } from '../src/study/aggregate-lib';
import { parseCompletedList } from '../src/study/list-page';

// --- A tiny PHP serializer, only to build fixtures. ---
type V = null | boolean | number | string | V[] | { [k: string]: V };
function ser(v: V, cls?: string): string {
  if (v === null) return 'N;';
  if (typeof v === 'boolean') return 'b:' + (v ? 1 : 0) + ';';
  if (typeof v === 'number') return Number.isInteger(v) ? 'i:' + v + ';' : 'd:' + v + ';';
  if (typeof v === 'string') return 's:' + Buffer.byteLength(v) + ':"' + v + '";';
  const entries = Array.isArray(v) ? v.map((x, i) => [i, x] as const) : Object.entries(v);
  const body = entries.map(([k, x]) => ser(k as V) + ser(x)).join('');
  return cls ? 'O:' + cls.length + ':"' + cls + '":' + entries.length + ':{' + body + '}' : 'a:' + entries.length + ':{' + body + '}';
}
const obj = (cls: string, o: { [k: string]: V }) => ({ __cls: cls, o });
// Objects with a class: serialise with the class marker.
function serObj(x: { __cls: string; o: { [k: string]: any } }): string {
  const body = Object.entries(x.o).map(([k, v]) => ser(k) + (v && typeof v === 'object' && '__cls' in v ? serObj(v) : Array.isArray(v) ? serList(v) : ser(v))).join('');
  return 'O:' + x.__cls.length + ':"' + x.__cls + '":' + Object.keys(x.o).length + ':{' + body + '}';
}
function serList(xs: any[]): string {
  return 'a:' + xs.length + ':{' + xs.map((x, i) => 'i:' + i + ';' + (x && typeof x === 'object' && '__cls' in x ? serObj(x) : ser(x))).join('') + '}';
}

// --- A minimal zip writer (deflate), only to build fixtures. ---
function zip(files: Record<string, Buffer>): Buffer {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const comp = deflateRawSync(data), nb = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, nb, comp); centrals.push(ch, nb);
    offset += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('php: scalars, arrays, objects', () => {
  assert.equal(unserialize('N;'), null);
  assert.equal(unserialize('b:1;'), true);
  assert.equal(unserialize('i:-42;'), -42);
  assert.equal(unserialize('d:6.5;'), 6.5);
  assert.equal(unserialize('d:INF;'), Infinity);
  assert.deepEqual(unserialize('a:2:{i:0;s:1:"a";i:1;i:2;}'), ['a', 2]);
  assert.deepEqual(unserialize('a:2:{s:1:"x";i:1;i:5;N;}'), { x: 1, 5: null });
  assert.deepEqual(unserialize('a:0:{}'), []);
  assert.deepEqual(unserialize('O:3:"Foo":2:{s:1:"a";i:1;s:1:"b";a:1:{i:0;b:0;}}'), { a: 1, b: [false] });
});

test('php: string lengths count bytes (multi-byte UTF-8)', () => {
  const s = 'Café ☕ 日本';
  const text = ser({ name: s, after: 'ok;"x' });
  assert.equal(Buffer.byteLength(s), 16);
  assert.deepEqual(unserialize(text), { name: s, after: 'ok;"x' });
  assert.deepEqual(unserialize(Buffer.from(text)), { name: s, after: 'ok;"x' });
  // Character count instead of byte count must fail.
  assert.throws(() => unserialize('s:' + s.length + ':"' + s + '";'), PhpParseError);
});

test('php: rejects malformed input and trailing data', () => {
  assert.throws(() => unserialize('i:1'), PhpParseError);
  assert.throws(() => unserialize('i:1;i:2;'), PhpParseError);
  assert.throws(() => unserialize('x:1;'), PhpParseError);
  assert.throws(() => unserialize('s:5:"abc";'), PhpParseError);
});

// --- Fixture game: P1 (Andy, os) vs P2 (Olaf, bm), 2 days, P1 wins when P2 resigns on day 2. ---
const A = 101, B = 202;
const player = (id: number, order: number, co: string, funds: number, power = 0) => obj('awbwPlayer', {
  id, users_id: 9, games_id: 77, countries_id: order === 1 ? 1 : 2, co_id: 1, funds, eliminated: 'N', co_power: power, co_power_on: 'N',
  order, co_max_power: 270000, co_max_spower: 540000, co_image: co + '.png', team: String(id), tags_co_id: null,
});
const unit = (id: number, owner: number, name: string, cost: number, x: number, y: number, hp = 10) =>
  obj('awbwUnit', { id, games_id: 77, players_id: owner, name, cost, x, y, hit_points: hp });
// 42 = os HQ, 39 = os base, 47 = bm HQ, 44 = bm base, 34 = neutral city, 113 = pipe seam (not a property).
const building = (id: number, terrain: number, x: number, y: number) => obj('awbwBuilding', { id, games_id: 77, terrain_id: terrain, x, y, capture: 20 });
function state(turn: number, day: number, funds: [number, number], units: any[], cityOwner = 34, power: [number, number] = [0, 0]) {
  return serObj(obj('awbwGame', {
    id: 77, name: 'GL STD [T3]: someone vs other', maps_id: 5, weather_type: 'Clear', weather_code: 'C', turn, day, funds: 1000,
    capture_win: 30, fog: 'N', type: 'L', starting_funds: 0, team: 'N', use_powers: 'Y',
    players: [player(A, 1, 'andy', funds[0], power[0]), player(B, 2, 'olaf', funds[1], power[1])] as any,
    buildings: [building(1, 42, 0, 0), building(2, 39, 1, 0), building(3, 47, 9, 9), building(4, 44, 8, 9), building(5, cityOwner, 5, 5), building(6, 113, 4, 4)] as any,
    units: units as any,
  }));
}
const g = (o: object) => ({ global: o });
const build = (id: number, owner: number, name: string, code: string) => JSON.stringify({ action: 'Build', newUnit: g({ units_id: id, units_players_id: owner, units_name: name, units_cost: 7000, countries_code: code }) });
const end = (next: number, day: number) => JSON.stringify({ action: 'End', updatedInfo: { event: 'NextTurn', nextPId: next, nextWeather: 'C', day } });
const line = (pid: number, day: number, turnNo: number, actions: string[]) => 'p:' + pid + ';d:' + day + ';a:' + ser([pid, turnNo, actions]);

function fixtureZip(): Buffer {
  const states = [
    state(A, 1, [2000, 0], []),
    state(B, 1, [0, 2000], [unit(11, A, 'Tank', 7000, 1, 0)]),
    state(A, 2, [2000, 0], [unit(11, A, 'Tank', 7000, 1, 0), unit(12, B, 'Infantry', 1000, 8, 9)], 34, [100000, 0]),
    state(B, 2, [2000, 2000], [unit(11, A, 'Tank', 7000, 1, 0, 8)], 38),
  ];
  const turns = [
    line(A, 1, 1, [build(11, A, 'Tank', 'os'), end(B, 1)]),
    line(B, 1, 2, [build(12, B, 'Infantry', 'bm'), end(A, 2)]),
    line(A, 2, 3, [
      JSON.stringify({ action: 'Power', playerID: A, coName: 'Andy', coPower: 'Y', powerName: 'Hyper Repair' }),
      JSON.stringify({ action: 'Fire', Move: [], Fire: { action: 'Fire', combatInfoVision: g({ hasVision: true, combatInfo: { attacker: { units_id: 11, units_hit_points: 8 }, defender: { units_id: 12, units_hit_points: 0 } } }) } }),
      JSON.stringify({ action: 'Capt', Move: { action: 'Move', unit: g({ units_id: 11, units_players_id: A, units_name: 'Tank', countries_code: 'os' }) }, Capt: { action: 'Capt', buildingInfo: { buildings_id: 5, buildings_capture: 20, terrain_id: 38, terrain_name: 'Orange Star City', buildings_players_id: A }, income: { [A]: { player: A, income: 3000 } } } }),
      end(B, 2),
    ]),
    line(B, 2, 4, [JSON.stringify({ action: 'Resign', Resign: { action: 'Resign', playerId: B, message: 'other has resigned!' }, GameOver: { day: 2, losers: [B], message: 'The game is over! someone is the winner!', winners: [A] } })]),
  ];
  return zip({ '77': gzipSync(Buffer.from(states.join('\n') + '\n')), a77: gzipSync(Buffer.from(turns.join('\n') + '\n')) });
}

test('replay-file: reads the zip, inner gzip, states and action lines', () => {
  const z = fixtureZip();
  assert.deepEqual([...readZip(z).keys()], ['77', 'a77']);
  const r = readReplay(z);
  assert.deepEqual(r.problems, []);
  assert.equal(r.states.length, 4);
  assert.equal(r.turns.length, 4);
  assert.equal(r.states[0].name, 'GL STD [T3]: someone vs other');
  assert.equal(r.turns[2].actions[1].action, 'Fire');
  assert.throws(() => parseActionLine('garbage'));
});

test('summarise: fixture game', () => {
  const s = summarise(readReplay(fixtureZip()));
  const text = JSON.stringify(s);
  assert.ok(!/someone|other has|winner!/.test(text), 'no usernames or messages leak into the summary');
  assert.equal(s.game.type, 'std');
  assert.equal(s.game.tier, 3);
  assert.equal(s.game.name_kind, 'GL STD [T3]');
  assert.equal(s.game.league, true);
  assert.equal(s.game.days, 2);
  assert.deepEqual(s.game.ending, { how: 'resign', action: 'Resign', day: 2 });
  assert.deepEqual(s.game.winners, ['P1']);
  assert.equal(s.game.firstMover, 'P1');
  assert.deepEqual(s.players.map(p => [p.p, p.co, p.country, p.result]), [['P1', 'Andy', 'os', 'win'], ['P2', 'Olaf', 'bm', 'loss']]);
  const [p1d1, p1d2] = s.days.P1, [p2d1, p2d2] = s.days.P2;
  assert.equal(p1d1.funds, 2000);
  assert.equal(p1d1.income, 2000); // HQ + base; the neutral city and the pipe seam do not count
  assert.deepEqual(p1d1.pk, { hq: 1, base: 1 });
  assert.deepEqual(p1d1.built, ['Tank']);
  assert.deepEqual(p1d1.mix, {});
  assert.equal(p1d2.units, 1);
  assert.equal(p1d2.value, 7000);
  assert.equal(p1d2.power, 'COP');
  assert.equal(p1d2.meter, 0.19);
  assert.equal(p1d2.attacks, 1);
  assert.equal(p1d2.kills, 1);
  assert.equal(p1d2.turnKills, 1);
  assert.equal(p1d2.capts, 1);
  assert.equal(p1d2.mix, undefined);
  assert.equal(p2d1.units, 0);
  assert.equal(p2d2.lost, 1);
  assert.equal(p2d2.units, 0);
  // By P2's day-2 turn P1 owns the city: income 3000.
  assert.equal(s.days.P1.length, 2);
  assert.equal(s.events.firstBuild.P1.Tank, 1);
  assert.equal(s.events.firstBuild.P2.Tank, undefined);
  assert.deepEqual(s.events.powers, [{ p: 'P1', d: 2, kind: 'COP', name: 'Hyper Repair', attacks: 1, kills: 1 }]);
  assert.deepEqual(s.events.leadChanges.units, [{ d: 2, to: 'P1' }]);
  assert.deepEqual(s.notes, []);
  assert.ok(text.length < 25000);
});

test('aggregate: runs on the fixture', () => {
  const s = summarise(readReplay(fixtureZip()));
  const a = aggregate([s, s]);
  assert.equal(a.games, 2);
  assert.equal(a.firstMoverWinPct, 100);
  assert.equal(a.perCo.Andy.wins, 2);
  assert.equal(a.firstBuild.Tank.win.avgDay, 1);
  assert.equal(a.firstBuild.Tank.loss.builtPct, 0);
});

test('list page: parses a completed-games row without usernames', () => {
  const html = '<a class=norm href=game.php?games_id=123>x<span><b>GL FOG [T1]: aaa vs bbb</b></span><b>Day 14</b>' +
    '<img src="terrain/resign_game.gif"><a style="display: block;" href=prevmaps.php?maps_id=99>' +
    "<img class='co_portrait' src=terrain/co-portraits/ds/gs_max.png?v=7>" +
    '<img src="terrain/victor.gif" alt="" title="x"><img class=\'co_portrait\' src=terrain/co-portraits/ds/olaf.png?v=9>';
  assert.deepEqual(parseCompletedList(html), [{ id: 123, kind: 'GL FOG [T1]', tier: 1, day: 14, cos: ['Max', 'Olaf'], winnerCos: ['Olaf'], endIcon: 'resign_game', mapId: 99 }]);
});
