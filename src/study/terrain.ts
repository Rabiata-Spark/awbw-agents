// AWBW building terrain ids -> kind and owning country code.
//
// Ranges for the eight original armies, Amber Blaze and Jade Sun and the neutral buildings are well
// established. Later armies (149+) are best effort. The summariser checks this table against the
// terrain names AWBW reports on every completed capture and records disagreements in its notes.

export type PropKind = 'city' | 'base' | 'airport' | 'port' | 'hq' | 'tower' | 'lab';

export interface BuildingId { kind: PropKind; country: string | null }

const table = new Map<number, BuildingId>();
const CBAPH: PropKind[] = ['city', 'base', 'airport', 'port', 'hq'];
const ABCHP: PropKind[] = ['airport', 'base', 'city', 'hq', 'port'];

function five(start: number, country: string, order: PropKind[]): void {
  order.forEach((k, i) => table.set(start + i, { kind: k, country }));
}

// Neutral city, base, airport, port; neutral com tower and lab.
(['city', 'base', 'airport', 'port'] as PropKind[]).forEach((k, i) => table.set(34 + i, { kind: k, country: null }));
table.set(133, { kind: 'tower', country: null });
table.set(145, { kind: 'lab', country: null });
// Original armies: city, base, airport, port, HQ.
five(38, 'os', CBAPH); five(43, 'bm', CBAPH); five(48, 'ge', CBAPH); five(53, 'yc', CBAPH);
five(81, 'rf', CBAPH); five(86, 'gs', CBAPH); five(91, 'bh', CBAPH); five(96, 'bd', CBAPH);
// Amber Blaze and Jade Sun: airport, base, city, HQ, port.
five(117, 'ab', ABCHP); five(122, 'js', ABCHP);
// Com towers 127-137 and labs 138-148 (alphabetical by army name, neutral in between).
['ab', 'bh', 'bm', 'bd', 'ge', 'js', null, 'os', 'rf', 'yc', 'gs'].forEach((c, i) => { if (c) table.set(127 + i, { kind: 'tower', country: c }); });
['ab', 'bh', 'bm', 'bd', 'ge', 'gs', 'js', null, 'os', 'rf', 'yc'].forEach((c, i) => { if (c) table.set(138 + i, { kind: 'lab', country: c }); });
// Later armies: blocks of seven in alphabetical order (airport, base, city, com tower, HQ, lab, port).
// Cobalt Ice (149-155) is confirmed by captures in real replays (152 tower, 155 port); the rest is
// best effort and checked against captures by the summariser.
const ALPHA7: PropKind[] = ['airport', 'base', 'city', 'tower', 'hq', 'lab', 'port'];
const block7 = (start: number, c: string) => ALPHA7.forEach((k, i) => table.set(start + i, { kind: k, country: c }));
['ci', 'pc', 'tg', 'pl'].forEach((c, n) => block7(149 + n * 7, c));
block7(181, 'ar'); block7(188, 'wn'); block7(196, 'aa'); block7(203, 'ne'); block7(210, 'sc'); block7(217, 'uw');

/** Kind and country of a building terrain id, or null if the id is not in the table. */
export function buildingInfo(terrainId: number): BuildingId | null {
  return table.get(terrainId) ?? null;
}

/**
 * Ids that appear in a game's building list but are not properties: plain terrain, pipes, pipe
 * seams (113, 114), broken seams (115, 116), missile silos (111, 112) and teleporters (195).
 */
export function isNonProperty(terrainId: number): boolean {
  return (terrainId >= 1 && terrainId <= 33) || (terrainId >= 101 && terrainId <= 116) || terrainId === 195;
}

/** Kind from an AWBW terrain name such as "Black Hole City" or "Orange Star Com Tower". */
export function kindFromName(name: string): PropKind | null {
  const n = name.toLowerCase();
  if (n.endsWith('hq')) return 'hq';
  if (n.endsWith('city')) return 'city';
  if (n.endsWith('base')) return 'base';
  if (n.endsWith('airport')) return 'airport';
  if (n.endsWith('port')) return 'port';
  if (n.endsWith('tower')) return 'tower';
  if (n.endsWith('lab')) return 'lab';
  return null;
}

/** Buildings that pay funds each turn. */
export const PAYS: ReadonlySet<PropKind> = new Set(['city', 'base', 'airport', 'port', 'hq']);
