// Static game data: terrain, units and the base damage chart.
//
// The numbers here were written from memory of the AWBW ruleset and are NOT yet verified against
// the site. Phase 1 of the roadmap replaces them with data taken from AWBW itself.

/** Movement types: the index into a terrain's `cost` array. */
export const FOOT = 0, BOOT = 1, TREADS = 2, TIRES = 3, AIR = 4;

export const T = {
  PLAIN: 0, MOUNTAIN: 1, WOOD: 2, RIVER: 3, ROAD: 4, SEA: 5, SHOAL: 6, REEF: 7, PIPE: 8,
  CITY: 9, BASE: 10, AIRPORT: 11, PORT: 12, HQ: 13, TOWER: 14, LAB: 15, SILO: 16,
} as const;

export interface TerrainInfo {
  name: string;
  /** Defence stars. */
  stars: number;
  /** Move cost per movement type [foot, boot, treads, tires, air]; 0 means impassable. */
  cost: readonly number[];
  /** Can be captured. */
  prop?: boolean;
  /** Pays funds to its owner each turn. */
  income?: boolean;
  /** Which units it repairs and resupplies. */
  repair?: 'ground' | 'air';
  /** Which units it can produce. */
  build?: 'ground' | 'air';
}

export const TERRAIN: readonly TerrainInfo[] = [
  { name: 'Plain', stars: 1, cost: [1, 1, 1, 2, 1] },
  { name: 'Mountain', stars: 4, cost: [2, 1, 0, 0, 1] },
  { name: 'Wood', stars: 2, cost: [1, 1, 2, 3, 1] },
  { name: 'River', stars: 0, cost: [2, 1, 0, 0, 1] },
  { name: 'Road', stars: 0, cost: [1, 1, 1, 1, 1] },
  { name: 'Sea', stars: 0, cost: [0, 0, 0, 0, 1] },
  { name: 'Shoal', stars: 0, cost: [1, 1, 1, 1, 1] },
  { name: 'Reef', stars: 1, cost: [0, 0, 0, 0, 1] },
  { name: 'Pipe', stars: 0, cost: [0, 0, 0, 0, 0] },
  { name: 'City', stars: 3, cost: [1, 1, 1, 1, 1], prop: true, income: true, repair: 'ground' },
  { name: 'Base', stars: 3, cost: [1, 1, 1, 1, 1], prop: true, income: true, repair: 'ground', build: 'ground' },
  { name: 'Airport', stars: 3, cost: [1, 1, 1, 1, 1], prop: true, income: true, repair: 'air', build: 'air' },
  { name: 'Port', stars: 3, cost: [1, 1, 1, 1, 1], prop: true, income: true },
  { name: 'HQ', stars: 4, cost: [1, 1, 1, 1, 1], prop: true, income: true, repair: 'ground' },
  { name: 'Com Tower', stars: 3, cost: [1, 1, 1, 1, 1], prop: true },
  { name: 'Lab', stars: 3, cost: [1, 1, 1, 1, 1], prop: true },
  { name: 'Silo', stars: 3, cost: [1, 1, 1, 1, 1] },
];

export interface UnitInfo {
  name: string;
  abbr: string;
  cost: number;
  move: number;
  /** Movement type. */
  mt: number;
  fuel: number;
  /** Fuel burned at the start of each turn (air units). */
  burn: number;
  /** Attack range [min, max]; a max above 1 makes the unit indirect. */
  range: readonly [number, number];
  capture?: boolean;
  air?: boolean;
  /** Can be met and fought in a live game, but is never offered for building. */
  noBuild?: boolean;
}

export const UNITS: readonly UnitInfo[] = [
  { name: 'Infantry', abbr: 'Inf', cost: 1000, move: 3, mt: FOOT, fuel: 99, burn: 0, range: [1, 1], capture: true },
  { name: 'Mech', abbr: 'Mec', cost: 3000, move: 2, mt: BOOT, fuel: 70, burn: 0, range: [1, 1], capture: true },
  { name: 'Recon', abbr: 'Rec', cost: 4000, move: 8, mt: TIRES, fuel: 80, burn: 0, range: [1, 1] },
  { name: 'Tank', abbr: 'Tnk', cost: 7000, move: 6, mt: TREADS, fuel: 70, burn: 0, range: [1, 1] },
  { name: 'Md Tank', abbr: 'MdT', cost: 16000, move: 5, mt: TREADS, fuel: 50, burn: 0, range: [1, 1] },
  { name: 'Neotank', abbr: 'Neo', cost: 22000, move: 6, mt: TREADS, fuel: 99, burn: 0, range: [1, 1] },
  { name: 'Artillery', abbr: 'Art', cost: 6000, move: 5, mt: TREADS, fuel: 50, burn: 0, range: [2, 3] },
  { name: 'Rockets', abbr: 'Rkt', cost: 15000, move: 5, mt: TIRES, fuel: 50, burn: 0, range: [3, 5] },
  { name: 'Anti-Air', abbr: 'AA', cost: 8000, move: 6, mt: TREADS, fuel: 60, burn: 0, range: [1, 1] },
  { name: 'Missiles', abbr: 'Mis', cost: 12000, move: 4, mt: TIRES, fuel: 50, burn: 0, range: [3, 5] },
  { name: 'B-Copter', abbr: 'Cop', cost: 9000, move: 6, mt: AIR, fuel: 99, burn: 2, range: [1, 1], air: true },
  { name: 'Fighter', abbr: 'Ftr', cost: 20000, move: 9, mt: AIR, fuel: 99, burn: 5, range: [1, 1], air: true },
  { name: 'Bomber', abbr: 'Bmb', cost: 22000, move: 7, mt: AIR, fuel: 99, burn: 5, range: [1, 1], air: true },
  { name: 'APC', abbr: 'APC', cost: 5000, move: 6, mt: TREADS, fuel: 70, burn: 0, range: [1, 1], noBuild: true },
  { name: 'T-Copter', abbr: 'TCp', cost: 5000, move: 6, mt: AIR, fuel: 99, burn: 2, range: [1, 1], air: true, noBuild: true },
  { name: 'Stealth', abbr: 'Sth', cost: 24000, move: 6, mt: AIR, fuel: 60, burn: 5, range: [1, 1], air: true, noBuild: true },
  { name: 'Mega Tank', abbr: 'Meg', cost: 28000, move: 4, mt: TREADS, fuel: 50, burn: 0, range: [1, 1], noBuild: true },
];

/** Index of each unit type in UNITS, by name. */
export const UNIT = Object.fromEntries(UNITS.map((u, i) => [u.name, i])) as Record<string, number>;

/**
 * Base damage %, DMG[attacker][defender]; 0 means the attacker cannot hit that unit.
 * Columns: Inf Mec Rec Tnk MdT Neo Art Rkt AA Mis Cop Ftr Bmb APC TCp Sth Meg
 */
export const DMG: readonly (readonly number[])[] = [
  [55, 45, 12, 5, 1, 1, 15, 25, 5, 25, 7, 0, 0, 14, 30, 0, 1],
  [65, 55, 85, 55, 15, 15, 70, 85, 65, 85, 9, 0, 0, 75, 35, 0, 5],
  [70, 65, 35, 6, 1, 1, 45, 55, 4, 28, 10, 0, 0, 45, 35, 0, 1],
  [75, 70, 85, 55, 15, 15, 70, 85, 65, 85, 10, 0, 0, 75, 40, 0, 10],
  [105, 95, 105, 85, 55, 45, 105, 105, 105, 105, 12, 0, 0, 105, 45, 0, 25],
  [125, 115, 125, 105, 75, 55, 115, 125, 115, 125, 22, 0, 0, 125, 55, 0, 35],
  [90, 85, 80, 70, 45, 40, 75, 80, 75, 80, 0, 0, 0, 70, 0, 0, 15],
  [95, 90, 90, 80, 55, 50, 80, 85, 85, 90, 0, 0, 0, 80, 0, 0, 25],
  [105, 105, 60, 25, 10, 5, 50, 55, 45, 55, 120, 65, 75, 50, 120, 75, 1],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 120, 100, 100, 0, 120, 100, 0],
  [75, 75, 55, 55, 25, 20, 65, 65, 25, 65, 65, 0, 0, 60, 95, 0, 10],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 55, 100, 0, 100, 85, 0],
  [110, 110, 105, 105, 95, 90, 105, 105, 95, 105, 0, 0, 0, 105, 0, 0, 35],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [90, 90, 85, 75, 70, 60, 75, 85, 50, 85, 85, 45, 70, 85, 95, 55, 15],
  [135, 125, 195, 180, 125, 115, 195, 195, 195, 195, 22, 0, 0, 195, 55, 0, 55],
];

/** Capture points a property starts with. */
export const CAPTURE_MAX = 20;
/** Most units one player may have. */
export const UNIT_LIMIT = 50;
