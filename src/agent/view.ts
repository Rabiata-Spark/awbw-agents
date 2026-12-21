// The board as text, for a model to read.
import { CAPTURE_MAX, T, TERRAIN, UNITS, allied, canUsePower, dispHp, income, powerPrice, visibleTo } from '../engine';
import type { GameState } from '../engine';
import type { GameSession as Session } from './session';

const TERRAIN_CHAR: Record<number, string> = {
  [T.PLAIN]: '.', [T.MOUNTAIN]: '^', [T.WOOD]: 't', [T.RIVER]: 'r', [T.ROAD]: '=', [T.SEA]: '~', [T.SHOAL]: 's',
  [T.REEF]: 'x', [T.PIPE]: '#', [T.SILO]: 'i', [T.CITY]: 'C', [T.BASE]: 'B', [T.AIRPORT]: 'A', [T.PORT]: 'P',
  [T.HQ]: 'H', [T.TOWER]: 'W', [T.LAB]: 'L',
};
export const LEGEND = '. plain  ^ mountain  t wood  r river  = road  ~ sea  s shoal  x reef  # pipe  i silo  ' +
  'C city  B base  A airport  P port  H HQ  W com tower  L lab';
const WEATHER = { C: 'clear', R: 'rain', S: 'snow' } as const;

export const at = (s: GameState, tile: number): string => '(' + (tile % s.w) + ',' + ((tile / s.w) | 0) + ')';

/** Tiles as compact rows: "y=3: x 2-5,8". */
export function tileRanges(s: GameState, tiles: number[]): string {
  const rows = new Map<number, number[]>();
  for (const t of tiles) {
    const y = (t / s.w) | 0;
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y)!.push(t % s.w);
  }
  return [...rows].sort((a, b) => a[0] - b[0]).map(([y, xs]) => {
    xs.sort((a, b) => a - b);
    const parts: string[] = [];
    for (let i = 0; i < xs.length; i++) {
      let j = i;
      while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
      parts.push(j > i ? xs[i] + '-' + xs[j] : String(xs[i]));
      i = j;
    }
    return 'y=' + y + ': x ' + parts.join(',');
  }).join('; ');
}

function meter(s: GameState, p: number): string {
  const co = s.co[p];
  if (!co.scopStars) return '';
  const star = powerPrice(s, p, 'scop') / co.scopStars;
  const active = s.power[p] === 'S' ? ', super CO power ACTIVE' : s.power[p] === 'Y' ? ', CO power ACTIVE' : '';
  return ', power meter ' + (s.meter[p] / star).toFixed(1) + ' of ' + co.scopStars + ' stars (CO power at ' + co.copStars + ')' + active;
}

function unitLine(session: Session, tile: number, mine: boolean, owner = ''): string {
  const s = session.state, u = s.units[tile]!, U = UNITS[u.type];
  let line = '  #' + session.idAt(tile) + ' ' + U.name + ' ' + at(s, tile) + ' hp ' + dispHp(u) + owner;
  if (mine) {
    line += ' fuel ' + u.fuel + (U.ammo ? ' ammo ' + u.ammo : '');
    line += u.moved ? ' - done' : ' - ready';
  }
  if (s.capture[tile] < CAPTURE_MAX) line += ' - capturing the ' + TERRAIN[s.terrain[tile]].name + ' here, ' + s.capture[tile] + ' of ' + CAPTURE_MAX + ' points left';
  return line;
}

/** How a player is named to the model: "player 3 (Max)". */
export function playerName(s: GameState, p: number): string {
  return 'player ' + (p + 1) + (s.co[p].name !== 'None' ? ' (' + s.co[p].name + ')' : '');
}

/** Everything a player can see, written for `me`. */
export function describeBoard(session: Session, me: number): string {
  const s = session.state;
  const others = s.funds.map((_, p) => p).filter(p => p !== me);
  const mates = others.filter(p => allied(s, p, me)), foes = others.filter(p => !allied(s, p, me));
  const duel = others.length === 1;
  const out: string[] = [];
  out.push('Day ' + s.day + '. You are player ' + (me + 1) + (duel ? '' : ' of ' + s.funds.length) + (s.co[me].modelled ? ', playing ' + s.co[me].name : '') + '. Weather: ' + WEATHER[s.weather] + '.');
  if (!duel) {
    out.push('Turn order: ' + s.funds.map((_, p) => (p === me ? 'you' : playerName(s, p)) + (s.alive[p] ? '' : ' [out]')).join(', ') + '.');
    out.push(mates.length
      ? 'Your team: you and ' + mates.map(p => playerName(s, p)).join(', ') + '. Enemies: ' + foes.map(p => playerName(s, p)).join(', ') + '.'
      : 'Every other player is your enemy.');
  }
  if (s.fog) {
    out.push('Fog of war is on. Only enemy units your team can see are listed, enemy properties nobody on your team has seen show as neutral, ' +
      'and enemy funds are hidden. Enemy units may be anywhere out of sight; a move is stopped short if it runs into one.');
  }
  out.push('You: funds ' + s.funds[me] + ' (income ' + income(s, me) + ' a turn)' + meter(s, me) + '.');
  const powers = (['cop', 'scop'] as const).filter(k => s.turn === me && canUsePower(s, k));
  if (powers.length) out.push('Ready to use: ' + powers.map(k => (k === 'cop' ? 'CO power' : 'super CO power')).join(' and ') + '.');
  for (const p of others) {
    const role = duel ? 'Enemy' + (s.co[p].name !== 'None' ? ' (' + s.co[p].name + ')' : '') : (allied(s, p, me) ? 'Team mate ' : 'Enemy ') + playerName(s, p);
    if (!s.alive[p]) { out.push(role + ': out of the game.'); continue; }
    const money = s.fog && !allied(s, p, me) ? 'funds hidden' : 'funds ' + s.funds[p] + ' (income ' + income(s, p) + ' a turn)';
    out.push(role + ': ' + money + meter(s, p) + '.');
  }

  out.push('', 'Map, ' + s.w + ' wide by ' + s.h + ' tall. x runs left to right from 0, y top to bottom from 0.');
  const pad = String(s.h - 1).length;
  if (s.w > 10) out.push(' '.repeat(pad + 5) + Array.from({ length: s.w }, (_, x) => (x >= 10 ? Math.floor(x / 10) : ' ')).join(''));
  out.push(' '.repeat(pad + 5) + Array.from({ length: s.w }, (_, x) => x % 10).join(''));
  for (let y = 0; y < s.h; y++) {
    let row = '';
    for (let x = 0; x < s.w; x++) row += TERRAIN_CHAR[s.terrain[y * s.w + x]] ?? '?';
    out.push('y=' + String(y).padStart(pad) + '  ' + row);
  }
  if (s.fog) {
    const seen = visibleTo(s, s.team[me]), hidden: number[] = [];
    seen.forEach((v, t) => { if (!v) hidden.push(t); });
    out.push('', hidden.length
      ? 'Your team cannot see ' + hidden.length + ' of ' + seen.length + ' tiles. In sight: ' + (tileRanges(s, seen.flatMap((v, t) => (v ? [t] : []))) || 'nothing')
      : 'Your team can see the whole map.');
  }

  const label = (i: number) => TERRAIN[s.terrain[i]].name + ' ' + at(s, i);
  const mineP: string[] = [], neutral: string[] = [];
  const held = new Map<number, string[]>(others.map(p => [p, []]));
  for (let i = 0; i < s.owner.length; i++) {
    if (!TERRAIN[s.terrain[i]].prop) continue;
    const o = s.owner[i];
    (o === me ? mineP : o < 0 ? neutral : held.get(o)!).push(label(i));
  }
  out.push('', 'Your properties (' + mineP.length + '): ' + (mineP.join(', ') || 'none'));
  for (const p of others) {
    const list = held.get(p)!;
    const title = duel ? 'Enemy properties' : (allied(s, p, me) ? 'Team mate ' : 'Enemy ') + playerName(s, p) + '\'s properties';
    if (duel || list.length || s.alive[p]) out.push(title + ' (' + list.length + (s.fog && !allied(s, p, me) ? ' seen' : '') + '): ' + (list.join(', ') || 'none'));
  }
  out.push('Neutral properties (' + neutral.length + '): ' + (neutral.join(', ') || 'none'));

  const mine: string[] = [], friends: string[] = [], theirs: string[] = [];
  s.units.forEach((u, tile) => {
    if (!u) return;
    if (u.owner === me) mine.push(unitLine(session, tile, true));
    else if (allied(s, u.owner, me)) friends.push(unitLine(session, tile, false, ', ' + playerName(s, u.owner)));
    else theirs.push(unitLine(session, tile, false, duel ? '' : ', ' + playerName(s, u.owner)));
  });
  out.push('', 'Your units (' + mine.length + '):', ...(mine.length ? mine : ['  none']));
  if (mates.length) out.push('Team mates\' units (' + friends.length + '), which you cannot command, attack or stop on, but can pass through:', ...(friends.length ? friends : ['  none']));
  out.push('Enemy units' + (s.fog ? ' in sight' : '') + ' (' + theirs.length + '):', ...(theirs.length ? theirs : ['  none']));
  return out.join('\n');
}
