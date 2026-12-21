import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MAPS, T, UNIT, dispHp, finishMap, makeState, newGame } from '../src/engine';
import type { Rng } from '../src/engine';
import { nextAction } from '../src/bot/heuristic';
import {
  NO_USAGE, Session, TOOLS, anthropicProvider, botScript, buildSystemPrompt, callReply, createAgent, describeBoard, geminiProvider,
  loadSkills, openaiProvider, parseAgentConfig, playTurn, runTool, scriptedProvider,
} from '../src/agent';
import type { AnthropicLike, Fetch, ModelReply, Script } from '../src/agent';

const rngFrom = (seed: number): Rng => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const config = (extra: Record<string, unknown> = {}) => parseAgentConfig({ name: 'Tester', co: 'Andy', provider: 'scripted', ...extra });
// A stand-in for a credential. No real key appears in this repository.
const FAKE_KEY = ['not', 'a', 'real', 'credential'].join('-');
const say = (text: string): ModelReply => ({ text, toolCalls: [], usage: NO_USAGE, stop: 'end' });

/** A road with one of my tanks and infantry facing an enemy infantry, plus my base. */
function skirmish() {
  const tiles = [T.BASE, T.ROAD, T.ROAD, T.ROAD, T.CITY, T.ROAD];
  const map = finishMap(tiles.length, 1, tiles, [0, -1, -1, -1, -1, -1]);
  const unit = (at: number, type: string, owner: number) => ({ at, type: UNIT[type], owner, hp: 100, fuel: 50, moved: false });
  const state = makeState(map, { funds: [9000, 0], turn: 0, day: 4, cos: ['Andy', 'Max'],
    units: [unit(1, 'Tank', 0), unit(2, 'Infantry', 0), unit(5, 'Infantry', 1)] });
  return new Session(state, () => 0);
}

test('tools are well-formed for every provider', () => {
  const names = TOOLS.map(t => t.name);
  assert.equal(new Set(names).size, names.length);
  for (const t of TOOLS) {
    assert.ok(t.description.length > 20, t.name);
    assert.equal(t.parameters.type, 'object');
    assert.equal(t.parameters.additionalProperties, false);
    assert.deepEqual(t.parameters.required, Object.keys(t.parameters.properties), t.name + ': every property is required');
  }
});

test('the board is described with numbered units', () => {
  const session = skirmish();
  const text = describeBoard(session, 0);
  assert.match(text, /Day 4\. You are player 1, playing Andy/);
  assert.match(text, /funds 9000 \(income 1000 a turn\), power meter 0\.0 of 6 stars/);
  assert.match(text, /y=0 {2}B===C=/);
  assert.match(text, /#1 Tank \(1,0\) hp 10 fuel 50 ammo 9 - ready/);
  assert.match(text, /Enemy units \(1\):\n {2}#3 Infantry \(5,0\) hp 10/);
  assert.match(text, /Neutral properties \(1\): City \(4,0\)/);
});

test('unit_options shows reach, captures and attacks with damage both ways', async () => {
  const session = skirmish();
  const tank = (await runTool(session, 0, 'unit_options', { unit: 1 })).text;
  assert.match(tank, /#3 Infantry hp 10 at \(5,0\) on Road/);
  assert.match(tank, /from \(4,0\) on City: 75-84%, takes \d+(-\d+)?% back/);
  const infantry = (await runTool(session, 0, 'unit_options', { unit: 2 })).text;
  assert.match(infantry, /Can capture: City \(4,0\) \(neutral\)/);
  assert.match(infantry, /Can end its turn on \d+ tiles: y=0: x /);
  assert.ok((await runTool(session, 0, 'unit_options', { unit: 3 })).isError, 'an enemy unit');
  assert.ok((await runTool(session, 0, 'unit_options', { unit: 99 })).isError);
});

test('action tools change the game, and bad calls are refused with a reason', async () => {
  const session = skirmish(), s = session.state;
  const refuse = async (name: string, input: Record<string, unknown>, why: RegExp) => {
    const before = JSON.stringify(s.units);
    const out = await runTool(session, 0, name, input);
    assert.ok(out.isError, name + ' should be refused');
    assert.match(out.text, why);
    assert.equal(JSON.stringify(s.units), before, 'a refused call changes nothing');
  };
  await refuse('move', { unit: 1, x: 9, y: 0 }, /off the map/);
  await refuse('move', { unit: 1, x: 2, y: 0 }, /already a unit/);
  await refuse('move', { unit: 3, x: 4, y: 0 }, /not your unit/);
  await refuse('capture', { unit: 1, x: 4, y: 0 }, /Only Infantry and Mech/);
  await refuse('attack', { unit: 2, x: 3, y: 0, target: 3 }, /2 tiles from/);
  await refuse('attack', { unit: 1, x: 4, y: 0, target: 2 }, /your own unit/);
  await refuse('build', { x: 0, y: 0, unit_type: 'Bomber' }, /cannot be built there/);
  await refuse('build', { x: 0, y: 0, unit_type: 'Neotank' }, /costs 22000 and you have 9000/);
  await refuse('use_power', { kind: 'scop' }, /not ready/);
  await refuse('teleport', {}, /no tool called/);
  assert.ok((await runTool(session, 1, 'end_turn', {})).isError, 'not the other player\'s turn');

  const hit = await runTool(session, 0, 'attack', { unit: 1, x: 4, y: 0, target: 3 });
  assert.ok(!hit.isError, hit.text);
  assert.match(hit.text, /#1 Tank now hp 10; #3 now hp 3\./);
  assert.equal(session.tileOf(1), 4, 'the unit keeps its number after moving');
  await refuse('move', { unit: 1, x: 3, y: 0 }, /already acted/);
  assert.match((await runTool(session, 0, 'build', { x: 0, y: 0, unit_type: 'Tank' })).text, /Built Tank at \(0,0\) as #4\. Funds left: 2000\./);
  assert.ok((await runTool(session, 0, 'move', { unit: '2', x: '3', y: 0 })).text.includes('moved to (3,0)'), 'numbers sent as strings are accepted');
  const end = await runTool(session, 0, 'end_turn', {});
  assert.ok(end.ended);
  assert.equal(s.turn, 1);
});

test('a scripted agent plays whole games through the tools without a single rejected call', async () => {
  for (const [side, map] of [[0, MAPS[0]], [1, MAPS[1]]] as const) {
    const session = new Session(newGame(map, { cos: side === 0 ? ['Andy', 'Max'] : ['Max', 'Andy'] }), rngFrom(11));
    const agent = createAgent(config(), scriptedProvider(botScript(session)));
    const s = session.state;
    let turns = 0;
    while (s.winner === null && s.day <= 16) {
      if (s.turn !== side) { session.applyNow(nextAction(s, 'hard')); continue; }
      const report = await playTurn(agent, session);
      assert.notEqual(report.endedBy, 'fallback', report.reason);
      assert.equal(report.rejected, 0);
      turns++;
    }
    assert.ok(turns >= 10, 'several turns were played');
  }
});

test('the turn always finishes: errors, stalls, refusals and limits hand over to the built-in bot', async () => {
  const cases: [string, Script, RegExp, Record<string, unknown>?][] = [
    ['a failing request', () => { throw new Error('503 overloaded'); }, /request failed: 503 overloaded/],
    ['a model that only talks', () => say('I think I will wait.'), /stopped calling tools/],
    ['a refusal', () => ({ ...say(''), stop: 'refusal' }), /declined/],
    ['a truncated reply', () => ({ ...say('...'), stop: 'max_tokens' }), /ran out of output tokens/],
    ['endless looking', () => callReply('look'), /limit of 3 model requests/, { limits: { maxStepsPerTurn: 3 } }],
  ];
  for (const [label, script, reason, extra] of cases) {
    const session = skirmish();
    const report = await playTurn(createAgent(config(extra), scriptedProvider(script)), session);
    assert.equal(report.endedBy, 'fallback', label);
    assert.match(report.reason ?? '', reason, label);
    assert.ok(report.fallbackActions > 0, label);
    assert.equal(session.state.turn, 1, label + ': the turn was ended');
    assert.ok(session.state.units[1] === null || session.state.units[1]!.moved || session.state.units[4], label + ': the bot moved the army');
  }
});

test('a model that talks once is asked again and can carry on', async () => {
  const session = skirmish();
  const replies = [say('Let me think.'), callReply('capture', { unit: 2, x: 4, y: 0 }), callReply('end_turn')];
  const seen: string[] = [];
  const agent = createAgent(config(), scriptedProvider((input, step) => { seen.push(input.text ?? 'results'); return replies[step]; }));
  const report = await playTurn(agent, session);
  assert.equal(report.endedBy, 'model');
  assert.match(seen[1], /still open/);
  assert.equal(seen[2], 'results');
  assert.deepEqual(report.actions, ['capture {"unit":2,"x":4,"y":0}', 'end_turn {}']);
  assert.equal(session.state.capture[4], 10);
});

test('notes carry to the next turn, with news of what the enemy did', async () => {
  const session = skirmish();
  const briefings: string[] = [];
  const script: Script = (input, step) => {
    if (step === 0) briefings.push(input.text ?? '');
    return step === 0 ? callReply('note', { text: 'Take the city, then push east.' }) : callReply('end_turn');
  };
  const agent = createAgent(config(), scriptedProvider(script));
  await playTurn(agent, session);
  assert.equal(agent.note, 'Take the city, then push east.');
  session.applyNow({ type: 'unit', from: 5, to: 4, act: 'capture' });
  session.applyNow({ type: 'end' });
  await playTurn(agent, session);
  assert.match(briefings[0], /first turn; you have no note yet/);
  assert.match(briefings[1], /Your note from last turn:\nTake the city, then push east\./);
  assert.match(briefings[1], /Since your last turn:\n- P2 Infantry is capturing the City at \(4,0\)/);
});

test('once a game\'s token limit is spent the built-in bot plays alone', async () => {
  const session = skirmish();
  let requests = 0;
  const agent = createAgent(config({ limits: { maxTokensPerGame: 100 } }), scriptedProvider(() => { requests++; return callReply('end_turn'); }));
  agent.usage = { input: 90, output: 20, cachedInput: 0 };
  const report = await playTurn(agent, session);
  assert.equal(requests, 0, 'the model was not called');
  assert.match(report.reason ?? '', /token limit/);
  assert.equal(session.state.turn, 1);
});

test('winning mid-turn ends the turn cleanly', async () => {
  const session = skirmish();
  session.state.units[5]!.hp = 10;
  const agent = createAgent(config(), scriptedProvider(() => callReply('attack', { unit: 1, x: 4, y: 0, target: 3 })));
  const report = await playTurn(agent, session);
  assert.equal(report.endedBy, 'won');
  assert.equal(session.state.winner, 0);
  assert.equal(dispHp(session.state.units[4]!), 10);
});

test('Claude adapter: request shape, caching, and the conversation it sends back', async () => {
  const bodies: Record<string, unknown>[] = [];
  const reply = (content: unknown[], stop_reason: string) => ({
    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason, stop_sequence: null,
    usage: { input_tokens: 40, output_tokens: 25, cache_creation_input_tokens: 500, cache_read_input_tokens: 2000 },
  });
  const thinking = { type: 'thinking', thinking: '', signature: 'sig' };
  const use = { type: 'tool_use', id: 'toolu_1', name: 'look', input: {} };
  const queue = [reply([thinking, { type: 'text', text: 'Looking.' }, use], 'tool_use'), reply([{ type: 'text', text: 'Done.' }], 'end_turn')];
  const client = { beta: { messages: { create: async (body: unknown) => { bodies.push(JSON.parse(JSON.stringify(body))); return queue.shift(); } } } } as unknown as AnthropicLike;

  const convo = anthropicProvider('claude-opus-5-5', { client }).start({ system: 'RULES', tools: TOOLS, maxOutputTokens: 16000, effort: 'high' });
  const first = await convo.send({ text: 'Your turn.' });
  assert.deepEqual(first.toolCalls, [{ id: 'toolu_1', name: 'look', input: {} }]);
  assert.equal(first.text, 'Looking.');
  assert.equal(first.stop, 'tool_use');
  assert.deepEqual(first.usage, { input: 2540, output: 25, cachedInput: 2000 });
  const second = await convo.send({ toolResults: [{ id: 'toolu_1', name: 'look', text: 'BOARD' }] });
  assert.equal(second.stop, 'end');

  const [a, b] = bodies as any[];
  assert.equal(a.model, 'claude-opus-5-5');
  assert.equal(a.max_tokens, 16000);
  assert.deepEqual(a.system, [{ type: 'text', text: 'RULES', cache_control: { type: 'ephemeral' } }]);
  assert.deepEqual(a.thinking, { type: 'adaptive' });
  assert.deepEqual(a.output_config, { effort: 'high' });
  assert.equal(a.fallbacks, 'default');
  assert.deepEqual(a.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(a.tool_choice, undefined, 'tool use is never forced');
  assert.deepEqual(a.tools[0], { name: 'look', description: TOOLS[0].description, input_schema: TOOLS[0].parameters });
  assert.deepEqual(b.messages.map((m: any) => m.role), ['user', 'assistant', 'user']);
  assert.deepEqual(b.messages[1].content, [thinking, { type: 'text', text: 'Looking.' }, use], 'thinking blocks go back unchanged');
  assert.deepEqual(b.messages[2].content, [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'BOARD' }]);

  const haiku = anthropicProvider('claude-haiku-5-5', { client: { beta: { messages: { create: async (body: any) => { bodies.push(body); return reply([], 'end_turn'); } } } } as unknown as AnthropicLike });
  await haiku.start({ system: 'S', tools: [], maxOutputTokens: 100 }).send({ text: 'hi' });
  assert.equal((bodies[2] as any).fallbacks, undefined, 'no fallback where the model does not support one');
});

/** A fetch stand-in that records requests and returns queued JSON bodies. */
function fakeFetch(replies: unknown[], status = 200) {
  const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { ok: status < 300, status, text: async () => JSON.stringify(replies.shift() ?? {}) };
  };
  return { fetch, calls };
}

test('OpenAI adapter: Responses API shape, with the output replayed for stateless use', async () => {
  const reasoning = { type: 'reasoning', id: 'rs_1', encrypted_content: 'opaque' };
  const call = { type: 'function_call', id: 'fc_1', call_id: 'call_9', name: 'move', arguments: '{"unit":1,"x":3,"y":0}', status: 'completed' };
  const { fetch, calls } = fakeFetch([
    { status: 'completed', output: [reasoning, call], usage: { input_tokens: 900, output_tokens: 50, input_tokens_details: { cached_tokens: 600 } } },
    { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Moved.' }] }], usage: { input_tokens: 1000, output_tokens: 5 } },
    { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] },
  ]);
  const convo = openaiProvider('gpt-test', { apiKey: FAKE_KEY, fetch }).start({ system: 'RULES', tools: TOOLS, maxOutputTokens: 4000, effort: 'low' });
  const first = await convo.send({ text: 'Your turn.' });
  assert.deepEqual(first.toolCalls, [{ id: 'call_9', name: 'move', input: { unit: 1, x: 3, y: 0 } }]);
  assert.equal(first.stop, 'tool_use');
  assert.deepEqual(first.usage, { input: 900, output: 50, cachedInput: 600 });
  const second = await convo.send({ toolResults: [{ id: 'call_9', name: 'move', text: 'ok' }] });
  assert.equal(second.text, 'Moved.');
  assert.equal(second.stop, 'end');
  assert.equal((await convo.send({ text: 'more' })).stop, 'max_tokens');

  const [a, b] = calls;
  assert.equal(a.url, 'https://api.openai.com/v1/responses');
  assert.equal(a.headers.Authorization, 'Bearer ' + FAKE_KEY);
  assert.equal(a.body.instructions, undefined, 'instructions go in the input, where they are cached');
  assert.equal(a.body.store, false);
  assert.deepEqual(a.body.include, ['reasoning.encrypted_content']);
  assert.equal(a.body.max_output_tokens, 4000);
  assert.deepEqual(a.body.reasoning, { effort: 'low' });
  assert.deepEqual(a.body.tools[2], { type: 'function', name: 'move', description: TOOLS[2].description, parameters: TOOLS[2].parameters });
  const start = [{ role: 'developer', content: 'RULES' }, { role: 'user', content: 'Your turn.' }];
  assert.deepEqual(a.body.input, start);
  assert.deepEqual(b.body.input, [...start, reasoning, call, { type: 'function_call_output', call_id: 'call_9', output: 'ok' }]);

  const failing = fakeFetch([{ error: { message: 'bad key' } }], 401);
  await assert.rejects(openaiProvider('gpt-test', { apiKey: 'k', fetch: failing.fetch }).start({ system: '', tools: [], maxOutputTokens: 1 }).send({ text: 'x' }), /OpenAI API error 401/);
});

test('Gemini adapter: Interactions API shape, chained by interaction id', async () => {
  const { fetch, calls } = fakeFetch([
    { id: 'int_1', status: 'requires_action', steps: [{ type: 'thought', signature: 's' }, { type: 'function_call', id: 'fn_7', name: 'capture', arguments: { unit: 2, x: 4, y: 0 } }], usage: { total_input_tokens: 700, total_output_tokens: 30 } },
    { id: 'int_2', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Captured.' }] }] },
  ]);
  const convo = geminiProvider('gemini-test', { apiKey: FAKE_KEY, fetch }).start({ system: 'RULES', tools: TOOLS, maxOutputTokens: 4000, effort: 'high' });
  const first = await convo.send({ text: 'Your turn.' });
  assert.deepEqual(first.toolCalls, [{ id: 'fn_7', name: 'capture', input: { unit: 2, x: 4, y: 0 } }]);
  assert.equal(first.stop, 'tool_use');
  assert.deepEqual(first.usage, { input: 700, output: 30, cachedInput: 0 });
  const second = await convo.send({ toolResults: [{ id: 'fn_7', name: 'capture', text: 'ok' }] });
  assert.equal(second.text, 'Captured.');

  const [a, b] = calls;
  assert.equal(a.url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(a.headers['x-goog-api-key'], FAKE_KEY);
  assert.equal(a.body.system_instruction, 'RULES');
  assert.deepEqual(a.body.generation_config, { max_output_tokens: 4000, thinking_level: 'high' });
  assert.deepEqual(a.body.tools[0], { type: 'function', name: 'look', description: TOOLS[0].description, parameters: TOOLS[0].parameters });
  assert.deepEqual(a.body.input, [{ type: 'user_input', content: [{ type: 'text', text: 'Your turn.' }] }]);
  assert.equal(a.body.previous_interaction_id, undefined);
  assert.equal(b.body.previous_interaction_id, 'int_1');
  assert.deepEqual(b.body.input, [{ type: 'function_result', name: 'capture', call_id: 'fn_7', result: [{ type: 'text', text: 'ok' }] }]);
});

test('agent configs are checked, defaulted, and refuse secrets', () => {
  const c = parseAgentConfig({ name: ' Max ', co: 'Max', provider: 'openai', model: 'gpt-test' });
  assert.equal(c.name, 'Max');
  assert.deepEqual(c.skills, ['co', 'max']);
  assert.equal(c.fallback, 'hard');
  assert.equal(c.limits.maxStepsPerTurn, 30);
  assert.equal(parseAgentConfig({ name: 'A', co: 'Andy', provider: 'anthropic', limits: { maxStepsPerTurn: 5 } }).limits.maxStepsPerTurn, 5);
  const bad = (value: unknown, why: RegExp) => assert.throws(() => parseAgentConfig(value), why);
  bad({ co: 'Andy', provider: 'scripted' }, /"name" is required/);
  bad({ name: 'A', co: 'Sturm', provider: 'scripted' }, /"co" must be one of: Andy, Olaf, Max/);
  bad({ name: 'A', co: 'Andy', provider: 'llama' }, /"provider" must be one of/);
  bad({ name: 'A', co: 'Andy', provider: 'gemini' }, /"model" is required for gemini/);
  bad({ name: 'A', co: 'Andy', provider: 'scripted', limits: { maxTurns: 3 } }, /Unknown limit "maxTurns"/);
  bad({ name: 'A', co: 'Andy', provider: 'anthropic', apiKey: FAKE_KEY }, /secrets belong in your environment/);
});

test('skills are loaded into the instructions; missing ones are reported, not fatal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skills-'));
  mkdirSync(join(dir, 'co'));
  writeFileSync(join(dir, 'co', 'SKILL.md'), '---\nname: co\ndescription: General play.\n---\n# Playing well\nCapture early.\n');
  const skills = loadSkills(['co', 'andy', '../secrets'], dir);
  assert.deepEqual(skills.loaded, ['co']);
  assert.deepEqual(skills.missing, ['andy', '../secrets']);
  assert.equal(skills.text, '<skill name="co">\n# Playing well\nCapture early.\n</skill>');

  const agent = createAgent(config({ skills: ['co', 'andy'], personality: 'Patient.' }), scriptedProvider(() => callReply('end_turn')), { skillsDir: dir });
  assert.deepEqual(agent.missingSkills, ['andy']);
  assert.match(agent.system, /You are Tester/);
  assert.match(agent.system, /Hyper Repair \(CO power\) restores 2 HP/);
  assert.match(agent.system, /How you like to play: Patient\./);
  assert.match(agent.system, /Md\.Tank: cost 16000, move 5 \(treads\), direct, ammo 8/);
  assert.match(agent.system, /Capture early\./);
  assert.equal(buildSystemPrompt(config(), ''), buildSystemPrompt(config(), ''), 'the instructions are stable, so providers can cache them');
});

test('the skills in this repository load for every CO, with usable front matter', () => {
  for (const name of ['co', 'andy', 'olaf', 'max', 'teammates']) {
    const raw = readFileSync(join('skills', name, 'SKILL.md'), 'utf8');
    const front = /^---\n([\s\S]*?)\n---\n/.exec(raw.replace(/\r\n/g, '\n'));
    assert.ok(front, name + ' has front matter');
    assert.match(front[1], new RegExp('^name: ' + name + '$', 'm'));
    assert.match(front[1], /^description: .{80,}$/m, name + ' has a description that says when to use it');
  }
  for (const co of ['Andy', 'Olaf', 'Max']) {
    const agent = createAgent(config({ co }), scriptedProvider(() => callReply('end_turn')));
    assert.deepEqual(agent.missingSkills, [], co + ' finds its skills');
    assert.match(agent.system, /<skill name="co">/);
    assert.match(agent.system, new RegExp('<skill name="' + co.toLowerCase() + '">\\n# ' + co));
    assert.ok(!agent.system.includes('description:'), 'front matter is not sent to the model');
  }
  const team = createAgent(config({ skills: ['co', 'andy', 'teammates'] }), scriptedProvider(() => callReply('end_turn')));
  assert.match(team.system, /<skill name="teammates">/);
});
