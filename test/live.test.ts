import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAPS, T, UNITS, allied, applyAction, dispHp, finishMap, newGame, visibleTo } from '../src/engine';
import type { Action, GameMap, GameOptions, GameState, Rng } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import { expandSnapshot, gameTitle, joinGame, notForBots, parseGamePage, readPosition, snapshotFromState } from '../src/awbw';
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
  /** How many of the next actions to refuse, whatever they are. */
  refuse = 0;

  constructor(map: GameMap = MAPS[1], cos: (string | null)[] = ['Max', 'Andy'], private readonly viewer = 0, private readonly rng: Rng = rngFrom(3), opts: GameOptions & { fog?: boolean } = {}) {
    this.real = newGame(map, { ...opts, cos });
    this.real.fog = !!opts.fog;
    this.real.units.forEach((u, tile) => { if (u) this.unitIds.set(tile, this.nextUnit++); });
  }

  private snapshot() { return snapshotFromState(this.real, this.unitIds); }

  /** The ids of the enemy units a player's team can see. Without fog, all of them. */
  private inSight(player: number): Set<number> {
    const s = this.real, seen = s.fog ? visibleTo(s, s.team[player]) : null, out = new Set<number>();
    for (const [tile, id] of this.unitIds) if (!seen || seen[tile] || allied(s, s.units[tile]!.owner, player)) out.add(id);
    return out;
  }

  async gamePage(gameId: number): Promise<LivePage> {
    this.pagesServed++;
    const snap = this.snapshot();
    // In fog the server sends a player only the units their team can see.
    const sight = this.inSight(this.viewer);
    snap.ul = snap.ul.filter(row => sight.has(Number(row.split(';')[0])));
    const page = expandSnapshot(snap);
    return { ...page, gameId, name: 'test game', viewerPId: this.viewer + 1, gameEndDate: this.ended };
  }

  /** Plays the other side's whole turn with the built-in bot. */
  playOpponent(): void {
    const side = this.real.turn;
    while (this.real.winner === null && this.real.turn === side) this.act(nextAction(this.real, 'hard'));
  }

  /** Plays everyone else's turns until it is the viewer's again. */
  playOthers(): void {
    while (this.real.winner === null && this.real.turn !== this.viewer && this.real.alive[this.viewer]) this.playOpponent();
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
    if (this.refuse > 0) { this.refuse--; throw new Error('AWBW refused the action: not now'); }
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
      if (m.action === 'Fire') {
        const defender = m.defender as { unitID: number; playerID: number };
        a.target = this.tileOfUnit(defender.unitID);
        assert.equal(defender.playerID, s.units[a.target]!.owner + 1, 'the defender is named with its own player id');
      }
      // A unit the mover could not see stops the move short, wherever it was heading.
      const block = path.findIndex((t, k) => k > 0 && !!s.units[t] && !allied(s, s.units[t]!.owner, mover));
      if (block > 0) {
        let stop = block - 1;
        while (stop > 0 && s.units[path[stop]]) stop--;
        this.traps++;
        const before = this.inSight(mover);
        const result = this.act({ type: 'unit', from, to: path[stop], act: 'wait', path: stop ? path.slice(0, stop + 1) : undefined });
        assert.ok(result.ok, result.error);
        return [{ action: 'Move', trapped: true, discovered: this.discovered(mover, before) }];
      }
    }
    const sightBefore = this.inSight(mover);
    const before = a.type === 'unit' && a.act === 'attack' ? { att: a.to, def: a.target! } : null;
    const foe = before ? s.units[before.def]!.owner : -1;
    const result = this.act(a);
    if (!result.ok) throw new Error('AWBW refused the action: ' + result.error);
    if (!before) return [{ action: m.action, discovered: this.discovered(mover, sightBefore) }];
    const side = (tile: number, ) => { const u = s.units[tile]; return { units_hit_points: u ? dispHp(u) : 0, units_ammo: u ? u.ammo : 0 }; };
    return [{ action: 'Move', discovered: this.discovered(mover, sightBefore) }, {
      action: 'Fire', attacker: side(before.att), defender: side(before.def),
      copValues: { attacker: { playerId: mover + 1, copValue: s.meter[mover] * 10 }, defender: { playerId: foe + 1, copValue: s.meter[foe] * 10 } },
    }];
  }

  traps = 0;

  /** What a move brought into the mover's sight, the way the server reports it. */
  private discovered(player: number, before: Set<number>) {
    if (!this.real.fog) return undefined;
    const units = [...this.inSight(player)].filter(id => !before.has(id)).map(id => ({ units_id: id }));
    return { units, buildings: [] };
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

test('a bot never takes a seat in a league, live-queue or tournament game', async () => {
  const joined: [number, string, number][] = [];
  const awbw = (name: string, html = '') => ({
    gameName: async () => name,
    joinOptions: async () => ({ countries: [{ id: '4', name: 'Green Earth' }, { id: '5', name: 'Black Hole' }], html }),
    coIds: async () => ({ Max: 7 }),
    join: async (gameId: number, countryId: string, coId: number) => { joined.push([gameId, countryId, coId]); },
  });
  for (const name of ['GL STD [T2]: a vs b', 'Live League 12', 'live queue game', 'Spring Tournament R1', 'My league night']) {
    assert.ok(notForBots(name), name);
    await assert.rejects(joinGame(awbw(name), 1, 'Max'), /AWBW does not allow bots/, name);
  }
  await assert.rejects(joinGame(awbw(''), 1, 'Max'), /Could not read the name/, 'an unreadable name is not taken as permission');
  await assert.rejects(joinGame(awbw('Friends', '<input type="password">'), 1, 'Max'), /asks for a password/);
  await assert.rejects(joinGame(awbw('Friends'), 1, 'Nobody'), /no CO called Nobody/);
  assert.deepEqual(joined, [], 'nothing was joined so far');
  assert.equal(await joinGame(awbw('100 game played required'), 1, 'Max'), 'Green Earth');
  assert.deepEqual(joined, [[1, '4', 7]]);
});

test('the name of a game that is still waiting for players can be read', () => {
  assert.equal(gameTitle('<html><head>\n<title>Game - 100 game played required - AWBW  \n</title></head><body>Waiting for game to start ...</body></html>'), '100 game played required');
  assert.equal(gameTitle('<title>Join Game - AWBW  \n</title>'), '');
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

test('when AWBW refuses everything the turn stops after a few tries instead of asking again and again', async () => {
  const down = { name: 'openai', model: 'x', start() { throw new Error('the model is down'); } } as never;
  for (const provider of ['bot', 'model'] as const) {
    const awbw = new FakeAwbw();
    const session = await LiveSession.open(awbw, 1);
    const agent = createAgent(parseAgentConfig({ name: 'Max', co: 'Max', provider: 'scripted' }), provider === 'bot' ? down : scriptedProvider(botScript(session)));
    awbw.refuse = Infinity;
    const pages = awbw.pagesServed;
    const report = await playTurn(agent, session);
    assert.equal(report.endedBy, 'stalled', provider);
    assert.match(report.reason ?? '', /3 actions in a row.*AWBW refused the action: not now/, provider);
    assert.equal(awbw.sent.length, 3, provider + ': three refusals are enough');
    assert.equal(awbw.pagesServed - pages, 3, provider + ': one page read for each');
    assert.ok(report.steps <= 3, provider + ': the model is not paid to keep trying (' + report.steps + ' requests)');
  }
});

test('a model that sends many actions at once is also stopped after three refusals', async () => {
  const awbw = new FakeAwbw();
  const session = await LiveSession.open(awbw, 1);
  const end = callReply('end_turn');
  const many = { ...end, toolCalls: Array.from({ length: 12 }, (_, i) => ({ ...end.toolCalls[0], id: 'c' + i })) };
  const agent = createAgent(parseAgentConfig({ name: 'Max', co: 'Max', provider: 'scripted' }), scriptedProvider(() => many));
  awbw.refuse = Infinity;
  const report = await playTurn(agent, session);
  assert.equal(report.endedBy, 'stalled');
  assert.equal(awbw.sent.length, 3);
});

test('a refusal or two does not stop an agent: it carries on and ends its turn', async () => {
  const awbw = new FakeAwbw();
  const session = await LiveSession.open(awbw, 1);
  const agent = createAgent(parseAgentConfig({ name: 'Max', co: 'Max', provider: 'scripted' }), scriptedProvider(botScript(session)));
  for (let turn = 0; turn < 3; turn++) {
    awbw.refuse = 2; // never three in a row, but six in all
    const report = await playTurn(agent, session);
    assert.notEqual(report.endedBy, 'stalled', report.reason);
    assert.notEqual(session.state.turn, session.me, 'the turn was ended');
    awbw.playOpponent();
    await session.refresh();
  }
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

/** A small four-player map: an HQ and a base in each corner, cities and woods between. */
function fourCorners(): GameMap {
  const w = 11, h = 11, terrain = new Array<number>(w * h).fill(T.PLAIN), owner = new Array<number>(w * h).fill(-1);
  const put = (x: number, y: number, t: number, o = -1) => { terrain[y * w + x] = t; owner[y * w + x] = o; };
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]];
  corners.forEach(([x, y], p) => {
    const dx = x ? -1 : 1, dy = y ? -1 : 1;
    put(x, y, T.HQ, p); put(x + dx, y, T.BASE, p); put(x, y + dy, T.BASE, p);
    put(x + 2 * dx, y + 2 * dy, T.CITY); put(x + 3 * dx, y + dy, T.CITY); put(x + dx, y + 3 * dy, T.WOOD);
  });
  for (const [x, y] of [[5, 5], [5, 2], [5, 8], [2, 5], [8, 5]]) put(x, y, T.CITY);
  for (const [x, y] of [[4, 4], [6, 6], [4, 6], [6, 4], [5, 0], [5, 10]]) put(x, y, T.WOOD);
  return finishMap(w, h, terrain, owner, 'Four Corners');
}

test('a four-player team game in fog is read with its teams, funds setting and only the units in sight', async () => {
  const awbw = new FakeAwbw(fourCorners(), ['Eagle', 'Andy', 'Max', 'Olaf'], 1, rngFrom(5), { teams: [0, 1, 1, 0], fundsPerProperty: 4000, fog: true });
  awbw.playOthers();
  const session = await LiveSession.open(awbw, 1), s = session.state;
  assert.equal(session.me, 1);
  assert.equal(session.co, 'Andy');
  assert.deepEqual(s.team, [0, 1, 1, 0]);
  assert.equal(s.fog, true);
  assert.equal(s.fundsPerProperty, 4000);
  assert.equal(s.funds[1], 12000, 'three properties at 4000 each');
  const hidden = awbw.real.units.filter(u => u && !allied(awbw.real, u.owner, 1)).length;
  assert.ok(hidden > 0, 'the enemy has units');
  assert.equal(s.units.filter(u => u && !allied(s, u.owner, 1)).length, 0, 'none of them is in sight yet');
});

test('an agent plays a four-player team game in fog, including moves stopped by hidden units', async () => {
  const awbw = new FakeAwbw(fourCorners(), ['Eagle', 'Andy', 'Max', 'Olaf'], 1, rngFrom(11), { teams: [0, 1, 1, 0], fundsPerProperty: 4000, fog: true });
  awbw.playOthers();
  const session = await LiveSession.open(awbw, 1);
  const agent = createAgent(parseAgentConfig({ name: 'Andy', co: 'Andy', provider: 'scripted' }), scriptedProvider(botScript(session)));
  let turns = 0;
  const news: string[] = [];
  while (awbw.real.winner === null && awbw.real.alive[1] && awbw.real.day <= 22) {
    const report = await playTurn(agent, session);
    assert.notEqual(report.endedBy, 'fallback', report.reason);
    turns++;
    if (awbw.real.winner !== null) break;
    awbw.playOthers();
    await session.refresh();
    const server = readPosition(await awbw.gamePage(1));
    assert.ok(!server.problems);
    assert.equal(visible(session.state), visible(server.state), 'day ' + awbw.real.day + ': the agent has exactly what the server shows it');
    news.push(...session.takeNews(1));
  }
  const sent = awbw.sent.filter(m => m.action === 'Fire');
  assert.ok(turns >= 8, 'several turns were played (' + turns + ')');
  assert.ok(sent.length >= 3, 'with fights (' + sent.length + ' attacks)');
  assert.ok(awbw.traps >= 1, 'and at least one move ran into a hidden unit');
  assert.ok(news.some(l => /came into sight|no longer in sight/.test(l)), 'the briefing tells what moved in and out of sight');
  assert.ok(news.some(l => /team mate/.test(l)), 'and what the team mate did');
});

/** Twelve players on a 4 by 3 grid of home plots, each with an HQ, two bases and a city. */
function twelveHomes(): GameMap {
  const w = 24, h = 15, terrain = new Array<number>(w * h).fill(T.PLAIN), owner = new Array<number>(w * h).fill(-1);
  const put = (x: number, y: number, t: number, o = -1) => { terrain[y * w + x] = t; owner[y * w + x] = o; };
  for (let p = 0; p < 12; p++) {
    const x = (p % 4) * 6 + 2, y = Math.floor(p / 4) * 5 + 2;
    put(x, y, T.HQ, p); put(x + 1, y, T.BASE, p); put(x, y + 1, T.BASE, p);
    put(x + 2, y + 1, T.CITY); put(x - 1, y - 1, T.WOOD); put(x + 3, y - 1, T.CITY);
  }
  return finishMap(w, h, terrain, owner, 'Twelve Homes');
}

test('twelve players: a free-for-all and a three-team game both play through with the built-in bot', () => {
  for (const teams of [undefined, [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2]]) {
    const s = newGame(twelveHomes(), { teams, fundsPerProperty: 2000, cos: ['Andy', 'Max', 'Olaf'] });
    assert.equal(s.funds.length, 12);
    const order: number[] = [];
    const rng = rngFrom(21);
    let out = 0;
    for (let k = 0; k < 60000 && s.winner === null && s.day <= 30; k++) {
      if (s.day === 1 && order[order.length - 1] !== s.turn) order.push(s.turn);
      const result = applyAction(s, nextAction(s, 'hard'), rng);
      assert.ok(result.ok, result.error);
      out = s.alive.filter(a => !a).length;
    }
    assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 'everyone moves in order on day 1');
    assert.ok(s.day > 10 || s.winner !== null, 'the game went on for many days');
    assert.ok(out >= 1 || s.winner !== null || s.units.filter(Boolean).length > 60, 'and came to blows (' + out + ' players out)');
  }
});

test('an agent plays as one of twelve in fog through the stand-in server', async () => {
  const teams = [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2];
  const awbw = new FakeAwbw(twelveHomes(), ['Andy', 'Max', 'Olaf', 'Andy', 'Max', 'Olaf', 'Andy', 'Max', 'Olaf', 'Andy', 'Max', 'Olaf'], 6, rngFrom(13), { teams, fundsPerProperty: 2000, fog: true });
  awbw.playOthers();
  const session = await LiveSession.open(awbw, 1);
  assert.equal(session.me, 6);
  assert.deepEqual(session.state.team, teams);
  const agent = createAgent(parseAgentConfig({ name: 'Andy', co: 'Andy', provider: 'scripted' }), scriptedProvider(botScript(session)));
  let turns = 0;
  while (awbw.real.winner === null && awbw.real.alive[6] && awbw.real.day <= 14) {
    const report = await playTurn(agent, session);
    assert.notEqual(report.endedBy, 'fallback', report.reason);
    turns++;
    if (awbw.real.winner !== null) break;
    awbw.playOthers();
    await session.refresh();
    const server = readPosition(await awbw.gamePage(1));
    assert.ok(!server.problems);
    assert.equal(visible(session.state), visible(server.state), 'day ' + awbw.real.day);
  }
  assert.ok(turns >= 8, turns + ' turns played');
  assert.ok(awbw.sent.some(m => m.action === 'Capt') && awbw.sent.some(m => m.action === 'Build'));
});
