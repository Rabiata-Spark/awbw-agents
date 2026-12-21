// CLI: summarise every replay zip in study-data/replays/ into study-data/summaries/<id>.json.
//
//   npx tsx src/study/summarise-all.ts [--force]
//
// Prints one table row per game. Replays that cannot be parsed are listed with the reason.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPLAY_DIR, SUMMARY_DIR } from './paths';
import { readReplay } from './replay-file';
import { summarise } from './summarise';
import type { GameSummary } from './summarise';

function summaryRow(s: GameSummary): string {
  const cos = s.players.map(p => p.co ?? '?').join(' v ');
  const wCo = s.game.winners === null ? '?' : s.players.filter(p => s.game.winners!.includes(p.p)).map(p => (p.co ?? '?') + '(' + p.p + ')').join('+') || 'none';
  return [String(s.game.id).padEnd(8), (s.game.type ?? '?').padEnd(4), (s.game.tier === null ? '-' : 'T' + s.game.tier).padEnd(4),
    cos.padEnd(22), String(s.game.days).padStart(4), wCo.padEnd(14), s.game.ending.how].join(' ');
}

function main(): void {
  const force = process.argv.includes('--force');
  if (!existsSync(REPLAY_DIR)) { console.log('No ' + REPLAY_DIR + ' folder. Run study:fetch first.'); return; }
  mkdirSync(SUMMARY_DIR, { recursive: true });
  const zips = readdirSync(REPLAY_DIR).filter(f => /^\d+\.zip$/.test(f)).sort();
  console.log('id       type tier COs                    days winner         ended');
  const failed: string[] = [];
  let done = 0, bytes = 0;
  for (const f of zips) {
    const id = f.replace('.zip', '');
    const out = join(SUMMARY_DIR, id + '.json');
    try {
      let s: GameSummary;
      if (!force && existsSync(out) && statSync(out).mtimeMs >= statSync(join(REPLAY_DIR, f)).mtimeMs) {
        s = JSON.parse(readFileSync(out, 'utf8'));
      } else {
        s = summarise(readReplay(readFileSync(join(REPLAY_DIR, f))));
        writeFileSync(out, JSON.stringify(s));
      }
      bytes += statSync(out).size;
      done++;
      console.log(summaryRow(s));
    } catch (e) {
      failed.push(id + ': ' + (e as Error).message.slice(0, 200));
    }
  }
  console.log('\n' + done + ' summarised' + (done ? ', average ' + Math.round(bytes / done / 1024) + ' KB' : '') + ', ' + failed.length + ' failed.');
  for (const f of failed) console.log('  FAILED ' + f);
}

main();
