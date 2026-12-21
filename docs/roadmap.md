# Roadmap

The goal: a harness where a user creates as many agents as they like. Each agent has an AWBW bot
account, a CO, and a model reached through an API key (Claude, OpenAI or Gemini). Skills teach the
agent how to play: a general **CO** skill, add-on skills for **Andy**, **Olaf** and **Max**, and a
**Teammates** skill for team games. The same skills are written to teach a human player too.

The rules engine stays underneath as the agent's tools. It lists legal moves, predicts damage and
maps threats, so the model reasons about strategy and never has to guess what is legal.

Each phase lands as its own pull request.

## Phase 0 — Foundation (done)

- Public repository, license, secret checks in a pre-commit hook and in CI.
- Rules engine, heuristic bot, AWBW translation layer, userscript and practice board in
  TypeScript, with tests.

## Phase 1 — Accurate rules (in progress)

Done:

- Unit stats, both damage charts, movement costs and terrain defence are read from AWBW.
- All 25 units, primary and secondary weapons, ammo, ships and ports.
- A replay checker that compares the engine with real games action by action. On 396 real
  actions the only disagreements are CO effects; see [rules-verification.md](rules-verification.md).
- Andy, Olaf and Max: day-to-day effects, both powers, the power meter, and rain and snow. The
  damage formula matches AWBW's own calculator on every case tried.

Still to do:

- Check a replay in which Andy, Olaf or Max uses a power.
- Loading and unloading, joining, supplying, hiding.
- Games with more than two players, and teams.
- **Done when** the engine reproduces real AWBW replays with those COs, move for move.

## Phase 2 — Connecting to AWBW

- Account manager: the user adds an account once; the password is kept in the operating system's
  credential store, never in the repository and never shown to a model.
- Game reader, action sender and turn watcher, built on the message format in
  [awbw-protocol.md](awbw-protocol.md).
- Polite by design: a slow request rate and one connection per game.
- **Open question:** signing in from the harness is unproven. So far moves have only been sent
  from a browser tab that a person signed in to.
- **Done when** an agent plays a full casual game unattended.

## Phase 3 — The agent harness (in progress)

Done, and described in [agents.md](agents.md):

- One config file per agent: name, CO, provider and model, skills, personality, limits.
- Adapters for the Claude, OpenAI and Gemini APIs behind one interface.
- Turn loop: brief the model, run the tools it calls, check every action with the engine, and
  hand the turn to the heuristic bot when the model fails or reaches a limit.
- Per-turn and per-game limits, and a report of every turn.
- Offline play against the heuristic bot, with a keyless dry run.

Still to do:

- Run each adapter against its live API and fix what that turns up.
- Measure what a game costs with each provider.
- Play through AWBW instead of the local engine (needs Phase 2).

## Phase 4 — Research and the CO skill

- Research rules, lore and strategy from written guides, community discussion and public replays
  of strong players.
- Write the CO skill as a curriculum from basics to expert: economy and capture order, unit
  matchups, positioning and walls, indirects, tempo, first-turn advantage, reading maps, endgames.
- Written in original words, with no copied guide text or game art.

## Phase 5 — Andy, Olaf and Max skills

- Each covers the CO's strengths and weaknesses, power timing, preferred units, matchups and
  common mistakes. Each builds on the CO skill and repeats none of it.

## Phase 6 — Teammates skill and team play

- Roles and fronts, covering a teammate's captures, power coordination, and a shared channel so
  agents on one team agree a plan each turn.

## Phase 7 — Proof and release

- Arena: skill-guided agents against the heuristic bot and each other, with and without each
  skill, to show that the skills improve play.
- Live casual games, then documentation for setup, adding an agent and writing a new CO skill.
