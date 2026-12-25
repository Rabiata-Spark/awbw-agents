// A signed-in connection to AWBW for one bot account: sign in, read a game, send actions.
//
// AWBW has no public API. This uses the same pages and the same game socket as the site's own
// game page (see docs/awbw-protocol.md). It is deliberately slow: requests are spaced out, a game
// page is read once per turn, and one socket is held per game.
//
// The password is used once, to sign in, and is not kept. It is never logged.
import type { PageData, WireMessage } from './position';

/** A game page's variables, plus who is looking at it. */
export interface LivePage extends PageData {
  gameId: number;
  name: string;
  /** This account's player id in the game; 0 when the account is not a player in it. */
  viewerPId: number | string;
  /** Set once the game is over. */
  gameEndDate: string;
}

/** One declaration from the page's script, e.g. `let gameDay = 10;`. */
function declared(html: string, name: string): string | undefined {
  const m = new RegExp('^\\s*(?:let|const|var)\\s+' + name + '\\s*=\\s*(.*?);?\\s*$', 'm').exec(html);
  return m?.[1];
}

function json<T>(html: string, name: string): T {
  const text = declared(html, name);
  if (text === undefined) throw new Error('The game page has no "' + name + '". AWBW may have changed its page.');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('Could not read "' + name + '" from the game page. AWBW may have changed its page.');
  }
}

/** The game's name, from the title of its page; empty if the page is not a game's. */
export function gameTitle(html: string): string {
  return (/<title>\s*Game - (.*?) - AWBW\s*<\/title>/.exec(html)?.[1] ?? '').trim();
}

/** Reads the game variables out of a game page's HTML. */
export function parseGamePage(html: string): LivePage {
  if (declared(html, 'unitsInfo') === undefined) {
    throw new Error(/name=["']?password/i.test(html) && !/logout\.php/i.test(html)
      ? 'AWBW returned a sign-in page instead of the game.'
      : 'That does not look like an AWBW game page. Check the game id.');
  }
  const playersInfo = json<PageData['playersInfo']>(html, 'playersInfo');
  // The weather is written as a script object, not JSON, so only its code is picked out.
  const weatherAt = html.search(/(?:let|const|var)\s+gameWeather\s*=/);
  const weather = weatherAt < 0 ? null : /code:\s*["'](\w+)["']/.exec(html.slice(weatherAt, weatherAt + 300));
  return {
    gameId: json<number>(html, 'gameId'),
    name: gameTitle(html),
    maxX: json<number>(html, 'maxX'),
    maxY: json<number>(html, 'maxY'),
    playerKeys: Object.keys(playersInfo),
    playersInfo,
    unitsInfo: json<PageData['unitsInfo']>(html, 'unitsInfo'),
    buildingsInfo: json<PageData['buildingsInfo']>(html, 'buildingsInfo'),
    terrainInfo: json<PageData['terrainInfo']>(html, 'terrainInfo'),
    currentTurn: json<number>(html, 'currentTurn'),
    gameDay: json<number>(html, 'gameDay'),
    gameFog: json<string>(html, 'gameFog'),
    genericUnits: json<PageData['genericUnits']>(html, 'genericUnits'),
    banUnits: json<PageData['banUnits']>(html, 'banUnits'),
    labUnits: declared(html, 'labUnits') === undefined ? null : json<PageData['labUnits']>(html, 'labUnits'),
    gameWeather: weather ? { code: weather[1] } : null,
    viewerPId: json<number>(html, 'viewerPId'),
    gameEndDate: json<string>(html, 'gameEndDate'),
  };
}

/** What the AWBW server answered to an action: one entry per thing that happened. */
export type ServerReply = Record<string, unknown>[];

/** What a session needs from AWBW. Tests supply a stand-in. */
export interface AwbwConnection {
  readonly username: string;
  gamePage(gameId: number): Promise<LivePage>;
  /** Sends one action and resolves with the server's answer, or rejects with its error. */
  send(gameId: number, message: WireMessage): Promise<ServerReply>;
  close(): void;
}

const ORIGIN = 'https://awbw.amarriner.com';
const SOCKET = 'wss://awbw.amarriner.com/node/game/';
// Says plainly that this is an automated client. It names no person or project.
const AGENT = 'awbw-bot-client/0.1 (labelled automated account)';
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** The kinds of result the server sends back for each action it is sent. */
const ANSWERS: Record<string, string[]> = {
  Move: ['Move'], Build: ['Build'], Power: ['Power'],
  Capt: ['Capt', 'Move', 'GameOver'], Fire: ['Fire', 'Move', 'GameOver'],
  End: ['NextTurn', 'GameOver'], Resign: ['Resign', 'Elimination', 'GameOver'],
};

export class AwbwClient implements AwbwConnection {
  private cookies = new Map<string, string>();
  private lastRequest = 0;
  private socket: WebSocket | null = null;
  private socketGame = 0;

  private constructor(readonly username: string, private readonly minGapMs: number) {}

  /** Signs in. Rejects if AWBW does not accept the username and password. */
  static async signIn(username: string, password: string, options: { minGapMs?: number } = {}): Promise<AwbwClient> {
    const client = new AwbwClient(username, options.minGapMs ?? 1500);
    const body = new URLSearchParams({ username, password, url: '' });
    const res = await client.request('/login.php', { method: 'POST', body, redirect: 'manual' });
    await res.text();
    if (!client.cookies.size) throw new Error('AWBW did not start a session for "' + username + '".');
    // The surest sign of a session is that pages now show this account as signed in.
    const home = await (await client.request('/yourgames.php')).text();
    if (!/logout\.php/i.test(home)) throw new Error('AWBW did not accept the username or password for "' + username + '".');
    return client;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const wait = this.lastRequest + this.minGapMs - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastRequest = Date.now();
    const headers = new Headers(init.headers);
    headers.set('User-Agent', AGENT);
    if (this.cookies.size) headers.set('Cookie', this.cookieHeader());
    const res = await fetch(ORIGIN + path, { ...init, headers });
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    return res;
  }

  private cookieHeader(): string {
    return [...this.cookies].map(([k, v]) => k + '=' + v).join('; ');
  }

  async gamePage(gameId: number): Promise<LivePage> {
    const res = await this.request('/game.php?games_id=' + gameId);
    if (!res.ok) throw new Error('AWBW answered ' + res.status + ' for game ' + gameId + '.');
    return parseGamePage(await res.text());
  }

  /** A game's name. Unlike gamePage, this also works for a game that is still waiting for players. */
  async gameName(gameId: number): Promise<string> {
    return gameTitle(await (await this.request('/game.php?games_id=' + gameId)).text());
  }

  /** Whether AWBW shows this account as a bot/automated account. */
  async isMarkedAsBot(): Promise<boolean> {
    const html = await (await this.request('/profile.php?username=' + encodeURIComponent(this.username))).text();
    return /Automated Account/i.test(html);
  }

  /** The join form for a game: the countries still free, and the page itself. */
  async joinOptions(gameId: number): Promise<{ countries: { id: string; name: string }[]; html: string }> {
    const html = await (await this.request('/join.php?games_id=' + gameId)).text();
    const select = /<select[^>]*name=["']?countries_id["']?[^>]*>([\s\S]*?)<\/select>/i.exec(html)?.[1] ?? '';
    const countries = [...select.matchAll(/<option[^>]*value=["']?(\d+)["']?[^>]*>([^<]*)/gi)].map(m => ({ id: m[1], name: m[2].trim() }));
    return { countries, html };
  }

  /** Joins a game that is waiting for players, as the given CO. */
  async join(gameId: number, countryId: string, coId: number): Promise<void> {
    const body = new URLSearchParams({ games_id: String(gameId), countries_id: countryId, co_id: String(coId), JOIN: 'Join' });
    await (await this.request('/join.php', { method: 'POST', body })).text();
  }

  /** AWBW's id for each CO, by name. */
  async coIds(): Promise<Record<string, number>> {
    const data = await (await this.request('/api/calculator/calculator_new_load.php')).json() as { cos?: { co_name: string; co_id: string }[] };
    return Object.fromEntries((data.cos ?? []).map(c => [c.co_name, Number(c.co_id)]));
  }

  private openSocket(gameId: number): Promise<WebSocket> {
    if (this.socket && this.socketGame === gameId && this.socket.readyState === WebSocket.OPEN) return Promise.resolve(this.socket);
    this.close();
    return new Promise((resolve, reject) => {
      // Node's WebSocket accepts headers as a second argument, which the browser one does not.
      const Socket = WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => WebSocket;
      const socket = new Socket(SOCKET + gameId, { headers: { Cookie: this.cookieHeader(), Origin: ORIGIN, 'User-Agent': AGENT } });
      socket.onopen = () => { this.socket = socket; this.socketGame = gameId; resolve(socket); };
      socket.onerror = () => reject(new Error('Could not open the game connection to AWBW.'));
    });
  }

  async send(gameId: number, message: WireMessage): Promise<ServerReply> {
    const wait = this.lastRequest + this.minGapMs - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastRequest = Date.now();
    const socket = await this.openSocket(gameId);
    return new Promise<ServerReply>((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error('AWBW did not answer the action within 20 seconds.')); }, 20000);
      const cleanup = () => { clearTimeout(timer); socket.onmessage = null; socket.onclose = null; };
      socket.onclose = () => { cleanup(); reject(new Error('The game connection closed before AWBW answered.')); };
      socket.onmessage = event => {
        let data: unknown;
        try { data = JSON.parse(String(event.data)); } catch { return; }
        if (!data || typeof data !== 'object') return;
        const reply = data as Record<string, unknown>;
        if (reply.err) { cleanup(); reject(new Error('AWBW refused the action: ' + String(reply.message ?? 'no reason given'))); return; }
        // The server also sends notices to everyone in the game (who is watching, a paused timer,
        // notifications). Only a message that carries the result of this action ends the wait.
        const results = Object.values(reply).filter((v): v is Record<string, unknown> => !!v && typeof v === 'object' && 'action' in v);
        const wanted = ANSWERS[message.action] ?? [message.action];
        if (!results.some(e => wanted.includes(String(e.action)))) return;
        cleanup();
        resolve(results);
      };
      socket.send(JSON.stringify(message));
    });
  }

  close(): void {
    try { this.socket?.close(); } catch { /* already closed */ }
    this.socket = null;
  }
}
