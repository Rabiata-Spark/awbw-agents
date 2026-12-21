// Practice board: play the heuristic bot offline in the browser. Bundled into dist/play.html.
import {
  CAPTURE_MAX, CO_NAMES, MAPS, T, TERRAIN, UNITS,
  applyAction, buildOptions, calcDamage, canCapture, canUsePower, countUnits, dispHp, income, isIndirect, newGame, parseAwbwMap,
  powerPrice, reach, targetsFrom, xy,
} from '../engine';
import type { Action, GameMap, GameState } from '../engine';
import { nextAction } from '../bot/heuristic';
import type { LevelName } from '../bot/heuristic';

const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const canvas = $<HTMLCanvasElement>('board'), ctx = canvas.getContext('2d')!, menu = $('menu');
const COLORS = ['#e2603f', '#3f82e2'], DARK = ['#8f3520', '#214f96'], NEUTRAL = '#cfd3d8';
const BOT_DELAY = 260;

interface Target { idx: number; lo: number; hi: number }
type Ui =
  | { mode: 'idle' | 'build' }
  | { mode: 'moving'; from: number; reach: Int16Array }
  | { mode: 'menu'; from: number; reach: Int16Array; to: number }
  | { mode: 'target'; from: number; reach: Int16Array; to: number; targets: Target[] };

interface MenuItem { label: string; note?: string; disabled?: boolean; run: () => void }

let G: GameState, S = 40, human = 0, level: LevelName = 'normal', customMap: GameMap | null = null;
let ui: Ui = { mode: 'idle' }, lastBot: Action | null = null, hover = -1;

// ---------- drawing ----------
const TERRAIN_COLOR: Record<number, string> = {
  [T.RIVER]: '#5fb0dd', [T.ROAD]: '#b5ae9d', [T.SEA]: '#2c69ad', [T.SHOAL]: '#e2d39a', [T.REEF]: '#2c69ad', [T.PIPE]: '#5c6670',
};
const PROPERTY_LETTER: Record<number, string> = {
  [T.CITY]: 'C', [T.BASE]: 'B', [T.AIRPORT]: 'A', [T.PORT]: 'P', [T.HQ]: 'HQ', [T.TOWER]: 'T', [T.LAB]: 'L',
};
const font = (scale: number) => '700 ' + Math.round(S * scale) + 'px system-ui, sans-serif';
const corner = (i: number): [number, number] => [(i % G.w) * S, ((i / G.w) | 0) * S];

function drawTerrain(i: number): void {
  const [x, y] = corner(i), t = G.terrain[i], terr = TERRAIN[t];
  ctx.fillStyle = TERRAIN_COLOR[t] ?? '#86b85a';
  ctx.fillRect(x, y, S, S);
  if (t === T.MOUNTAIN) {
    ctx.fillStyle = '#8a7350'; ctx.beginPath(); ctx.moveTo(x + S * .1, y + S * .88); ctx.lineTo(x + S * .5, y + S * .14); ctx.lineTo(x + S * .9, y + S * .88); ctx.fill();
    ctx.fillStyle = '#efe9dc'; ctx.beginPath(); ctx.moveTo(x + S * .38, y + S * .36); ctx.lineTo(x + S * .5, y + S * .14); ctx.lineTo(x + S * .62, y + S * .36); ctx.fill();
  } else if (t === T.WOOD) {
    ctx.fillStyle = '#3f7d36';
    for (const [cx, cy] of [[.32, .38], [.66, .34], [.5, .66]]) { ctx.beginPath(); ctx.arc(x + S * cx, y + S * cy, S * .2, 0, 7); ctx.fill(); }
  } else if (t === T.REEF) {
    ctx.fillStyle = '#7d8f9c';
    for (const [cx, cy] of [[.3, .4], [.65, .6]]) { ctx.beginPath(); ctx.arc(x + S * cx, y + S * cy, S * .1, 0, 7); ctx.fill(); }
  } else if (t === T.SILO) {
    ctx.fillStyle = '#7b848e'; ctx.fillRect(x + S * .36, y + S * .2, S * .28, S * .65);
  } else if (terr.prop) {
    const o = G.owner[i];
    ctx.fillStyle = '#0003'; ctx.fillRect(x + S * .14, y + S * .2, S * .78, S * .72);
    ctx.fillStyle = o < 0 ? NEUTRAL : COLORS[o]; ctx.fillRect(x + S * .1, y + S * .14, S * .78, S * .72);
    ctx.strokeStyle = '#0006'; ctx.lineWidth = 1; ctx.strokeRect(x + S * .1 + .5, y + S * .14 + .5, S * .78, S * .72);
    ctx.fillStyle = o < 0 ? '#444' : '#fff'; ctx.font = font(.3); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(PROPERTY_LETTER[t] ?? '', x + S * .15, y + S * .17);
  }
  ctx.strokeStyle = '#0000001f'; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, S - 1, S - 1);
}

function badge(x: number, y: number, text: string, bg: string, fg: string): void {
  const w = S * .3;
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, w);
  ctx.fillStyle = fg; ctx.font = font(.24); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + w / 2 + 1);
}

function drawUnit(i: number): void {
  const u = G.units[i];
  if (!u) return;
  const [x, y] = corner(i), U = UNITS[u.type], p = S * .16;
  ctx.globalAlpha = u.moved && u.owner === G.turn ? .6 : 1;
  ctx.fillStyle = DARK[u.owner]; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath();
  if (U.air) ctx.arc(x + S / 2, y + S / 2, S / 2 - p, 0, 7);
  else ctx.roundRect(x + p, y + p, S - 2 * p, S - 2 * p, S * .14);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = font(.27); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(U.abbr, x + S / 2, y + S / 2);
  ctx.globalAlpha = 1;
  const hp = dispHp(u);
  if (hp < 10) badge(x + S - S * .3, y + S - S * .3, String(hp), '#111', '#fff');
  if (G.capture[i] < CAPTURE_MAX) badge(x, y + S - S * .3, String(G.capture[i]), '#f2c14e', '#111');
}

function overlay(i: number, fill: string | null, stroke?: string): void {
  const [x, y] = corner(i);
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, S, S); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, S - 3, S - 3); }
}

function render(): void {
  const n = G.w * G.h;
  for (let i = 0; i < n; i++) drawTerrain(i);
  if (ui.mode === 'moving' || ui.mode === 'menu') {
    for (let i = 0; i < n; i++) if (ui.reach[i] >= 0 && (i === ui.from || !G.units[i])) overlay(i, '#ffffff66');
    overlay(ui.from, null, '#fff');
    if (ui.mode === 'menu') overlay(ui.to, '#f2c14e88', '#f2c14e');
  }
  if (lastBot && G.turn !== human) {
    if (lastBot.type === 'unit') {
      overlay(lastBot.from, null, '#f2c14e88'); overlay(lastBot.to, null, '#f2c14e');
      if (lastBot.target !== undefined) overlay(lastBot.target, '#ff3b3066', '#ff3b30');
    } else if (lastBot.type === 'build') overlay(lastBot.at, null, '#f2c14e');
  }
  // While a destination is picked, show the unit there instead of where it still stands.
  const lifted = (ui.mode === 'menu' || ui.mode === 'target') && ui.to !== ui.from ? ui : null;
  for (let i = 0; i < n; i++) if (!lifted || i !== lifted.from) drawUnit(i);
  if (lifted) {
    const u = G.units[lifted.from];
    G.units[lifted.to] = u; G.units[lifted.from] = null;
    drawUnit(lifted.to);
    G.units[lifted.from] = u; G.units[lifted.to] = null;
  }
  if (ui.mode === 'target') {
    for (const t of ui.targets) {
      overlay(t.idx, '#ff3b3055', '#ff3b30');
      const [x, y] = corner(t.idx);
      ctx.fillStyle = '#111c'; ctx.fillRect(x, y, S, S * .32);
      ctx.fillStyle = '#fff'; ctx.font = font(.24); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(t.lo + '-' + t.hi + '%', x + S / 2, y + S * .17);
    }
  }
  panel();
}

function panel(): void {
  for (const p of [0, 1]) {
    const co = G.co[p];
    // The meter is shown in stars; a star gets dearer each time a power is used.
    const stars = co.scopStars ? ' · ★ ' + (G.meter[p] / (powerPrice(G, p, 'scop') / co.scopStars)).toFixed(1) + '/' + co.scopStars : '';
    const active = G.power[p] === 'N' ? '' : G.power[p] === 'S' ? ' · SUPER POWER' : ' · POWER';
    $('n' + p).textContent = (human === p ? 'You' : 'Bot') + (co.modelled ? ' (' + co.name + ')' : '') + ' · ' + countUnits(G, p) + ' units' + stars + active;
    $('f' + p).textContent = G.funds[p].toLocaleString() + ' (+' + income(G, p).toLocaleString() + ')';
  }
  $('day').textContent = 'Day ' + G.day;
  const b = $('banner');
  if (G.winner !== null) { b.textContent = G.winner === human ? 'You win!' : 'The bot wins.'; b.style.color = COLORS[G.winner]; }
  else { b.textContent = G.turn === human ? 'Your turn' : 'Bot is thinking…'; b.style.color = COLORS[G.turn]; }
  $<HTMLButtonElement>('end').disabled = G.winner !== null || G.turn !== human;
  const mine = G.winner === null && G.turn === human;
  $<HTMLButtonElement>('cop').disabled = !(mine && canUsePower(G, 'cop'));
  $<HTMLButtonElement>('scop').disabled = !(mine && canUsePower(G, 'scop'));
  $('cop').style.display = $('scop').style.display = G.co[human].modelled ? '' : 'none';
  $('weather').textContent = { C: 'Clear', R: 'Rain', S: 'Snow' }[G.weather];
}

function log(lines: string[], cls?: string): void {
  const el = $('log');
  for (const l of lines) {
    const d = document.createElement('div');
    d.textContent = l;
    if (cls) d.className = cls;
    el.appendChild(d);
  }
  el.scrollTop = el.scrollHeight;
}

function describeTile(i: number): string {
  if (i < 0) return '';
  const terr = TERRAIN[G.terrain[i]], u = G.units[i];
  let s = terr.name + ' ' + xy(G, i) + ' · defence ' + terr.stars;
  if (terr.prop) s += ' · ' + (G.owner[i] < 0 ? 'neutral' : G.owner[i] === human ? 'yours' : "bot's");
  if (u) {
    const U = UNITS[u.type];
    s += '  |  ' + U.name + ' · HP ' + dispHp(u) + ' · move ' + U.move + ' · fuel ' + u.fuel;
    if (U.range[1] > 1) s += ' · range ' + U.range[0] + '-' + U.range[1];
  }
  return s;
}

// ---------- player input ----------
function closeMenu(): void { menu.style.display = 'none'; menu.innerHTML = ''; }
function reset(): void { ui = { mode: 'idle' }; closeMenu(); render(); }

function openMenu(i: number, items: MenuItem[]): void {
  menu.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    const l = document.createElement('span'); l.textContent = it.label; b.appendChild(l);
    if (it.note) { const n = document.createElement('span'); n.textContent = it.note; n.className = 'sub'; b.appendChild(n); }
    b.disabled = !!it.disabled;
    b.onclick = e => { e.stopPropagation(); it.run(); };
    menu.appendChild(b);
  }
  menu.style.display = 'flex';
  const [x, y] = corner(i);
  menu.style.left = Math.min(x + S + 4, canvas.width - 60) + 'px';
  menu.style.top = Math.max(0, Math.min(y, canvas.height - menu.offsetHeight)) + 'px';
}

function finish(): void {
  log([G.winner === human ? 'You win on day ' + G.day + '.' : 'The bot wins on day ' + G.day + '.'], 't');
  render();
}

function act(action: Action): void {
  const res = applyAction(G, action);
  log(res.ok ? res.events : [res.error ?? 'That is not possible.']);
  reset();
  if (G.winner !== null) finish();
}

function pickTile(from: number, cost: Int16Array, to: number): void {
  const u = G.units[from]!;
  ui = { mode: 'menu', from, reach: cost, to };
  const items: MenuItem[] = [];
  const canFire = !isIndirect(u.type) || to === from;
  const targets: Target[] = canFire ? targetsFrom(G, u.type, human, to, u.ammo).map(idx => {
    const e = G.units[idx]!;
    const f = (luck: number) => Math.min(100, calcDamage(G, u.type, dispHp(u), e.type, dispHp(e), idx, luck, u.ammo, human, e.owner));
    return { idx, lo: f(0), hi: f(9) };
  }) : [];
  if (targets.length) {
    items.push({ label: 'Attack', note: targets.length + ' in range', run: () => { ui = { mode: 'target', from, reach: cost, to, targets }; closeMenu(); render(); } });
  }
  if (canCapture(G, u, to)) items.push({ label: 'Capture', run: () => act({ type: 'unit', from, to, act: 'capture' }) });
  items.push({ label: 'Wait', run: () => act({ type: 'unit', from, to, act: 'wait' }) });
  items.push({ label: 'Cancel', run: reset });
  render();
  openMenu(to, items);
}

function click(i: number): void {
  if (G.winner !== null || G.turn !== human) return;
  if (ui.mode === 'target') {
    const { from, to } = ui;
    if (ui.targets.some(t => t.idx === i)) act({ type: 'unit', from, to, act: 'attack', target: i });
    else reset();
    return;
  }
  if (ui.mode === 'menu') { reset(); return; }
  if (ui.mode === 'moving') {
    const { from, reach: cost } = ui;
    if (cost[i] >= 0 && (i === from || !G.units[i])) { pickTile(from, cost, i); return; }
    reset();
    if (i === from) return;
  }
  const u = G.units[i];
  if (u && u.owner === human && !u.moved) { ui = { mode: 'moving', from: i, reach: reach(G, i) }; render(); return; }
  const opts = buildOptions(G, i);
  if (opts.length) {
    ui = { mode: 'build' };
    render();
    const items: MenuItem[] = opts.map(t => ({
      label: UNITS[t].name, note: UNITS[t].cost.toLocaleString(), disabled: UNITS[t].cost > G.funds[human],
      run: () => act({ type: 'build', at: i, unit: t }),
    }));
    openMenu(i, [...items, { label: 'Cancel', run: reset }]);
  }
}

function tileAt(ev: MouseEvent): number {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor((ev.clientX - r.left) / r.width * G.w), y = Math.floor((ev.clientY - r.top) / r.height * G.h);
  return x < 0 || y < 0 || x >= G.w || y >= G.h ? -1 : y * G.w + x;
}
canvas.addEventListener('click', ev => { const i = tileAt(ev); if (i >= 0) click(i); });
canvas.addEventListener('mousemove', ev => { const i = tileAt(ev); if (i !== hover) { hover = i; $('status').textContent = describeTile(i); } });
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && G.turn === human) reset(); });

// ---------- turns ----------
function turnHeader(): void { log(['Day ' + G.day + ' — ' + (G.turn === human ? 'your turn' : "bot's turn")], 't'); }

function botStep(): void {
  if (G.winner !== null || G.turn === human) return;
  const game = G;
  let action = nextAction(G, level);
  let res = applyAction(G, action);
  if (!res.ok) { action = { type: 'end' }; res = applyAction(G, action); }
  log(res.events);
  lastBot = action.type === 'end' ? null : action;
  if (G.winner !== null) return finish();
  if (action.type === 'end') { turnHeader(); render(); return; }
  render();
  setTimeout(() => { if (G === game) botStep(); }, BOT_DELAY);
}

function endTurn(): void {
  if (G.winner !== null || G.turn !== human) return;
  const res = applyAction(G, { type: 'end' });
  lastBot = null; reset(); turnHeader(); log(res.events);
  if (G.winner !== null) return finish();
  setTimeout(botStep, BOT_DELAY);
}

function start(map: GameMap): void {
  human = Number($<HTMLSelectElement>('side').value);
  level = $<HTMLSelectElement>('level').value as LevelName;
  const pick = (id: string) => $<HTMLSelectElement>(id).value || null;
  G = newGame(map, { cos: human === 0 ? [pick('myco'), pick('botco')] : [pick('botco'), pick('myco')] });
  S = Math.max(26, Math.min(48, Math.floor(Math.min(920 / G.w, 660 / G.h))));
  canvas.width = G.w * S; canvas.height = G.h * S;
  $('log').innerHTML = ''; lastBot = null; ui = { mode: 'idle' }; closeMenu();
  log(['New game on ' + map.name + ' against the ' + level + ' bot.']);
  if (map.warnings?.length) log(map.warnings);
  turnHeader(); render();
  if (G.turn !== human) setTimeout(botStep, BOT_DELAY);
}

const mapSelect = $<HTMLSelectElement>('map');
MAPS.forEach((m, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = m.name; mapSelect.appendChild(o); });
$('start').onclick = () => {
  $('err').textContent = '';
  start(mapSelect.value === 'custom' && customMap ? customMap : MAPS[Number(mapSelect.value)] ?? MAPS[0]);
};
$('end').onclick = endTurn;
$('cop').onclick = () => act({ type: 'power', kind: 'cop' });
$('scop').onclick = () => act({ type: 'power', kind: 'scop' });
for (const id of ['myco', 'botco']) {
  const select = $<HTMLSelectElement>(id);
  for (const name of ['', ...CO_NAMES]) { const o = document.createElement('option'); o.value = name; o.textContent = name || 'No CO'; select.appendChild(o); }
}
$('import').onclick = () => {
  $('err').textContent = '';
  try {
    customMap = parseAwbwMap($<HTMLTextAreaElement>('csv').value);
    if (!mapSelect.querySelector('option[value=custom]')) {
      const o = document.createElement('option'); o.value = 'custom'; o.textContent = 'Imported map'; mapSelect.appendChild(o);
    }
    mapSelect.value = 'custom';
    start(customMap);
  } catch (e) {
    $('err').textContent = e instanceof Error ? e.message : String(e);
  }
};
start(MAPS[0]);
