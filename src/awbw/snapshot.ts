// Compact snapshots of an AWBW game page.
//
// A Snapshot is everything needed to rebuild a position outside the browser; a DynSnapshot is only
// the parts that change during a game. DUMP_SNAPSHOT_JS and DUMP_DYN_JS are the expressions to
// evaluate on a game page to produce them.
import { UNITS } from '../engine';
import type { PageBuilding, PageData, PageUnit } from './position';

export type PlayerRow = [id: number | string, order: number, funds: number | string, eliminated?: string, team?: string, income?: number | string];
/** A player's CO, in the page's own units: name, meter, power on, current COP and SCOP cost, base COP and SCOP cost. */
export type CoRow = [name: string, meter: number, on: string, copCost: number, scopCost: number, baseCopCost: number, baseScopCost: number];

export interface Snapshot {
  maxX: number;
  maxY: number;
  gameDay: number;
  currentTurn: number | string;
  /** The signed-in player, or 0 for a spectator. */
  viewerPId?: number | string;
  playerKeys: (number | string)[];
  ban?: string[] | Record<string, unknown> | null;
  /** Unit names that need an owned lab. */
  lab?: Record<string, unknown> | null;
  /** CO and power meter per player id. */
  co?: Record<string, CoRow>;
  /** Weather code: 'C', 'R' or 'S'. */
  weather?: string;
  /** 'Y' in a fog of war game. */
  fog?: string;
  pl: PlayerRow[];
  /** Unit name -> AWBW unit type id; defaults to AWBW_UNIT_TYPE_IDS. */
  gen?: Record<string, number>;
  /** Terrain names used in `grid`. */
  names: string[];
  /** Rows joined by '|', tiles by ' ': an index into `names`, or 'b' where a building stands. */
  grid: string;
  /** Buildings as "x;y;terrain name;owner player id or 0;capture points;building id". */
  bl: string[];
  /** Units as "id;player id;name;x;y;hp;fuel;moved;carried;ammo" (ammo may be missing: full load). */
  ul: string[];
}

export interface DynSnapshot {
  /** Day. */
  d: number;
  /** Player id to move. */
  t: number | string;
  /** Set once the game has ended. */
  end?: string;
  pl: PlayerRow[];
  co?: Record<string, CoRow>;
  /** Weather code. */
  w?: string;
  /** Only buildings that are owned or partly captured; all others are neutral and untouched. */
  bl: string[];
  ul: string[];
}

/** AWBW's unit type ids, as used in Build messages. */
export const AWBW_UNIT_TYPE_IDS: Readonly<Record<string, number>> = Object.fromEntries(UNITS.map(u => [u.name, u.awbwId]));

const UNIT_ROWS = "Object.values(unitsInfo).map(u=>[u.units_id,u.units_players_id,u.units_name,u.units_x,u.units_y,u.units_hit_points,u.units_fuel,u.units_moved,u.units_carried,u.units_ammo].join(';'))";
const BUILDING_ROW = "[b.buildings_x,b.buildings_y,b.terrain_name,b.buildings_players_id||0,b.buildings_capture,b.buildings_id].join(';')";
const PLAYER_ROWS = 'Object.values(playersInfo).map(p=>[p.players_id,p.players_order,p.players_funds,p.players_eliminated,p.players_team,p.players_income])';
const CO_ROWS = 'Object.fromEntries(Object.values(playersInfo).map(p=>[p.players_id,[p.co_name,+p.players_co_power,p.players_co_power_on,+p.players_co_max_power,+p.players_co_max_spower,+p.co_max_power,+p.co_max_spower]]))';

/** Evaluate on a game page: returns a Snapshot as a JSON string. */
export const DUMP_SNAPSHOT_JS =
  "(()=>{const names=[];const ni=n=>{let i=names.indexOf(n);if(i<0){i=names.length;names.push(n)}return i};let grid='';" +
  "for(let y=0;y<maxY;y++){const row=[];for(let x=0;x<maxX;x++){const b=buildingsInfo[x]&&buildingsInfo[x][y],t=terrainInfo[x]&&terrainInfo[x][y];row.push(b?'b':(t?ni(t.terrain_name):'_'))}grid+=row.join(' ')+'|'}" +
  'return JSON.stringify({maxX,maxY,gameDay:+gameDay,currentTurn,viewerPId,playerKeys,fog:gameFog,ban:banUnits,lab:typeof labUnits==="undefined"?null:labUnits,weather:gameWeather.code,co:' + CO_ROWS + ',pl:' + PLAYER_ROWS +
  ',gen:Object.fromEntries(Object.values(genericUnits).map(g=>[g.units_name,g.units_id])),names,grid,' +
  'bl:Object.values(buildingsInfo).flatMap(c=>Object.values(c)).map(b=>' + BUILDING_ROW + '),ul:' + UNIT_ROWS + '})})()';

/** Evaluate on a freshly loaded game page: returns a DynSnapshot as a JSON string. */
export const DUMP_DYN_JS =
  'JSON.stringify({d:+gameDay,t:+currentTurn,end:gameEndDate,w:gameWeather.code,co:' + CO_ROWS + ',pl:' + PLAYER_ROWS +
  ',bl:Object.values(buildingsInfo).flatMap(c=>Object.values(c)).filter(b=>b.buildings_players_id||b.buildings_capture<20).map(b=>' +
  BUILDING_ROW + '),ul:' + UNIT_ROWS + '})';

/** Applies the changing parts of a position to a full snapshot of the same game. */
export function mergeDyn(base: Snapshot, dyn: DynSnapshot): Snapshot {
  const changed = new Map<string, string>();
  for (const b of dyn.bl) changed.set(b.split(';')[5], b);
  return {
    ...base,
    gameDay: dyn.d, currentTurn: dyn.t, pl: dyn.pl, ul: dyn.ul, co: dyn.co ?? base.co, weather: dyn.w ?? base.weather,
    bl: base.bl.map(b => {
      const p = b.split(';');
      return changed.get(p[5]) ?? [p[0], p[1], p[2], 0, 20, p[5]].join(';');
    }),
  };
}

/** Rebuilds the page's game variables from a snapshot. */
export function expandSnapshot(snap: Snapshot): PageData {
  const page: PageData = {
    maxX: snap.maxX, maxY: snap.maxY, playerKeys: snap.playerKeys, currentTurn: snap.currentTurn,
    gameDay: snap.gameDay, gameFog: snap.fog === 'Y' ? 'Y' : 'N', banUnits: snap.ban ?? [], labUnits: snap.lab ?? null,
    playersInfo: {}, unitsInfo: {}, buildingsInfo: {}, terrainInfo: {}, genericUnits: {},
  };
  for (const [id, order, funds, eliminated, team, income] of snap.pl) {
    const player: PageData['playersInfo'][string] = { players_order: order, players_funds: funds };
    if (eliminated) player.players_eliminated = eliminated;
    if (team) player.players_team = team;
    if (income !== undefined && income !== null) player.players_income = income;
    const co = snap.co?.[id];
    if (co) {
      [player.co_name, player.players_co_power, player.players_co_power_on, player.players_co_max_power,
        player.players_co_max_spower, player.co_max_power, player.co_max_spower] = co;
    }
    page.playersInfo[id] = player;
  }
  if (snap.weather) page.gameWeather = { code: snap.weather };
  snap.grid.split('|').filter(Boolean).forEach((row, y) => row.split(' ').forEach((c, x) => {
    if (c !== 'b' && c !== '_') (page.terrainInfo[x] ??= {})[y] = { terrain_name: snap.names[Number(c)] };
  }));
  for (const row of snap.bl) {
    const [x, y, name, pid, cap, id] = row.split(';');
    const b: PageBuilding = { terrain_name: name, buildings_players_id: Number(pid) || '', buildings_capture: Number(cap), buildings_id: Number(id) };
    (page.buildingsInfo[x] ??= {})[y] = b;
  }
  for (const row of snap.ul) {
    const [id, pid, name, x, y, hp, fuel, moved, carried, ammo] = row.split(';');
    const u: PageUnit = {
      units_id: Number(id), units_players_id: Number(pid), units_name: name, units_x: Number(x), units_y: Number(y),
      units_hit_points: Number(hp), units_fuel: Number(fuel), units_moved: Number(moved), units_carried: carried,
      units_ammo: ammo === undefined || ammo === '' ? undefined : Number(ammo),
    };
    page.unitsInfo[id] = u;
  }
  const gen = snap.gen ?? AWBW_UNIT_TYPE_IDS;
  for (const name in gen) page.genericUnits[name] = { units_id: gen[name] };
  return page;
}
