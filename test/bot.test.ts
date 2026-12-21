import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAPS, T, UNIT, applyAction, makeState, newGame } from '../src/engine';
import type { Rng } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import type { LevelName } from '../src/bot/heuristic';

const rngFrom = (seed: number): Rng => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

test('the bot only ever plays legal actions and games make progress', () => {
  const pairings: [LevelName, LevelName][] = [['hard', 'hard'], ['hard', 'easy'], ['easy', 'hard'], ['normal', 'hard']];
  for (const map of MAPS) {
    for (const [a, b] of pairings) {
      for (let seed = 1; seed <= 2; seed++) {
        const s = newGame(map), rng = rngFrom(seed * 7919);
        let steps = 0;
        while (s.winner === null && s.day <= 40) {
          const act = nextAction(s, s.turn === 0 ? a : b);
          const res = applyAction(s, act, rng);
          assert.ok(res.ok, 'illegal action ' + JSON.stringify(act) + ': ' + res.error);
          assert.ok(s.funds[0] >= 0 && s.funds[1] >= 0, 'negative funds');
          assert.ok(++steps < 20000, 'game does not progress');
        }
        for (const u of s.units) assert.ok(!u || (u.hp > 0 && u.hp <= 100 && u.fuel >= 0));
      }
    }
  }
});

test('a rich bot buys combat units instead of only infantry', () => {
  // Regression: with fewer than five foot soldiers the bot used to fill every base with infantry
  // forever, sitting on tens of thousands in funds.
  const map = MAPS[1];
  const base = map.terrain.findIndex((t, i) => t === T.BASE && map.owner[i] === 0);
  const enemyBase = map.terrain.findIndex((t, i) => t === T.BASE && map.owner[i] === 1);
  const unit = (at: number, type: number, owner: number) => ({ at, type, owner, hp: 100, fuel: 50, moved: true });
  const s = makeState(map, {
    funds: [30000, 0], turn: 0, day: 12,
    units: [unit(base + 2, UNIT['Infantry'], 0), unit(base + 3, UNIT['Infantry'], 0), unit(enemyBase, UNIT['Tank'], 1), unit(enemyBase - 2, UNIT['Tank'], 1)],
  });
  const action = nextAction(s, 'hard');
  assert.equal(action.type, 'build');
  assert.ok(action.type === 'build' && action.unit !== UNIT['Infantry'], 'expected a combat unit, got infantry');
});
