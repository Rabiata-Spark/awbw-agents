// Checks the rules engine against a recorded AWBW game.
//
//   npm run check-replay -- replay.json
//
// replay.json is the output of dumpReplayJs (src/awbw/replay.ts) evaluated on a game page.
// Exits with status 1 when the engine disagrees with the replay.
import { readFileSync } from 'node:fs';
import { checkReplay, formatReport } from '../awbw';
import type { Replay } from '../awbw';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run check-replay -- replay.json');
  process.exit(2);
}
const report = checkReplay(JSON.parse(readFileSync(file, 'utf8')) as Replay);
console.log(formatReport(report));
process.exit(Object.values(report.checks).some(c => c.bad) ? 1 : 0);
