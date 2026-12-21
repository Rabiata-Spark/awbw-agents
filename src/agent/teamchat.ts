// Messages between team mates. Agents on a team cannot see each other's thinking, only the
// board, so each can leave the others a short message that they read at the start of their turn.
//
// A channel belongs to one team in one game. In a local game it lives in memory. In a game on
// AWBW each agent is its own process, so the channel is a small file they all read and write.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface TeamMessage {
  seq: number;
  /** The player who wrote it. */
  from: number;
  day: number;
  text: string;
}

export interface TeamChannel {
  post(from: number, day: number, text: string): void;
  /** Messages from other players that this player has not read yet. Reading marks them as read. */
  unread(reader: number): TeamMessage[];
}

interface Stored { messages: TeamMessage[]; read: Record<string, number> }

/** Longest message kept, in characters. */
export const MESSAGE_LIMIT = 500;
/** How many messages a channel keeps. Older ones are dropped. */
const KEEP = 60;

abstract class BaseChannel implements TeamChannel {
  protected abstract load(): Stored;
  protected abstract save(data: Stored): void;

  post(from: number, day: number, text: string): void {
    const data = this.load();
    const seq = (data.messages[data.messages.length - 1]?.seq ?? 0) + 1;
    data.messages.push({ seq, from, day, text: text.trim().slice(0, MESSAGE_LIMIT) });
    data.messages = data.messages.slice(-KEEP);
    this.save(data);
  }

  unread(reader: number): TeamMessage[] {
    const data = this.load(), seen = data.read[reader] ?? 0;
    const fresh = data.messages.filter(m => m.seq > seen && m.from !== reader);
    const last = data.messages[data.messages.length - 1]?.seq ?? seen;
    if (last !== seen) { data.read[reader] = last; this.save(data); }
    return fresh;
  }
}

export class MemoryChannel extends BaseChannel {
  private data: Stored = { messages: [], read: {} };
  protected load(): Stored { return this.data; }
  protected save(data: Stored): void { this.data = data; }
}

export class FileChannel extends BaseChannel {
  constructor(private readonly path: string) { super(); }

  protected load(): Stored {
    if (!existsSync(this.path)) return { messages: [], read: {} };
    try {
      const data = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<Stored>;
      return { messages: Array.isArray(data.messages) ? data.messages : [], read: data.read ?? {} };
    } catch {
      // A file caught half-written by another agent: treat it as empty for this read.
      return { messages: [], read: {} };
    }
  }

  protected save(data: Stored): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(data, null, 2));
  }
}
