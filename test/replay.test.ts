import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAPS } from '../src/engine';
import type { Rng } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import { checkReplay, formatReport, recordGame } from '../src/awbw';
import type { Replay } from '../src/awbw';

const rngFrom = (seed: number): Rng => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const record = (): Replay => recordGame(MAPS[0], s => nextAction(s, 'hard'), { maxDays: 14, rng: rngFrom(42) });
const disagreements = (replay: Replay) => Object.entries(checkReplay(replay).checks).filter(([, c]) => c.bad).map(([name]) => name);

test('a game recorded from the engine checks out against the engine', () => {
  const replay = record();
  const report = checkReplay(replay);
  assert.equal(report.stopped, undefined, report.stopped);
  assert.deepEqual(disagreements(replay), [], formatReport(report));
  assert.ok(report.actions > 100, 'a real game was played');
  for (const check of ['move legal', 'fuel', 'capture', 'damage', 'counterattack', 'ammo', 'build', 'funds']) {
    assert.ok(report.checks[check]?.ok, check + ' was exercised');
  }
});

test('the checker notices results the rules do not allow', () => {
  const find = <K extends string>(replay: Replay, kind: K) => replay.turns.flat().find(a => a[0] === kind)!;

  const fuel = record();
  (find(fuel, 'M') as ['M', number, number[], number])[3] -= 7;
  assert.deepEqual(disagreements(fuel), ['fuel']);

  const funds = record();
  (find(funds, 'N') as ['N', number, number, number, unknown])[3] += 500;
  assert.deepEqual(disagreements(funds), ['funds']);

  const capture = record();
  (find(capture, 'C') as ['C', number, number, number])[2] -= 3;
  assert.deepEqual(disagreements(capture), ['capture']);

  const damage = record();
  const fire = damage.turns.flat().find(a => a[0] === 'F' && a[5] > 0 && a[5] < 9) as ['F', number, number, number, number, number, number];
  fire[5] = 10; // the defender takes no damage at all
  assert.ok(disagreements(damage).includes('damage'));
});

test('an action the engine does not know stops the check and says so', () => {
  const replay = record();
  replay.turns[2].unshift(['?', 'Load']);
  const report = checkReplay(replay);
  assert.match(report.stopped ?? '', /Load/);
});
