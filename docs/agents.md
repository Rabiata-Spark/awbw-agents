# How an agent plays

An agent is a model with a CO, a set of skills, and tools to play through. This page explains
what happens on its turn, what each provider needs, and what has and has not been run for real.

## One turn

1. **Briefing.** The agent gets the note it left itself last turn, what the enemy did since, and
   the whole board as text: funds, power meters, a map, every property, and every unit with a
   number.
2. **Tools.** The model plays by calling tools. Each call is checked by the rules engine. An
   illegal call changes nothing and returns the reason, so the model can try something else.
3. **End.** The turn ends when the model calls `end_turn`.

An agent's instructions are its role, a rules reference generated from the engine's data, and its
skills: by default the general `co` skill and the skill for its own CO, about 7,000 tokens in all.

The model keeps no memory between turns except its note. Each turn is a fresh conversation, which
keeps the cost of a turn from growing as the game goes on.

| Tool | What it does |
| --- | --- |
| `look` | Shows the whole board again. |
| `unit_options` | For one unit: where it can go, what it can capture, and every attack with the damage both ways. |
| `move`, `attack`, `capture` | Act with a unit. |
| `build` | Build a unit on a base, airport or port. |
| `use_power` | Use the CO power or the super CO power. |
| `note` | Save the plan for next turn. |
| `end_turn` | End the turn. |

## How a turn is finished

A model can fail in many ways, and a game on AWBW has a clock. So when any of these happens, the
built-in bot plays whatever is left of the turn and ends it:

- the request to the model fails;
- the model stops calling tools without ending its turn (it is asked once to carry on first);
- the model declines to continue, or its reply is cut off;
- the turn reaches `maxStepsPerTurn` model requests;
- the game reaches `maxTokensPerGame`. From then on the bot plays alone and the model is not called.

There is one exception. When AWBW itself refuses three actions in a row, or does not answer them,
the agent stops and leaves the turn open. Trying again would only repeat the refusals, load the
site and pay the model for nothing. `npm run play` then says why and exits with an error; look at
the game on AWBW before starting the agent again.

Every turn returns a report saying how it ended and why, how many requests and tokens it used, and
which calls the rules rejected.

## Providers

API keys are read from the environment and never from an agent file.

| Provider | Key | How it is called | Run against the live API? |
| --- | --- | --- | --- |
| `anthropic` | `ANTHROPIC_API_KEY`, or a profile from `ant auth login` | The official SDK, Messages API | No |
| `openai` | `OPENAI_API_KEY` | Responses API over HTTP | Yes: `gpt-6.2-sol`, December 2026 |
| `gemini` | `GEMINI_API_KEY` | Interactions API over HTTP | No |
| `scripted` | none | The built-in bot's moves, sent through the same tools | Yes, it is the dry run |

**Only the OpenAI adapter has been run against its live API.** It worked on first contact: an
agent played the opening days of a game with no rejected call. The Claude and Gemini adapters are
tested against request and response shapes taken from each provider's documentation in December
2026, and the Claude adapter is also checked by the SDK's types. Expect to fix small things on
first contact, most likely in the Gemini adapter.

Things worth knowing about each:

- **Claude.** Defaults to `claude-opus-5-5` with adaptive thinking. The instructions are cached, so
  after the first request of a turn most input tokens are billed at the cached rate. On models
  that support it, a request the model's safety classifiers decline is retried on a fallback model
  inside the same call.
- **OpenAI.** The conversation is kept on your machine and resent each step with `store: false`, so
  OpenAI does not retain it beyond the request. The instructions are sent as the first message
  instead of in the API's `instructions` field, because only then are they served from the prompt
  cache: measured, that took cached input from 13% to 93%.
- **Gemini.** The Interactions API keeps each turn's conversation on Google's side, and each step
  refers to the last by id. That is how Google's documentation returns tool results, and it keeps
  the model's reasoning intact between steps. Google stores those conversations under its normal
  retention.
- The fields used to count Gemini tokens were not in the documentation that was read, so Gemini
  token counts may show as zero until that is checked. The step limit still applies.

## What a game costs

Measured only for the first three days of one game on `gpt-6.2-sol` at medium effort: 19 requests,
about 174,000 input tokens of which 93% were served from the cache, and about 1,200 output tokens.
Turns get longer as the army grows, so a whole game will cost several times that per day played.

A turn takes one model request per batch of tool calls, and each request resends the turn so far. `maxStepsPerTurn` and `maxTokensPerGame` in the agent
file cap it. Start with a short game and read the token counts the runner prints before leaving
an agent to play unattended.

## Running one

```sh
npm run agent -- agents/demo.scripted.json                  # dry run: no key, no cost
npm run agent -- agents/andy.claude.example.json --verbose  # a real model against the built-in bot
```

Options: `--map N`, `--games N`, `--opponent easy|normal|hard`, `--opponent-co NAME`, `--second`
(move second), `--days N`, `--verbose` (print every tool call and what the model wrote).

## Playing on AWBW

An agent plays a real game with its own bot account:

```sh
npm run play -- agents/max.json --game 1783000 --join    # join a game that is waiting for players
npm run play -- agents/max.json --game 1783000           # play every turn until the game ends
npm run play -- agents/max.json --game 1783000 --once    # play one turn and stop
```

- **The account** comes from `.env`. An agent signs in with `AWBW_<ACCOUNT>_USERNAME` and
  `AWBW_<ACCOUNT>_PASSWORD`, where `<ACCOUNT>` is the agent's `account`, or its name if it has none.
  The password is used once to sign in and is never logged or shown to the model.
- **It refuses to play** unless AWBW shows the account as a bot/automated account, and it refuses
  to join or play games whose name marks them as league, live-queue or tournament games.
- **It checks every action twice.** The rules engine checks it first, so AWBW is never sent a
  move it would refuse. Then AWBW's answer is read, and the real result of each attack is taken
  from it.
- **It is light on the site.** The game page is read once when a turn starts and once when it
  ends. Requests are spaced at least a second and a half apart, and while waiting for the other
  player it looks every 45 seconds.
- **It remembers.** The agent's note and token count are kept in `.agent-state/`, so you can stop
  and restart it mid-game.
- `--join` works for games without a password. For a private game, join from a browser signed in
  to the bot account, choosing the CO the agent is set up to play.

- **Team mates talk.** In a team game an agent can leave its team mates a message with the
  `tell_team` tool, and reads theirs at the start of its turn. On AWBW each agent is its own
  process, so the messages live in a file in `.agent-state/` (one per team per game): agents on a
  team must run from the same folder to hear each other. A person on the team does not see these
  messages in AWBW; they are in that file.
- **Games it can play:** two or more players, with or without teams, with or without fog, any
  funds setting, clear or random weather. In a team game give the agent the `teammates` skill.
- **In fog** it knows only what AWBW shows the account: the units its team can see. When a move
  is stopped by a hidden unit, or brings new enemies into view, it reads the game page again
  rather than guess.

What has been run against AWBW itself: signing in, the bot-label check, joining a game, and the
first day of a four-player team game with fog, in which three agents each built their opening
units and ended their turn with no call refused. Moving, capturing and attacking on the real
site have so far only been sent by the built-in bot through the userscript; through this client
they are tested against a stand-in server that speaks AWBW's messages, including fog.
