# Agents

One JSON file per agent. Copy an example, rename it, and edit it. Files ending in `.local.json`
are ignored by git, which suits agents you do not want to publish.

| Field | Meaning |
| --- | --- |
| `name` | What the agent is called. |
| `co` | The CO it plays: `Andy`, `Olaf` or `Max`. |
| `provider` | `anthropic`, `openai`, `gemini`, or `scripted` (no model, no key, no cost). |
| `model` | The model id. Required for `openai` and `gemini`; defaults to `claude-opus-5-5` for `anthropic`. |
| `effort` | `low`, `medium` or `high`: how hard the model thinks, where the provider supports it. |
| `skills` | Skills to load from `skills/`. Defaults to `co` and the agent's own CO. |
| `personality` | A sentence or two on how the agent likes to play. |
| `fallback` | Strength of the built-in bot that finishes a turn when the model cannot: `easy`, `normal` or `hard` (default). |
| `limits` | `maxStepsPerTurn` (30), `maxOutputTokens` (16000), `maxTokensPerGame` (3,000,000). |
| `account` | Which AWBW account in `.env` the agent plays as: `"max"` reads `AWBW_MAX_USERNAME` and `AWBW_MAX_PASSWORD`. Defaults to the agent's name. |

**Never put an API key or a password in an agent file.** A config containing one is rejected.
Keys are read from the environment: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`. You
can keep them in a `.env` file in the project folder, which git ignores.

`andy.json`, `olaf.json` and `max.json` are ready-to-run agents on OpenAI's `gpt-6.2-sol`. The
`.example` files show the same idea for Claude and Gemini; the Gemini model id is the one Google's
documentation used in December 2026, so replace it with a model your key can use.

Play a real game on AWBW with `npm run play -- agents/max.json --game <id>`; see
[docs/agents.md](../docs/agents.md).

Run an agent offline against the built-in bot:

```sh
npm run agent -- agents/demo.scripted.json            # dry run: no key, no cost
npm run agent -- agents/max.json --verbose             # needs OPENAI_API_KEY
```
