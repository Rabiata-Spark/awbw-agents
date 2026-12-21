// Plays an agent against the built-in bot, offline.
//
//   npm run agent -- agents/demo.scripted.json [--map 1] [--games 1] [--opponent hard]
//                    [--opponent-co Max] [--second] [--days 40] [--verbose]
//
// API keys are read from the environment, or from a .env file in this folder if there is one.
// The 'scripted' provider needs no key and costs nothing: it drives the same tools with the
// built-in bot's moves, which makes it a dry run of the whole harness.
import { existsSync } from 'node:fs';
import { MAPS, newGame } from '../engine';
import { nextAction } from '../bot/heuristic';
import type { LevelName } from '../bot/heuristic';
import { Session, addUsage, createAgent, createProvider, loadAgentConfig, playTurn, NO_USAGE } from '../agent';

const args = process.argv.slice(2);
const option = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--second', '--verbose'].includes(args[i - 1])));
if (!file) {
  console.error('Usage: npm run agent -- <agent.json> [--map N] [--games N] [--opponent easy|normal|hard] [--opponent-co NAME] [--second] [--days N] [--verbose]');
  process.exit(2);
}
if (existsSync('.env')) process.loadEnvFile('.env');

const config = loadAgentConfig(file);
const map = MAPS[Number(option('--map', '1'))] ?? MAPS[1];
const games = Number(option('--games', '1')) || 1;
const opponent = option('--opponent', 'hard') as LevelName;
const opponentCo = option('--opponent-co', '') || null;
const side = args.includes('--second') ? 1 : 0;
const dayLimit = Number(option('--days', '40')) || 40;
const verbose = args.includes('--verbose');

console.log(config.name + ' (' + config.co + ', ' + config.provider + (config.model ? ' ' + config.model : '') + ') vs the ' + opponent +
  ' bot' + (opponentCo ? ' (' + opponentCo + ')' : '') + ' on ' + map.name + ', moving ' + (side ? 'second' : 'first') + '.');

let wins = 0, losses = 0, total = NO_USAGE;
for (let g = 1; g <= games; g++) {
  const cos = side === 0 ? [config.co, opponentCo] : [opponentCo, config.co];
  const session = new Session(newGame(map, { cos }));
  const agent = createAgent(config, createProvider(config, session));
  if (g === 1 && agent.missingSkills.length) console.log('Skills not written yet, playing without them: ' + agent.missingSkills.join(', '));
  const s = session.state;
  let fallbackTurns = 0, turns = 0;
  while (s.winner === null && s.day <= dayLimit) {
    if (s.turn !== side) { session.applyNow(nextAction(s, opponent)); continue; }
    const report = await playTurn(agent, session, {
      onTool: verbose ? (name, input, result, isError) => console.log('    ' + (isError ? '✗ ' : '  ') + name + ' ' + JSON.stringify(input) + (isError ? ' -> ' + result : '')) : undefined,
    });
    turns++;
    if (report.endedBy === 'fallback') fallbackTurns++;
    console.log('  day ' + String(report.day).padStart(2) + ': ' + report.actions.length + ' actions in ' + report.steps + ' requests, ' +
      (report.usage.input + report.usage.output) + ' tokens' + (report.rejected ? ', ' + report.rejected + ' rejected calls' : '') +
      (report.endedBy === 'fallback' ? ' - bot finished the turn (' + report.reason + ')' : ''));
    if (verbose) for (const line of report.commentary) console.log('    "' + line.replace(/\s+/g, ' ').slice(0, 300) + '"');
  }
  const result = s.winner === null ? 'unfinished at day ' + dayLimit : s.winner === side ? 'WON on day ' + s.day : 'lost on day ' + s.day;
  if (s.winner === side) wins++; else if (s.winner !== null) losses++;
  total = addUsage(total, agent.usage);
  console.log('Game ' + g + ': ' + result + '. ' + turns + ' turns, ' + fallbackTurns + ' finished by the bot. Tokens: ' +
    agent.usage.input + ' in (' + agent.usage.cachedInput + ' cached), ' + agent.usage.output + ' out.');
}
if (games > 1) console.log('\n' + wins + ' won, ' + losses + ' lost, ' + (games - wins - losses) + ' unfinished. Tokens: ' + total.input + ' in, ' + total.output + ' out.');
