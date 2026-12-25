// Plays an agent in a real game on AWBW, with the agent's own bot account.
//
//   npm run play -- agents/max.json --game 1783000            play every turn until the game ends
//   npm run play -- agents/max.json --game 1783000 --once     play one turn (or report whose turn it is) and stop
//   npm run play -- agents/max.json --game 1783000 --join     join a game that is waiting for players, then stop
//   npm run play -- agents/max.json --game 1783000 --resign   resign from the game, then stop (cannot be undone)
//
// The account comes from .env: an agent whose "account" is "max" (the default is its name) signs
// in with AWBW_MAX_USERNAME and AWBW_MAX_PASSWORD. Model keys come from .env too.
//
// It refuses to play unless the account is marked on AWBW as a bot/automated account, and it
// refuses league, live-queue and tournament games. See docs/responsible-use.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AwbwClient } from '../awbw';
import { TERRAIN, UNITS, dispHp, hasWon } from '../engine';
import { createAgent, createProvider, loadAgentConfig, playTurn } from '../agent';
import type { Usage } from '../agent';
import { LiveSession } from '../agent/live';

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find(a => a.endsWith('.json'));
const gameId = Number(option('--game'));
if (!file || !Number.isInteger(gameId) || gameId <= 0) {
  console.error('Usage: npm run play -- <agent.json> --game <AWBW game id> [--once] [--join] [--poll seconds] [--verbose]');
  process.exit(2);
}
const once = args.includes('--once'), verbose = args.includes('--verbose');
const pollMs = Math.max(20, Number(option('--poll')) || 45) * 1000;
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const stamp = () => new Date().toTimeString().slice(0, 8);
const fail = (message: string): never => { console.error(message); process.exit(1); };

if (existsSync('.env')) process.loadEnvFile('.env');
const config = loadAgentConfig(file);
const key = (config.account ?? config.name).toUpperCase().replace(/[^A-Z0-9]+/g, '_');
const username = process.env['AWBW_' + key + '_USERNAME'], password = process.env['AWBW_' + key + '_PASSWORD'];
if (!username || !password) {
  fail('No AWBW account for ' + config.name + '. Fill in AWBW_' + key + '_USERNAME and AWBW_' + key + '_PASSWORD in the .env file.');
}

console.log(stamp() + ' Signing in to AWBW as the account for ' + config.name + '…');
const client = await AwbwClient.signIn(username!, password!).catch(e => fail(e instanceof Error ? e.message : String(e)));
if (!(await client.isMarkedAsBot())) {
  fail('This account is not marked as a bot on AWBW, so the agent will not play with it.\n' +
    'AWBW allows bots only on accounts labelled as automated. Sign in to that account in a browser, open Settings,\n' +
    'tick "Is a bot/automated account" and save. AWBW says this cannot be undone, so use an account made for the bot.');
}

if (args.includes('--join')) {
  const { countries, html } = await client.joinOptions(gameId);
  if (!countries.length) fail('Game ' + gameId + ' has no free seat to join. It may be full, started, or need a password.');
  if (/type=["']?password/i.test(html)) fail('Game ' + gameId + ' asks for a password. Join it from a browser signed in to the bot account.');
  const coId = (await client.coIds())[config.co];
  if (!coId) fail('AWBW has no CO called ' + config.co + '.');
  await client.join(gameId, countries[0].id, coId);
  console.log(stamp() + ' Asked to join game ' + gameId + ' as ' + config.co + ' (' + countries[0].name + '). Check the game on AWBW.');
  process.exit(0);
}

const session = await LiveSession.open(client, gameId).catch(e => fail(e instanceof Error ? e.message : String(e)));
if (/^(GL |live league|live queue)|tournament|league/i.test(session.name)) {
  fail('"' + session.name + '" looks like a league, live-queue or tournament game. AWBW does not allow bots in those.');
}
if (session.co.toLowerCase() !== config.co.toLowerCase()) {
  fail('The account joined this game as ' + session.co + ', but ' + config.name + ' is set up to play ' + config.co + '.');
}

if (args.includes('--resign')) {
  let waiting = false;
  // AWBW asks for the account's password again to confirm a resignation. It goes straight from
  // the environment into the message and is never logged. In games with more than two players
  // AWBW may only take a resignation on the player's own turn, so this waits for it if refused.
  for (;;) {
    const s = session.state;
    if (session.ended || s.winner !== null) { console.log(stamp() + ' The game is already over; nothing to resign.'); break; }
    if (!s.alive[session.me]) { console.log(stamp() + ' ' + config.name + ' is already out of the game.'); break; }
    // With more than two players, wait for the turn before asking, so the password is sent once.
    if (s.funds.length > 2 && s.turn !== session.me && !once) {
      if (!waiting) console.log(stamp() + ' Waiting for ' + config.name + '\'s turn to resign (now player ' + (s.turn + 1) + ', day ' + s.day + ')…');
      waiting = true;
      await sleep(pollMs);
      await session.refresh().catch(() => undefined);
      continue;
    }
    try {
      await client.send(gameId, { action: 'Resign', password: password!, playerID: session.playerId });
      console.log(stamp() + ' ' + config.name + ' has resigned from game ' + gameId + '.');
      break;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      if (s.turn === session.me || once) fail(config.name + ' could not resign: ' + why);
      console.log(stamp() + ' Not accepted yet (' + why + '). Waiting for ' + config.name + '\'s turn (now player ' + (s.turn + 1) + ', day ' + s.day + ')…');
      await sleep(pollMs);
      await session.refresh().catch(() => undefined);
    }
  }
  client.close();
  process.exit(0);
}

const agent = createAgent(config, createProvider(config, session));
// What the agent remembers between turns is kept on disk, so stopping and restarting loses nothing.
interface TurnRecord { day: number; actions: number; requests: number; input: number; cached: number; output: number; rejected: number; finishedBy: string }
const turns: TurnRecord[] = [];
const byModel: Record<string, Usage> = {};
const modelName = config.model ?? config.provider;
const stateFile = join('.agent-state', config.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + gameId + '.json');
if (existsSync(stateFile)) {
  const saved = JSON.parse(readFileSync(stateFile, 'utf8')) as { note?: string; usage?: Usage; turns?: TurnRecord[]; usageByModel?: Record<string, Usage> };
  agent.note = saved.note ?? '';
  if (saved.usage) agent.usage = saved.usage;
  if (Array.isArray(saved.turns)) turns.push(...saved.turns);
  // Tokens are kept per model, because an agent can change model mid-game and they are priced differently.
  Object.assign(byModel, saved.usageByModel ?? (saved.usage ? { [modelName]: saved.usage } : {}));
}
/**
 * Writes what the agent remembers, where it stands, and a picture of the board as it sees it.
 * The Command Post app reads these files; nothing in them is secret.
 */
const save = (status: string) => {
  const s = session.state;
  mkdirSync('.agent-state', { recursive: true });
  writeFileSync(stateFile, JSON.stringify({ note: agent.note, usage: agent.usage, usageByModel: byModel, status, day: s.day, updated: new Date().toISOString(), turns: turns.slice(-80) }, null, 2));
  const kinds = TERRAIN.map(t => t.name);
  const units = s.units.flatMap((u, i) => (u ? [{ i, t: UNITS[u.type].abbr ?? UNITS[u.type].name, o: u.owner, hp: dispHp(u) }] : []));
  writeFileSync(stateFile.replace(/\.json$/, '.board.json'), JSON.stringify({
    w: s.w, h: s.h, kinds, terrain: s.terrain, owner: s.owner, units, day: s.day, turn: s.turn, me: session.me, team: s.team, alive: s.alive,
    cos: s.co.map(c => c.name), funds: s.funds, fog: s.fog, weather: s.weather, name: session.name, updated: new Date().toISOString(),
  }));
};

console.log(stamp() + ' ' + config.name + ' (' + config.co + ', ' + config.provider + ' ' + (config.model ?? '') + ') is in "' + session.name + '", game ' + gameId + '.');
if (agent.missingSkills.length) console.log('Skills not found, playing without them: ' + agent.missingSkills.join(', '));

let waiting = false;
for (;;) {
  const s = session.state;
  if (session.ended || s.winner !== null) {
    save('The game is over');
    console.log(stamp() + ' The game is over' + (s.winner === null ? '.' : hasWon(s, session.me) ? ': ' + config.name + '\'s side won.' : ': ' + config.name + '\'s side lost.'));
    break;
  }
  if (s.turn !== session.me) {
    if (once) { console.log(stamp() + ' It is player ' + (s.turn + 1) + '\'s turn (day ' + s.day + ').'); break; }
    if (!s.alive[session.me]) { console.log(stamp() + ' ' + config.name + ' is out of the game.'); break; }
    if (!waiting) console.log(stamp() + ' Waiting for player ' + (s.turn + 1) + ' (day ' + s.day + ')…');
    save('Waiting for player ' + (s.turn + 1));
    waiting = true;
    await sleep(pollMs);
    await session.refresh().catch(e => console.error(stamp() + ' Could not read the game: ' + (e instanceof Error ? e.message : e)));
    continue;
  }
  waiting = false;
  console.log(stamp() + ' Day ' + s.day + ': playing…');
  save('Playing day ' + s.day);
  const report = await playTurn(agent, session, {
    onTool: verbose ? (name, input, result, isError) => console.log('    ' + (isError ? '✗ ' : '  ') + name + ' ' + JSON.stringify(input) + (isError ? ' -> ' + result : '')) : undefined,
  });
  const sofar = byModel[modelName] ?? { input: 0, output: 0, cachedInput: 0 };
  byModel[modelName] = { input: sofar.input + report.usage.input, output: sofar.output + report.usage.output, cachedInput: sofar.cachedInput + report.usage.cachedInput };
  turns.push({ day: report.day, actions: report.actions.length, requests: report.steps, input: report.usage.input, cached: report.usage.cachedInput, output: report.usage.output, rejected: report.rejected, finishedBy: report.endedBy });
  save(report.endedBy === 'stalled' ? 'Stopped on day ' + report.day + ': ' + report.reason : 'Finished day ' + report.day);
  console.log(stamp() + ' Day ' + report.day + (report.endedBy === 'stalled' ? ' not finished: ' : ' done: ') + report.actions.length + ' actions in ' + report.steps + ' requests, ' +
    (report.usage.input + report.usage.output) + ' tokens (' + report.usage.cachedInput + ' cached)' +
    (report.rejected ? ', ' + report.rejected + ' rejected calls' : '') +
    (report.endedBy === 'fallback' ? '. The built-in bot finished the turn: ' + report.reason : '') + '.');
  if (verbose) for (const line of report.commentary) console.log('    "' + line.replace(/\s+/g, ' ').slice(0, 300) + '"');
  // Refusals are also what a game that has just ended looks like; the top of the loop reports that.
  if (report.endedBy === 'stalled' && !session.ended) {
    // The turn is still open. Asking again would repeat the same refusals and pay the model for them.
    client.close();
    fail(stamp() + ' ' + config.name + ' has stopped, and its turn is still open. ' + report.reason +
      '\nLook at game ' + gameId + ' on AWBW, then start the agent again. It picks up where it left off.');
  }
  if (once) break;
  // Make sure the local copy matches AWBW before waiting for the next turn.
  if (s.winner === null) await session.refresh().catch(() => undefined);
}
client.close();
console.log('Tokens used in this game so far: ' + agent.usage.input + ' in (' + agent.usage.cachedInput + ' cached), ' + agent.usage.output + ' out.');
