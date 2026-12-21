// The board as text, for a model to read.
import { CAPTURE_MAX, T, TERRAIN, UNITS, canUsePower, dispHp, income, powerPrice } from '../engine';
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

function unitLine(session: Session, tile: number, mine: boolean): string {
  const s = session.state, u = s.units[tile]!, U = UNITS[u.type];
  let line = '  #' + session.idAt(tile) + ' ' + U.name + ' ' + at(s, tile) + ' hp ' + dispHp(u);
  if (mine) {
    line += ' fuel ' + u.fuel + (U.ammo ? ' ammo ' + u.ammo : '');
    line += u.moved ? ' - done' : ' - ready';
  }
  if (s.capture[tile] < CAPTURE_MAX) line += ' - capturing the ' + TERRAIN[s.terrain[tile]].name + ' here, ' + s.capture[tile] + ' of ' + CAPTURE_MAX + ' points left';
  return line;
}

/** Everything a player can see, written for `me`. */
export function describeBoard(session: Session, me: number): string {
  const s = session.state, foe = 1 - me;
  const out: string[] = [];
  out.push('Day ' + s.day + '. You are player ' + (me + 1) + (s.co[me].modelled ? ', playing ' + s.co[me].name : '') + '. Weather: ' + WEATHER[s.weather] + '.');
  out.push('You: funds ' + s.funds[me] + ' (income ' + income(s, me) + ' a turn)' + meter(s, me) + '.');
  const powers = (['cop', 'scop'] as const).filter(k => s.turn === me && canUsePower(s, k));
  if (powers.length) out.push('Ready to use: ' + powers.map(k => (k === 'cop' ? 'CO power' : 'super CO power')).join(' and ') + '.');
  out.push('Enemy' + (s.co[foe].name !== 'None' ? ' (' + s.co[foe].name + ')' : '') + ': funds ' + s.funds[foe] + ' (income ' + income(s, foe) + ' a turn)' + meter(s, foe) + '.');

  out.push('', 'Map, ' + s.w + ' wide by ' + s.h + ' tall. x runs left to right from 0, y top to bottom from 0.');
  const pad = String(s.h - 1).length;
  if (s.w > 10) out.push(' '.repeat(pad + 5) + Array.from({ length: s.w }, (_, x) => (x >= 10 ? Math.floor(x / 10) : ' ')).join(''));
  out.push(' '.repeat(pad + 5) + Array.from({ length: s.w }, (_, x) => x % 10).join(''));
  for (let y = 0; y < s.h; y++) {
    let row = '';
    for (let x = 0; x < s.w; x++) row += TERRAIN_CHAR[s.terrain[y * s.w + x]] ?? '?';
    out.push('y=' + String(y).padStart(pad) + '  ' + row);
  }

  const props: Record<string, string[]> = { mine: [], theirs: [], neutral: [] };
  for (let i = 0; i < s.owner.length; i++) {
    if (!TERRAIN[s.terrain[i]].prop) continue;
    props[s.owner[i] === me ? 'mine' : s.owner[i] === foe ? 'theirs' : 'neutral'].push(TERRAIN[s.terrain[i]].name + ' ' + at(s, i));
  }
  out.push('', 'Your properties (' + props.mine.length + '): ' + (props.mine.join(', ') || 'none'));
  out.push('Enemy properties (' + props.theirs.length + '): ' + (props.theirs.join(', ') || 'none'));
  out.push('Neutral properties (' + props.neutral.length + '): ' + (props.neutral.join(', ') || 'none'));

  const mine: string[] = [], theirs: string[] = [];
  s.units.forEach((u, tile) => { if (u) (u.owner === me ? mine : theirs).push(unitLine(session, tile, u.owner === me)); });
  out.push('', 'Your units (' + mine.length + '):', ...(mine.length ? mine : ['  none']));
  out.push('Enemy units (' + theirs.length + '):', ...(theirs.length ? theirs : ['  none']));
  return out.join('\n');
}
