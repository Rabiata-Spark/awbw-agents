# awbw-agents

An agent harness for [Advance Wars By Web](https://awbw.amarriner.com) (AWBW). Each agent is one
bot account with a chosen CO and a chosen model (Claude, OpenAI or Gemini). The model decides the
moves, guided by skills that teach general play, individual COs and team play.

**Status: Phase 0 of 7.** The foundation works: a rules engine, a model-free heuristic bot, and
the code that reads an AWBW game page and sends moves in the site's own format. That path has
been played end to end in a live casual game. Model-driven agents, account management and the
skills are not built yet. See the [roadmap](docs/roadmap.md).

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
| `src/engine` | Rules engine: movement, damage, capture, income, repairs, fuel, win conditions. |
| `src/bot` | The heuristic bot. It will be the agents' fallback and the baseline they must beat. |
| `src/awbw` | Translation between an AWBW game page and the engine, in both directions. |
| `src/userscript` | A userscript that plays the heuristic bot's turn on an AWBW game page. |
| `src/sparring` | An offline practice board to play the heuristic bot in a browser. |
| `src/cli` | Command-line tools: plan moves for a dumped position, and a bot-vs-bot arena. |
| `skills` | Where the CO, Andy, Olaf, Max and Teammates skills will live. |
| `docs` | Roadmap, notes on how the AWBW game page works, and rules for running bots. |

## Getting started

Requires Node 20 or later.

```sh
npm install
npm test          # engine, bot and AWBW translation tests
npm run build     # writes dist/play.html and dist/awbw-connector.user.js
npm run arena     # heuristic bot against itself
```

- **Practice offline:** open `dist/play.html` in a browser.
- **Play on AWBW:** install `dist/awbw-connector.user.js` in a userscript manager, open a casual
  game as your bot account, and use *Preview* before *Play turn*. Keep the tab visible while it
  plays; the game page pauses in the background.

## Known limits

- The damage chart, unit stats and terrain costs were written from memory and are not yet checked
  against AWBW. The site computes the real results, so this affects the bot's judgement, not
  correctness of play. Phase 1 replaces them with verified data.
- No CO effects or powers, no fog, no weather, no ammo, no transports or joining.
- Two-player games only. Naval units, Piperunner and Black Bomb are not understood; the bot stops
  and says so when one is on the board.
- The heuristic bot is weak. It has no plan beyond one turn and does not coordinate units.

## License

[MIT](LICENSE). Advance Wars is a trademark of Nintendo. This repository contains no game art,
music or text from the games.
