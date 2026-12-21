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

The game page only carries the movement table for every weather when the game has random
weather, so the rain and snow tables were read from such a game.

CO effects are taken from AWBW's CO chart (`co.php`), which also states that every CO gets +10%
attack and +10% defence while either power is active.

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

## The damage formula, checked against AWBW's calculator

AWBW has its own damage calculator. Asked on 2026-12-21, it gave the lowest and highest damage
for 14 fights chosen to exercise terrain, reduced HP, and Andy's, Max's and Olaf's bonuses on
both powers. The engine reproduces all 28 numbers exactly, rounding included. They are kept as
a test (`test/cos.test.ts`), so the formula cannot drift.

```
damage % = (base × attack% / 100 + luck) × (attacker HP / 10) × (200 − (defence% + stars × defender HP)) / 100
```

rounded up to the nearest 0.05 and then down to a whole number. Luck is 0 to 9; HP is the
displayed 1 to 10.

## The power meter

One game's 83 fights were replayed on the game page itself, comparing the meter AWBW reported
after each with this rule: damage is valued at the unit's cost times the displayed HP lost, the
side that lost it gains that in full, and the side that dealt it gains half. It matched in 136 of
136 cases where the meter was below its cap, and the remaining 30 were all a meter already full
at the super power's cost. The same game showed a super power emptying the meter, nothing
charging while a power is active, and every star costing a fifth more after one use.

## Results from replays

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

Those figures are from before any CO was modelled. Every disagreement is an effect of a CO the
engine still does not model:

- **15 captures** by the Sami player took 15 capture points instead of 10. Sami's foot soldiers
  capture at one and a half times the normal rate.
- **3 fuel counts** for the Eagle player's B-Copters were 2 higher than the engine expected, per
  day flown. Eagle's air units burn 2 less fuel a day.

The check also found a real engine bug, now fixed: a player with no units on day 1, before
building anything, was declared defeated.

## What is not verified

- No replay with Andy, Olaf or Max using a power has been checked yet. Their effects are
  implemented from the CO chart and the calculator, not observed in play.
- Whether the CO power spends only its own cost, leaving the rest of the meter. The engine
  assumes so; the one power seen in a replay was a super power.
- Olaf's and Max's star counts (3 and 7, 3 and 6) are from memory. Andy's (3 and 6) were read
  from a live game. On AWBW the real costs are read from the page, so this only affects offline
  play.
- Winter Fury leaves units at no less than 0.1 HP on AWBW; the engine's smallest HP is 1 in 100.
- Whether snow or rain changes anything besides movement costs in games without fog.

- Damage is confirmed only within the band described above, on 35 fights, none involving a
  naval unit.
- Sami and Javier also change damage. The 5 fights in that game happened to fall inside the
  engine's bands; that is not evidence the engine handles those COs.
- Naval movement, pipes, fog, weather, and the actions the engine does not implement yet (load,
  unload, join, supply, hide, powers) have not been checked. The checker stops at the first such
  action and says so.
