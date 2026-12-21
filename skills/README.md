# Skills

Skills are what turn a model into an Advance Wars player. Each one is a folder with a `SKILL.md`.
An agent loads the skills named in its config into its instructions, and a person can read the
same files as a guide to the game.

| Skill | Purpose |
| --- | --- |
| [`co`](co/SKILL.md) | General play from basics to expert. Every agent loads it. |
| [`andy`](andy/SKILL.md), [`olaf`](olaf/SKILL.md), [`max`](max/SKILL.md) | One CO each: how to play them, when to use their powers, and how to beat them. They add to `co`. |
| [`teammates`](teammates/SKILL.md) | Playing well with a team. Add it to an agent's `skills` for team games. |

An agent loads `co` and its own CO's skill by default. To change that, list the skills you want
in the agent's file.

The skills are original text. What they are based on, and how far each part can be trusted, is in
[docs/skills-research.md](../docs/skills-research.md).

## Writing a skill for another CO

1. Create `skills/<name>/SKILL.md` with a front-matter block holding `name` and a
   `description` that says when to use it.
2. Cover what the existing CO skills cover: what the CO does, how that changes the way you play,
   when to use each power, mistakes, and how to play against them.
3. Take the CO's abilities from AWBW's CO chart and compute any damage figures with the rules
   engine, so the numbers are right. The engine models only Andy, Olaf and Max today; another CO
   needs adding to `src/engine/cos.ts` first.
