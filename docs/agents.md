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

## The turn always finishes

A model can fail in many ways, and a game on AWBW has a clock. So when any of these happens, the
built-in bot plays whatever is left of the turn and ends it:

- the request to the model fails;
- the model stops calling tools without ending its turn (it is asked once to carry on first);
- the model declines to continue, or its reply is cut off;
- the turn reaches `maxStepsPerTurn` model requests;
- the game reaches `maxTokensPerGame`. From then on the bot plays alone and the model is not called.

Every turn returns a report saying how it ended and why, how many requests and tokens it used, and
which calls the rules rejected.

## Providers

API keys are read from the environment and never from an agent file.

| Provider | Key | How it is called | Run against the live API? |
| --- | --- | --- | --- |
| `anthropic` | `ANTHROPIC_API_KEY`, or a profile from `ant auth login` | The official SDK, Messages API | No |
| `openai` | `OPENAI_API_KEY` | Responses API over HTTP | No |
| `gemini` | `GEMINI_API_KEY` | Interactions API over HTTP | No |
| `scripted` | none | The built-in bot's moves, sent through the same tools | Yes, it is the dry run |

**None of the three model providers has been run against its live API yet.** No key was available
when they were written. Each is tested against request and response shapes taken from the
provider's documentation in December 2026, and the Claude adapter is checked by the SDK's types.
Expect to fix small things on first contact, most likely in the OpenAI and Gemini adapters.

Things worth knowing about each:

- **Claude.** Defaults to `claude-opus-5-5` with adaptive thinking. The instructions are cached, so
  after the first request of a turn most input tokens are billed at the cached rate. On models
  that support it, a request the model's safety classifiers decline is retried on a fallback model
  inside the same call.
- **OpenAI.** The conversation is kept on your machine and resent each step with `store: false`, so
  OpenAI does not retain it beyond the request.
- **Gemini.** The Interactions API keeps each turn's conversation on Google's side, and each step
  refers to the last by id. That is how Google's documentation returns tool results, and it keeps
  the model's reasoning intact between steps. Google stores those conversations under its normal
  retention.
- The fields used to count Gemini tokens were not in the documentation that was read, so Gemini
  token counts may show as zero until that is checked. The step limit still applies.

## What a game costs

Not measured yet. A turn takes one model request per batch of tool calls, typically ten to thirty,
and each request resends the turn so far. `maxStepsPerTurn` and `maxTokensPerGame` in the agent
file cap it. Start with a short game and read the token counts the runner prints before leaving
an agent to play unattended.

## Running one

```sh
npm run agent -- agents/demo.scripted.json                  # dry run: no key, no cost
npm run agent -- agents/andy.claude.example.json --verbose  # a real model against the built-in bot
```

Options: `--map N`, `--games N`, `--opponent easy|normal|hard`, `--opponent-co NAME`, `--second`
(move second), `--days N`, `--verbose` (print every tool call and what the model wrote).

Agents play offline for now. Signing in to AWBW from the harness is the next phase.
