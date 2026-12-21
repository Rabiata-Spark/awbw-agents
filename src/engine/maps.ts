// Maps: the board layout that never changes during a game.
import { T } from './data';

export interface GameMap {
  w: number;
  h: number;
  /** Terrain type per tile, row by row (index = y * w + x). */
  terrain: number[];
  /** Starting owner per tile: -1 neutral, otherwise the player index. */
  owner: number[];
  /** Orthogonal neighbours of each tile. */
  nb: number[][];
  /** Tile index of each player's HQ, -1 if they have none. */
  hq: number[];
  name: string;
  warnings?: string[];
}

export function finishMap(w: number, h: number, terrain: number[], owner: number[], name = 'Custom'): GameMap {
  const nb: number[][] = [];
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i / w) | 0, a: number[] = [];
    if (y > 0) a.push(i - w);
    if (x < w - 1) a.push(i + 1);
    if (y < h - 1) a.push(i + w);
    if (x > 0) a.push(i - 1);
    nb.push(a);
  }
  const hq = [-1, -1];
  for (let i = 0; i < w * h; i++) {
    const o = owner[i]!;
    // One entry per player, however many the map has.
    for (let p = hq.length; p <= o; p++) hq[p] = -1;
    if (terrain[i] === T.HQ && o >= 0) hq[o] = i;
  }
  return { w, h, terrain, owner, nb, hq, name };
}

const ASCII: Record<string, readonly [number, number]> = {
  '.': [T.PLAIN, -1], '^': [T.MOUNTAIN, -1], 't': [T.WOOD, -1], 'r': [T.RIVER, -1], '=': [T.ROAD, -1],
  '~': [T.SEA, -1], 's': [T.SHOAL, -1], '#': [T.PIPE, -1],
  'c': [T.CITY, -1], 'b': [T.BASE, -1], 'a': [T.AIRPORT, -1],
  'C': [T.CITY, 0], 'B': [T.BASE, 0], 'A': [T.AIRPORT, 0], 'H': [T.HQ, 0],
};

/**
 * Builds a two-player map with 180-degree rotational symmetry from its top half: the rows above
 * the middle, then the left half (including the centre tile) of the middle row. Player 0's
 * properties are written in capitals; the rotation hands them to player 1.
 */
export function symmetricMap(name: string, top: string[]): GameMap {
  const w = top[0]!.length, half = top.length - 1, h = half * 2 + 1;
  const terrain = new Array<number>(w * h), owner = new Array<number>(w * h);
  const put = (x: number, y: number, ch: string) => {
    const d = ASCII[ch];
    if (!d) throw new Error('Bad map char ' + ch);
    terrain[y * w + x] = d[0]; owner[y * w + x] = d[1];
    const j = (h - 1 - y) * w + (w - 1 - x);
    terrain[j] = d[0]; owner[j] = d[1] === 0 ? 1 : d[1];
  };
  for (let y = 0; y < half; y++) {
    const row = top[y]!;
    if (row.length !== w) throw new Error('Row ' + y + ' has wrong width');
    for (let x = 0; x < w; x++) put(x, y, row[x]!);
  }
  const mid = top[half]!;
  for (let x = 0; x < mid.length; x++) put(x, half, mid[x]!);
  return finishMap(w, h, terrain, owner, name);
}

/** Original practice maps (not taken from any published game). */
export const MAPS: readonly GameMap[] = [
  symmetricMap('Crossroads (11x9, quick)', [
    'HB.t...c...',
    'B=.^..t....',
    'c==..c.^.t.',
    '..=t....=c.',
    '.c===.',
  ]),
  symmetricMap('Twin Ridge (17x13)', [
    'HB=.t..^^..c..t..',
    '.==c..t.^...=====',
    'B.=....c..t.=..c.',
    '..=====..^^.=.t..',
    'c.t..c=.....=..^.',
    '..^^..=======..c.',
    '.a..t.=.c',
  ]),
];

/** AWBW terrain ID -> [terrain type, army key]. Army 'N' is neutral. Best effort, unverified. */
function awbwTile(id: number): [number, string?] | null {
  const five = [T.CITY, T.BASE, T.AIRPORT, T.PORT, T.HQ];
  const alpha = [T.AIRPORT, T.BASE, T.CITY, T.HQ, T.PORT];
  if (id === 1) return [T.PLAIN];
  if (id === 2) return [T.MOUNTAIN];
  if (id === 3) return [T.WOOD];
  if (id >= 4 && id <= 14) return [T.RIVER];
  if (id >= 15 && id <= 27) return [T.ROAD];
  if (id === 28) return [T.SEA];
  if (id >= 29 && id <= 32) return [T.SHOAL];
  if (id === 33) return [T.REEF];
  if (id >= 34 && id <= 37) return [five[id - 34]!, 'N'];
  if (id >= 38 && id <= 57) return [five[(id - 38) % 5]!, 'c' + (((id - 38) / 5) | 0)];
  if (id >= 81 && id <= 100) return [five[(id - 81) % 5]!, 'c' + (4 + (((id - 81) / 5) | 0))];
  if ((id >= 101 && id <= 110) || id === 113 || id === 114) return [T.PIPE];
  if (id === 111 || id === 112) return [T.SILO];
  if (id === 115 || id === 116) return [T.PLAIN];
  if (id >= 117 && id <= 126) return [alpha[(id - 117) % 5]!, 'c' + (8 + (((id - 117) / 5) | 0))];
  if (id === 133) return [T.TOWER, 'N'];
  if (id === 145) return [T.LAB, 'N'];
  return null;
}

/**
 * Parses AWBW map text: rows of comma-separated terrain IDs. The two armies found on the map
 * become player 0 and player 1 in order of first appearance. Unknown IDs become plains and are
 * listed in `warnings`.
 */
export function parseAwbwMap(text: string, name = 'Imported map'): GameMap {
  const rows = text.trim().split(/\r?\n/).map(r => r.trim()).filter(Boolean)
    .map(r => r.split(',').map(s => s.trim()).filter(s => s !== '').map(Number));
  if (!rows.length) throw new Error('The map text is empty.');
  const w = rows[0]!.length, h = rows.length;
  const terrain: number[] = [], owner: number[] = [], armies: string[] = [], unknown = new Set<number>();
  rows.forEach((row, y) => {
    if (row.length !== w) throw new Error('Row ' + (y + 1) + ' has ' + row.length + ' tiles, expected ' + w + '.');
    for (const id of row) {
      const t = awbwTile(id);
      if (!t) { unknown.add(id); terrain.push(T.PLAIN); owner.push(-1); continue; }
      terrain.push(t[0]);
      const army = t[1];
      if (army === undefined || army === 'N') { owner.push(-1); continue; }
      if (!armies.includes(army)) armies.push(army);
      owner.push(armies.indexOf(army));
    }
  });
  if (armies.length !== 2) throw new Error('This needs a map with exactly 2 armies; found ' + armies.length + '.');
  const map = finishMap(w, h, terrain, owner, name);
  if (map.hq[0]! < 0 || map.hq[1]! < 0) throw new Error('Both armies need an HQ.');
  map.warnings = unknown.size ? ['Unsupported tile IDs drawn as plains: ' + [...unknown].join(', ')] : [];
  return map;
}
