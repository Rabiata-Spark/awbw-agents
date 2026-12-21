// Static game data: terrain, units and the damage charts.
//
// Unit stats, damage values, movement costs and terrain defence come from awbw-data.json, which
// was read from the live AWBW site (see its "source" and "retrieved" fields).
import raw from './awbw-data.json';

/** Movement types: the index into a terrain's `cost` array. */
export const FOOT = 0, BOOT = 1, TREADS = 2, TIRES = 3, AIR = 4, SHIP = 5, LANDER = 6, PIPERUNNER = 7;
const MOVE_TYPE_CODES = raw.moveCosts.order; // "FBTWASLP"

export const T = {
  PLAIN: 0, MOUNTAIN: 1, WOOD: 2, RIVER: 3, ROAD: 4, SEA: 5, SHOAL: 6, REEF: 7, PIPE: 8,
  CITY: 9, BASE: 10, AIRPORT: 11, PORT: 12, HQ: 13, TOWER: 14, LAB: 15, SILO: 16,
} as const;

/** 'C' clear, 'R' rain, 'S' snow. These are AWBW's own codes. */
export type Weather = 'C' | 'R' | 'S';

/** Where a unit lives: decides which properties build, repair and resupply it. */
export type Domain = 'ground' | 'air' | 'sea';

export interface TerrainInfo {
  name: string;
  /** Defence stars. */
  stars: number;
  /** Move cost per movement type in clear weather, in FOOT..PIPERUNNER order; 0 means impassable. */
  cost: readonly number[];
  /** The same, for each weather. */
  costIn: Readonly<Record<Weather, readonly number[]>>;
  /** Can be captured. */
  prop?: boolean;
  /** Pays funds to its owner each turn. */
  income?: boolean;
  /** Which units it repairs and resupplies. */
  repair?: Domain;
  /** Which units it can produce. */
  build?: Domain;
}

const mc = raw.moveCosts, df = raw.defence;
type TerrainClass = Exclude<keyof typeof mc, 'order'>;
const rain = raw.moveCostsRain as Partial<Record<TerrainClass, number[]>>;
const snow = raw.moveCostsSnow as Record<TerrainClass, number[]>;

function terrain(name: string, stars: number, cls: TerrainClass, extra: Partial<TerrainInfo> = {}): TerrainInfo {
  const clear = mc[cls];
  return { name, stars, cost: clear, costIn: { C: clear, R: rain[cls] ?? clear, S: snow[cls] }, ...extra };
}

export const TERRAIN: readonly TerrainInfo[] = [
  terrain('Plain', df.plain, 'plain'),
  terrain('Mountain', df.mountain, 'mountain'),
  terrain('Wood', df.wood, 'wood'),
  terrain('River', df.river, 'river'),
  terrain('Road', df.road, 'road'),
  terrain('Sea', df.sea, 'sea'),
  terrain('Shoal', df.shoal, 'shoal'),
  terrain('Reef', df.reef, 'reef'),
  terrain('Pipe', df.pipe, 'pipe'),
  terrain('City', df.city, 'property', { prop: true, income: true, repair: 'ground' }),
  terrain('Base', df.base, 'base', { prop: true, income: true, repair: 'ground', build: 'ground' }),
  terrain('Airport', df.airport, 'property', { prop: true, income: true, repair: 'air', build: 'air' }),
  terrain('Port', df.port, 'port', { prop: true, income: true, repair: 'sea', build: 'sea' }),
  terrain('HQ', df.hq, 'property', { prop: true, income: true, repair: 'ground' }),
  terrain('Com Tower', df.tower, 'property', { prop: true }),
  terrain('Lab', df.lab, 'property', { prop: true }),
  terrain('Silo', df.silo, 'silo'),
];

export interface UnitInfo {
  /** AWBW's name for the unit. */
  name: string;
  abbr: string;
  /** AWBW's unit type id, used when building. */
  awbwId: number;
  cost: number;
  move: number;
  /** Movement type. */
  mt: number;
  fuel: number;
  /** Fuel burned at the start of each turn. */
  burn: number;
  /** Shots for the primary weapon; 0 if it has none. */
  ammo: number;
  /** Attack range [min, max]; a max above 1 makes the unit indirect. */
  range: readonly [number, number];
  vision: number;
  domain: Domain;
  capture?: boolean;
  air?: boolean;
  sea?: boolean;
  /** Needs an owned lab on maps that have labs. */
  lab?: boolean;
  /**
   * Its special actions (carrying units, exploding) are not implemented yet. It can be met and
   * fought in a live game but is never offered for building.
   */
  noBuild?: boolean;
}

const ABBR: Record<string, string> = {
  'Infantry': 'Inf', 'Mech': 'Mec', 'Recon': 'Rec', 'Tank': 'Tnk', 'Md.Tank': 'MdT', 'Neotank': 'Neo',
  'Artillery': 'Art', 'Rocket': 'Rkt', 'Anti-Air': 'AA', 'Missile': 'Mis', 'B-Copter': 'Cop', 'Fighter': 'Ftr',
  'Bomber': 'Bmb', 'APC': 'APC', 'T-Copter': 'TCp', 'Stealth': 'Sth', 'Mega Tank': 'Meg', 'Piperunner': 'Pip',
  'Black Bomb': 'BBm', 'Lander': 'Lnd', 'Black Boat': 'BBt', 'Cruiser': 'Crs', 'Sub': 'Sub', 'Battleship': 'Bsh',
  'Carrier': 'Car',
};
const CAPTURERS = new Set(['Infantry', 'Mech']);
const NOT_IMPLEMENTED = new Set(['APC', 'T-Copter', 'Lander', 'Black Boat', 'Black Bomb']);
const LAB_UNITS = new Set(raw.labUnits);

export const UNITS: readonly UnitInfo[] = raw.units.map(u => {
  const mt = MOVE_TYPE_CODES.indexOf(u.moveType);
  if (mt < 0) throw new Error('Unknown movement type ' + u.moveType + ' for ' + u.name);
  const air = mt === AIR, sea = mt === SHIP || mt === LANDER;
  const info: UnitInfo = {
    name: u.name, abbr: ABBR[u.name] ?? u.name.slice(0, 3), awbwId: u.id, cost: u.cost, move: u.move, mt,
    fuel: u.fuel, burn: u.fuelPerTurn, ammo: u.ammo, range: [u.range[0], u.range[1]], vision: u.vision,
    domain: air ? 'air' : sea ? 'sea' : 'ground',
  };
  if (CAPTURERS.has(u.name)) info.capture = true;
  if (air) info.air = true;
  if (sea) info.sea = true;
  if (LAB_UNITS.has(u.name)) info.lab = true;
  if (NOT_IMPLEMENTED.has(u.name)) info.noBuild = true;
  return info;
});

/** Index of each unit type in UNITS, by name. */
export const UNIT = Object.fromEntries(UNITS.map((u, i) => [u.name, i])) as Record<string, number>;

function chart(table: Record<string, Record<string, number>>): number[][] {
  return UNITS.map(a => UNITS.map(d => table[a.name]?.[d.name] ?? 0));
}

/** Primary weapon damage %, [attacker][defender]. Each attack with it uses one ammo. */
export const DMG_PRIMARY: readonly (readonly number[])[] = chart(raw.primary);
/** Secondary weapon (machine gun) damage %, [attacker][defender]. Never runs out. */
export const DMG_SECONDARY: readonly (readonly number[])[] = chart(raw.secondary);
/** Best base damage % with ammo to spare, [attacker][defender]; 0 means the attacker cannot hit that unit. */
export const DMG: readonly (readonly number[])[] = UNITS.map((_, a) => UNITS.map((_, d) => DMG_PRIMARY[a][d] || DMG_SECONDARY[a][d]));

/** True when attacking this defender would fire the primary weapon (and so spend ammo). */
export function usesPrimary(attType: number, defType: number, ammo: number): boolean {
  return ammo > 0 && DMG_PRIMARY[attType][defType] > 0;
}

/** Base damage % for an attack, given the attacker's remaining ammo. */
export function baseDamage(attType: number, defType: number, ammo: number): number {
  return usesPrimary(attType, defType, ammo) ? DMG_PRIMARY[attType][defType] : DMG_SECONDARY[attType][defType];
}

/** Capture points a property starts with. */
export const CAPTURE_MAX = 20;
/** Most units one player may have. */
export const UNIT_LIMIT = 50;
