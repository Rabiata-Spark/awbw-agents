// The tools a model plays through. Every call is checked by the rules engine, so a model can
// make a bad call but never an illegal move: it gets the reason back as text and can try again.
import {
  CAPTURE_MAX, TERRAIN, UNIT, UNITS,
  allied, baseDamage, buildOptions, calcDamage, canCapture, canUsePower, dispHp, dist, isIndirect, rangeOf, reach, targetsFrom,
} from '../engine';
import type { Action, GameState, Unit } from '../engine';
import type { GameSession as Session } from './session';
import type { ToolDef } from './types';
import { MESSAGE_LIMIT } from './teamchat';
import { at, describeBoard, tileRanges } from './view';

const integer = (description: string) => ({ type: 'integer', description });
const tool = (name: string, description: string, properties: Record<string, unknown> = {}): ToolDef => ({
  name, description, parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
});
const UNIT_ARG = integer('The number of one of your units, as listed with a # on the board.');
const X = integer('Destination column. Use the unit\'s current column to act without moving.');
const Y = integer('Destination row. Use the unit\'s current row to act without moving.');

export const TOOLS: ToolDef[] = [
  tool('look', 'Shows the whole board again: funds, power meters, the map, every property and every unit with its number.'),
  tool('unit_options',
    'Lists what one of your ready units can do this turn: the tiles it can reach, the properties it can capture, and every attack it can make with the damage it would deal and take. Call this before committing a unit whose best move is not obvious.',
    { unit: UNIT_ARG }),
  tool('move', 'Moves one of your units to a tile and ends its turn there. Give its current tile to leave it where it is.', { unit: UNIT_ARG, x: X, y: Y }),
  tool('attack',
    'Moves one of your units to a tile (or keeps it in place) and attacks an enemy unit from there. Direct units must end next to the target. Indirect units (Artillery, Rocket, Missile, Battleship, Piperunner, Carrier) cannot move and fire in the same turn.',
    { unit: UNIT_ARG, x: X, y: Y, target: integer('The number of the enemy unit to attack.') }),
  tool('capture',
    'Moves an Infantry or Mech onto a property that is not yours and captures it. A capture removes points equal to the unit\'s HP from the property\'s 20, so a full-health unit needs two turns, and it must stay on the tile.',
    { unit: UNIT_ARG, x: X, y: Y }),
  tool('build', 'Builds a unit on one of your empty bases, airports or ports. The new unit cannot act until your next turn.', {
    x: integer('Column of the base, airport or port.'), y: integer('Row of the base, airport or port.'),
    unit_type: { type: 'string', description: 'The unit to build, by its exact name, for example "Infantry" or "Md.Tank".' },
  }),
  tool('use_power', 'Uses your CO power or super CO power, if the meter is full enough. Use it before moving the units it helps.', {
    kind: { type: 'string', enum: ['cop', 'scop'], description: '"cop" for the CO power, "scop" for the super CO power.' },
  }),
  tool('note', 'Saves a short note to yourself. You start every turn with no memory of the last one except these notes, so record the plan you want to carry on with.', {
    text: { type: 'string', description: 'The note, up to 600 characters. It replaces your previous note.' },
  }),
  tool('tell_team', 'Leaves a short message for your team mates, who read it at the start of their next turn. Only works in a team game. Use it once, before you end your turn, to say what they cannot see from the board: which enemy units you want destroyed, which property is yours to take, whether you will use a power next turn, and what you need from them.', {
    text: { type: 'string', description: 'The message, up to ' + MESSAGE_LIMIT + ' characters. Give coordinates as (x,y).' },
  }),
  tool('end_turn', 'Ends your turn. Units you have not moved stay where they are.'),
];

export interface ToolOutcome {
  text: string;
  isError?: boolean;
  /** True once the turn has been ended. */
  ended?: boolean;
  /** Set by the note tool. */
  note?: string;
}

const fail = (text: string): ToolOutcome => ({ text, isError: true });
const range = (lo: number, hi: number) => (lo === hi ? lo + '%' : lo + '-' + hi + '%');

/** Damage % over the luck range, capped at what the target has left. */
function damageRange(s: GameState, att: Unit, attHp: number, def: Unit, defHp: number, defTile: number): [number, number] {
  const roll = (luck: number) => Math.min(defHp * 10, calcDamage(s, att.type, attHp, def.type, defHp, defTile, luck, att.ammo, att.owner, def.owner));
  return [roll(0), roll(9)];
}

function describeOptions(session: Session, me: number, id: number): ToolOutcome {
  const s = session.state, from = session.tileOf(id);
  const u = from === undefined ? null : s.units[from];
  if (!u || from === undefined) return fail('There is no unit #' + id + '.');
  if (u.owner !== me) return fail('#' + id + ' is not your unit.');
  const U = UNITS[u.type], hp = dispHp(u);
  const lines = ['#' + id + ' ' + U.name + ' at ' + at(s, from) + ', hp ' + hp + ', fuel ' + u.fuel + (U.ammo ? ', ammo ' + u.ammo : '') + '.'];
  if (u.moved) return { text: lines[0] + ' It has already acted this turn.' };

  const cost = reach(s, from);
  const free: number[] = [];
  for (let t = 0; t < cost.length; t++) if (cost[t] >= 0 && (t === from || !s.units[t])) free.push(t);
  const indirect = isIndirect(u.type);

  // The best tiles to attack each target from: most damage first, then the safest ground.
  const attacks = new Map<number, { tile: number; lo: number; hi: number; back: string }[]>();
  for (const t of indirect ? [from] : free) {
    for (const target of targetsFrom(s, u.type, me, t, u.ammo)) {
      const e = s.units[target]!, eHp = dispHp(e);
      const [lo, hi] = damageRange(s, u, hp, e, eHp, target);
      let back = 'no counterattack';
      if (!indirect && !isIndirect(e.type) && baseDamage(e.type, u.type, e.ammo)) {
        // The counter is weakest after our best hit and strongest after our worst.
        const after = (dealt: number) => Math.ceil((e.hp - dealt) / 10);
        const worst = after(lo) > 0 ? damageRange(s, e, after(lo), u, hp, t)[1] : 0;
        const best = after(hi) > 0 ? damageRange(s, e, after(hi), u, hp, t)[0] : 0;
        back = hi >= e.hp && lo >= e.hp ? 'no counterattack, it is destroyed' : 'takes ' + range(best, worst) + ' back';
      }
      if (!attacks.has(target)) attacks.set(target, []);
      attacks.get(target)!.push({ tile: t, lo, hi, back });
    }
  }
  if (attacks.size) {
    lines.push('Attacks (damage dealt at worst-best luck, then the counterattack):');
    for (const [target, options] of attacks) {
      const e = s.units[target]!;
      options.sort((a, b) => b.lo - a.lo || TERRAIN[s.terrain[b.tile]].stars - TERRAIN[s.terrain[a.tile]].stars);
      const kills = options[0].lo >= e.hp ? ' (destroys it)' : options[0].hi >= e.hp ? ' (may destroy it)' : '';
      lines.push('  #' + session.idAt(target) + ' ' + UNITS[e.type].name + ' hp ' + dispHp(e) + ' at ' + at(s, target) + ' on ' + TERRAIN[s.terrain[target]].name + kills + ':');
      for (const o of options.slice(0, 3)) {
        lines.push('    from ' + at(s, o.tile) + (o.tile === from ? ' (no move)' : '') + ' on ' + TERRAIN[s.terrain[o.tile]].name + ': ' + range(o.lo, o.hi) + ', ' + o.back);
      }
    }
  } else {
    lines.push(indirect ? 'No enemy is in its range of ' + rangeOf(s, u.type, me).join('-') + ' tiles from here.' : 'It cannot reach any enemy to attack this turn.');
  }

  if (U.capture) {
    const captures = free.filter(t => canCapture(s, u, t));
    lines.push(captures.length
      ? 'Can capture: ' + captures.map(t => TERRAIN[s.terrain[t]].name + ' ' + at(s, t) + ' (' + (s.owner[t] < 0 ? 'neutral' : 'enemy') +
        (s.capture[t] < CAPTURE_MAX && t === from ? ', ' + s.capture[t] + ' points left' : '') + ')').join(', ')
      : 'No property to capture is within reach this turn.');
  }
  lines.push('Can end its turn on ' + free.length + ' tiles: ' + tileRanges(s, free));
  return { text: lines.join('\n') };
}

/** Reads an integer argument, or returns null when it is missing or not a whole number. */
function int(input: Record<string, unknown>, key: string): number | null {
  const v = input[key];
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : null;
}

/** Runs one tool call for the player `me`. */
export async function runTool(session: Session, me: number, name: string, input: Record<string, unknown>): Promise<ToolOutcome> {
  const s = session.state;
  if (name === 'look') return { text: describeBoard(session, me) };
  if (name === 'note') {
    const text = typeof input.text === 'string' ? input.text.trim().slice(0, 600) : '';
    return text ? { text: 'Noted.', note: text } : fail('The note is empty.');
  }
  if (name === 'tell_team') {
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text) return fail('The message is empty.');
    const channel = session.teamChannel(me);
    if (!channel) return fail('You have no team mates in this game, so there is nobody to tell.');
    channel.post(me, s.day, text);
    return { text: 'Message left for your team.' + (text.length > MESSAGE_LIMIT ? ' It was cut to ' + MESSAGE_LIMIT + ' characters.' : '') };
  }
  if (name === 'unit_options') {
    const id = int(input, 'unit');
    return id === null ? fail('unit must be a whole number.') : describeOptions(session, me, id);
  }
  if (s.winner !== null) return fail('The game is over.');
  if (s.turn !== me) return fail('It is not your turn.');

  const done = async (action: Action, text: (events: string[]) => string): Promise<ToolOutcome> => {
    const result = await session.apply(action);
    return result.ok ? { text: text(result.events), ended: action.type === 'end' } : fail(result.error ?? 'That is not possible.');
  };

  if (name === 'end_turn') return done({ type: 'end' }, () => 'Turn ended.');
  if (name === 'use_power') {
    const kind = input.kind;
    if (kind !== 'cop' && kind !== 'scop') return fail('kind must be "cop" or "scop".');
    if (!canUsePower(s, kind)) return fail('That power is not ready.');
    return done({ type: 'power', kind }, events => events.join(' '));
  }
  if (name === 'build') {
    const x = int(input, 'x'), y = int(input, 'y');
    if (x === null || y === null || x < 0 || y < 0 || x >= s.w || y >= s.h) return fail('x and y must be a tile on the map.');
    const tile = y * s.w + x, type = UNIT[String(input.unit_type)];
    const options = buildOptions(s, tile);
    if (!options.length) return fail('You cannot build at ' + at(s, tile) + ': it must be your own base, airport or port with no unit on it.');
    if (type === undefined || !options.includes(type)) {
      return fail('"' + String(input.unit_type) + '" cannot be built there. Choose from: ' + options.map(t => UNITS[t].name + ' (' + UNITS[t].cost + ')').join(', ') + '.');
    }
    if (UNITS[type].cost > s.funds[me]) return fail(UNITS[type].name + ' costs ' + UNITS[type].cost + ' and you have ' + s.funds[me] + '.');
    return done({ type: 'build', at: tile, unit: type }, () => 'Built ' + UNITS[type].name + ' at ' + at(s, tile) + ' as #' + session.idAt(tile) + '. Funds left: ' + s.funds[me] + '.');
  }

  if (name === 'move' || name === 'attack' || name === 'capture') {
    const id = int(input, 'unit'), x = int(input, 'x'), y = int(input, 'y');
    if (id === null || x === null || y === null) return fail('unit, x and y must be whole numbers.');
    const from = session.tileOf(id);
    const u = from === undefined ? null : s.units[from];
    if (!u || from === undefined) return fail('There is no unit #' + id + '.');
    if (u.owner !== me) return fail('#' + id + ' is not your unit' + (allied(s, u.owner, me) ? ': it belongs to your team mate, who commands it.' : '.'));
    if (u.moved) return fail('#' + id + ' has already acted this turn.');
    if (x < 0 || y < 0 || x >= s.w || y >= s.h) return fail('(' + x + ',' + y + ') is off the map.');
    const to = y * s.w + x, who = '#' + id + ' ' + UNITS[u.type].name;
    if (to !== from && s.units[to]) return fail('There is already a unit on ' + at(s, to) + '.');
    if (reach(s, from)[to] < 0) return fail(who + ' cannot reach ' + at(s, to) + ' this turn. Call unit_options to see where it can go.');

    if (name === 'move') {
      // In fog a move can be cut short by a unit nobody saw; then the session's own account is the true one.
      return done({ type: 'unit', from, to, act: 'wait' }, events => events.find(e => e.includes('hidden enemy')) ?? who + (to === from ? ' stays at ' : ' moved to ') + at(s, to) + '.');
    }
    if (name === 'capture') {
      if (!UNITS[u.type].capture) return fail('Only Infantry and Mech can capture.');
      if (!canCapture(s, u, to)) return fail('There is nothing to capture at ' + at(s, to) + (s.owner[to] >= 0 && s.owner[to] !== me && allied(s, s.owner[to], me) ? ': that property is your team mate\'s.' : '.'));
      return done({ type: 'unit', from, to, act: 'capture' }, events => events.join(' '));
    }
    const targetId = int(input, 'target');
    const target = targetId === null ? undefined : session.tileOf(targetId);
    const e = target === undefined ? null : s.units[target];
    if (!e || target === undefined) return fail('There is no unit #' + String(input.target) + '.');
    if (e.owner === me) return fail('#' + targetId + ' is your own unit.');
    if (allied(s, e.owner, me)) return fail('#' + targetId + ' belongs to your team mate.');
    if (isIndirect(u.type) && to !== from) return fail(who + ' is an indirect unit: it cannot move and attack in the same turn.');
    if (!baseDamage(u.type, e.type, u.ammo)) return fail(who + ' cannot damage a ' + UNITS[e.type].name + (UNITS[u.type].ammo && !u.ammo ? ' (it is out of ammo)' : '') + '.');
    if (!targetsFrom(s, u.type, me, to, u.ammo).includes(target)) {
      const [lo, hi] = rangeOf(s, u.type, me);
      return fail('#' + targetId + ' is ' + dist(s, to, target) + ' tiles from ' + at(s, to) + '; ' + who + ' attacks at ' + (lo === hi ? lo : lo + '-' + hi) + '.');
    }
    return done({ type: 'unit', from, to, act: 'attack', target }, events => {
      // Look both units up again by number: the position has changed, and in a live game the
      // unit objects are replaced with what AWBW reports.
      const after = (unitId: number, label: string) => {
        const tile = session.tileOf(unitId), unit = tile === undefined ? null : s.units[tile];
        return unit ? label + ' now hp ' + dispHp(unit) : label + ' was destroyed';
      };
      return events.join(' ') + ' ' + after(id, who) + '; ' + after(targetId!, '#' + targetId) + '.';
    });
  }
  return fail('There is no tool called "' + name + '".');
}

/** The tool call that performs an engine action; used to drive the tools from the heuristic bot. */
export function actionToCall(session: Session, a: Action): { name: string; input: Record<string, unknown> } {
  const s = session.state;
  const xy = (tile: number) => ({ x: tile % s.w, y: (tile / s.w) | 0 });
  if (a.type === 'end') return { name: 'end_turn', input: {} };
  if (a.type === 'power') return { name: 'use_power', input: { kind: a.kind } };
  if (a.type === 'build') return { name: 'build', input: { ...xy(a.at), unit_type: UNITS[a.unit].name } };
  const base = { unit: session.idAt(a.from), ...xy(a.to) };
  if (a.act === 'attack') return { name: 'attack', input: { ...base, target: session.idAt(a.target!) } };
  return { name: a.act === 'capture' ? 'capture' : 'move', input: base };
}
