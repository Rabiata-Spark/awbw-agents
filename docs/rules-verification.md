# How the rules are verified

The engine's rules are checked against games that were really played on AWBW. This page says
where the data comes from, how the check works, and what it found.

## Where the numbers come from

`src/engine/awbw-data.json` was read from the live site on 2026-12-21. It holds game facts only:

| Data | Read from |
| --- | --- |
| Unit stats: cost, movement, fuel, ammo, range, vision | The game page's `genericUnits` |
| Damage charts for primary and secondary weapons | `js/damage_inc.json` |
| Movement cost of every terrain for every movement type | The game page's `moveCosts` |
| Terrain defence | `terrain_defense` on the game page's tiles |

Movement costs are for clear weather. The game page only loads the table for the weather in
play, so the rain and snow tables are not captured yet.

## How a replay is checked

AWBW serves every finished turn of a game as a list of actions with their results. `checkReplay`
(in `src/awbw/replay.ts`) walks such a game through the engine and, for each action, compares
what the engine says should happen with what did happen:

| Check | What is compared |
| --- | --- |
| move legal | The engine allows the exact path the unit walked. |
| fuel | Fuel left after the move. |
| capture | Capture points left, and the new owner once a capture completes. |
| attack legal | The engine allows that unit to attack that target from there. |
| damage, counterattack | The HP left is one the engine's formula can produce, over every luck roll. |
| ammo | Ammo left on both units after the fight. |
| build | The engine allows the build. |
| funds | Funds at the start of the next player's turn, after income and repairs. |
| repair | HP of every unit repaired at the start of the turn. |

Replays show only the displayed HP (1 to 10), so a unit's true HP is known to within ten points.
The damage check accepts any result consistent with that band. It catches a wrong formula or a
wrong chart value, but it cannot confirm exact rounding.

After each comparison the checker takes the replay's value, so one disagreement is counted once
and does not cascade.

To check a game yourself, evaluate `dumpReplayJs(turns)` on its game page, save the output, and
run:

```sh
npm run check-replay -- replay.json
```

The recorder asks the site for one turn at a time, half a second apart, and replaces every player
and unit id with a small number.

## Results so far

Two games were checked on 2026-12-21: 14 turns of a public game (Sami against Javier) and 20
turns of a casual game played by this project's own bot (Eagle against Andy). No replay is
stored in this repository.

| Check | Agree | Disagree |
| --- | ---: | ---: |
| move legal | 169 | 0 |
| fuel | 166 | 3 |
| capture | 72 | 15 |
| attack legal | 35 | 0 |
| damage | 35 | 0 |
| counterattack | 35 | 0 |
| ammo | 57 | 0 |
| build | 71 | 0 |
| funds | 34 | 0 |
| repair | 105 | 0 |

Every disagreement is a CO effect, which the engine does not model yet:

- **15 captures** by the Sami player took 15 capture points instead of 10. Sami's foot soldiers
  capture at one and a half times the normal rate.
- **3 fuel counts** for the Eagle player's B-Copters were 2 higher than the engine expected, per
  day flown. Eagle's air units burn 2 less fuel a day.

The check also found a real engine bug, now fixed: a player with no units on day 1, before
building anything, was declared defeated.

## What is not verified

- Damage is confirmed only within the band described above, on 35 fights, none involving a
  naval unit.
- Sami and Javier also change damage. The 5 fights in that game happened to fall inside the
  engine's bands; that is not evidence the engine handles those COs.
- Naval movement, pipes, fog, weather, and the actions the engine does not implement yet (load,
  unload, join, supply, hide, powers) have not been checked. The checker stops at the first such
  action and says so.
