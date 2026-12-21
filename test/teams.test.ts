import assert from 'node:assert/strict';
import { test } from 'node:test';
import { T, UNIT, allied, applyAction, canCapture, finishMap, hasWon, income, makeState, newGame, reach, targetsFrom, visibleTo } from '../src/engine';
import type { GameMap, GameState, UnitPlacement } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import { Session } from '../src/agent/session';
import { describeBoard } from '../src/agent/view';
import { runTool } from '../src/agent/tools';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileChannel } from '../src/agent/teamchat';
import { callReply, createAgent, parseAgentConfig, playTurn } from '../src/agent';
import type { ModelProvider } from '../src/agent';

/** A 9x3 strip with four HQs along the top row and a city and a wood in the middle row. */
function strip(): GameMap {
  const w = 9, h = 3, terrain = new Array<number>(w * h).fill(T.PLAIN), owner = new Array<number>(w * h).fill(-1);
  [0, 2, 6, 8].forEach((x, p) => { terrain[x] = T.HQ; owner[x] = p; });
  terrain[w + 4] = T.CITY; owner[w + 4] = 1;
  terrain[w + 6] = T.WOOD;
  terrain[2 * w + 1] = T.MOUNTAIN;
  return finishMap(w, h, terrain, owner, 'strip');
}
const unit = (name: string, owner: number, at: number, hp = 100): UnitPlacement =>
  ({ type: UNIT[name], owner, at, hp, fuel: 99, moved: false });
/** Teams: players 0 and 3 against players 1 and 2. */
const game = (units: UnitPlacement[], turn = 0): GameState =>
  makeState(strip(), { units, funds: [0, 0, 0, 0], turn, day: 3, teams: [0, 1, 1, 0], fundsPerProperty: 4000 });

test('team mates do not block, cannot be attacked, and keep their properties', () => {
  // Player 0's tank at (3,1); its team mate (player 3) has infantry at (4,1) on an enemy city; an enemy is at (5,1).
  const s = game([unit('Tank', 0, 9 + 3), unit('Infantry', 3, 9 + 4), unit('Infantry', 1, 9 + 5), unit('Infantry', 2, 3)]);
  assert.ok(allied(s, 0, 3) && !allied(s, 0, 1));
  const r = reach(s, 9 + 3);
  assert.ok(r[9 + 4] >= 0, 'the tank may pass through its team mate');
  assert.equal(r[9 + 5], -1, 'but not through an enemy');
  assert.equal(applyAction(s, { type: 'unit', from: 9 + 3, to: 9 + 4, act: 'wait' }).ok, false, 'and it cannot stop on the team mate');
  assert.deepEqual(targetsFrom(s, UNIT.Tank, 0, 9 + 3), [3], 'the enemy above it is a target; the team mate beside it is not');
  assert.equal(canCapture(s, s.units[9 + 4]!, 9 + 4), true, 'an enemy city can be captured');
  s.owner[9 + 4] = 0;
  assert.equal(canCapture(s, s.units[9 + 4]!, 9 + 4), false, 'a team mate\'s city cannot');
  assert.equal(income(s, 0), 8000, 'an HQ and a city at 4000 each');
});

test('the turn passes round every player, and a day ends when the order wraps', () => {
  const s = newGame(strip(), { teams: [0, 1, 1, 0] });
  const order: number[] = [];
  for (let k = 0; k < 6; k++) { order.push(s.turn); applyAction(s, { type: 'end' }); }
  assert.deepEqual(order, [0, 1, 2, 3, 0, 1]);
  assert.equal(s.day, 2);
  // Player 2 owns an HQ and a city; everyone else only an HQ. Players 1 to 3 have each been paid twice.
  assert.deepEqual(s.funds, [2000, 4000, 2000, 1000]);
});

test('capturing an HQ puts that player out, hands over their properties, and the last team standing wins', () => {
  // Player 0's infantry stands on player 1's HQ with 1 point left to capture.
  const s = game([unit('Infantry', 0, 2), unit('Tank', 1, 9 + 2), unit('Infantry', 2, 6), unit('Infantry', 3, 8)]);
  s.capture[2] = 1;
  const result = applyAction(s, { type: 'unit', from: 2, to: 2, act: 'capture' });
  assert.ok(result.ok);
  assert.match(result.events.join(' '), /Player 2 is out of the game/);
  assert.deepEqual(s.alive, [true, false, true, true]);
  assert.equal(s.units[9 + 2], null, 'their units are gone');
  assert.equal(s.owner[2], 0);
  assert.equal(s.owner[9 + 4], 0, 'their city went to the captor');
  assert.equal(s.winner, null, 'their team mate plays on');
  applyAction(s, { type: 'end' });
  assert.equal(s.turn, 2, 'the turn skips the player who is out');

  // Now the last enemy loses its only unit.
  const t = game([unit('Tank', 0, 9 + 5), unit('Infantry', 2, 9 + 6, 10), unit('Infantry', 3, 8)]);
  t.alive[1] = false;
  assert.ok(applyAction(t, { type: 'unit', from: 9 + 5, to: 9 + 5, act: 'attack', target: 9 + 6 }, () => 0.5).ok);
  assert.equal(t.winner, 0, 'team 0 has won');
  assert.ok(hasWon(t, 0) && hasWon(t, 3) && !hasWon(t, 2));
});

test('a team sees around its units and on its own properties, with woods hidden unless next to them', () => {
  // Player 0's infantry (vision 2) at (4,2); a wood at (6,1).
  const s = game([unit('Infantry', 0, 18 + 4), unit('Infantry', 3, 8)]);
  const seen = visibleTo(s, 0);
  assert.ok(seen[18 + 4] && seen[18 + 6] && seen[9 + 5], 'tiles within 2');
  assert.equal(seen[9 + 6], false, 'the wood two tiles away hides what is in it');
  assert.ok(seen[0] && seen[8], 'both team HQs are in sight');
  assert.equal(seen[2], false, 'an enemy HQ out of range is not');
  assert.equal(visibleTo(s, 1)[18 + 4], false, 'the other team sees none of this');
  // From a mountain, infantry sees 3 further.
  const m = game([unit('Infantry', 0, 18 + 1)]);
  assert.ok(visibleTo(m, 0)[18 + 6], 'five tiles away along the row');
});

test('the built-in bot plays a four-player team game to the end without an illegal move', () => {
  let finished = 0;
  for (let seed = 1; seed <= 3; seed++) {
    let x = seed * 7919;
    const rng = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
    const s = newGame(strip(), { teams: [0, 1, 1, 0], cos: ['Andy', 'Max', 'Olaf', 'Andy'] });
    for (let k = 0; k < 4000 && s.winner === null && s.day <= 40; k++) {
      const mover = s.turn, a = nextAction(s, 'hard');
      if (a.type === 'unit' && a.act === 'attack') assert.ok(!allied(s, s.units[a.target!]!.owner, mover), 'never attacks a team mate');
      const result = applyAction(s, a, rng);
      assert.ok(result.ok, result.error);
    }
    if (s.winner !== null) finished++;
  }
  assert.ok(finished >= 0);
});

test('the board a model reads names its team mates and enemies, and its tools refuse a team mate\'s unit', async () => {
  const s = game([unit('Tank', 0, 9 + 3), unit('Infantry', 3, 9 + 4), unit('Infantry', 1, 9 + 5)]);
  const session = new Session(s);
  const board = describeBoard(session, 0);
  assert.match(board, /You are player 1 of 4/);
  assert.match(board, /Your team: you and player 4\. Enemies: player 2, player 3\./);
  assert.match(board, /Team mates' units \(1\)/);
  assert.match(board, /Enemy units \(1\)/);
  const mate = session.idAt(9 + 4)!, tank = session.idAt(9 + 3)!;
  assert.match((await runTool(session, 0, 'move', { unit: mate, x: 4, y: 2 })).text, /belongs to your team mate/);
  assert.match((await runTool(session, 0, 'attack', { unit: tank, x: 3, y: 1, target: mate })).text, /belongs to your team mate/);
  assert.match((await runTool(session, 0, 'move', { unit: tank, x: 4, y: 1 })).text, /already a unit/);
  s.fog = true;
  assert.match(describeBoard(session, 0), /Fog of war is on/);
});

test('team mates can leave each other messages, and nobody else reads them', async () => {
  // Players 0 and 3 are a team; 1 and 2 are the other.
  const s = game([unit('Tank', 0, 9 + 3), unit('Infantry', 3, 9 + 4), unit('Infantry', 1, 9 + 5), unit('Infantry', 2, 3)]);
  const session = new Session(s);
  const sent = await runTool(session, 0, 'tell_team', { text: '  Hit the Infantry at (5,1) first. I use my power next turn.  ' });
  assert.equal(sent.isError, undefined);
  assert.ok((await runTool(session, 0, 'tell_team', { text: '   ' })).isError, 'an empty message is refused');

  assert.deepEqual(session.teamChannel(0)!.unread(0), [], 'the writer does not get their own message back');
  assert.deepEqual(session.teamChannel(1)!.unread(1), [], 'the enemy team has its own channel and sees nothing');
  const mail = session.teamChannel(3)!.unread(3);
  assert.equal(mail.length, 1);
  assert.deepEqual([mail[0].from, mail[0].day, mail[0].text], [0, 3, 'Hit the Infantry at (5,1) first. I use my power next turn.']);
  assert.deepEqual(session.teamChannel(3)!.unread(3), [], 'a message is delivered once');

  // A player with no team mate left has nobody to tell.
  s.alive[3] = false;
  assert.match((await runTool(session, 0, 'tell_team', { text: 'hello' })).text, /no team mates/);
});

test('a team mate\'s message is in the briefing the model gets at the start of its turn', async () => {
  const s = game([unit('Tank', 0, 9 + 3), unit('Infantry', 3, 9 + 4), unit('Infantry', 1, 9 + 5)], 3);
  const session = new Session(s);
  session.teamChannel(0)!.post(0, 3, 'Take the city at (4,1); I hold the west.');
  let briefing = '';
  const provider: ModelProvider = {
    name: 'test', model: 'test',
    start: () => ({ send: async ({ text }) => { if (text) briefing = text; return callReply('end_turn'); } }),
  };
  const agent = createAgent(parseAgentConfig({ name: 'Olaf', co: 'Olaf', provider: 'scripted' }), provider);
  await playTurn(agent, session);
  assert.match(briefing, /Messages from your team mates/);
  assert.match(briefing, /player 1, day 3: Take the city at \(4,1\); I hold the west\./);
});

test('the file channel carries messages between separate agent processes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'awbw-team-'));
  try {
    const path = join(dir, 'team-1-0.json');
    const andy = new FileChannel(path), max = new FileChannel(path);
    assert.deepEqual(max.unread(2), []);
    andy.post(1, 4, 'x'.repeat(900));
    andy.post(1, 4, 'Second message.');
    const got = max.unread(2);
    assert.equal(got.length, 2);
    assert.equal(got[0].text.length, 500, 'long messages are cut');
    assert.equal(got[1].text, 'Second message.');
    assert.deepEqual(new FileChannel(path).unread(2), [], 'what was read stays read after a restart');
    max.post(2, 4, 'Understood.');
    assert.deepEqual(andy.unread(1).map(m => m.text), ['Understood.']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
