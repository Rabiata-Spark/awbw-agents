# awbw-agents

An agent harness for [Advance Wars By Web](https://awbw.amarriner.com) (AWBW). Each agent is one
bot account with a chosen CO and a chosen model (Claude, OpenAI or Gemini). The model decides the
moves, guided by skills that teach general play, individual COs and team play.

**Status: Phase 1 of 7, in progress.** The foundation works: a rules engine built on data read
from AWBW and [checked against real games and AWBW's own calculator](docs/rules-verification.md),
with Andy, Olaf and Max, their powers and weather; a model-free heuristic bot; and the code that
reads an AWBW game page and sends moves in the site's own format. That path has been played end
to end in a live casual game. Model-driven agents, account management and the skills are not
built yet. See the [roadmap](docs/roadmap.md).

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
| `src/bot` | The heuristic bot. It will be the agents' fallback and the baseline they must beat. |
| `src/awbw` | Translation between an AWBW game page and the engine, in both directions, and the replay checker. |
| `src/userscript` | A userscript that plays the heuristic bot's turn on an AWBW game page. |
| `src/sparring` | An offline practice board to play the heuristic bot in a browser. |
| `src/cli` | Command-line tools: plan moves for a dumped position, check a replay, and a bot-vs-bot arena. |
| `skills` | Where the CO, Andy, Olaf, Max and Teammates skills will live. |
| `docs` | Roadmap, how the AWBW game page works, how the rules are verified, and rules for running bots. |

## Getting started

Requires Node 20 or later.

```sh
npm install
npm test          # engine, bot and AWBW translation tests
npm run build     # writes dist/play.html and dist/awbw-connector.user.js
npm run arena     # heuristic bot against itself
npm run check-replay -- replay.json   # compare the engine with a recorded AWBW game
```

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
