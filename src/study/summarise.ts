// Turns one AWBW replay into a compact JSON summary for strategy study.
//
// Player usernames never appear in the output: players are P1, P2, ... in turn order. Anything
// the replay does not show is null, never a guess; `notes` says what was uncertain.
import { UNIT, UNITS } from '../engine';
import type { Obj, ReplayFile, ReplayTurn } from './replay-file';
import { PAYS, buildingInfo, isNonProperty, kindFromName } from './terrain';
import type { PropKind } from './terrain';

export const SUMMARY_VERSION = 1;

/** Units whose first build day is recorded as a notable event. */
export const KEY_UNITS = ['Recon', 'Tank', 'Artillery', 'Anti-Air', 'B-Copter', 'Md.Tank', 'Neotank', 'Bomber', 'Fighter'] as const;

export interface DayRow {
  /** Day number. */
  d: number;
  /** Funds at the start of this player's turn (after income and repairs). */
  funds: number | null;
  /** Income-paying properties owned × funds per property. Ignores CO income bonuses (e.g. Sasha, Colin's cost cut). */
  income: number | null;
  /** All properties owned (including towers and labs). */
  props: number | null;
  /** Properties by kind; kinds with zero omitted. */
  pk: Partial<Record<PropKind, number>> | null;
  /** Units at the start of this player's turn. */
  units: number;
  /** Sum of unit cost × HP/10 at the start of this player's turn. */
  value: number;
  /** Power meter at the start of the turn as a share of the current super power cost (0-1, can pass 1 briefly). */
  meter: number | null;
  /** Power used this turn: "COP" or "SCOP" (name in events.powers), or null. */
  power: 'COP' | 'SCOP' | null;
  /** Unit names built this turn. */
  built: string[];
  /** Actions in which a unit moved. */
  moves: number;
  /** Attacks made this turn. */
  attacks: number;
  /** Enemy units this player destroyed on this day (its own attacks and its counter-attacks, either turn). */
  kills: number;
  /** Enemy units destroyed by this player's own attacks during this turn. */
  turnKills: number;
  /** Own units destroyed in combat on this day (either player's turn). */
  lost: number;
  /** Own units deleted this turn. */
  deleted: number;
  /** Captures completed this turn. */
  capts: number;
  /** Unit counts by type at the start of the turn, only on days 1, 4, 7, ... */
  mix?: Record<string, number>;
}

export interface PlayerSummary {
  p: string;
  co: string | null;
  /** Tag partner CO, if any. */
  tagCo: string | null;
  country: string | null;
  /** Turn order (1 moves first). */
  order: number;
  team: string | null;
  result: 'win' | 'loss' | 'draw' | null;
  eliminated: boolean | null;
}

/** A power use. attacks/kills count only actions after the power was activated in that turn. */
export interface PowerEvent { p: string; d: number; kind: 'COP' | 'SCOP'; name: string | null; attacks: number; kills: number }

export interface GameSummary {
  v: number;
  game: {
    id: number;
    name_kind: string | null;
    type: 'std' | 'fog' | 'hf' | null;
    tier: number | null;
    league: boolean;
    fundsPerProperty: number | null;
    startingFunds: number | null;
    fog: boolean | null;
    powers: boolean | null;
    weather: string | null;
    weatherChanges: number;
    mapId: number | null;
    /** The replay does not include the map size; this is the extent of tiles seen (a lower bound). */
    mapSize: null;
    seenExtent: [number, number] | null;
    players: number;
    teams: boolean;
    captureWin: number | null;
    days: number;
    ending: { how: 'resign' | 'hq' | 'rout' | 'properties' | 'draw' | 'unknown'; action: string | null; day: number | null };
    winners: string[] | null;
    firstMover: string | null;
  };
  players: PlayerSummary[];
  days: Record<string, DayRow[]>;
  events: {
    firstBuild: Record<string, Partial<Record<string, number>>>;
    powers: PowerEvent[];
    leadChanges: { units: { d: number; to: string | null }[]; income: { d: number; to: string | null }[]; value: { d: number; to: string | null }[] };
  };
  notes: string[];
}

const CO_IMAGES: Record<string, string> = {
  andy: 'Andy', grit: 'Grit', kanbei: 'Kanbei', drake: 'Drake', max: 'Max', sami: 'Sami', olaf: 'Olaf', eagle: 'Eagle',
  adder: 'Adder', hawke: 'Hawke', sensei: 'Sensei', jess: 'Jess', colin: 'Colin', lash: 'Lash', hachi: 'Hachi', sonja: 'Sonja',
  sasha: 'Sasha', grimm: 'Grimm', koal: 'Koal', jake: 'Jake', kindle: 'Kindle', nell: 'Nell', flak: 'Flak', jugger: 'Jugger',
  javier: 'Javier', rachel: 'Rachel', sturm: 'Sturm', vonbolt: 'Von Bolt', 'von bolt': 'Von Bolt', aira: 'Aira',
};

// Guess used only when a player never shows a unit with a country code.
const COUNTRY_BY_ID: Record<number, string> = { 1: 'os', 2: 'bm', 3: 'ge', 4: 'yc', 5: 'bh', 6: 'rf', 7: 'gs', 8: 'bd', 9: 'ab', 10: 'js' };

function coName(image: unknown): string | null {
  if (typeof image !== 'string' || !image) return null;
  const base = image.replace(/\.(png|gif|jpe?g)$/i, '').replace(/[-_]/g, ' ').toLowerCase().trim();
  if (CO_IMAGES[base]) return CO_IMAGES[base];
  return base.replace(/\b\w/g, c => c.toUpperCase());
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const list = <T = any>(v: unknown): T[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []) as T[];

/**
 * Picks the most informative per-viewer copy of a value. Values in actions are keyed by viewer:
 * "global" and/or player ids. Prefers "global", then the given viewer, then any copy.
 */
function view(o: unknown, viewer?: number): any {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
  const r = o as Obj;
  if ('global' in r) return r.global;
  if (viewer !== undefined && String(viewer) in r) return r[String(viewer)];
  const keys = Object.keys(r);
  if (keys.length && keys.every(k => /^\d+$/.test(k))) return r[keys[0]];
  return o;
}

/** Finds the first nested value under a key, depth-first. */
function findKey(o: unknown, key: string, depth = 0): any {
  if (!o || typeof o !== 'object' || depth > 6) return undefined;
  if (!Array.isArray(o) && key in (o as Obj)) return (o as Obj)[key];
  for (const v of Object.values(o as Obj)) {
    const f = findKey(v, key, depth + 1);
    if (f !== undefined) return f;
  }
  return undefined;
}

function gameType(name: string, fog: boolean | null): GameSummary['game']['type'] {
  if (/\bHF\b|high funds/i.test(name)) return 'hf';
  if (/\bFOG\b/i.test(name)) return 'fog';
  if (/\bSTD\b/i.test(name)) return 'std';
  if (fog === true) return 'fog';
  return null;
}

function moved(a: Obj): boolean {
  if (a.action === 'Move') return true;
  const m = a.Move;
  return !!m && typeof m === 'object' && !Array.isArray(m) && Object.keys(m).length > 0 && !!m.unit;
}

export function summarise(replay: ReplayFile): GameSummary {
  const { states, turns } = replay;
  if (!states.length) throw new Error('The replay has no game states.');
  const notes: string[] = [...replay.problems.map(p => 'parse problem: ' + p)];
  const first = states[0];
  const last = states[states.length - 1];
  const name = String(first.name ?? '');

  // Players, in turn order. P-labels replace usernames everywhere.
  const rawPlayers = list<Obj>(first.players).slice().sort((a, b) => (num(a.order) ?? 0) - (num(b.order) ?? 0));
  const label = new Map<number, string>();
  rawPlayers.forEach((p, i) => label.set(Number(p.id), 'P' + (i + 1)));
  const L = (pid: unknown): string | null => label.get(Number(pid)) ?? null;
  const firstMoverId = num(first.turn);

  // Unit owners and names from every place a unit appears.
  const unitInfo = new Map<number, { owner: number; name: string }>();
  const country = new Map<number, string>();
  const noteUnit = (u: Obj | undefined) => {
    if (!u || typeof u !== 'object') return;
    const id = num(u.units_id ?? u.id), owner = num(u.units_players_id ?? u.players_id);
    const nm = u.units_name ?? u.name;
    if (id === null || owner === null || typeof nm !== 'string') return;
    unitInfo.set(id, { owner, name: nm });
    if (typeof u.countries_code === 'string' && !country.has(owner)) country.set(owner, u.countries_code);
  };
  for (const s of states) for (const u of list<Obj>(s.units)) noteUnit(u);
  for (const t of turns) for (const a of t.actions) {
    if (a.newUnit) noteUnit(view(a.newUnit, t.playerId));
    const mv = a.action === 'Move' ? a : a.Move;
    if (mv && mv.unit) for (const u of Object.values(mv.unit as Obj)) noteUnit(u as Obj);
    if (a.Join?.unit) noteUnit(view(a.Join.unit, t.playerId));
  }
  for (const p of rawPlayers) {
    if (!country.has(Number(p.id))) {
      const guess = COUNTRY_BY_ID[Number(p.countries_id)];
      if (guess) { country.set(Number(p.id), guess); notes.push(L(p.id) + ' country guessed from countries_id'); }
    }
  }
  const pidByCountry = new Map<string, number>();
  for (const [pid, c] of country) pidByCountry.set(c, pid);

  // Building ids learnt from completed captures (terrain id after capture -> kind, owner country).
  const learnt = new Map<number, { kind: PropKind | null; country: string | null }>();
  for (const t of turns) for (const a of t.actions) {
    if (a.action !== 'Capt') continue;
    const bi = view(a.Capt?.buildingInfo, t.playerId);
    if (!bi || num(bi.buildings_players_id) === null || num(bi.terrain_id) === null) continue;
    const tid = Number(bi.terrain_id), kind = typeof bi.terrain_name === 'string' ? kindFromName(bi.terrain_name) : null;
    learnt.set(tid, { kind, country: country.get(Number(bi.buildings_players_id)) ?? null });
    const tab = buildingInfo(tid);
    if (tab && (tab.kind !== kind || (country.has(Number(bi.buildings_players_id)) && tab.country !== country.get(Number(bi.buildings_players_id))))) {
      const msg = 'terrain id ' + tid + ' table says ' + tab.kind + '/' + tab.country + ', capture says ' + kind + '/' + (country.get(Number(bi.buildings_players_id)) ?? '?');
      if (!notes.includes(msg)) notes.push(msg);
    }
  }
  const unknownIds = new Set<number>();
  const ownerOf = (tid: number): { kind: PropKind; pid: number | null } | null => {
    const l = learnt.get(tid);
    const t = buildingInfo(tid);
    const kind = l?.kind ?? t?.kind ?? null;
    const c = l ? l.country : t ? t.country : undefined;
    if (!kind || c === undefined) { unknownIds.add(tid); return null; }
    return { kind, pid: c === null ? null : pidByCountry.get(c) ?? null };
  };

  // Per-state property counts.
  const fundsPer = num(first.funds);
  type Props = { total: number; pk: Partial<Record<PropKind, number>>; pays: number };
  const propsAt = (s: Obj): Map<number, Props> | null => {
    const m = new Map<number, Props>();
    let unknown = false;
    for (const b of list<Obj>(s.buildings)) {
      if (isNonProperty(Number(b.terrain_id))) continue;
      const o = ownerOf(Number(b.terrain_id));
      if (!o) { unknown = true; continue; }
      if (o.pid === null) continue;
      const r = m.get(o.pid) ?? { total: 0, pk: {}, pays: 0 };
      r.total++;
      r.pk[o.kind] = (r.pk[o.kind] ?? 0) + 1;
      if (PAYS.has(o.kind)) r.pays++;
      m.set(o.pid, r);
    }
    return unknown ? null : m;
  };

  // Days rows, built from each state (start of a player's turn) and the actions of that turn.
  const days: Record<string, DayRow[]> = {};
  for (const p of rawPlayers) days[L(p.id)!] = [];
  const rowAt = new Map<string, DayRow>(); // `${pid}:${day}`
  const powers: PowerEvent[] = [];
  const firstBuild: Record<string, Partial<Record<string, number>>> = {};
  for (const p of rawPlayers) firstBuild[L(p.id)!] = {};
  let weatherChanges = 0;
  let prevWeather = typeof first.weather_code === 'string' ? first.weather_code : null;
  let gameOver: { action: string; obj: Obj; turn: ReplayTurn } | null = null;

  if (states.length !== turns.length) notes.push('states (' + states.length + ') and turns (' + turns.length + ') differ in number; matched by position');
  const unmatched = { n: 0 };
  const killsLate: { pid: number; day: number; kind: 'kills' | 'lost' }[] = [];

  states.forEach((s, i) => {
    const pid = Number(s.turn), day = Number(s.day), lab = L(pid);
    if (!lab) { notes.push('state ' + (i + 1) + ' names an unknown player'); return; }
    const pl = list<Obj>(s.players).find(p => Number(p.id) === pid);
    const units = list<Obj>(s.units).filter(u => Number(u.players_id) === pid);
    const props = propsAt(s);
    const mine = props?.get(pid) ?? { total: 0, pk: {}, pays: 0 };
    const scop = num(pl?.co_max_spower), meterRaw = num(pl?.co_power);
    const row: DayRow = {
      d: day,
      funds: num(pl?.funds),
      income: props && fundsPer !== null ? mine.pays * fundsPer : null,
      props: props ? mine.total : null,
      pk: props ? mine.pk : null,
      units: units.length,
      value: Math.round(units.reduce((v, u) => v + (num(u.cost) ?? UNITS[UNIT[u.name]]?.cost ?? 0) * (num(u.hit_points) ?? 10) / 10, 0)),
      meter: scop && meterRaw !== null ? Math.round((meterRaw / scop) * 100) / 100 : null,
      power: null, built: [], moves: 0, attacks: 0, kills: 0, turnKills: 0, lost: 0, deleted: 0, capts: 0,
    };
    if ((day - 1) % 3 === 0) {
      const mix: Record<string, number> = {};
      for (const u of units) mix[u.name] = (mix[u.name] ?? 0) + 1;
      row.mix = mix;
    }
    days[lab].push(row);
    rowAt.set(pid + ':' + day, row);

    const t = turns[i];
    if (!t) return;
    if (t.playerId !== pid || t.day !== day) unmatched.n++;
    let powerIdx = -1;
    for (const a of t.actions) {
      if (moved(a)) row.moves++;
      switch (a.action) {
        case 'Build': {
          const u = view(a.newUnit, pid);
          const nm = typeof u?.units_name === 'string' ? u.units_name : null;
          if (nm) {
            row.built.push(nm);
            if ((KEY_UNITS as readonly string[]).includes(nm) && firstBuild[lab][nm] === undefined) firstBuild[lab][nm] = day;
          }
          break;
        }
        case 'Fire': {
          row.attacks++;
          if (powerIdx >= 0) powers[powerIdx].attacks++;
          const ci = view(a.Fire?.combatInfoVision, pid)?.combatInfo;
          const att = ci?.attacker, def = ci?.defender;
          const attOwner = unitInfo.get(Number(att?.units_id))?.owner ?? pid;
          const defOwner = unitInfo.get(Number(def?.units_id))?.owner ?? null;
          if (def && num(def.units_hit_points) === 0) {
            killsLate.push({ pid: attOwner, day, kind: 'kills' });
            if (defOwner !== null) killsLate.push({ pid: defOwner, day, kind: 'lost' });
            if (attOwner === pid) {
              row.turnKills++;
              if (powerIdx >= 0) powers[powerIdx].kills++;
            }
          }
          if (att && num(att.units_hit_points) === 0) {
            killsLate.push({ pid: attOwner, day, kind: 'lost' });
            if (defOwner !== null) killsLate.push({ pid: defOwner, day, kind: 'kills' });
          }
          break;
        }
        case 'Capt': {
          const bi = view(a.Capt?.buildingInfo, pid);
          if (bi && num(bi.buildings_players_id) === pid) row.capts++;
          break;
        }
        case 'Delete':
          row.deleted++;
          break;
        case 'Power': {
          const kind = a.coPower === 'S' ? 'SCOP' : 'COP';
          row.power = kind;
          powers.push({ p: lab, d: day, kind, name: typeof a.powerName === 'string' ? a.powerName : null, attacks: 0, kills: 0 });
          powerIdx = powers.length - 1;
          break;
        }
        case 'End': {
          const w = a.updatedInfo?.nextWeather;
          if (typeof w === 'string' && w !== prevWeather) { weatherChanges++; prevWeather = w; }
          break;
        }
      }
      const go = a.GameOver ?? findKey(a, 'GameOver');
      if (go && !gameOver) gameOver = { action: a.action, obj: go, turn: t };
    }
  });
  if (turns.length > states.length) notes.push((turns.length - states.length) + ' turns have no state and were skipped');
  if (unmatched.n) notes.push(unmatched.n + ' turns did not match their state by player/day');
  for (const k of killsLate) {
    const r = rowAt.get(k.pid + ':' + k.day);
    if (r) r[k.kind]++;
  }
  if (unknownIds.size) notes.push('unknown building terrain ids (properties and income are null on those days): ' + [...unknownIds].join(','));

  // Result.
  let winners: string[] | null = null, losers: string[] = [];
  let ending: GameSummary['game']['ending'] = { how: 'unknown', action: null, day: null };
  if (gameOver) {
    const go = gameOver as { action: string; obj: Obj; turn: ReplayTurn };
    winners = list(go.obj.winners).map(L).filter((x): x is string => !!x);
    losers = list(go.obj.losers).map(L).filter((x): x is string => !!x);
    let how: GameSummary['game']['ending']['how'] = 'unknown';
    if (go.action === 'Resign') how = 'resign';
    else if (go.action === 'Capt') {
      const bi = view(findKey(go.turn.actions.find(a => a.GameOver === go.obj || findKey(a, 'GameOver') === go.obj), 'buildingInfo'), go.turn.playerId);
      how = typeof bi?.terrain_name === 'string' && kindFromName(bi.terrain_name) === 'hq' ? 'hq' : 'properties';
    } else if (go.action === 'Fire' || go.action === 'Power' || go.action === 'Explode') how = 'rout';
    if (!winners.length && how === 'unknown') how = 'draw';
    ending = { how, action: go.action, day: num(go.obj.day) ?? go.turn.day };
    if (how === 'unknown') notes.push('game ended by action "' + go.action + '"; cause not classified (time-out or boot are possible)');
  } else notes.push('no GameOver record found: the replay may be incomplete or the game ended outside an action');

  const players: PlayerSummary[] = rawPlayers.map(p => {
    const lab = L(p.id)!;
    const lp = list<Obj>(last.players).find(q => Number(q.id) === Number(p.id));
    const result: PlayerSummary['result'] = winners === null ? null
      : winners.includes(lab) ? 'win' : losers.includes(lab) || winners.length ? 'loss' : 'draw';
    return {
      p: lab,
      co: coName(p.co_image),
      tagCo: p.tags_co_id ? String(p.tags_co_id) : null,
      country: country.get(Number(p.id)) ?? null,
      order: rawPlayers.indexOf(p) + 1,
      team: first.team === 'Y' ? String(p.team ?? '') : null,
      result,
      eliminated: lp ? lp.eliminated === 'Y' : null,
    };
  });
  if (players.some(p => p.tagCo)) notes.push('tag game: tagCo holds the raw tag CO id');

  // Lead changes, comparing each player's start-of-turn values on the same day.
  const leadChanges = { units: [] as { d: number; to: string | null }[], income: [] as { d: number; to: string | null }[], value: [] as { d: number; to: string | null }[] };
  const maxDay = Math.max(...states.map(s => Number(s.day)));
  for (const key of ['units', 'income', 'value'] as const) {
    let leader: string | null = null;
    for (let d = 1; d <= maxDay; d++) {
      const vals = Object.entries(days).map(([p, rows]) => [p, rows.find(r => r.d === d)?.[key] ?? null] as const);
      if (vals.some(([, v]) => v === null)) continue;
      const best = Math.max(...vals.map(([, v]) => v as number));
      const top = vals.filter(([, v]) => v === best);
      const now = top.length === 1 ? top[0][0] : null;
      // The first entry is the first day anyone leads alone; later entries are changes of leader.
      if (now !== null && now !== leader) { leadChanges[key].push({ d, to: now }); leader = now; }
    }
  }

  // Extent of tiles seen.
  let mx = -1, my = -1;
  for (const s of states) for (const o of [...list<Obj>(s.buildings), ...list<Obj>(s.units)]) {
    mx = Math.max(mx, num(o.x) ?? -1); my = Math.max(my, num(o.y) ?? -1);
  }

  const fog = first.fog === 'Y' ? true : first.fog === 'N' ? false : null;
  const tier = /\[T(\d+)\]/i.exec(name);
  return {
    v: SUMMARY_VERSION,
    game: {
      id: Number(first.id),
      name_kind: /^([A-Z]{1,4} (?:STD|FOG|HF)(?: \[T\d+\])?)/i.exec(name)?.[1] ?? null,
      type: gameType(name, fog),
      tier: tier ? Number(tier[1]) : null,
      league: /^GL\b/.test(name) || first.type === 'L',
      fundsPerProperty: fundsPer,
      startingFunds: num(first.starting_funds),
      fog,
      powers: first.use_powers === 'Y' ? true : first.use_powers === 'N' ? false : null,
      weather: typeof first.weather_type === 'string' ? first.weather_type : null,
      weatherChanges,
      mapId: num(first.maps_id),
      mapSize: null,
      seenExtent: mx >= 0 ? [mx + 1, my + 1] : null,
      players: rawPlayers.length,
      teams: first.team === 'Y',
      captureWin: num(first.capture_win),
      days: maxDay,
      ending,
      winners,
      firstMover: L(firstMoverId),
    },
    players,
    days,
    events: { firstBuild, powers, leadChanges },
    notes,
  };
}
