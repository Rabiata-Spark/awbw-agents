import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAPS, UNIT, applyAction, dispHp, dist, newGame } from '../src/engine';
import type { GameState, Rng } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import { expandSnapshot, mergeDyn, planTurn, readPosition, snapshotFromState, toWire } from '../src/awbw';
import type { Snapshot } from '../src/awbw';

const rngFrom = (seed: number): Rng => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

/** A mid-game position on one of this project's own maps: the second player to move on day 9. */
function midgame(): { state: GameState; snap: Snapshot } {
  const state = newGame(MAPS[1]), rng = rngFrom(7);
  while (!(state.day === 9 && state.turn === 1)) applyAction(state, nextAction(state, 'hard'), rng);
  const ids = new Map<number, number>();
  state.units.forEach((u, i) => { if (u) ids.set(i, 9000 + ids.size); });
  return { state, snap: snapshotFromState(state, ids) };
}
const ME = 2, FOE = 1;

function load(snap: Snapshot) {
  const page = expandSnapshot(snap);
  const pos = readPosition(page);
  assert.ok(!pos.problems, 'position should load: ' + (pos.problems ?? []).join(' '));
  return { page, ...pos };
}
const freeTiles = (s: GameState) => s.units.map((u, i) => (u ? -1 : i)).filter(i => i >= 0);
const at = (s: GameState, i: number) => (i % s.w) + ';' + ((i / s.w) | 0);

test('a game page is mirrored into an engine state', () => {
  const { state: real, snap } = midgame();
  const { state } = load(snap);
  assert.ok(real.units.filter(Boolean).length > 15, 'the position has a real army on it');
  assert.equal(state.turn, real.turn);
  assert.equal(state.day, real.day);
  assert.deepEqual(state.funds, real.funds);
  assert.deepEqual(state.owner, real.owner);
  assert.deepEqual(state.capture, real.capture);
  assert.deepEqual(state.map.hq, real.map.hq);
  const visible = (s: GameState) => s.units.map(u => u && [u.type, u.owner, dispHp(u), u.fuel, u.ammo, u.moved]);
  assert.deepEqual(visible(state), visible(real));
  assert.ok(state.banned!.has(UNIT['APC']), 'units whose actions are not implemented are banned for the bot');
  assert.ok(!state.banned!.has(UNIT['Tank']));
});

test('a whole turn is planned as legal, well-formed messages', () => {
  const { state, ids, page } = load(midgame().snap);
  const { messages, lines } = planTurn(state, ids, page.genericUnits, { choose: s => nextAction(s, 'hard'), mode: 'turn' });
  assert.ok(!lines.some(l => l.includes('rejected')), lines.join('\n'));
  assert.ok(messages.length > 3);
  assert.equal(messages.at(-1)!.action, 'End');
  for (const m of messages) {
    const actor = (m.attacker ?? m) as { playerID: number; unitID?: number; path?: number[] };
    assert.equal(actor.playerID, ME);
    if (m.action === 'Build') { assert.ok((m.buildingID as number) > 0 && (m.unitID as number) > 0); continue; }
    if (m.action === 'End') continue;
    assert.ok(actor.unitID! > 0, 'unit id');
    const path = actor.path!;
    for (let i = 1; i < path.length; i++) assert.equal(dist(state, path[i - 1], path[i]), 1, 'path steps are adjacent');
    // AWBW silently ignores a Move with an empty path, so one must never be sent.
    if (m.action === 'Move') assert.ok(path.length >= 2, 'Move with an empty path');
    if (m.action === 'Fire') assert.deepEqual(Object.keys(m.defender as object).sort(), ['playerID', 'unitID']);
    if (m.action === 'Fire') assert.equal((m.defender as { playerID: number }).playerID, FOE);
  }
});

test('batch mode stops at the first attack and sends End on its own', () => {
  const { state, ids, page } = load(midgame().snap);
  const { messages } = planTurn(state, ids, page.genericUnits, { choose: s => nextAction(s, 'hard'), mode: 'batch' });
  const attacks = messages.filter(m => m.action === 'Fire');
  assert.ok(attacks.length <= 1);
  if (attacks.length) assert.equal(messages.at(-1)!.action, 'Fire');
  assert.ok(messages.length === 1 || !messages.some(m => m.action === 'End'));
});

test('a unit that stays where it is produces no message', () => {
  const { state, ids, page } = load(midgame().snap);
  const from = state.units.findIndex(u => u && u.owner === state.turn);
  assert.equal(toWire(state, ids, { type: 'unit', from, to: from, act: 'wait' }, page.genericUnits), null);
});

test('unknown units are reported instead of guessed at', () => {
  const { state, snap } = midgame();
  snap.ul.push('9999;1;Hovercraft;' + at(state, freeTiles(state)[0]) + ';10;99;0;N');
  const pos = readPosition(expandSnapshot(snap));
  assert.ok(pos.problems && /Hovercraft/.test(pos.problems.join(' ')));
});

test('every AWBW unit is understood, with its ammo', () => {
  const { state: real, snap } = midgame();
  const [a, b] = freeTiles(real);
  snap.ul.push('9998;1;Battleship;' + at(real, a) + ';10;99;0;N;4', '9999;2;Md.Tank;' + at(real, b) + ';7;40;0;N');
  const { state } = load(snap);
  assert.equal(state.units[a]!.type, UNIT['Battleship']);
  assert.equal(state.units[a]!.ammo, 4);
  assert.equal(state.units[b]!.ammo, 8, 'a missing ammo value means a full load');
});

test('lab units need a lab when the game says so', () => {
  const { snap } = midgame();
  assert.ok(!load(snap).state.banned!.has(UNIT['Mega Tank']));
  snap.lab = { 'Mega Tank': 1 };
  assert.ok(load(snap).state.banned!.has(UNIT['Mega Tank']));
});

test('the changing parts of a position merge over a full snapshot', () => {
  const { snap: base } = midgame();
  const row = base.bl[0].split(';');
  const captured = [row[0], row[1], row[2], ME, 20, row[5]].join(';');
  const merged = mergeDyn(base, { d: 11, t: FOE, pl: [[FOE, 1, 5000], [ME, 2, 100]], bl: [captured], ul: base.ul.slice(0, 3) });
  const { state } = load(merged);
  assert.equal(state.day, 11);
  assert.equal(state.turn, 0);
  assert.deepEqual(state.funds, [5000, 100]);
  assert.deepEqual(state.owner.filter(o => o >= 0), [1], 'only the building in the update is owned; the rest are neutral');
  assert.equal(state.units.filter(Boolean).length, 3);
});
