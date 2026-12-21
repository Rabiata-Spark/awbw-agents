// Statistics over many game summaries, for strategists. Pure functions; the CLI is aggregate.ts.
import { KEY_UNITS } from './summarise';
import type { DayRow, GameSummary, PlayerSummary } from './summarise';

export const CHECK_DAYS = [5, 10, 15, 20] as const;
export const PHASES = [['1-5', 1, 5], ['6-12', 6, 12], ['13+', 13, Infinity]] as const;
export const DEFAULT_COS = ['Andy', 'Olaf', 'Max'];

type Side = 'win' | 'loss';
const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const mean = (xs: number[]) => (xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

interface PlayerGame { g: GameSummary; p: PlayerSummary; rows: DayRow[] }

function playerGames(games: GameSummary[]): PlayerGame[] {
  return games.flatMap(g => g.players.map(p => ({ g, p, rows: g.days[p.p] ?? [] })));
}

function buildShares(pgs: PlayerGame[], from: number, to: number): { builds: number; share: Record<string, number> } {
  const c: Record<string, number> = {};
  let n = 0;
  for (const pg of pgs) for (const r of pg.rows) if (r.d >= from && r.d <= to) for (const u of r.built) { c[u] = (c[u] ?? 0) + 1; n++; }
  const share = Object.fromEntries(Object.entries(c).sort((a, b) => b[1] - a[1]).map(([u, k]) => [u, pct(k, n)!]));
  return { builds: n, share };
}

export interface GroupStats {
  games: number;
  gamesWithResult: number;
  endings: Record<string, number>;
  avgDays: number | null;
  firstMoverWinPct: number | null;
  firstMoverGames: number;
  byDay: Record<string, Record<Side, { n: number; units: number | null; income: number | null; value: number | null }>>;
  firstBuild: Record<string, Record<Side, { avgDay: number | null; builtPct: number | null }>>;
  buildMix: Record<string, Record<Side, { builds: number; share: Record<string, number> }>>;
  powers: {
    firstPowerDay: Record<Side, number | null>;
    firstScopDay: Record<Side, number | null>;
    usesPerGame: Record<Side, number | null>;
    powerTurns: { n: number; attacks: number | null; kills: number | null };
    normalTurns: { n: number; attacks: number | null; kills: number | null };
  };
  aheadWins: Record<string, Record<'units' | 'income' | 'value', { games: number; leaderWonPct: number | null }>>;
  perCo: Record<string, {
    games: number; wins: number; winPct: number | null;
    buildShare: Record<string, number>;
    cop: { uses: number; avgFirstDay: number | null }; scop: { uses: number; avgFirstDay: number | null };
    powerNames: Record<string, number>;
  }>;
}

export function aggregate(games: GameSummary[], cos: string[] = DEFAULT_COS): GroupStats {
  const pgs = playerGames(games);
  const side = (s: Side) => pgs.filter(x => x.p.result === s);
  const W = side('win'), Lo = side('loss');
  const withResult = games.filter(g => g.game.winners !== null && g.players.some(p => p.result === 'win'));

  const endings: Record<string, number> = {};
  for (const g of games) endings[g.game.ending.how] = (endings[g.game.ending.how] ?? 0) + 1;

  const fm = withResult.filter(g => g.game.firstMover);
  const fmWins = fm.filter(g => g.players.find(p => p.p === g.game.firstMover)?.result === 'win').length;

  const byDay: GroupStats['byDay'] = {};
  for (const d of CHECK_DAYS) {
    byDay['day' + d] = {} as any;
    for (const [s, list] of [['win', W], ['loss', Lo]] as const) {
      const rows = list.map(x => x.rows.find(r => r.d === d)).filter((r): r is DayRow => !!r);
      byDay['day' + d][s] = {
        n: rows.length,
        units: mean(rows.map(r => r.units)),
        income: mean(rows.map(r => r.income).filter((v): v is number => v !== null)),
        value: mean(rows.map(r => r.value)),
      };
    }
  }

  const firstBuild: GroupStats['firstBuild'] = {};
  for (const u of KEY_UNITS) {
    firstBuild[u] = {} as any;
    for (const [s, list] of [['win', W], ['loss', Lo]] as const) {
      const days = list.map(x => x.g.events.firstBuild[x.p.p]?.[u]).filter((v): v is number => typeof v === 'number');
      firstBuild[u][s] = { avgDay: mean(days), builtPct: pct(days.length, list.length) };
    }
  }

  const buildMix: GroupStats['buildMix'] = {};
  for (const [name, from, to] of PHASES) buildMix[name] = { win: buildShares(W, from, to), loss: buildShares(Lo, from, to) };

  const firstDay = (list: PlayerGame[], kind?: 'SCOP') => mean(list.map(x => x.g.events.powers.find(e => e.p === x.p.p && (!kind || e.kind === kind))?.d).filter((v): v is number => typeof v === 'number'));
  const uses = (list: PlayerGame[]) => mean(list.map(x => x.g.events.powers.filter(e => e.p === x.p.p).length));
  const pRows = pgs.flatMap(x => x.rows.filter(r => r.power));
  // A player's last row may be a turn cut short by the game's end; leave those out of the normal turns.
  const nRows = pgs.flatMap(x => x.rows.slice(0, -1).filter(r => !r.power && r.d > 1));

  const aheadWins: GroupStats['aheadWins'] = {};
  for (const d of [10, 15]) {
    aheadWins['day' + d] = {} as any;
    for (const key of ['units', 'income', 'value'] as const) {
      let n = 0, won = 0;
      for (const g of withResult) {
        if (g.players.length !== 2) continue;
        const vals = g.players.map(p => ({ p, v: g.days[p.p]?.find(r => r.d === d)?.[key] ?? null }));
        if (vals.some(x => x.v === null) || vals[0].v === vals[1].v) continue;
        const leader = vals[0].v! > vals[1].v! ? vals[0].p : vals[1].p;
        n++;
        if (leader.result === 'win') won++;
      }
      aheadWins['day' + d][key] = { games: n, leaderWonPct: pct(won, n) };
    }
  }

  const perCo: GroupStats['perCo'] = {};
  for (const co of cos) {
    const list = pgs.filter(x => x.p.co?.toLowerCase() === co.toLowerCase());
    const decided = list.filter(x => x.p.result === 'win' || x.p.result === 'loss');
    const wins = decided.filter(x => x.p.result === 'win').length;
    const pw = list.flatMap(x => x.g.events.powers.filter(e => e.p === x.p.p));
    const names: Record<string, number> = {};
    for (const e of pw) if (e.name) names[e.name] = (names[e.name] ?? 0) + 1;
    const firstOf = (k: 'COP' | 'SCOP') => mean(list.map(x => x.g.events.powers.find(e => e.p === x.p.p && e.kind === k)?.d).filter((v): v is number => typeof v === 'number'));
    perCo[co] = {
      games: list.length, wins, winPct: pct(wins, decided.length),
      buildShare: buildShares(list, 1, Infinity).share,
      cop: { uses: pw.filter(e => e.kind === 'COP').length, avgFirstDay: firstOf('COP') },
      scop: { uses: pw.filter(e => e.kind === 'SCOP').length, avgFirstDay: firstOf('SCOP') },
      powerNames: names,
    };
  }

  return {
    games: games.length,
    gamesWithResult: withResult.length,
    endings,
    avgDays: mean(games.map(g => g.game.days)),
    firstMoverWinPct: pct(fmWins, fm.length),
    firstMoverGames: fm.length,
    byDay,
    firstBuild,
    buildMix,
    powers: {
      firstPowerDay: { win: firstDay(W), loss: firstDay(Lo) },
      firstScopDay: { win: firstDay(W, 'SCOP'), loss: firstDay(Lo, 'SCOP') },
      usesPerGame: { win: uses(W), loss: uses(Lo) },
      powerTurns: { n: pRows.length, attacks: mean(pRows.map(r => r.attacks)), kills: mean(pRows.map(r => r.turnKills)) },
      normalTurns: { n: nRows.length, attacks: mean(nRows.map(r => r.attacks)), kills: mean(nRows.map(r => r.turnKills)) },
    },
    aheadWins,
    perCo,
  };
}

/** Groups by game type and "all". */
export function aggregateByType(games: GameSummary[], cos?: string[]): Record<string, GroupStats> {
  const out: Record<string, GroupStats> = {};
  for (const t of ['std', 'fog', 'hf'] as const) {
    const gs = games.filter(g => g.game.type === t);
    if (gs.length) out[t] = aggregate(gs, cos);
  }
  out.all = aggregate(games, cos);
  return out;
}

const top = (share: Record<string, number>, n = 8) => Object.entries(share).slice(0, n).map(([u, p]) => u + ' ' + p + '%').join(', ') || '-';
const f = (v: number | null | undefined) => (v === null || v === undefined ? '-' : String(v));

/** Plain-text report of one group. */
export function formatGroup(name: string, s: GroupStats): string {
  const L: string[] = [];
  L.push('== ' + name + ': ' + s.games + ' games (' + s.gamesWithResult + ' with a winner), average ' + f(s.avgDays) + ' days; endings ' + JSON.stringify(s.endings));
  L.push('First mover won ' + f(s.firstMoverWinPct) + '% of ' + s.firstMoverGames + ' games.');
  L.push('Start-of-turn averages, winners vs losers:');
  L.push('  day   n(w/l)   units w/l     income w/l        army value w/l');
  for (const [d, v] of Object.entries(s.byDay)) {
    L.push('  ' + d.replace('day', '').padEnd(5) + (v.win.n + '/' + v.loss.n).padEnd(9) + (f(v.win.units) + '/' + f(v.loss.units)).padEnd(14) + (f(v.win.income) + '/' + f(v.loss.income)).padEnd(18) + f(v.win.value) + '/' + f(v.loss.value));
  }
  L.push('First build day (avg, and % of players who built it), winners vs losers:');
  for (const [u, v] of Object.entries(s.firstBuild)) L.push('  ' + u.padEnd(10) + ' win ' + f(v.win.avgDay).padEnd(5) + ' (' + f(v.win.builtPct) + '%)   loss ' + f(v.loss.avgDay).padEnd(5) + ' (' + f(v.loss.builtPct) + '%)');
  L.push('Build mix by phase (share of builds):');
  for (const [ph, v] of Object.entries(s.buildMix)) {
    L.push('  days ' + ph + ' winners (' + v.win.builds + '): ' + top(v.win.share));
    L.push('  days ' + ph + ' losers  (' + v.loss.builds + '): ' + top(v.loss.share));
  }
  const p = s.powers;
  L.push('Powers: first power day win ' + f(p.firstPowerDay.win) + ' / loss ' + f(p.firstPowerDay.loss) + '; first SCOP day win ' + f(p.firstScopDay.win) + ' / loss ' + f(p.firstScopDay.loss) + '; uses per game win ' + f(p.usesPerGame.win) + ' / loss ' + f(p.usesPerGame.loss));
  L.push('  power turns (' + p.powerTurns.n + '): ' + f(p.powerTurns.attacks) + ' attacks, ' + f(p.powerTurns.kills) + ' kills per turn; normal turns (' + p.normalTurns.n + '): ' + f(p.normalTurns.attacks) + ' attacks, ' + f(p.normalTurns.kills) + ' kills per turn (own attacks, whole turn)');
  L.push('Leader on the day went on to win (2-player games):');
  for (const [d, v] of Object.entries(s.aheadWins)) L.push('  ' + d + ': ' + Object.entries(v).map(([k, x]) => k + ' ' + f(x.leaderWonPct) + '% of ' + x.games).join(', '));
  L.push('Per CO:');
  for (const [co, v] of Object.entries(s.perCo)) {
    L.push('  ' + co + ': ' + v.games + ' player-games, ' + v.wins + ' wins (' + f(v.winPct) + '%); COP ' + v.cop.uses + 'x first day ' + f(v.cop.avgFirstDay) + ', SCOP ' + v.scop.uses + 'x first day ' + f(v.scop.avgFirstDay) + ' ' + JSON.stringify(v.powerNames));
    L.push('    builds: ' + top(v.buildShare, 10));
  }
  return L.join('\n');
}
