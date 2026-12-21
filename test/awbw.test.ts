import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { UNIT, dist } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import { expandSnapshot, mergeDyn, planTurn, readPosition, toWire } from '../src/awbw';
import type { Snapshot } from '../src/awbw';

// A real mid-game position (day 10, 40 units) with every player, unit and building id replaced.
const snapshot = (): Snapshot => JSON.parse(readFileSync(new URL('./fixtures/midgame-18x18.json', import.meta.url), 'utf8'));
const ME = 102, FOE = 101;

function load(snap = snapshot()) {
  const page = expandSnapshot(snap);
  const pos = readPosition(page);
  assert.ok(!pos.problems, 'position should load: ' + (pos.problems ?? []).join(' '));
  return { page, ...pos };
}

test('a game page is mirrored into an engine state', () => {
  const { state } = load();
  assert.equal(state.turn, 1, 'the second player is to move');
  assert.equal(state.units.filter(Boolean).length, 40);
  assert.deepEqual(state.funds, [2900, 16700]);
  assert.equal(state.map.hq[0], 2 * 18 + 10);
  assert.equal(state.map.hq[1], 7 * 18 + 15);
  assert.equal(state.capture[0], 10, 'half-captured city');
  assert.ok(state.banned!.has(UNIT['Stealth']), 'units the bot never builds are banned for it');
});

test('a whole turn is planned as legal, well-formed messages', () => {
  const { state, ids, page } = load();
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
  const { state, ids, page } = load();
  const { messages } = planTurn(state, ids, page.genericUnits, { choose: s => nextAction(s, 'hard'), mode: 'batch' });
  const attacks = messages.filter(m => m.action === 'Fire');
  assert.ok(attacks.length <= 1);
  if (attacks.length) assert.equal(messages.at(-1)!.action, 'Fire');
  assert.ok(messages.length === 1 || !messages.some(m => m.action === 'End'));
});

test('a unit that stays where it is produces no message', () => {
  const { state, ids, page } = load();
  const from = state.units.findIndex(u => u && u.owner === state.turn);
  assert.equal(toWire(state, ids, { type: 'unit', from, to: from, act: 'wait' }, page.genericUnits), null);
});

test('unsupported units are reported instead of guessed at', () => {
  const snap = snapshot();
  snap.ul.push('9999;101;Battleship;0;1;10;99;0;N');
  const pos = readPosition(expandSnapshot(snap));
  assert.ok(pos.problems && /Battleship/.test(pos.problems.join(' ')));
});

test('the changing parts of a position merge over a full snapshot', () => {
  const base = snapshot();
  const merged = mergeDyn(base, { d: 11, t: FOE, pl: [[FOE, 1, 5000], [ME, 2, 100]], bl: ['0;0;Blue Moon City;102;20;5000'], ul: base.ul.slice(0, 3) });
  const { state } = load(merged);
  assert.equal(state.day, 11);
  assert.equal(state.turn, 0);
  assert.deepEqual(state.funds, [5000, 100]);
  assert.equal(state.owner[0], 1, 'the captured city changed hands');
  assert.equal(state.owner.filter(o => o >= 0).length, 1, 'buildings missing from the update are neutral');
  assert.equal(state.units.filter(Boolean).length, 3);
});
