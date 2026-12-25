import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseEnv } from 'node:util';
import { createApp, readEnvFile, writeEnvValue } from '../src/app/server';

const SECRET = ['not', 'a', 'real', 'value', '123'].join('-');

/** A project folder with one agent, one skill and a .env, and the app serving it. */
async function harness(password?: string) {
  const root = mkdtempSync(join(tmpdir(), 'command-post-'));
  mkdirSync(join(root, 'agents')); mkdirSync(join(root, 'skills', 'co'), { recursive: true });
  writeFileSync(join(root, 'agents', 'max.json'), JSON.stringify({ name: 'Max', co: 'Max', provider: 'openai', model: 'gpt-6-luna' }));
  writeFileSync(join(root, 'skills', 'co', 'SKILL.md'), '# The CO skill\n\nText.\n');
  writeFileSync(join(root, '.env'), '# keys\nOPENAI_API_KEY=' + SECRET + '\nOTHER=keep me\n');
  const launched: string[][] = [];
  let killed = 0;
  const app = createApp({ root, password, launch: args => {
    launched.push(args);
    const child = new EventEmitter() as EventEmitter & { kill(): boolean };
    child.kill = () => { killed++; child.emit('exit', null); return true; };
    return child as never;
  } });
  await new Promise<void>(done => app.listen(0, '127.0.0.1', done));
  const base = 'http://127.0.0.1:' + (app.address() as AddressInfo).port;
  let cookie = '';
  const call = async (path: string, method = 'GET', body?: unknown, fromApp = true) => {
    const res = await fetch(base + path, { method, headers: { ...(fromApp ? { 'X-Command-Post': '1' } : {}), ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  };
  const close = () => { app.close(); rmSync(root, { recursive: true, force: true }); };
  return { root, call, close, launched, killed: () => killed };
}

test('the app lists agents and says which secrets are set, without ever sending a value', async () => {
  const h = await harness();
  try {
    const state = await h.call('/api/state');
    assert.equal(state.status, 200);
    assert.equal(state.json.agents[0].name, 'Max');
    assert.deepEqual(state.json.agents[0].ready, { account: false, accountKey: 'MAX', modelKey: true, modelKeyName: 'OPENAI_API_KEY' });
    assert.ok(state.json.secrets.some((s: { name: string; set: boolean }) => s.name === 'OPENAI_API_KEY' && s.set));
    assert.ok(state.json.secrets.some((s: { name: string; set: boolean }) => s.name === 'AWBW_MAX_PASSWORD' && !s.set));
    assert.ok(!state.text.includes(SECRET), 'the key itself is nowhere in the response');
    assert.match((await h.call('/api/skills/co')).json.text, /The CO skill/);
  } finally { h.close(); }
});

test('secrets are written to .env, other lines are kept, and odd names and values are refused', async () => {
  const h = await harness();
  try {
    assert.equal((await h.call('/api/secrets', 'POST', { name: 'PATH', value: 'x' })).status, 400);
    assert.equal((await h.call('/api/secrets', 'POST', { name: 'AWBW_MAX_PASSWORD', value: 'two\nlines' })).status, 400);
    const saved = await h.call('/api/secrets', 'POST', { name: 'AWBW_MAX_PASSWORD', value: 'pa ss#word' });
    assert.deepEqual(saved.json, { ok: true, name: 'AWBW_MAX_PASSWORD', set: true });
    assert.ok(!saved.text.includes('pa ss'));
    const env = readEnvFile(join(h.root, '.env'));
    assert.equal(env.get('AWBW_MAX_PASSWORD'), 'pa ss#word');
    assert.equal(env.get('OPENAI_API_KEY'), SECRET);
    assert.equal(env.get('OTHER'), 'keep me');
    writeEnvValue(join(h.root, '.env'), 'OPENAI_API_KEY', 'replaced');
    assert.equal(readFileSync(join(h.root, '.env'), 'utf8').match(/OPENAI_API_KEY/g)!.length, 1, 'a name is replaced, not repeated');
  } finally { h.close(); }
});

test('a password reaches the agent exactly as it was typed, whatever characters it has', async () => {
  const h = await harness();
  const path = join(h.root, '.env'), name = 'AWBW_MAX_PASSWORD';
  // The agent process reads the file with Node's own reader, so that is the one that must agree.
  const asAgent = () => parseEnv(readFileSync(path, 'utf8'))[name];
  try {
    for (const value of ['plain', 'pa ss#word', 'qu"ote', "apos'trophe", 'back\\slash', 'c:\\new', 'both"and\'', 'tick`"', ' edges ', '"quoted"', 'a=b$c', '#start']) {
      assert.equal((await h.call('/api/secrets', 'POST', { name, value })).status, 200, value);
      assert.equal(asAgent(), value, 'the agent reads ' + value);
      assert.equal(readEnvFile(path).get(name), value, 'the app reads ' + value);
      assert.equal(readEnvFile(path).get('OTHER'), 'keep me', 'the other lines are untouched');
    }
    const refused = await h.call('/api/secrets', 'POST', { name, value: 'all"three\'kinds`' });
    assert.equal(refused.status, 400, 'a value the file cannot hold is refused, not mangled');
    assert.match(refused.json.error, /quote/);
    assert.equal(asAgent(), '#start', 'and the old one stays');
    await h.call('/api/secrets', 'POST', { name, value: '' });
    assert.equal(readEnvFile(path).get(name) || '', '', 'an empty value clears it');
  } finally { h.close(); }
});

test('an address that cannot be read is refused and the app keeps running', async () => {
  const h = await harness('open sesame');
  try {
    for (const path of ['/api/%ZZ', '/api/agents/%E0%A4%A', '//']) assert.equal((await h.call(path)).status, 400, path);
    assert.equal((await h.call('/')).status, 200, 'still running');
  } finally { h.close(); }
});

test('an agent can be saved only if its file is valid, and ids cannot leave the agents folder', async () => {
  const h = await harness();
  try {
    assert.equal((await h.call('/api/agents/olaf', 'PUT', { name: 'Olaf', co: 'Nobody', provider: 'openai' })).status, 400);
    assert.equal((await h.call('/api/agents/olaf', 'PUT', { name: 'Olaf', co: 'Olaf', provider: 'openai', apiKey: 'x' })).status, 400, 'a key in the file is refused');
    assert.equal((await h.call('/api/agents/' + encodeURIComponent('../olaf'), 'PUT', { name: 'Olaf', co: 'Olaf', provider: 'openai' })).status, 400);
    assert.match((await h.call('/api/agents/olaf', 'PUT', { name: 'Olaf', co: 'Olaf', provider: 'openai' })).json.error, /model/, 'the reason comes back in plain words');
    assert.equal((await h.call('/api/agents/olaf', 'PUT', { name: 'Olaf', co: 'Olaf', provider: 'openai', model: 'gpt-6-luna' })).status, 200);
    assert.equal(JSON.parse(readFileSync(join(h.root, 'agents', 'olaf.json'), 'utf8')).co, 'Olaf');
    assert.equal((await h.call('/api/agents/olaf', 'DELETE')).status, 200);
    assert.equal((await h.call('/' + encodeURIComponent('../server.ts'))).status, 404, 'only the app\'s own files are served');
  } finally { h.close(); }
});

test('an agent starts only when its account and key are in place, runs once, and can be stopped', async () => {
  const h = await harness();
  try {
    const early = await h.call('/api/agents/max/start', 'POST', { gameId: 1783000 });
    assert.equal(early.status, 409);
    assert.match(early.json.error, /AWBW_MAX_USERNAME/);
    await h.call('/api/secrets', 'POST', { name: 'AWBW_MAX_USERNAME', value: 'bot' });
    await h.call('/api/secrets', 'POST', { name: 'AWBW_MAX_PASSWORD', value: 'pw' });
    assert.equal((await h.call('/api/agents/max/start', 'POST', { gameId: 'abc' })).status, 400);
    const started = await h.call('/api/agents/max/start', 'POST', { gameId: 1783000 });
    assert.equal(started.status, 200);
    assert.deepEqual(h.launched[0].slice(1), ['--game', '1783000', '--poll', '120']);
    assert.ok(!h.launched[0].join(' ').includes('pw'), 'no secret is passed on the command line');
    assert.equal(started.json.agent.run.running, true);
    assert.equal((await h.call('/api/agents/max/start', 'POST', { gameId: 1783000 })).status, 409, 'not twice');
    await h.call('/api/agents/max/stop', 'POST', {});
    assert.equal(h.killed(), 1);
    assert.equal((await h.call('/api/state')).json.agents[0].run.running, false);
    assert.equal((await h.call('/api/agents/max/resign', 'POST', { gameId: 1783000 })).status, 200);
    assert.ok(h.launched[1].includes('--resign'));
  } finally { h.close(); }
});

test('with a password set, nothing is served to a visitor who has not signed in', async () => {
  const h = await harness('open sesame');
  try {
    assert.equal((await h.call('/api/state')).status, 401);
    assert.equal((await h.call('/api/login', 'POST', { password: 'wrong' })).status, 401);
    assert.equal((await h.call('/api/login', 'POST', { password: 'open sesame' }, false)).status, 403, 'a request that is not from the app is refused');
    assert.equal((await h.call('/api/login', 'POST', { password: 'open sesame' })).status, 200);
    assert.equal((await h.call('/api/state')).status, 200);
    assert.equal((await h.call('/api/secrets', 'POST', { name: 'GEMINI_API_KEY', value: 'x' }, false)).status, 403);
  } finally { h.close(); }
});
