// Command Post, browser side. Plain JavaScript, no build step.
'use strict';

const ARMY = ['#e0602a', '#2d69d6', '#2e9150', '#c98f0a', '#8a4fc7', '#1f9aa3', '#c2417e', '#6b7a2a'];
const GROUND = { Plain: '#d3e2bd', Mountain: '#a99f8b', Wood: '#7fb08a', River: '#8fc4da', Road: '#dcd6c8', Sea: '#a3cbdd', Shoal: '#e6ddb6', Reef: '#6faac5', Pipe: '#6c7780', Silo: '#b9b9b9' };
const PROPERTY = { City: 'C', Base: 'B', Airport: 'A', Port: 'P', HQ: 'H', 'Com Tower': 'T', Lab: 'L' };

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v; else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v); else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) node.append(kid);
  return node;
};
const money = n => (n == null ? 'price unknown' : '$' + (n < 10 ? n.toFixed(2) : n.toFixed(0)));
const count = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));

let state = null, selected = null, selectedSkill = null, view = 'agents', pane = 'log', game = null, gameFor = '';

async function api(path, method = 'GET', body) {
  const res = await fetch('/api/' + path, { method, headers: body ? { 'Content-Type': 'application/json', 'X-Command-Post': '1' } : { 'X-Command-Post': '1' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.needsPassword) { askPassword(); throw new Error('Sign in first.'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong (' + res.status + ').');
  return data;
}

// ---- signing in -------------------------------------------------------------------------
function askPassword() { if (!$('gate').open) $('gate').showModal(); }
$('gate-form').addEventListener('submit', async event => {
  event.preventDefault();
  try { await api('login', 'POST', { password: event.target.password.value }); $('gate').close(); event.target.reset(); $('gate-error').textContent = ''; refresh(); }
  catch (e) { $('gate-error').textContent = e.message; }
});
$('gate').addEventListener('cancel', event => event.preventDefault());

// ---- views ------------------------------------------------------------------------------
document.querySelectorAll('.views button').forEach(button => button.addEventListener('click', () => {
  view = button.dataset.view;
  document.querySelectorAll('.views button').forEach(b => b.toggleAttribute('aria-current', false));
  button.setAttribute('aria-current', 'page');
  for (const name of ['agents', 'skills', 'keys']) $('view-' + name).hidden = name !== view;
  render();
}));

async function refresh() {
  try { state = await api('state'); } catch { return; }
  if (!selected || !state.agents.some(a => a.id === selected)) selected = state.agents[0]?.id ?? null;
  await loadGame();
  render();
}

function currentGame(agent) { return agent.run?.gameId ?? agent.games[0]?.gameId ?? null; }

async function loadGame() {
  const agent = state?.agents.find(a => a.id === selected), gameId = agent ? currentGame(agent) : null;
  if (!agent || !gameId) { game = null; gameFor = ''; return; }
  try { game = await api('agents/' + agent.id + '/game?game=' + gameId); gameFor = agent.id + ':' + gameId; } catch { game = null; }
}

function render() {
  if (!state) return;
  const total = state.agents.reduce((sum, a) => sum + a.games.reduce((s, g) => s + (g.cost ?? 0), 0), 0);
  $('spend').textContent = 'Spent so far, estimated: ' + money(total);
  if (view === 'agents') { renderRoster(); renderField(); }
  if (view === 'skills') renderSkills();
  if (view === 'keys') renderKeys();
}

// ---- the roster -------------------------------------------------------------------------
function statusOf(agent) {
  if (agent.problem) return 'Needs fixing';
  if (agent.run?.running) return agent.run.mode === 'resign' ? 'Resigning from game ' + agent.run.gameId : agent.run.mode === 'join' ? 'Joining game ' + agent.run.gameId : (agent.games.find(g => g.gameId === agent.run.gameId)?.status ?? 'Starting') + ' · game ' + agent.run.gameId;
  if (agent.run && agent.run.exit) return 'Stopped with an error';
  return agent.games.length ? 'Idle · last in game ' + agent.games[0].gameId : 'Not in a game yet';
}

function chit(agent, index) {
  const playing = !!agent.run?.running && /^Playing/.test(agent.games.find(g => g.gameId === agent.run.gameId)?.status ?? '');
  const box = el('span', { class: 'chit' + (playing ? ' playing' : ''), 'aria-hidden': 'true' }, el('b', { text: (agent.co || agent.name).slice(0, 2) }), el('i', { text: agent.run?.running ? 'IN PLAY' : 'RESERVE' }));
  box.style.setProperty('--army', armyOf(agent, index));
  return box;
}
// An agent wears its army's colour once it has a game; before that, its place in the tray decides.
function armyOf(agent, index) {
  const army = agent.games.find(g => g.gameId === currentGame(agent))?.army;
  return ARMY[(army ?? index) % ARMY.length];
}

function renderRoster() {
  const list = $('roster');
  list.replaceChildren(...state.agents.map((agent, index) => el('li', {}, el('button', {
    type: 'button', class: 'chit-row', 'aria-current': agent.id === selected ? 'true' : false,
    onclick: async () => { selected = agent.id; pane = 'log'; await loadGame(); render(); },
  }, chit(agent, index), el('span', {}, el('div', { class: 'chit-name', text: agent.name }), el('div', { class: 'chit-meta', text: (agent.model || agent.provider || 'no model') + ' · ' + statusOf(agent) }))))));
  if (!state.agents.length) list.replaceChildren(el('li', { class: 'empty', text: 'No agents yet. Add one to put a commander in the field.' }));
}

// ---- the selected agent -----------------------------------------------------------------
function renderField() {
  const field = $('field'), agent = state.agents.find(a => a.id === selected);
  if (!agent) { field.replaceChildren(el('h2', { text: 'No agent selected' }), el('p', { class: 'empty', text: 'Add an agent, give it an AWBW bot account and a model key, then send it into a game.' })); return; }
  const running = !!agent.run?.running, gameId = currentGame(agent);
  const kids = [
    el('div', { class: 'field-head' }, el('h2', { text: agent.name }), el('span', { class: 'status', text: [agent.co && 'plays ' + agent.co, agent.model, statusOf(agent)].filter(Boolean).join(' · ') }),
      el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'ghost', text: 'Edit agent', onclick: () => openEditor(agent) })),
  ];
  if (agent.problem) kids.push(el('p', { class: 'warn', text: 'This agent\'s file cannot be read: ' + agent.problem }));
  if (!agent.ready.account) kids.push(el('p', { class: 'warn', text: 'No AWBW account yet. Under "Keys and accounts", set AWBW_' + agent.ready.accountKey + '_USERNAME and AWBW_' + agent.ready.accountKey + '_PASSWORD.' }));
  if (!agent.ready.modelKey) kids.push(el('p', { class: 'warn', text: 'No model key yet. Under "Keys and accounts", set ' + agent.ready.modelKeyName + '.' }));
  if (agent.run && !running && agent.run.exit) kids.push(el('p', { class: 'warn', text: 'It stopped with an error. The last lines of the signal log say why.' }));

  // Orders: the game number and what to do there.
  const input = el('input', { name: 'game', inputmode: 'numeric', placeholder: '1783000', value: gameId ?? '', disabled: running });
  const order = (label, action, cls, confirmText) => el('button', { type: 'button', class: cls, text: label, disabled: running && action !== 'stop', onclick: async () => {
    if (confirmText && !window.confirm(confirmText)) return;
    try { await api('agents/' + agent.id + '/' + action, 'POST', { gameId: Number(input.value) }); await refresh(); } catch (e) { window.alert(e.message); }
  } });
  kids.push(el('div', { class: 'orders' }, el('label', {}, 'AWBW game number', input),
    running ? order('Stop', 'stop', 'primary') : order('Start playing', 'start', 'primary'),
    order('Join game', 'join', 'ghost'),
    order('Resign', 'resign', 'danger', agent.name + ' will resign from this game on its next turn. This cannot be undone. Resign?')));

  if (!game || gameFor !== agent.id + ':' + gameId) {
    kids.push(el('p', { class: 'empty', text: 'Nothing to show yet. Create or pick a casual game on AWBW, join it with this agent\'s bot account, and start playing: the board appears here once the agent has read it.' }));
    field.replaceChildren(...kids); return;
  }
  const canvas = el('canvas', { role: 'img', 'aria-label': 'The board as ' + agent.name + ' sees it' });
  const board = game.board;
  const tableKids = board ? [el('div', { class: 'map-table' }, canvas), el('p', { class: 'map-caption', text: (board.name || 'Game ' + gameId) + ' · day ' + board.day + ' · player ' + (board.turn + 1) + ' to move' + (board.fog ? ' · fog: only what this agent\'s team can see' : '') })] : [el('p', { class: 'empty', text: 'The board appears after the agent\'s first look at the game.' })];
  const tabs = [['log', 'Signal log'], ['mail', 'Dispatches'], ['note', 'Note'], ['spend', 'Spend']];
  const side = el('div', {}, el('div', { class: 'tabs', role: 'tablist' }, tabs.map(([key, label]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(pane === key), text: label, onclick: () => { pane = key; renderField(); } }))), el('div', { class: 'pane', role: 'tabpanel' }, paneBody(agent)));
  kids.push(el('div', { class: 'table-and-side' }, el('div', {}, tableKids), side));
  field.replaceChildren(...kids);
  if (board) drawBoard(canvas, board);
}

function paneBody(agent) {
  if (pane === 'log') return game.log.length ? el('pre', { class: 'log', text: game.log.join('\n') }) : el('p', { class: 'empty', text: 'No signals yet. Lines appear here as the agent signs in, waits and plays.' });
  if (pane === 'note') return game.note ? el('p', { text: game.note }) : el('p', { class: 'empty', text: 'The agent has not written itself a note yet. It writes one at the end of each turn; that note is all it remembers.' });
  if (pane === 'mail') {
    if (!game.messages.length) return el('p', { class: 'empty', text: 'No dispatches. In a team game, team mates leave each other one message a turn and they show here.' });
    return game.messages.slice().reverse().map(m => { const d = el('article', { class: 'dispatch' }, el('header', { text: 'Player ' + (m.from + 1) + (game.board?.cos?.[m.from] ? ' (' + game.board.cos[m.from] + ')' : '') + ' · day ' + m.day }), el('div', { text: m.text })); d.style.setProperty('--army', ARMY[m.from % ARMY.length]); return d; });
  }
  const turns = game.turns ?? [], usage = game.usage;
  const head = el('p', {}, usage ? count(usage.input + usage.output) + ' tokens in this game (' + count(usage.cachedInput) + ' cached), about ' + money(game.cost) + '.' : 'No tokens used yet.');
  if (!turns.length) return [head, el('p', { class: 'empty', text: 'Each turn\'s requests and tokens are listed here once the agent has played one.' })];
  const most = Math.max(...turns.map(t => t.input + t.output), 1);
  const rows = turns.slice().reverse().map(t => {
    const fresh = el('span', { class: 'bar' }), cached = el('span', { class: 'bar cached' });
    fresh.style.width = Math.max(1, Math.round((t.input - t.cached + t.output) / most * 120)) + 'px'; cached.style.width = Math.round(t.cached / most * 120) + 'px';
    return el('tr', {}, el('td', { class: 'num', text: t.day }), el('td', { class: 'num', text: t.actions }), el('td', { class: 'num', text: t.requests }), el('td', { class: 'num', text: count(t.input + t.output) }), el('td', {}, fresh, cached), el('td', { text: t.finishedBy === 'fallback' ? 'built-in bot finished' : t.finishedBy === 'stalled' ? 'stopped: AWBW refused' : t.rejected ? t.rejected + ' refused' : '' }));
  });
  return [head, el('table', { class: 'ledger' }, el('thead', {}, el('tr', {}, ['Day', 'Actions', 'Requests', 'Tokens', 'New / cached', ''].map((h, i) => el('th', { scope: 'col', class: i < 4 ? 'num' : '', text: h })))), el('tbody', {}, rows))];
}

// ---- the map table ----------------------------------------------------------------------
function drawBoard(canvas, b) {
  // As large as the table allows, so a wide map still fits without scrolling sideways.
  const room = (canvas.parentElement.clientWidth || 640) - 14, margin = 18, ratio = window.devicePixelRatio || 1;
  const cell = Math.max(12, Math.min(30, Math.floor((room - margin) / b.w)));
  const w = b.w * cell + margin, h = b.h * cell + margin;
  canvas.width = w * ratio; canvas.height = h * ratio; canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  const g = canvas.getContext('2d'); g.scale(ratio, ratio);
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.font = '500 9px "DM Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#4b5b66';
  for (let x = 0; x < b.w; x++) g.fillText(x, margin + x * cell + cell / 2, margin / 2);
  for (let y = 0; y < b.h; y++) g.fillText(y, margin / 2, margin + y * cell + cell / 2);
  for (let i = 0; i < b.terrain.length; i++) {
    const x = margin + (i % b.w) * cell, y = margin + Math.floor(i / b.w) * cell, kind = b.kinds[b.terrain[i]], owner = b.owner[i];
    const letter = PROPERTY[kind];
    g.fillStyle = letter ? (owner >= 0 ? ARMY[owner % ARMY.length] : '#f1f1ee') : GROUND[kind] || '#ddd';
    g.globalAlpha = letter && owner >= 0 ? 0.42 : 1; g.fillRect(x, y, cell, cell); g.globalAlpha = 1;
    if (letter) { g.strokeStyle = owner >= 0 ? ARMY[owner % ARMY.length] : '#8b9995'; g.lineWidth = 1.5; g.strokeRect(x + 1.25, y + 1.25, cell - 2.5, cell - 2.5); g.fillStyle = '#16222d'; g.font = '700 ' + Math.round(cell * 0.5) + 'px "Big Shoulders Display", sans-serif'; g.fillText(letter, x + cell / 2, y + cell / 2 + 1); }
  }
  g.strokeStyle = 'rgba(22,34,45,0.12)'; g.lineWidth = 1;
  for (let x = 0; x <= b.w; x++) { g.beginPath(); g.moveTo(margin + x * cell + 0.5, margin); g.lineTo(margin + x * cell + 0.5, h); g.stroke(); }
  for (let y = 0; y <= b.h; y++) { g.beginPath(); g.moveTo(margin, margin + y * cell + 0.5); g.lineTo(w, margin + y * cell + 0.5); g.stroke(); }
  for (const u of b.units) {
    const x = margin + (u.i % b.w) * cell, y = margin + Math.floor(u.i / b.w) * cell, pad = 2;
    g.fillStyle = ARMY[u.o % ARMY.length]; g.fillRect(x + pad, y + pad, cell - 2 * pad, cell - 2 * pad);
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(x + pad + 0.5, y + pad + 0.5, cell - 2 * pad - 1, cell - 2 * pad - 1);
    g.fillStyle = '#fff'; g.font = '500 ' + Math.max(7, Math.round(cell * 0.36)) + 'px "DM Mono", monospace';
    g.fillText(u.t.slice(0, 3), x + cell / 2, y + cell / 2 - (u.hp < 10 ? cell * 0.14 : 0));
    if (u.hp < 10) g.fillText(u.hp, x + cell / 2, y + cell / 2 + cell * 0.24);
  }
}

// ---- adding and editing an agent --------------------------------------------------------
function openEditor(agent) {
  const form = $('editor-form'), config = agent?.config ?? {};
  $('editor-title').textContent = agent ? 'Edit ' + agent.name : 'Add an agent';
  form.co.replaceChildren(...state.cos.map(co => el('option', { text: co })));
  $('models').replaceChildren(...Object.keys(state.prices.models).map(m => el('option', { value: m })));
  const chosen = config.skills ?? ['co'];
  $('skill-boxes').replaceChildren(...state.skills.map(s => el('label', {}, el('input', { type: 'checkbox', name: 'skill', value: s, checked: chosen.includes(s) }), s)));
  form.id.value = agent?.id ?? ''; form.id.readOnly = !!agent;
  form.name.value = config.name ?? ''; form.co.value = config.co ?? state.cos[0]; form.provider.value = config.provider ?? 'openai';
  form.model.value = config.model ?? ''; form.effort.value = config.effort ?? ''; form.personality.value = config.personality ?? '';
  form.maxStepsPerTurn.value = config.limits?.maxStepsPerTurn ?? 60; form.maxTokensPerGame.value = config.limits?.maxTokensPerGame ?? 30000000;
  $('remove-agent').hidden = !agent; $('editor-error').textContent = '';
  $('editor').showModal();
}
$('add-agent').addEventListener('click', () => openEditor(null));
$('cancel-editor').addEventListener('click', () => $('editor').close());
$('editor-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target, existing = state.agents.find(a => a.id === form.id.value)?.config ?? {};
  const config = { ...existing, name: form.name.value.trim(), co: form.co.value, provider: form.provider.value };
  for (const key of ['model', 'effort', 'personality']) { const v = form[key].value.trim(); if (v) config[key] = v; else delete config[key]; }
  config.skills = [...form.querySelectorAll('input[name=skill]:checked')].map(box => box.value);
  config.limits = { ...(existing.limits ?? {}), maxStepsPerTurn: Number(form.maxStepsPerTurn.value), maxTokensPerGame: Number(form.maxTokensPerGame.value) };
  try { await api('agents/' + encodeURIComponent(form.id.value.trim()), 'PUT', config); selected = form.id.value.trim(); $('editor').close(); await refresh(); }
  catch (e) { $('editor-error').textContent = e.message; }
});
$('remove-agent').addEventListener('click', async () => {
  const id = $('editor-form').id.value;
  if (!window.confirm('Remove this agent? Its file is deleted; its AWBW account and its games are not touched.')) return;
  try { await api('agents/' + encodeURIComponent(id), 'DELETE'); $('editor').close(); await refresh(); } catch (e) { $('editor-error').textContent = e.message; }
});

// ---- keys and accounts ------------------------------------------------------------------
function renderKeys() {
  const body = $('secrets').tBodies[0];
  if (body.contains(document.activeElement)) return; // someone is typing a value; leave the table alone
  body.replaceChildren(...state.secrets.map(secret => {
    const input = el('input', { type: 'password', autocomplete: 'off', 'aria-label': 'New value for ' + secret.name, placeholder: secret.set ? 'Replace the saved value' : 'Paste or type the value' });
    const form = el('form', { onsubmit: async event => {
      event.preventDefault();
      try { await api('secrets', 'POST', { name: secret.name, value: input.value }); input.value = ''; await refresh(); } catch (e) { window.alert(e.message); }
    } }, input, el('button', { type: 'submit', class: 'ghost', text: 'Save' }));
    return el('tr', {}, el('td', { class: 'data', text: secret.name }), el('td', {}, el('span', { class: 'set' + (secret.set ? '' : ' no'), text: secret.set ? 'saved' : 'not set' })), el('td', {}, form));
  }));
}

// ---- skills -----------------------------------------------------------------------------
async function renderSkills() {
  if (!selectedSkill) selectedSkill = state.skills[0] ?? null;
  $('skill-list').replaceChildren(...state.skills.map(name => el('li', {}, el('button', { type: 'button', text: name, 'aria-current': name === selectedSkill ? 'true' : false, onclick: () => { selectedSkill = name; renderSkills(); } }))));
  const target = $('skill-text');
  if (!selectedSkill) { target.replaceChildren(el('p', { class: 'empty', text: 'No skills found in the skills folder.' })); return; }
  if (target.dataset.shown === selectedSkill) return;
  const { text } = await api('skills/' + encodeURIComponent(selectedSkill));
  target.dataset.shown = selectedSkill;
  target.replaceChildren(...markdown(text.replace(/^---[\s\S]*?---\s*/, '')));
}
// Enough Markdown for the skills: headings, paragraphs, lists, and tables kept as they are.
function markdown(text) {
  const out = []; let list = null, table = null;
  const inline = (node, s) => { for (const part of s.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) { if (!part) continue; if (part.startsWith('**')) node.append(el('strong', { text: part.slice(2, -2) })); else if (part.startsWith('`')) node.append(el('code', { text: part.slice(1, -1) })); else node.append(part); } return node; };
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('|')) { if (!table) out.push(table = el('pre')); table.append(line + '\n'); list = null; continue; }
    table = null;
    const heading = /^(#{1,3}) (.*)/.exec(line), item = /^\s*(?:[-*]|\d+\.) (.*)/.exec(line);
    if (heading) { out.push(el(heading[1].length === 1 ? 'h1' : 'h2', { text: heading[2] })); list = null; }
    else if (item) { if (!list) out.push(list = el('ul')); list.append(inline(el('li'), item[1])); }
    else if (/^\s{2,}\S/.test(line) && list?.lastChild) inline(list.lastChild, ' ' + line.trim());
    else if (line.trim()) { const last = out[out.length - 1]; if (last?.tagName === 'P' && !list) inline(last, ' ' + line.trim()); else { out.push(inline(el('p'), line.trim())); list = null; } }
    else if (out[out.length - 1]?.tagName === 'P') out.push(el('span'));
  }
  return out;
}

refresh();
setInterval(() => { if (!document.hidden && !$('editor').open && !$('gate').open) refresh(); }, 5000);
