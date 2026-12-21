// Reads an AWBW replay download (`/replay_download.php?games_id=<id>`).
//
// The download is a zip with two entries, each of which is gzip-compressed again:
//   `<id>`  one line per player-turn: a PHP-serialized `awbwGame` (the state at the start of that turn)
//   `a<id>` one line per player-turn: `p:<player id>;d:<day>;a:<PHP array [playerId, turnNo, [json, ...]]>`
import { gunzipSync, inflateRawSync } from 'node:zlib';
import { unserialize } from './php';
import type { PhpValue } from './php';

export type Obj = { [key: string]: any };

export interface ReplayTurn {
  playerId: number;
  day: number;
  /** One parsed JSON object per action, in order. */
  actions: Obj[];
}

export interface ReplayFile {
  gameId: number | null;
  /** Game states (awbwGame objects as plain JS), one per player-turn, in order. */
  states: Obj[];
  turns: ReplayTurn[];
  /** Lines that could not be parsed, with the reason. Never contains whole lines. */
  problems: string[];
}

/** Lists a zip's entries and returns their (decompressed) bytes. Supports stored and deflate. */
export function readZip(zip: Uint8Array): Map<string, Buffer> {
  const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file (no end-of-directory record).');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Bad zip central directory.');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const localAt = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (buf.readUInt32LE(localAt) !== 0x04034b50) throw new Error('Bad zip local header for ' + name + '.');
    const dataAt = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
    const data = buf.subarray(dataAt, dataAt + compSize);
    if (method === 0) out.set(name, Buffer.from(data));
    else if (method === 8) out.set(name, inflateRawSync(data));
    else throw new Error('Unsupported zip compression method ' + method + ' for ' + name + '.');
  }
  return out;
}

/** Undoes the inner gzip layer if there is one. */
function maybeGunzip(b: Buffer): Buffer {
  return b.length > 2 && b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b;
}

function lines(b: Buffer): Buffer[] {
  const out: Buffer[] = [];
  let start = 0;
  for (;;) {
    const nl = b.indexOf(0x0a, start);
    const end = nl < 0 ? b.length : nl;
    let line = b.subarray(start, end);
    if (line.length && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1);
    if (line.length) out.push(line);
    if (nl < 0) break;
    start = nl + 1;
  }
  return out;
}

/** Parses one line of the action entry. */
export function parseActionLine(line: Buffer | string): ReplayTurn {
  const b = typeof line === 'string' ? Buffer.from(line, 'utf8') : line;
  const head = /^p:(-?\d+);d:(\d+);a:/.exec(b.toString('latin1', 0, Math.min(b.length, 64)));
  if (!head) throw new Error('Action line does not start with "p:<id>;d:<day>;a:".');
  const php = unserialize(b.subarray(head[0].length));
  if (!Array.isArray(php) || php.length < 3 || !Array.isArray(php[2])) throw new Error('Action line is not [player, turn, [actions]].');
  const actions = (php[2] as PhpValue[]).map((s, i) => {
    if (typeof s !== 'string') throw new Error('Action ' + i + ' is not a JSON string.');
    return JSON.parse(s) as Obj;
  });
  return { playerId: Number(head[1]), day: Number(head[2]), actions };
}

/** Reads a replay zip into game states and per-turn actions. */
export function readReplay(zip: Uint8Array): ReplayFile {
  const entries = readZip(zip);
  const names = [...entries.keys()];
  const stateName = names.find(n => /^\d+$/.test(n));
  const actionName = names.find(n => /^a\d+$/.test(n));
  if (!stateName) throw new Error('The zip has no game-state entry (entries: ' + names.join(', ') + ').');
  const problems: string[] = [];
  const states: Obj[] = [];
  lines(maybeGunzip(entries.get(stateName)!)).forEach((l, i) => {
    try {
      const v = unserialize(l);
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
      states.push(v as Obj);
    } catch (e) {
      problems.push('state line ' + (i + 1) + ': ' + (e as Error).message);
    }
  });
  const turns: ReplayTurn[] = [];
  if (!actionName) problems.push('no action entry in the zip');
  else {
    lines(maybeGunzip(entries.get(actionName)!)).forEach((l, i) => {
      try {
        turns.push(parseActionLine(l));
      } catch (e) {
        problems.push('action line ' + (i + 1) + ': ' + (e as Error).message);
      }
    });
  }
  return { gameId: Number(stateName), states, turns, problems };
}
