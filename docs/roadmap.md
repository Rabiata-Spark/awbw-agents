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

## Phase 2 — Connecting to AWBW (in progress)

Done:

- Sign-in from the harness with an account from `.env`, never shown to a model. Run against AWBW.
- A check that the account is labelled as a bot on AWBW, and a refusal to play league, live-queue
  and tournament games.
- Game reader, action sender and turn watcher (`npm run play`), built on the message format in
  [awbw-protocol.md](awbw-protocol.md). One page read per turn, spaced requests.

- Games with more than two players, teams and fog of war: the rules engine handles turn order,
  team mates, eliminations and vision, and live play handles moves stopped by hidden units.
- Three agents have played the first day of a real four-player team game with fog.

Still to do:

- Play a full casual game unattended and fix what it turns up.
- Wait for a turn by listening on the game socket instead of re-reading the game page.
- Let team mates talk to each other. Today they share only what the board shows.
- Keep passwords in the operating system's credential store instead of `.env`.
- Joining password-protected games, and creating games.

## Phase 3 — The agent harness (in progress)

Done, and described in [agents.md](agents.md):

- One config file per agent: name, CO, provider and model, skills, personality, limits.
- Adapters for the Claude, OpenAI and Gemini APIs behind one interface.
- Turn loop: brief the model, run the tools it calls, check every action with the engine, and
  hand the turn to the heuristic bot when the model fails or reaches a limit.
- Per-turn and per-game limits, and a report of every turn.
- Offline play against the heuristic bot, with a keyless dry run.

Still to do:

- Run the Claude and Gemini adapters against their live APIs (OpenAI is done).
- Measure what a game costs with each provider.
- Play through AWBW instead of the local engine (needs Phase 2).

## Phases 4 and 5 — The CO, Andy, Olaf and Max skills (first version done)

- Research: AWBW's own data, the community wiki, and a turn-by-turn study of 16 Global League
  games. Recorded in [skills-research.md](skills-research.md).
- `skills/co`: general play from the capture phase to closing out a game, with measured timings.
- `skills/andy`, `skills/olaf`, `skills/max`: how each CO changes the way you play, when to use
  each power, mistakes, and how to play against them.

Still to do:

- Measure whether agents with the skills beat agents without them, and revise accordingly.
- Study more games per CO; the current sample is four to six player-games each.

## Phase 6 — Teammates skill and team play (skill done, play not started)

- `skills/teammates` is written, but from reasoning: team play on AWBW is barely documented and
  no team game has been studied.
- Still to do: games with more than two players in the engine, the team rules the skill could not
  confirm, and a shared channel so agents on one team agree a plan each turn.

## Phase 7 — Proof and release

- Arena: skill-guided agents against the heuristic bot and each other, with and without each
  skill, to show that the skills improve play.
- Live casual games, then documentation for setup, adding an agent and writing a new CO skill.
