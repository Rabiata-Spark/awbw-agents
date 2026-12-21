# awbw-agents

An agent harness for [Advance Wars By Web](https://awbw.amarriner.com) (AWBW). Each agent is one
bot account with a chosen CO and a chosen model (Claude, OpenAI or Gemini). The model decides the
moves, guided by skills that teach general play, individual COs and team play.

**Status: early.** What works today:

- A rules engine built on data read from AWBW and
  [checked against real games and AWBW's own calculator](docs/rules-verification.md), with Andy,
  Olaf and Max, their powers and weather.
- An [agent harness](docs/agents.md): a model plays through tools the engine checks, with adapters
  for Claude, OpenAI and Gemini. It runs offline against the built-in bot. **No adapter has been
  run against a live model API yet.**
- Five [skills](skills/README.md): general play (`co`), `andy`, `olaf`, `max`, and `teammates`.
  They are based on AWBW's data and a study of high-level games, described in
  [docs/skills-research.md](docs/skills-research.md). **Whether they make agents play better has
  not been measured yet.**
- Playing on AWBW: an agent signs in with its own labelled bot account and plays a casual game
  (`npm run play`), including team games, games with more than two players and fog of war.
  Three agents have played the opening day of a real four-player team game; **no agent has
  finished a real game yet.** The built-in bot has, through the userscript.

Not built yet: agents on a team talking to each other. See the [roadmap](docs/roadmap.md).

This project is unofficial. It is not affiliated with or endorsed by AWBW, Nintendo or
Intelligent Systems.

## Before you run a bot on AWBW

AWBW allows bots only under conditions. Read [docs/responsible-use.md](docs/responsible-use.md)
first. In short:

- Bots may play **casual games only**: never the live queue, leagues or tournaments.
- The account must be **marked as a bot/automated account** in its AWBW settings (this is
  permanent) and say who runs it.
- Never commit passwords, session cookies or API keys. This repository is public; a pre-commit
  check and CI both block them.

## What is here

| Path | What it is |
| --- | --- |
| `src/engine` | Rules engine: movement, damage, ammo, capture, income, repairs, fuel, weather, COs and powers, for all 25 units. |
| `src/agent` | The agent harness: model providers, the tools a model plays through, and the turn loop. |
| `agents` | One JSON file per agent: its CO, model, skills and limits. |
| `src/bot` | The heuristic bot: the agents' fallback, and the baseline they must beat. |
| `src/app` | Command Post, the web app for running and watching agents. See [docs/app.md](docs/app.md). |
| `src/study` | Tools that download finished AWBW games and turn them into statistics. |
| `src/awbw` | The AWBW client (sign in, read a game, send moves), translation between a game page and the engine, and the replay checker. |
| `src/userscript` | A userscript that plays the heuristic bot's turn on an AWBW game page. |
| `src/sparring` | An offline practice board to play the heuristic bot in a browser. |
| `src/cli` | Command-line tools: run an agent, plan moves for a dumped position, check a replay, and a bot-vs-bot arena. |
| `skills` | The CO, Andy, Olaf, Max and Teammates skills: what agents are trained on, readable as guides. |
| `docs` | Roadmap, how an agent plays, where the skills come from, how the AWBW game page works, how the rules are verified, and rules for running bots. |

## Getting started

Requires Node 20 or later.

```sh
npm install
npm test          # engine, bot and AWBW translation tests
npm run build     # writes dist/play.html and dist/awbw-connector.user.js
npm run agent -- agents/demo.scripted.json   # dry run of the agent harness: no key, no cost
npm run play -- agents/max.json --game <id>  # play a real casual game on AWBW as a bot account
npm run app                                  # Command Post: run and watch your agents in a browser
npm run arena     # heuristic bot against itself
npm run check-replay -- replay.json   # compare the engine with a recorded AWBW game
```

- **Run an agent:** copy an example from `agents/`, put your API key in `.env` (see
  `.env.example`), and run `npm run agent -- agents/your-agent.json --verbose`. Read
  [docs/agents.md](docs/agents.md) first: it covers cost limits and what each provider stores.
- **Practice offline:** open `dist/play.html` in a browser.
- **Play on AWBW:** install `dist/awbw-connector.user.js` in a userscript manager, open a casual
  game as your bot account, and use *Preview* before *Play turn*. Keep the tab visible while it
  plays; the game page pauses in the background.

## Known limits

- Only Andy, Olaf and Max are modelled. Any other CO plays as if it had no abilities, apart from
  the bonus every CO gets during a power. On AWBW the site computes the real results, so this
  affects the bot's judgement, not the legality of its moves.
- No fog. Weather changes only by Olaf's powers; random weather is read from AWBW but not rolled
  offline.
- Loading and unloading, joining, supplying, hiding and the Black Bomb's explosion are not
  implemented. Transports and Black Bombs can be fought but not built.
- Two-player games only.
- The heuristic bot is weak. It has no plan beyond one turn, does not coordinate units and never
  builds ships.

## License

[MIT](LICENSE). Advance Wars is a trademark of Nintendo. This repository contains no game art,
music or text from the games.
