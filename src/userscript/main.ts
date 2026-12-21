// Userscript: lets the heuristic bot play a turn on an AWBW game page (awbw.amarriner.com/game.php).
// It reads the position from the page's own variables, asks the bot for one action at a time, and
// sends it over the page's game socket in the same format the page itself uses.
//
// AWBW's rules for bots: casual games only (never live queue, league or tournament games), on an
// account that is marked as a bot/automated account and says who runs it.
import { nextAction } from '../bot/heuristic';
import type { LevelName } from '../bot/heuristic';
import { applyAction } from '../engine';
import type { GameState } from '../engine';
import { describeAction, readPosition, toWire } from '../awbw/position';
import type { PageData } from '../awbw/position';

// The game page keeps its state in top-level variables, which any script on the page can read.
declare const maxX: number, maxY: number;
declare const playerKeys: PageData['playerKeys'], playersInfo: PageData['playersInfo'];
declare const unitsInfo: PageData['unitsInfo'], buildingsInfo: PageData['buildingsInfo'], terrainInfo: PageData['terrainInfo'];
declare const currentTurn: number | string, gameDay: number | string, gameFog: string;
declare const genericUnits: PageData['genericUnits'], banUnits: PageData['banUnits'];
declare const labUnits: PageData['labUnits'];
declare const gameWeather: PageData['gameWeather'];
declare const viewerPId: number | string | undefined;
declare const webSocket: WebSocket;

const STEP_TIMEOUT = 10000, STEP_PAUSE = 700;

function pageData(): PageData | null {
  if (typeof unitsInfo === 'undefined' || typeof playersInfo === 'undefined') return null;
  return { maxX, maxY, playerKeys, playersInfo, unitsInfo, buildingsInfo, terrainInfo, currentTurn, gameDay, gameFog, genericUnits, banUnits,
    labUnits: typeof labUnits === 'undefined' ? null : labUnits,
    gameWeather: typeof gameWeather === 'undefined' ? null : gameWeather };
}

function position() {
  const page = pageData();
  return page ? readPosition(page) : { problems: ['This does not look like an AWBW game page.'] };
}

const fingerprint = (s: GameState): string =>
  JSON.stringify([s.units.map(u => u && [u.type, u.owner, u.hp, u.moved]), s.owner, s.capture, s.funds, s.turn, s.power, s.meter]);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// ---------- panel ----------
const box = document.createElement('div');
box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99999;width:290px;background:#1d2229;color:#e6e9ee;' +
  'border:1px solid #2d343e;border-radius:8px;padding:10px;font:12px/1.4 system-ui,sans-serif;box-shadow:0 6px 20px #0008';
box.innerHTML = '<div style="font-weight:700;font-size:13px;margin-bottom:6px">AWBW Agents — heuristic bot</div>' +
  '<div style="display:flex;gap:6px;margin-bottom:6px"><select data-k="level" style="flex:1"><option value="easy">Easy</option>' +
  '<option value="normal">Normal</option><option value="hard" selected>Hard</option></select>' +
  '<button data-k="preview">Preview</button><button data-k="play">Play turn</button><button data-k="stop">Stop</button></div>' +
  '<label style="display:block;margin-bottom:6px"><input type="checkbox" data-k="auto"> Play automatically when it is my turn</label>' +
  '<div data-k="log" style="height:130px;overflow:auto;background:#14171c;border-radius:6px;padding:6px;color:#98a2b0"></div>';
const el = <E extends HTMLElement = HTMLElement>(k: string) => box.querySelector('[data-k=' + k + ']') as E;
const level = () => el<HTMLSelectElement>('level').value as LevelName;

function say(text: string, color?: string): void {
  const d = document.createElement('div');
  d.textContent = text;
  if (color) d.style.color = color;
  el('log').appendChild(d);
  el('log').scrollTop = 1e9;
}
const warn = (text: string) => say(text, '#ff8f7a');

let running = false, stopRequested = false;

/** Works out the whole turn on a local copy and lists it. Nothing is sent. */
function preview(): void {
  const pos = position();
  if (pos.problems) return pos.problems.forEach(warn);
  const s = pos.state, start = s.turn;
  say('Preview (nothing is sent):', '#e6e9ee');
  for (let n = 0; n < 300 && s.turn === start && s.winner === null; n++) {
    const a = nextAction(s, level());
    say(describeAction(s, a));
    if (!applyAction(s, a).ok) { warn('The local engine rejected that action.'); break; }
  }
}

async function playTurn(): Promise<void> {
  if (running) return;
  const first = position();
  if (first.problems) return first.problems.forEach(warn);
  const myTurn = () => !!viewerPId && String(currentTurn) === String(viewerPId);
  if (!myTurn()) return warn('It is not your turn in this game.');
  running = true; stopRequested = false;
  // Units left where they are this turn. AWBW needs no message for them, so they are remembered
  // here instead of being offered to the bot again.
  const parked = new Set<number>();
  say('Playing the turn…', '#e6e9ee');
  try {
    for (let n = 0; n < 300; n++) {
      if (stopRequested) { say('Stopped.'); break; }
      if (webSocket.readyState !== 1) { warn('The game connection is closed. Reload the page.'); break; }
      const pos = position();
      if (pos.problems) { pos.problems.forEach(warn); break; }
      if (!myTurn()) break;
      for (const i in pos.ids.unit) if (parked.has(pos.ids.unit[i])) pos.state.units[i]!.moved = true;
      const a = nextAction(pos.state, level());
      say(describeAction(pos.state, a));
      const wire = toWire(pos.state, pos.ids, a, genericUnits);
      if (!wire) { if (a.type === 'unit') parked.add(pos.ids.unit[a.from]); continue; }
      const before = fingerprint(pos.state);
      webSocket.send(JSON.stringify(wire));
      if (a.type === 'end') { say('Turn ended.', '#e6e9ee'); break; }
      // Wait for the page to apply the server's answer before choosing the next action.
      const deadline = Date.now() + STEP_TIMEOUT;
      let changed = false;
      while (Date.now() < deadline) {
        await sleep(250);
        const now = position();
        if (!now.problems && fingerprint(now.state) !== before) { changed = true; break; }
      }
      if (!changed) {
        warn('The page did not show that action. Keep this tab visible (the page pauses in the background), reload, and check the board before continuing.');
        break;
      }
      await sleep(STEP_PAUSE);
    }
  } catch (e) {
    warn('Error: ' + (e instanceof Error ? e.message : String(e)));
  }
  running = false;
}

el('preview').onclick = preview;
el('play').onclick = () => void playTurn();
el('stop').onclick = () => { stopRequested = true; };
setInterval(() => {
  if (!el<HTMLInputElement>('auto').checked || running || typeof viewerPId === 'undefined' || !viewerPId) return;
  if (String(currentTurn) === String(viewerPId)) void playTurn();
}, 15000);

document.body.appendChild(box);
say('Ready. Preview lists the moves without sending anything.');
