// A PHP `unserialize` for the value types that occur in AWBW replay files.
//
// Supported: N (null), b (bool), i (int), d (float, including INF/-INF/NAN), s (string),
// a (array) and O (object). String lengths in the format count bytes, so parsing works on the
// UTF-8 bytes, not on JS characters. Arrays whose keys are exactly 0..n-1 become JS arrays; other
// arrays become plain objects. Objects become plain objects (the PHP class name is dropped).

export type PhpValue = null | boolean | number | string | PhpValue[] | { [key: string]: PhpValue };

export class PhpParseError extends Error {}

/** Parses one serialized PHP value. Throws PhpParseError if the input is malformed or has trailing data. */
export function unserialize(input: string | Uint8Array): PhpValue {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const p = new Parser(buf);
  const v = p.value();
  if (p.pos !== buf.length) throw new PhpParseError('Trailing data at byte ' + p.pos + ' of ' + buf.length + '.');
  return v;
}

/** Parses one value from the start of the input and also returns how many bytes it used. */
export function unserializePrefix(input: Uint8Array, start = 0): { value: PhpValue; end: number } {
  const buf = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const p = new Parser(buf, start);
  const value = p.value();
  return { value, end: p.pos };
}

const COLON = 0x3a, SEMI = 0x3b, QUOTE = 0x22, LBRACE = 0x7b, RBRACE = 0x7d;

class Parser {
  constructor(private readonly buf: Buffer, public pos = 0) {}

  private fail(msg: string): never {
    throw new PhpParseError(msg + ' at byte ' + this.pos + '.');
  }

  private expect(byte: number): void {
    if (this.buf[this.pos] !== byte) this.fail('Expected "' + String.fromCharCode(byte) + '"');
    this.pos++;
  }

  /** Reads ASCII up to (not including) the terminator, and skips the terminator. */
  private until(term: number): string {
    const end = this.buf.indexOf(term, this.pos);
    if (end < 0) this.fail('Unterminated token');
    const s = this.buf.toString('latin1', this.pos, end);
    this.pos = end + 1;
    return s;
  }

  private int(term: number): number {
    const s = this.until(term);
    if (!/^[+-]?\d+$/.test(s)) this.fail('Bad integer "' + s + '"');
    return Number(s);
  }

  value(): PhpValue {
    const type = this.buf[this.pos];
    if (type === undefined) this.fail('Unexpected end of input');
    this.pos++;
    switch (String.fromCharCode(type)) {
      case 'N':
        this.expect(SEMI);
        return null;
      case 'b':
        this.expect(COLON);
        return this.int(SEMI) !== 0;
      case 'i':
        this.expect(COLON);
        return this.int(SEMI);
      case 'd': {
        this.expect(COLON);
        const s = this.until(SEMI);
        if (s === 'INF') return Infinity;
        if (s === '-INF') return -Infinity;
        if (s === 'NAN') return NaN;
        const n = Number(s);
        if (s === '' || Number.isNaN(n)) this.fail('Bad float "' + s + '"');
        return n;
      }
      case 's':
        this.expect(COLON);
        return this.str();
      case 'a': {
        this.expect(COLON);
        const n = this.int(COLON);
        this.expect(LBRACE);
        const out = this.entries(n);
        this.expect(RBRACE);
        return out;
      }
      case 'O': {
        this.expect(COLON);
        this.int(COLON);
        this.expect(QUOTE);
        this.until(QUOTE); // class name
        this.expect(COLON);
        const n = this.int(COLON);
        this.expect(LBRACE);
        const out = this.entries(n);
        this.expect(RBRACE);
        return Array.isArray(out) ? Object.assign({}, out) : out;
      }
      default:
        this.pos--;
        return this.fail('Unsupported type "' + String.fromCharCode(type) + '"');
    }
  }

  private str(): string {
    const len = this.int(COLON);
    this.expect(QUOTE);
    const end = this.pos + len;
    if (end > this.buf.length) this.fail('String runs past the end');
    const s = this.buf.toString('utf8', this.pos, end);
    this.pos = end;
    this.expect(QUOTE);
    this.expect(SEMI);
    return s;
  }

  private entries(n: number): PhpValue[] | { [key: string]: PhpValue } {
    const keys: (string | number)[] = [];
    const vals: PhpValue[] = [];
    let sequential = true;
    for (let k = 0; k < n; k++) {
      const key = this.value();
      if (typeof key !== 'string' && typeof key !== 'number') this.fail('Bad array key');
      // PHP object property names for private/protected members carry \0-delimited prefixes.
      const clean = typeof key === 'string' ? key.replace(/^\0[^\0]*\0/, '') : key;
      if (clean !== k) sequential = false;
      keys.push(clean);
      vals.push(this.value());
    }
    if (sequential) return vals;
    const obj: { [key: string]: PhpValue } = {};
    keys.forEach((k, i) => { obj[String(k)] = vals[i]; });
    return obj;
  }
}
