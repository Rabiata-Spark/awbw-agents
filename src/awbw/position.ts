// Translation between an AWBW game page and the engine.
//
//   readPosition: the page's own game variables  ->  an engine GameState
//   toWire:       an engine Action               ->  the JSON message the page sends for it
//
// AWBW has no public API. These shapes were learned by inspecting the game page and confirmed in a
// live casual game; see docs/awbw-protocol.md. They can change whenever the site changes.
import { CAPTURE_MAX, STAR_INCREASE, STAR_VALUE, T, TERRAIN, UNIT, UNITS, coInfo, finishMap, makeState, pathTo, xy } from '../engine';
import type { Action, GameState, PowerState, UnitPlacement, Weather } from '../engine';

export interface PageUnit {
  units_id: number;
  units_players_id: number | string;
  units_name: string;
  units_x: number;
  units_y: number;
  /** Numbers, except that in fog the page may hide an enemy unit's details behind a '?'. */
  units_hit_points: number | string;
  units_fuel: number | string;
  units_ammo?: number | string;
  units_moved: number | string;
  units_carried?: string;
}

export interface PageBuilding {
  terrain_name: string;
  buildings_players_id?: number | string | null;
  buildings_capture: number;
  buildings_id: number;
}

export interface PagePlayer {
  players_order: number;
  players_funds: number | string;
  users_username?: string;
  /** 'Y' once the player is out of the game. */
  players_eliminated?: string;
  /** The player's team, a letter, in a team game. */
  players_team?: string | null;
  /** Funds the player receives each day, as far as the viewer can see. */
  players_income?: number | string;
  co_name?: string;
  /** The power meter. Power values on the page are funds of damage times ten. */
  players_co_power?: number | string;
  /** 'N', 'Y' (CO power active) or 'S' (super CO power active). */
  players_co_power_on?: string;
  /** What the two powers cost this player now. */
  players_co_max_power?: number | string;
  players_co_max_spower?: number | string;
  /** What they cost before any use. */
  co_max_power?: number | string;
  co_max_spower?: number | string;
}

/** The game variables an AWBW game page keeps in its global scope. */
export interface PageData {
  maxX: number;
  maxY: number;
  playerKeys: (number | string)[];
  playersInfo: Record<string, PagePlayer>;
  unitsInfo: Record<string, PageUnit | null>;
  /** Indexed [x][y]. */
  buildingsInfo: Record<string, Record<string, PageBuilding>>;
  /** Indexed [x][y]; tiles that hold a building are absent. */
  terrainInfo: Record<string, Record<string, { terrain_name: string }>>;
  currentTurn: number | string;
  gameDay: number | string;
  gameFog: string;
  /** Unit name -> its definition, including the type id used when building. */
  genericUnits: Record<string, { units_id: number }>;
  banUnits: string[] | Record<string, unknown> | null;
  /** Unit names that need an owned lab, on maps where that rule applies. */
  labUnits?: Record<string, unknown> | null;
  gameWeather?: { code: string } | null;
}

/** AWBW ids for the things on the board, keyed by tile index. */
export interface PageIds {
  /** Player ids in turn order: pids[0] is engine player 0. */
  pids: (number | string)[];
  unit: Record<number, number>;
  building: Record<number, number>;
}

export type Position = { state: GameState; ids: PageIds; problems?: undefined } | { problems: string[] };

function terrainType(name: string): number | null {
  const rules: [RegExp, number][] = [
    [/HQ$/, T.HQ], [/Base$/, T.BASE], [/Airport$/, T.AIRPORT], [/Port$/, T.PORT], [/City$/, T.CITY],
    [/Com Tower$/, T.TOWER], [/Lab$/, T.LAB], [/Silo/, T.SILO], [/Pipe/, T.PIPE], [/Rubble|Plain/, T.PLAIN],
    [/Mountain/, T.MOUNTAIN], [/Wood/, T.WOOD], [/River/, T.RIVER], [/Road|Bridge/, T.ROAD], [/Sea/, T.SEA],
    [/Shoal/, T.SHOAL], [/Reef/, T.REEF],
  ];
  for (const [re, t] of rules) if (re.test(name)) return t;
  return null;
}

/** Mirrors a game page into an engine state, or lists why this game cannot be played. */
export function readPosition(page: PageData): Position {
  const problems: string[] = [];
  if (page.playerKeys.length < 2) return { problems: ['The game has fewer than two players.'] };

  const pids = page.playerKeys.slice().sort((a, b) => page.playersInfo[a].players_order - page.playersInfo[b].players_order);
  const side = (pid: number | string) => pids.findIndex(p => String(p) === String(pid));
  const w = page.maxX, h = page.maxY;
  const terrain: number[] = [], owner: number[] = [], captures: Record<number, number> = {};
  const ids: PageIds = { pids, unit: {}, building: {} };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const b = page.buildingsInfo[x]?.[y], t = page.terrainInfo[x]?.[y];
      const cell = b ?? t, i = y * w + x;
      const type = cell ? terrainType(cell.terrain_name) : null;
      if (type === null) problems.push('Unsupported terrain "' + (cell ? cell.terrain_name : 'empty') + '" at ' + x + ',' + y + '.');
      terrain.push(type ?? T.PIPE);
      owner.push(b && b.buildings_players_id ? side(b.buildings_players_id) : -1);
      if (b) {
        ids.building[i] = b.buildings_id;
        if (b.buildings_capture < CAPTURE_MAX) captures[i] = b.buildings_capture;
      }
    }
  }

  const known = (v: number | string | undefined): number | undefined => (v === undefined || v === '' || Number.isNaN(Number(v)) ? undefined : Number(v));
  const units: UnitPlacement[] = [], unsupported = new Set<string>();
  for (const u of Object.values(page.unitsInfo)) {
    if (!u || u.units_carried === 'Y') continue;
    const type = UNIT[u.units_name];
    if (type === undefined) { unsupported.add(u.units_name); continue; }
    const at = u.units_y * w + u.units_x;
    ids.unit[at] = u.units_id;
    units.push({
      at, type, owner: side(u.units_players_id), moved: Number(u.units_moved) === 1,
      // What fog hides about an enemy unit is assumed to be full.
      fuel: known(u.units_fuel) ?? UNITS[type].fuel, ammo: known(u.units_ammo),
      hp: Math.max(1, Math.min(100, Math.round((known(u.units_hit_points) ?? 10) * 10))),
    });
  }
  if (unsupported.size) problems.push('Unknown units are on the board: ' + [...unsupported].join(', ') + '.');
  if (problems.length) return { problems };

  // What the player to move may not build: banned units, and lab units without a lab.
  const mover = side(page.currentTurn);
  const hasLab = terrain.some((t, i) => t === T.LAB && owner[i] === mover);
  const banned = new Set<number>();
  UNITS.forEach((U, t) => {
    const ban = page.banUnits;
    const isBanned = Array.isArray(ban) ? ban.includes(U.name) : !!(ban && ban[U.name]);
    const needsLab = !!(page.labUnits && page.labUnits[U.name]) && !hasLab;
    if (isBanned || needsLab || !page.genericUnits[U.name] || U.noBuild) banned.add(t);
  });
  // The page counts power in funds of damage times ten, and a star as nine thousand funds.
  const PAGE_STAR = STAR_VALUE * 10;
  const players = pids.map(p => page.playersInfo[p]);
  const cos = players.map(p => {
    const cop = Number(p.co_max_power), scop = Number(p.co_max_spower);
    return coInfo(p.co_name, cop ? Math.round(cop / PAGE_STAR) : undefined, scop ? Math.round(scop / PAGE_STAR) : undefined);
  });
  const powerUses = players.map(p => {
    const base = Number(p.co_max_power), now = Number(p.players_co_max_power);
    return base && now ? Math.max(0, Math.round((now / base - 1) / STAR_INCREASE)) : 0;
  });
  const code = page.gameWeather?.code;
  const weather: Weather = code === 'R' || code === 'S' ? code : 'C';
  // Teams are letters on the page. A game without teams gives every player their own.
  const letters = players.map((p, i) => p.players_team || '#' + i);
  const teams = letters.map(l => letters.indexOf(l));
  // What one income property pays, worked out from a player whose income and properties are both in view.
  let fundsPerProperty = 1000;
  for (const p of [mover, ...pids.keys()]) {
    const paying = owner.filter((o, i) => o === p && TERRAIN[terrain[i]].income).length;
    const perProperty = Number(players[p]?.players_income) / paying;
    if (paying && Number.isInteger(perProperty) && perProperty > 0) { fundsPerProperty = perProperty; break; }
  }
  const map = finishMap(w, h, terrain, owner, 'AWBW game');
  const state = makeState(map, {
    units, captures, banned, day: Number(page.gameDay), turn: mover, cos, powerUses, weather,
    teams, fundsPerProperty, fog: page.gameFog === 'Y', alive: players.map(p => p.players_eliminated !== 'Y'),
    meter: players.map(p => (Number(p.players_co_power) || 0) / 10),
    power: players.map((p): PowerState => (p.players_co_power_on === 'Y' || p.players_co_power_on === 'S' ? p.players_co_power_on : 'N')),
    funds: pids.map(p => Number(page.playersInfo[p].players_funds) || 0),
  });
  return { state, ids };
}

/** A message in the format the AWBW game page sends over its game socket. */
export type WireMessage = Record<string, unknown> & { action: string };

/**
 * The message for an action. Returns null for a unit that simply stays where it is: AWBW needs
 * no message for that, and silently ignores a Move with an empty path.
 */
export function toWire(state: GameState, ids: PageIds, a: Action, genericUnits: PageData['genericUnits']): WireMessage | null {
  const me = ids.pids[state.turn];
  if (a.type === 'end') return { action: 'End', playerID: me };
  if (a.type === 'power') return { action: 'Power', coName: state.co[state.turn].name, coPower: a.kind === 'cop' ? 'Y' : 'S', playerID: me };
  if (a.type === 'build') {
    return { action: 'Build', playerID: me, unitID: genericUnits[UNITS[a.unit].name]?.units_id ?? UNITS[a.unit].awbwId, buildingID: ids.building[a.at] };
  }
  const staying = a.to === a.from;
  if (staying && a.act === 'wait') return null;
  // A path is the list of tile indexes (y * width + x) walked, start and end included.
  const path = staying ? [] : pathTo(state, a.from, a.to) ?? [];
  const unitID = ids.unit[a.from];
  if (a.act === 'attack') {
    return { action: 'Fire', attacker: { playerID: me, unitID, path }, defender: { playerID: ids.pids[state.units[a.target!]!.owner], unitID: ids.unit[a.target!] } };
  }
  return { action: a.act === 'capture' ? 'Capt' : 'Move', playerID: me, unitID, path };
}

/** One readable line for an action, for logs. */
export function describeAction(state: GameState, a: Action): string {
  const at = (i: number) => xy(state, i);
  if (a.type === 'end') return 'End turn';
  if (a.type === 'power') return 'Use the ' + (a.kind === 'scop' ? 'super CO power' : 'CO power') + ' (' + state.co[state.turn].name + ')';
  if (a.type === 'build') return 'Build ' + UNITS[a.unit].name + ' at ' + at(a.at);
  const name = UNITS[state.units[a.from]!.type].name;
  const move = a.to === a.from ? ' at ' + at(a.from) : ' ' + at(a.from) + ' -> ' + at(a.to);
  if (a.act === 'attack') return name + move + ' attacks ' + UNITS[state.units[a.target!]!.type].name + ' at ' + at(a.target!);
  return name + move + (a.act === 'capture' ? ' captures' : a.to === a.from ? ' stays' : '');
}
