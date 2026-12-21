// Plans the heuristic bot's next moves for a position dumped from an AWBW game page, and prints
// the messages the page would send for them. It sends nothing itself.
//
//   npm run plan -- snapshot.json [--dyn dyn.json] [--level hard] [--batch | --turn]
//
// snapshot.json is the output of DUMP_SNAPSHOT_JS and dyn.json of DUMP_DYN_JS (src/awbw/snapshot.ts).
import { readFileSync } from 'node:fs';
import { nextAction } from '../bot/heuristic';
import type { LevelName } from '../bot/heuristic';
import { expandSnapshot, mergeDyn, planTurn, readPosition } from '../awbw';
import type { DynSnapshot, Snapshot } from '../awbw';

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find(a => !a.startsWith('--') && a !== flag('--dyn') && a !== flag('--level'));
if (!file) {
  console.error('Usage: npm run plan -- snapshot.json [--dyn dyn.json] [--level easy|normal|hard] [--batch|--turn]');
  process.exit(2);
}

let snap = JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
const dynFile = flag('--dyn');
if (dynFile) snap = mergeDyn(snap, JSON.parse(readFileSync(dynFile, 'utf8')) as DynSnapshot);
const level = (flag('--level') ?? 'hard') as LevelName;

const page = expandSnapshot(snap);
const pos = readPosition(page);
if (pos.problems) {
  console.log('PROBLEMS:\n' + pos.problems.join('\n'));
  process.exit(1);
}
const { state, ids } = pos;
const mine = snap.viewerPId !== undefined && String(snap.currentTurn) === String(snap.viewerPId);
console.log(
  'To move: player ' + (state.turn + 1) + (snap.viewerPId === undefined ? '' : mine ? ' (the signed-in account)' : ' (NOT the signed-in account)') +
  ' | day ' + state.day + ' | funds ' + state.funds.join(' / ') + ' | units ' + state.units.filter(Boolean).length,
);
const plan = planTurn(state, ids, page.genericUnits, {
  choose: s => nextAction(s, level),
  mode: args.includes('--turn') ? 'turn' : 'batch',
});
for (const line of plan.lines) console.log(line);
console.log('MSGS=' + JSON.stringify(plan.messages));
