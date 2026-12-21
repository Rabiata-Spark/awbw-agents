import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAPS, UNITS, applyAction, dispHp, newGame } from '../src/engine';
import type { Action, GameState, Rng } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import { expandSnapshot, parseGamePage, snapshotFromState } from '../src/awbw';
import type { AwbwConnection, LivePage, ServerReply, WireMessage } from '../src/awbw';
import { botScript, callReply, createAgent, parseAgentConfig, playTurn, scriptedProvider } from '../src/agent';
import { LiveSession } from '../src/agent/live';

const rngFrom = (seed: number): Rng => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

/**
 * A stand-in for AWBW. It holds the real game in the rules engine, serves it as a game page, and
 * accepts the same messages the site does, answering attacks the way the site does.
 */
class FakeAwbw implements AwbwConnection {
  readonly username = 'bot';
  readonly real: GameState;
  /** Tile -> unit id, with ids in the range AWBW uses so nothing can rely on them being small. */
  readonly unitIds = new Map<number, number>();
  private nextUnit = 204000001;
  pagesServed = 0;
  sent: WireMessage[] = [];
  ended = '';

  constructor(map = MAPS[1], cos: (string | null)[] = ['Max', 'Andy'], private readonly viewer = 0, private readonly rng: Rng = rngFrom(3)) {
    this.real = newGame(map, { cos });
    this.real.units.forEach((u, tile) => { if (u) this.unitIds.set(tile, this.nextUnit++); });
  }

  private snapshot() { return snapshotFromState(this.real, this.unitIds); }

  async gamePage(gameId: number): Promise<LivePage> {
    this.pagesServed++;
    const page = expandSnapshot(this.snapshot());
    return { ...page, gameId, name: 'test game', viewerPId: this.viewer + 1, gameEndDate: this.ended };
  }

  /** Plays the other side's whole turn with the built-in bot. */
  playOpponent(): void {
    const side = this.real.turn;
    while (this.real.winner === null && this.real.turn === side) this.act(nextAction(this.real, 'hard'));
  }

  private act(a: Action) {
    const s = this.real;
    const attacker = a.type === 'unit' ? this.unitIds.get(a.from) : undefined;
    const defender = a.type === 'unit' && a.target !== undefined ? this.unitIds.get(a.target) : undefined;
    const result = applyAction(s, a, this.rng);
    if (!result.ok) return result;
    if (a.type === 'unit' && a.to !== a.from) { this.unitIds.delete(a.from); if (s.units[a.to]) this.unitIds.set(a.to, attacker!); }
    if (a.type === 'build') this.unitIds.set(a.at, this.nextUnit++);
    for (const tile of [...this.unitIds.keys()]) if (!s.units[tile]) this.unitIds.delete(tile);
    return { ...result, attacker, defender };
  }

  private tileOfUnit(id: unknown): number {
    for (const [tile, unit] of this.unitIds) if (unit === Number(id)) return tile;
    throw new Error('AWBW refused the action: no such unit');
  }

  async send(_gameId: number, m: WireMessage): Promise<ServerReply> {
    this.sent.push(m);
    const s = this.real, mover = s.turn;
    assert.equal((m.attacker as { playerID?: number } | undefined)?.playerID ?? m.playerID, mover + 1, 'messages carry the mover\'s player id');
    let a: Action;
    if (m.action === 'End') a = { type: 'end' };
    else if (m.action === 'Power') a = { type: 'power', kind: m.coPower === 'S' ? 'scop' : 'cop' };
    else if (m.action === 'Build') {
      const row = this.snapshot().bl.find(b => b.endsWith(';' + m.buildingID))!.split(';');
      a = { type: 'build', at: Number(row[1]) * s.w + Number(row[0]), unit: UNITS.findIndex(u => u.awbwId === m.unitID) };
    } else {
      const who = (m.attacker ?? m) as { unitID: number; path: number[] };
      const from = this.tileOfUnit(who.unitID), path = who.path;
      if (m.action === 'Move') assert.ok(path.length >= 2, 'AWBW ignores a Move with an empty path');
      const to = path.length ? path[path.length - 1] : from;
      if (path.length) assert.equal(path[0], from, 'a path starts where the unit stands');
      a = { type: 'unit', from, to, act: m.action === 'Fire' ? 'attack' : m.action === 'Capt' ? 'capture' : 'wait', path: path.length ? path : undefined };
      if (m.action === 'Fire') a.target = this.tileOfUnit((m.defender as { unitID: number }).unitID);
    }
    const before = a.type === 'unit' && a.act === 'attack' ? { att: a.to, def: a.target! } : null;
    const result = this.act(a);
    if (!result.ok) throw new Error('AWBW refused the action: ' + result.error);
    if (!before) return [{ action: m.action }];
    const side = (tile: number, ) => { const u = s.units[tile]; return { units_hit_points: u ? dispHp(u) : 0, units_ammo: u ? u.ammo : 0 }; };
    return [{ action: 'Move' }, {
      action: 'Fire', attacker: side(before.att), defender: side(before.def),
      copValues: { attacker: { playerId: mover + 1, copValue: s.meter[mover] * 10 }, defender: { playerId: 2 - mover, copValue: s.meter[1 - mover] * 10 } },
    }];
  }

  close(): void {}
}

/** What both sides can see of a position: everything except the hidden part of each unit's HP. */
const visible = (s: GameState) => JSON.stringify([
  s.units.map(u => u && [u.type, u.owner, dispHp(u), u.fuel, u.ammo]), s.owner, s.capture, s.funds, s.turn, s.day, s.meter, s.power, s.weather,
]);

test('a game page\'s HTML is read into the game variables', () => {
  const html = `<html><head><title>Game - My test - AWBW  </title></head><body><script>
  const gameId = 77;
  const maxX = 2;
  const maxY = 1;
  let playersInfo = {"5":{"players_id":5,"players_order":1,"players_funds":3000,"co_name":"Andy"},"6":{"players_id":6,"players_order":2,"players_funds":0,"co_name":"Max"}};
  let unitsInfo = {"900":{"units_id":900,"units_players_id":6,"units_name":"Infantry","units_x":1,"units_y":0,"units_hit_points":10,"units_fuel":99,"units_moved":0}};
  let buildingsInfo = {"0":{"0":{"terrain_name":"Orange Star HQ","buildings_players_id":5,"buildings_capture":20,"buildings_id":1}},"1":{"0":{"terrain_name":"Blue Moon HQ","buildings_players_id":6,"buildings_capture":20,"buildings_id":2}}};
  const terrainInfo = {};
  let currentTurn = 5;
  let gameDay = 3;
  const gameFog = "N";
  const genericUnits = {"Infantry":{"units_id":1}};
  const banUnits = [];
  const gameWeather = {
    code: "S",
    name: "snow"
  };
  let viewerPId = 6;
  let gameEndDate = "";
  </script></body></html>`;
  const page = parseGamePage(html);
  assert.equal(page.name, 'My test');
  assert.equal(page.gameId, 77);
  assert.deepEqual(page.playerKeys, ['5', '6']);
  assert.equal(page.gameDay, 3);
  assert.equal(page.viewerPId, 6);
  assert.deepEqual(page.gameWeather, { code: 'S' });
  assert.equal(page.unitsInfo['900']!.units_name, 'Infantry');
  assert.throws(() => parseGamePage('<html><form><input name="password"></form></html>'), /sign-in page/);
  assert.throws(() => parseGamePage('<html>nothing here</html>'), /does not look like an AWBW game page/);
});

test('an agent plays a live game turn after turn, and its copy of the board never drifts from the server\'s', async () => {
  const awbw = new FakeAwbw();
  const session = await LiveSession.open(awbw, 1);
  assert.equal(session.me, 0);
  assert.equal(session.co, 'Max');
  const agent = createAgent(parseAgentConfig({ name: 'Max', co: 'Max', provider: 'scripted' }), scriptedProvider(botScript(session)));

  let attacks = 0, turns = 0;
  while (awbw.real.winner === null && awbw.real.day <= 16) {
    const pagesBefore = awbw.pagesServed;
    const report = await playTurn(agent, session);
    assert.notEqual(report.endedBy, 'fallback', report.reason);
    assert.equal(report.rejected, 0, 'no tool call was refused');
    assert.equal(visible(session.state), visible(awbw.real), 'day ' + awbw.real.day + ': the local copy matches the server');
    assert.ok(awbw.pagesServed - pagesBefore <= 1, 'the game page is read at most once in a turn');
    turns++;
    if (awbw.real.winner !== null) break;
    awbw.playOpponent();
    await session.refresh();
    assert.equal(visible(session.state), visible(awbw.real));
  }
  attacks = awbw.sent.filter(m => m.action === 'Fire').length;
  assert.ok(turns >= 12, 'many turns were played');
  assert.ok(attacks >= 10, 'including real fights (' + attacks + ' attacks)');
  assert.ok(awbw.sent.some(m => m.action === 'Capt') && awbw.sent.some(m => m.action === 'Build'));
});

test('unit numbers stay the same across turns, including for units built this turn', async () => {
  const awbw = new FakeAwbw();
  const session = await LiveSession.open(awbw, 1), s = session.state;
  const base = s.terrain.findIndex((t, i) => t === 10 && s.owner[i] === 0);
  assert.ok((await session.apply({ type: 'build', at: base, unit: 0 })).ok);
  const number = session.idAt(base)!;
  assert.ok(number >= 1 && number < 100, 'the agent sees small numbers, not AWBW ids');
  await session.apply({ type: 'end' });
  awbw.playOpponent();
  await session.refresh();
  assert.equal(session.idAt(base), number, 'the infantry kept its number once AWBW gave it a real id');
  assert.equal(session.tileOf(number), base);
});

test('the briefing says what the enemy did, worked out from the board', async () => {
  const awbw = new FakeAwbw(MAPS[0], ['Andy', 'Max'], 0, rngFrom(9));
  const session = await LiveSession.open(awbw, 1);
  const agent = createAgent(parseAgentConfig({ name: 'Andy', co: 'Andy', provider: 'scripted' }), scriptedProvider(botScript(session)));
  const seen: string[] = [];
  for (let day = 0; day < 9 && awbw.real.winner === null; day++) {
    await playTurn(agent, session);
    awbw.playOpponent();
    await session.refresh();
    seen.push(...session.takeNews(0));
    assert.deepEqual(session.takeNews(0), [], 'asking clears the news');
  }
  assert.ok(seen.some(l => /^Enemy built a /.test(l)), seen.join('\n'));
  assert.ok(seen.some(l => /The enemy captured the neutral /.test(l)), seen.join('\n'));
});

test('an action AWBW refuses is reported, and the board is read again', async () => {
  const awbw = new FakeAwbw();
  const session = await LiveSession.open(awbw, 1), s = session.state;
  const base = s.terrain.findIndex((t, i) => t === 10 && s.owner[i] === 0);
  awbw.real.funds[0] = 0; // the server knows something the local copy does not
  const pages = awbw.pagesServed;
  const result = await session.apply({ type: 'build', at: base, unit: 0 });
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /AWBW refused the action/);
  assert.equal(awbw.pagesServed, pages + 1);
  assert.equal(s.funds[0], 0, 'the local copy now has the real funds');
  assert.equal(s.units[base], null);
});

test('a move the rules do not allow is never sent to AWBW', async () => {
  const awbw = new FakeAwbw();
  const session = await LiveSession.open(awbw, 1);
  const result = await session.apply({ type: 'build', at: 0, unit: 5 });
  assert.equal(result.ok, false);
  assert.equal(awbw.sent.length, 0);
});

test('a game that has ended is recognised', async () => {
  const awbw = new FakeAwbw();
  const session = await LiveSession.open(awbw, 1);
  awbw.ended = '2026-12-21';
  await session.refresh();
  assert.equal(session.ended, true);
  const agent = createAgent(parseAgentConfig({ name: 'Max', co: 'Max', provider: 'scripted' }), scriptedProvider(() => callReply('end_turn')));
  assert.equal(agent.config.co, session.co);
});

test('an account that is not in the game is refused', async () => {
  const awbw = new FakeAwbw(MAPS[1], ['Max', 'Andy'], 5);
  await assert.rejects(LiveSession.open(awbw, 1), /is not a player in game 1/);
});
