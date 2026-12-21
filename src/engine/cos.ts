// Commanding officers: what each one changes about the rules.
//
// The effects come from AWBW's CO chart (co.php) and were checked against AWBW's own damage
// calculator; see docs/rules-verification.md. Only Andy, Olaf and Max are modelled. Any other CO
// is carried by name and gets the bonus every CO has while a power is active, nothing more.
import { UNITS } from './data';
import type { Weather } from './data';

/** 'N' no power active, 'Y' the CO power, 'S' the super CO power. These are AWBW's own codes. */
export type PowerState = 'N' | 'Y' | 'S';

export interface CoInfo {
  name: string;
  /** Stars needed for the CO power and for the super CO power. */
  copStars: number;
  scopStars: number;
  /** False for a CO whose effects are not implemented. */
  modelled: boolean;
}

/** Funds of damage that fill one star, before any power has been used. */
export const STAR_VALUE = 9000;
/** Each use of a power makes every star cost this much more, up to MAX_PRICED_USES times. */
export const STAR_INCREASE = 0.2;
export const MAX_PRICED_USES = 10;

// Andy's star counts are confirmed from a live game; Olaf's and Max's are from memory.
const STARS: Record<string, [cop: number, scop: number]> = { Andy: [3, 6], Olaf: [3, 7], Max: [3, 6] };

export const CO_NAMES: readonly string[] = Object.keys(STARS);
export const NO_CO: CoInfo = { name: 'None', copStars: 0, scopStars: 0, modelled: false };

/** Describes a CO by name. Stars may be supplied for a CO this engine does not know. */
export function coInfo(name: string | null | undefined, copStars?: number, scopStars?: number): CoInfo {
  if (!name) return NO_CO;
  const known = STARS[name];
  return {
    name,
    copStars: copStars ?? known?.[0] ?? 0,
    scopStars: scopStars ?? known?.[1] ?? 0,
    modelled: !!known,
  };
}

/** Meter charge needed to use a power, after `uses` earlier uses. */
export function powerCost(co: CoInfo, uses: number, kind: 'Y' | 'S'): number {
  const stars = kind === 'Y' ? co.copStars : co.scopStars;
  return Math.round(stars * STAR_VALUE * (1 + STAR_INCREASE * Math.min(uses, MAX_PRICED_USES)));
}

const indirect = (type: number) => UNITS[type].range[1] > 1;
/** Max's bonuses go to direct units other than foot soldiers. */
const directNonFoot = (type: number) => !indirect(type) && !UNITS[type].capture;

/** Attack as a percentage (100 is normal) for a unit of this CO. */
export function attackPercent(co: CoInfo, power: PowerState, type: number): number {
  let pct = 100;
  if (power !== 'N') pct += 10; // every CO, on either power
  if (co.name === 'Andy' && power === 'S') pct += 10;
  if (co.name === 'Max') {
    if (indirect(type)) pct -= 10;
    else if (directNonFoot(type)) pct += power === 'S' ? 50 : power === 'Y' ? 30 : 20;
  }
  return pct;
}

/** Defence as a percentage (100 is normal) for a unit of this CO. */
export function defensePercent(_co: CoInfo, power: PowerState): number {
  return power !== 'N' ? 110 : 100;
}

/** Extra movement points for a unit of this CO. */
export function moveBonus(co: CoInfo, power: PowerState, type: number): number {
  if (co.name === 'Andy' && power === 'S') return 1;
  if (co.name === 'Max' && directNonFoot(type)) return power === 'S' ? 2 : power === 'Y' ? 1 : 0;
  return 0;
}

/** Attack range [min, max] for a unit of this CO. */
export function rangeFor(co: CoInfo, type: number): readonly [number, number] {
  const [lo, hi] = UNITS[type].range;
  return co.name === 'Max' && hi > 1 ? [lo, hi - 1] : [lo, hi];
}

/** The weather whose movement costs apply to this CO's units. */
export function weatherFor(co: CoInfo, weather: Weather): Weather {
  if (co.name !== 'Olaf') return weather;
  // Unaffected by snow; rain slows him the way snow slows everyone else.
  return weather === 'S' ? 'C' : weather === 'R' ? 'S' : weather;
}
