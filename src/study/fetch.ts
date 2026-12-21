// CLI: download finished AWBW games for the strategy study.
//
//   npx tsx src/study/fetch.ts --type std|fog|hf [--league] [--tourney] --count N
//       [--co Andy,Olaf,Max] [--min-days 10] [--skip-pages K] [--max-pages 20]
//
// Walks /gamescompleted.php (50 games per page, newest first), picks games and saves each replay
// zip to study-data/replays/<id>.zip. The list page shows each game's day count, COs, winner, end
// icon and map, so --min-days and --co are applied before downloading. One request at a time, at
// least 3 s apart; no retries. Prints no usernames. Signs in with AWBW_MAX_USERNAME/PASSWORD from .env.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AwbwClient } from '../awbw/client';
import { parseCompletedList } from './list-page';
import { REPLAY_DIR } from './paths';

interface Options { type: string; league: boolean; tourney: boolean; count: number; co: string[] | null; minDays: number; skipPages: number; maxPages: number }

function parseArgs(argv: string[]): Options {
  const get = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const type = get('--type') ?? 'std';
  if (!['std', 'fog', 'hf'].includes(type)) throw new Error('--type must be std, fog or hf.');
  const count = Number(get('--count') ?? 0);
  if (!Number.isInteger(count) || count < 1) throw new Error('--count N is required (a positive whole number).');
  const co = get('--co');
  return {
    type, count,
    league: argv.includes('--league'),
    tourney: argv.includes('--tourney'),
    co: co ? co.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) : null,
    minDays: Number(get('--min-days') ?? 0),
    skipPages: Number(get('--skip-pages') ?? 0),
    maxPages: Number(get('--max-pages') ?? 20),
  };
}

async function main(): Promise<void> {
  const o = parseArgs(process.argv.slice(2));
  process.loadEnvFile('.env');
  const user = process.env.AWBW_MAX_USERNAME, pass = process.env.AWBW_MAX_PASSWORD;
  if (!user || !pass) throw new Error('AWBW_MAX_USERNAME and AWBW_MAX_PASSWORD must be set in .env.');
  mkdirSync(REPLAY_DIR, { recursive: true });
  // minGapMs 3000: the client spaces every request at least 3 s apart.
  const client = await AwbwClient.signIn(user, pass, { minGapMs: 3000 }).catch(() => { throw new Error('Sign-in failed.'); });
  const request = (path: string): Promise<Response> => (client as any).request(path);
  let saved = 0, seen = 0, skipped = 0;
  try {
    for (let page = o.skipPages; page < o.skipPages + o.maxPages && saved < o.count; page++) {
      const q = new URLSearchParams({ start: String(page * 50 + 1), type: o.type });
      if (o.league) q.set('league', 'Y');
      if (o.tourney) q.set('tourney', 'Y');
      const res = await request('/gamescompleted.php?' + q);
      if (!res.ok) { console.log('List page ' + (page + 1) + ' answered ' + res.status + '; stopping.'); break; }
      const games = parseCompletedList(await res.text());
      console.log('# page ' + (page + 1) + ': ' + games.length + ' games');
      if (!games.length) break;
      for (const g of games) {
        if (saved >= o.count) break;
        seen++;
        const tag = g.id + ' ' + g.kind + ' day ' + (g.day ?? '?') + ' ' + g.cos.join(' v ') + ' won:' + (g.winnerCos.join('+') || '?') + ' ' + (g.endIcon ?? '?') + ' map ' + (g.mapId ?? '?');
        const file = join(REPLAY_DIR, g.id + '.zip');
        if (existsSync(file)) { skipped++; console.log('skip (have it)  ' + tag); continue; }
        if (g.day !== null && g.day < o.minDays) { skipped++; console.log('skip (short)    ' + tag); continue; }
        if (o.co && !g.cos.some(c => o.co!.includes(c.toLowerCase()))) { skipped++; console.log('skip (CO)       ' + tag); continue; }
        const dl = await request('/replay_download.php?games_id=' + g.id);
        const body = Buffer.from(await dl.arrayBuffer());
        if (!dl.ok || body.length < 4 || body.readUInt32LE(0) !== 0x04034b50) {
          console.log('FAILED (' + dl.status + ', not a zip, ' + body.length + ' bytes) ' + tag);
          continue;
        }
        writeFileSync(file, body);
        saved++;
        console.log('saved ' + String(saved).padStart(3) + ' (' + Math.round(body.length / 1024) + ' KB) ' + tag);
      }
    }
  } finally {
    client.close();
  }
  console.log('\nDone: ' + saved + ' downloaded (asked for ' + o.count + '), ' + skipped + ' skipped, ' + seen + ' looked at.');
}

main().catch(e => { console.error('Error: ' + (e as Error).message); process.exitCode = 1; });
