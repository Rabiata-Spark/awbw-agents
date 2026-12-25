// Command Post: a small web app for running agents. It lists the agents in agents/, lets you
// edit them, start and stop them in a game on AWBW, and watch what they do and what it costs.
//
//   npm run app                      on this computer only, at http://127.0.0.1:4780
//   APP_PASSWORD=... HOST=0.0.0.0 npm run app     on a server, behind a password
//
// It never sends a secret to the browser. Keys and account passwords can be set from the app,
// are written to .env, and from then on only "set" or "not set" is shown.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { CO_NAMES } from '../engine';
import { agentConfigProblem, parseAgentConfig } from '../agent/config';

export interface AppOptions {
  /** The project folder: agents/, skills/, .env and .agent-state/ live here. */
  root: string;
  /** Required to listen anywhere but this computer. */
  password?: string;
  /** Starts an agent process. Tests replace it. */
  launch?: (args: string[], logFile: string) => ChildProcess;
}

interface Run { agent: string; gameId: number; mode: 'play' | 'resign' | 'join'; startedAt: string; child?: ChildProcess; exit?: number | null; endedAt?: string }

const SECRET_NAME = /^(OPENAI_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|AWBW_[A-Z0-9]+(?:_[A-Z0-9]+)*_(USERNAME|PASSWORD))$/;
const AGENT_ID = /^[a-z0-9][a-z0-9._-]{0,40}$/;
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const accountKey = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]+/g, '_');

/**
 * Reads .env as name -> value without putting anything into this process's environment. It uses
 * Node's own reader, the same one the agent processes load the file with, so both see one value.
 */
export function readEnvFile(path: string): Map<string, string> {
  return new Map(existsSync(path) ? Object.entries(parseEnv(readFileSync(path, 'utf8'))).map(([k, v]) => [k, v ?? '']) : []);
}

/**
 * How a value is written in .env, or null if the file cannot hold it. The format has no way to
 * escape a quote, so the value goes between whichever quotes it does not contain, and each form
 * is read back to make sure that nothing changes on the way.
 */
export function envValue(value: string): string | null {
  if (/^[^\s#"'`\\]*$/.test(value)) return value;
  for (const quote of ["'", '`', '"']) {
    const text = quote + value + quote;
    if (!value.includes(quote) && parseEnv('V=' + text).V === value) return text;
  }
  return null;
}

/** Sets one name in .env, keeping every other line as it is. An empty value clears it. */
export function writeEnvValue(path: string, name: string, value: string): void {
  const safe = envValue(value);
  if (safe === null) throw new Error('.env cannot hold that value for ' + name + '.');
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/) : [];
  const at = lines.findIndex(l => new RegExp('^\\s*' + name + '\\s*=').test(l));
  if (at >= 0) lines[at] = name + '=' + safe; else { if (lines.length && lines[lines.length - 1] !== '') lines.push(''); lines.push(name + '=' + safe); }
  writeFileSync(path, lines.join('\n').replace(/\n*$/, '\n'), { mode: 0o600 });
}

export function createApp(options: AppOptions): Server & { runs: Map<string, Run> } {
  const root = resolve(options.root);
  const dirs = { agents: join(root, 'agents'), skills: join(root, 'skills'), state: join(root, '.agent-state'), logs: join(root, '.agent-state', 'logs'), public: join(import.meta.dirname, 'public') };
  const envPath = join(root, '.env');
  const signingKey = randomBytes(32);
  const runs = new Map<string, Run>();
  const prices = JSON.parse(readFileSync(join(import.meta.dirname, 'prices.json'), 'utf8')) as { note: string; models: Record<string, number[]> };

  const launch = options.launch ?? ((args: string[], logFile: string) => {
    const child = spawn(process.execPath, ['--import', 'tsx', join('src', 'cli', 'play.ts'), ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    const write = (chunk: Buffer) => appendFileSync(logFile, chunk);
    child.stdout?.on('data', write); child.stderr?.on('data', write);
    return child;
  });

  // ---- sessions -------------------------------------------------------------------------
  const sign = (expires: number) => expires + '.' + createHmac('sha256', signingKey).update(String(expires)).digest('hex');
  const signedIn = (req: IncomingMessage): boolean => {
    if (!options.password) return true;
    const token = /(?:^|;\s*)cp_session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
    const expires = Number(token.split('.')[0]);
    if (!expires || expires < Date.now()) return false;
    const want = Buffer.from(sign(expires)), got = Buffer.from(token);
    return want.length === got.length && timingSafeEqual(want, got);
  };
  // The password is compared through a slow, salted key derivation, so a guess costs real time
  // and the comparison leaks nothing through its timing.
  const salt = randomBytes(16);
  const expected = options.password ? scryptSync(options.password, salt, 32) : null;
  const passwordMatches = (given: string): boolean => expected !== null && timingSafeEqual(scryptSync(given, salt, 32), expected);
  let failedLogins = 0, lockedUntil = 0;

  // ---- reading the project ----------------------------------------------------------------
  const readJson = <T>(path: string): T | null => { try { return JSON.parse(readFileSync(path, 'utf8')) as T; } catch { return null; } };
  const agentIds = (): string[] => (existsSync(dirs.agents) ? readdirSync(dirs.agents) : [])
    .filter(f => f.endsWith('.json') && !f.includes('.example.') && AGENT_ID.test(f.slice(0, -5))).map(f => f.slice(0, -5)).sort();
  const skillNames = (): string[] => (existsSync(dirs.skills) ? readdirSync(dirs.skills) : []).filter(d => existsSync(join(dirs.skills, d, 'SKILL.md'))).sort();
  type Tokens = { input?: number; output?: number; cachedInput?: number };
  const priced = (model: string | undefined, usage: Tokens | undefined): number | null => {
    const p = model ? prices.models[model] : undefined;
    if (!p || !usage) return null;
    const cached = usage.cachedInput ?? 0;
    return (((usage.input ?? 0) - cached) * p[0] + cached * p[1] + (usage.output ?? 0) * p[2]) / 1e6;
  };
  /** An estimate of what a game has cost. Tokens are priced by the model that used them. */
  const cost = (model: string | undefined, state: { usage?: Tokens; usageByModel?: Record<string, Tokens> } | null | undefined): number | null => {
    const split = state?.usageByModel;
    if (!split || !Object.keys(split).length) return priced(model, state?.usage);
    let total = 0;
    for (const [name, usage] of Object.entries(split)) { const part = priced(name, usage); if (part === null) return null; total += part; }
    return total;
  };

  function describeAgent(id: string) {
    const raw = readJson<Record<string, unknown>>(join(dirs.agents, id + '.json'));
    const problem = agentConfigProblem(raw) ?? '';
    const config = problem ? null : parseAgentConfig(raw);
    const env = readEnvFile(envPath);
    const key = config ? accountKey(config.account ?? config.name) : '';
    const providerKey = config ? ({ openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY', scripted: '' } as Record<string, string>)[config.provider] : '';
    const run = runs.get(id);
    // The games this agent has state for, newest first.
    const files = config && existsSync(dirs.state) ? readdirSync(dirs.state).filter(f => new RegExp('^' + slug(config!.name) + '-\\d+\\.json$').test(f)) : [];
    const games = files.map(f => {
      const gameId = Number(/-(\d+)\.json$/.exec(f)![1]);
      const st = readJson<{ usage?: { input: number; output: number; cachedInput: number }; usageByModel?: Record<string, Tokens>; status?: string; day?: number; updated?: string }>(join(dirs.state, f));
      // Which army the agent is in that game, for its colour.
      const army = readJson<{ me?: number }>(join(dirs.state, f.replace(/\.json$/, '.board.json')))?.me ?? null;
      return { gameId, army, usage: st?.usage ?? null, status: st?.status ?? null, day: st?.day ?? null, updated: st?.updated ?? statSync(join(dirs.state, f)).mtime.toISOString(), cost: cost(config!.model, st) };
    }).sort((a, b) => (a.updated < b.updated ? 1 : -1));
    return {
      id, problem, config: raw,
      name: config?.name ?? id, co: config?.co ?? '', provider: config?.provider ?? '', model: config?.model ?? '',
      ready: { account: !!(env.get('AWBW_' + key + '_USERNAME') && env.get('AWBW_' + key + '_PASSWORD')), accountKey: key, modelKey: !providerKey || !!env.get(providerKey), modelKeyName: providerKey },
      run: run ? { gameId: run.gameId, mode: run.mode, startedAt: run.startedAt, running: !run.endedAt, exit: run.exit ?? null, endedAt: run.endedAt ?? null } : null,
      games,
    };
  }

  function start(id: string, gameId: number, mode: Run['mode']): string | null {
    const current = runs.get(id);
    if (current && !current.endedAt) return 'This agent is already running in game ' + current.gameId + '. Stop it first.';
    const agent = describeAgent(id);
    if (agent.problem) return 'The agent file has a problem: ' + agent.problem;
    if (!agent.ready.account) return 'Add the AWBW account for this agent first (AWBW_' + agent.ready.accountKey + '_USERNAME and _PASSWORD).';
    if (mode === 'play' && !agent.ready.modelKey) return 'Add the model key first (' + agent.ready.modelKeyName + ').';
    mkdirSync(dirs.logs, { recursive: true });
    const logFile = join(dirs.logs, slug(agent.name) + '-' + gameId + '.log');
    const args = [join('agents', id + '.json'), '--game', String(gameId), '--poll', mode === 'resign' ? '60' : '120'];
    if (mode !== 'play') args.push('--' + mode);
    const run: Run = { agent: id, gameId, mode, startedAt: new Date().toISOString() };
    run.child = launch(args, logFile);
    run.child.on('exit', code => { run.exit = code; run.endedAt = new Date().toISOString(); run.child = undefined; });
    runs.set(id, run);
    return null;
  }

  // ---- http -------------------------------------------------------------------------------
  const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(JSON.stringify(body));
  };
  const readBody = (req: IncomingMessage) => new Promise<Record<string, unknown>>((done, fail) => {
    let text = '';
    req.on('data', c => { text += c; if (text.length > 200_000) { fail(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { done(text ? JSON.parse(text) as Record<string, unknown> : {}); } catch { fail(new Error('not JSON')); } });
  });

  async function api(req: IncomingMessage, res: ServerResponse, path: string[], query: URLSearchParams): Promise<void> {
    const method = req.method ?? 'GET';
    // A browser will not let another site send this header, so a request that carries it came from this app.
    if (method !== 'GET' && req.headers['x-command-post'] !== '1') return send(res, 403, { error: 'Requests must come from the app.' });

    if (path[0] === 'login' && method === 'POST') {
      if (Date.now() < lockedUntil) return send(res, 429, { error: 'Too many wrong passwords. Wait a minute and try again.' });
      const body = await readBody(req);
      if (!options.password || !passwordMatches(String(body.password ?? ''))) {
        if (++failedLogins >= 5) { lockedUntil = Date.now() + 60_000; failedLogins = 0; }
        return send(res, 401, { error: 'That password is not right.' });
      }
      failedLogins = 0;
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      return send(res, 200, { ok: true }, { 'Set-Cookie': 'cp_session=' + sign(Date.now() + 12 * 3600_000) + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200' + secure });
    }
    if (!signedIn(req)) return send(res, 401, { error: 'Sign in first.', needsPassword: true });

    if (path[0] === 'state' && method === 'GET') {
      const env = readEnvFile(envPath);
      const names = new Set<string>(['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY']);
      const agents = agentIds().map(describeAgent);
      for (const a of agents) if (a.ready.accountKey) { names.add('AWBW_' + a.ready.accountKey + '_USERNAME'); names.add('AWBW_' + a.ready.accountKey + '_PASSWORD'); }
      for (const n of env.keys()) if (SECRET_NAME.test(n)) names.add(n);
      return send(res, 200, {
        agents, cos: CO_NAMES, skills: skillNames(), prices,
        secrets: [...names].sort().map(name => ({ name, set: !!env.get(name) })),
      });
    }
    if (path[0] === 'skills' && path[1] && method === 'GET') {
      if (!skillNames().includes(path[1])) return send(res, 404, { error: 'No such skill.' });
      return send(res, 200, { name: path[1], text: readFileSync(join(dirs.skills, path[1], 'SKILL.md'), 'utf8') });
    }
    if (path[0] === 'secrets' && method === 'POST') {
      const body = await readBody(req), name = String(body.name ?? ''), value = String(body.value ?? '');
      if (!SECRET_NAME.test(name)) return send(res, 400, { error: 'That is not a name this app can store.' });
      if (/[\r\n]/.test(value) || value.length > 500) return send(res, 400, { error: 'The value must be one line of at most 500 characters.' });
      if (envValue(value) === null) return send(res, 400, { error: 'The .env file cannot hold this value because of the mix of quote marks in it (\' " `). Choose one with fewer kinds.' });
      writeEnvValue(envPath, name, value);
      return send(res, 200, { ok: true, name, set: !!value });
    }
    if (path[0] === 'agents' && path[1]) {
      const id = path[1];
      if (!AGENT_ID.test(id)) return send(res, 400, { error: 'An agent id is lower-case letters, digits, dots and dashes.' });
      const file = join(dirs.agents, id + '.json');
      if (!path[2] && method === 'PUT') {
        const body = await readBody(req);
        const problem = agentConfigProblem(body);
        if (problem) return send(res, 400, { error: problem });
        mkdirSync(dirs.agents, { recursive: true });
        writeFileSync(file, JSON.stringify(body, null, 2) + '\n');
        return send(res, 200, { ok: true, agent: describeAgent(id) });
      }
      if (!existsSync(file)) return send(res, 404, { error: 'No such agent.' });
      if (!path[2] && method === 'DELETE') {
        if (runs.get(id) && !runs.get(id)!.endedAt) return send(res, 409, { error: 'Stop the agent before removing it.' });
        rmSync(file); runs.delete(id);
        return send(res, 200, { ok: true });
      }
      if ((path[2] === 'start' || path[2] === 'resign' || path[2] === 'join') && method === 'POST') {
        const gameId = Number((await readBody(req)).gameId);
        if (!Number.isInteger(gameId) || gameId <= 0) return send(res, 400, { error: 'Give the AWBW game number, for example 1783000.' });
        const error = start(id, gameId, path[2] === 'start' ? 'play' : path[2]);
        return error ? send(res, 409, { error }) : send(res, 200, { ok: true, agent: describeAgent(id) });
      }
      if (path[2] === 'stop' && method === 'POST') {
        const run = runs.get(id);
        if (run?.child) run.child.kill();
        return send(res, 200, { ok: true });
      }
      if (path[2] === 'game' && method === 'GET') {
        const agent = describeAgent(id), gameId = Number(query.get('game'));
        if (!Number.isInteger(gameId) || gameId <= 0) return send(res, 400, { error: 'Which game?' });
        const base = join(dirs.state, slug(agent.name) + '-' + gameId);
        const state = readJson<Record<string, unknown>>(base + '.json') ?? {};
        const board = readJson<{ team?: number[]; me?: number }>(base + '.board.json');
        const team = board?.team && board.me !== undefined ? board.team[board.me] : null;
        const mail = team === null ? null : readJson<{ messages?: unknown[] }>(join(dirs.state, 'team-' + gameId + '-' + team + '.json'));
        const logFile = join(dirs.logs, slug(agent.name) + '-' + gameId + '.log');
        const log = existsSync(logFile) ? readFileSync(logFile, 'utf8').split(/\r?\n/).filter(Boolean).slice(-200) : [];
        return send(res, 200, { gameId, note: state.note ?? '', usage: state.usage ?? null, turns: state.turns ?? [], status: state.status ?? null, cost: cost(agent.model, state as never), board, messages: mail?.messages ?? [], log });
      }
    }
    return send(res, 404, { error: 'Not found.' });
  }

  const server = createServer((req, res) => {
    // Anyone can send a malformed address, signed in or not. It must not take the app down.
    let url: URL, apiPath: string[] | null;
    try {
      url = new URL(req.url ?? '/', 'http://x');
      apiPath = url.pathname.startsWith('/api/') ? url.pathname.slice(5).split('/').filter(Boolean).map(decodeURIComponent) : null;
    } catch {
      return send(res, 400, { error: 'That address could not be read.' });
    }
    if (apiPath) {
      api(req, res, apiPath, url.searchParams)
        // The reason stays in the server's own log; the visitor gets a plain sentence.
        .catch(e => { console.error('Request failed:', e); send(res, 400, { error: 'That request could not be read. It may be too large or not valid JSON.' }); });
      return;
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = resolve(dirs.public, name);
    if (!file.startsWith(dirs.public) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:",
    });
    res.end(readFileSync(file));
  });
  server.on('close', () => { for (const run of runs.values()) run.child?.kill(); });
  return Object.assign(server, { runs });
}

// Started directly: npm run app
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const root = process.cwd();
  const env = readEnvFile(join(root, '.env'));
  const password = process.env.APP_PASSWORD || env.get('APP_PASSWORD') || undefined;
  const host = process.env.HOST || '127.0.0.1', port = Number(process.env.PORT) || 4780;
  const local = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!local && !password) {
    console.error('Refusing to listen on ' + host + ' without a password. Set APP_PASSWORD, or leave HOST unset to use the app on this computer only.');
    process.exit(1);
  }
  createApp({ root, password }).listen(port, host, () => {
    console.log('Command Post is running at http://' + (local ? '127.0.0.1' : host) + ':' + port + (password ? ' (password required)' : ' (this computer only, no password)'));
  });
}
