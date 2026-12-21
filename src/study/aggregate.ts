// CLI: statistics over every summary in study-data/summaries/.
//
//   npx tsx src/study/aggregate.ts [--json] [--cos Andy,Olaf,Max]
//
// Prints a report per game type (std / fog / hf) and for all games. --json also writes the
// numbers to study-data/aggregate.json.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_COS, aggregateByType, formatGroup } from './aggregate-lib';
import { DATA_DIR, SUMMARY_DIR } from './paths';
import type { GameSummary } from './summarise';

const argv = process.argv.slice(2);
const coArg = argv.indexOf('--cos');
const cos = coArg >= 0 ? argv[coArg + 1].split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_COS;

if (!existsSync(SUMMARY_DIR)) {
  console.log('No ' + SUMMARY_DIR + ' folder. Run study:summarise first.');
} else {
  const games: GameSummary[] = readdirSync(SUMMARY_DIR).filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(readFileSync(join(SUMMARY_DIR, f), 'utf8')) as GameSummary);
  const stats = aggregateByType(games, cos);
  console.log(Object.entries(stats).map(([k, v]) => formatGroup(k, v)).join('\n\n'));
  if (argv.includes('--json')) {
    const out = join(DATA_DIR, 'aggregate.json');
    writeFileSync(out, JSON.stringify(stats, null, 1));
    console.log('\nWrote ' + out);
  }
}
