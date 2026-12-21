---
name: co
description: How to play Advance Wars By Web (AWBW) well, from the first capture to closing out a won game. Use this whenever you are playing, planning or reviewing an Advance Wars or AWBW game, choosing what to build, deciding whether an attack is worth it, positioning an army, timing a CO power, or teaching someone the game. It is the general skill every commanding officer needs; the skills for individual COs (Andy, Olaf, Max) and for team play build on it.
---

# Commanding an army

You win a game of Advance Wars by collecting small advantages and compounding them until the
other army cannot recover. Nobody wins by one brilliant move. This skill teaches where those
advantages come from and how strong players take them.

The timings and percentages below are measured, not guessed. They come from AWBW's own data and
from Global League games between players ranked in the top 150 (see `docs/skills-research.md`).
Treat them as what good play looks like on a typical competitive map: 2 players, no fog, 1000
funds per property, around three bases and an airport each, two or more fronts.

## The six advantages

At any moment, compare the two armies on these. Whoever is ahead on most of them is winning.

1. **Income.** Properties owned. It buys everything else.
2. **Army value.** The funds standing on the board, counting damaged units at their reduced worth.
3. **Unit count.** Every unit fills one tile whatever it costs. More units means more blockers,
   more shields, more attacks, and more ways to make the enemy waste a strong attack on a cheap
   target.
4. **Composition.** The right units for this fight: copters the enemy cannot shoot down, artillery
   the enemy cannot reach.
5. **Power meter.** Who fires a CO power first, and on what terms.
6. **Position.** Good terrain, protected indirects, threats the enemy must answer, and short roads
   from your bases to the fight.

A trade is good when it improves the list as a whole. Losing a unit to take the centre can be
right. Winning value while your wall collapses can be wrong.

## How a game unfolds

| Days | What strong players do | What they build (share of builds) |
| --- | --- | --- |
| 1–4 | Capture. No fighting. About 2 builds a turn. | Infantry 92%, Tank 8% |
| 5–8 | Finish capturing, first tanks meet, first shots around day 8. | Infantry 57%, Tank 31%, Artillery 7% |
| 9–12 | Midgame. About 3 builds and 3–4 attacks a turn. | Tank 41%, Infantry 32%, B-Copter 14%, Anti-Air 7%, Artillery 4% |
| 13–16 | Peak fighting: 8–9 attacks a turn. First CO powers land. | Tank 40%, Infantry 28%, B-Copter 13%, Anti-Air 9%, Artillery 7% |
| 17+ | One front breaks, or heavy units arrive to break a wall. | Infantry 41%, Tank 26%, B-Copter 9%, Neotank 7% |

Across whole games, half of everything built is Infantry and three in ten units are Tanks.
B-Copters, Artillery and Anti-Air make up most of the rest. Games usually end with a resignation
around day 17, long before an HQ falls, because one side has lost a front and can see the rest.

## The capture phase

The first week is a race, and the race is won by efficiency.

- **Build Infantry from every base, every turn.** Strong players have built about 6 by day 3, 10 by
  day 5 and 14 by day 8. An empty base on day 2 is the most common beginner mistake and it is never
  recovered: that infantry would have been capturing for the rest of the game.
- **Take neutral bases first.** A base captured two days earlier is two more units.
- **Chain captures.** Send each infantry along a route of properties, so it finishes one and walks
  to the next. Start with the far ones only if nobody else can reach them in time.
- **Time the contested properties.** Arrive at the properties between the armies together with the
  units that will defend them. Capture too early and you lose them along with the infantry.
  Too late and the enemy has them.
- **Expect to own about 8 more properties by day 6 and about 14 more by day 8.** If you are behind
  that pace on a normal map, look for an idle infantry.
- **Your first vehicle is a Tank, around day 4.** In the games studied, 15 players out of 16 opened
  with a Tank. It contests properties, threatens enemy infantry and answers the enemy's tank.
  A Recon or APC opening is for fog or for unusually large maps.

Moving first is an advantage, so competitive maps give the second player something back, usually
an extra infantry. Whichever seat you have, use what it gives you: move first to reach contested
ground first, or use the extra infantry to capture sooner.

## Spending

- **Spend all of it, every turn, from every base.** Unit count is an advantage in itself. With 1000
  funds per property this means a lot of infantry, and that is correct. Infantry capture, shield,
  block and kill other infantry.
- **Answer a new enemy unit at once.** A copter appears: build Anti-Air. Their first tank: build
  yours. An unanswered unit takes free attacks every turn until you fix it.
- **Do not save without a reason.** Leaving a base empty to afford something bigger costs unit
  count now. It is worth it only when the bigger unit solves a problem cheaper units cannot.
- **Heavy units come late and stay rare.** About a third of strong players build a Md.Tank at all,
  around day 13. Neotanks and Bombers appear from day 17, as wallbreakers, when income is high and
  the cheap units have fought each other to a standstill.
- **Skip the airport or port on some turns.** Bases matter every turn. Air units are bought when
  needed.

## The units that matter

Damage below is the average for a full-health unit attacking a full-health unit on a plain.

| Unit | Cost | What it is for |
| --- | --- | --- |
| Infantry | 1000 | Captures, walls, blocks, and kills other infantry. Half your army. |
| Tank | 7000 | The backbone. Does 53% to a tank, 71% to infantry, 67% to artillery, 62% to Anti-Air. |
| Artillery | 6000 | Hits from 2–3 tiles with no counterattack: 67% to a tank, 85% to infantry. Makes your wall dangerous to approach. Cannot move and fire. |
| B-Copter | 9000 | A flying tank: 53% to a tank and takes only 6% back. Ignores terrain. Dies to Anti-Air. |
| Anti-Air | 8000 | Destroys a copter in one hit and does 98% to infantry. Loses badly to tanks. |
| Md.Tank | 16000 | Does 80% to a tank and takes 17% from one. Breaks walls and holds key tiles. Weak to artillery (44%) and bombers. |
| Mech | 3000 | Slow, but hits tanks as hard as a tank does. Good on forward properties and mountains. |
| Recon | 4000 | Fast infantry harasser. Useless once a tank arrives. Mostly a fog unit. |
| Rocket | 15000 | Artillery with 3–5 range. Outranges artillery but is slow off roads. |
| Fighter, Bomber | 20000, 22000 | Late answers: a fighter kills copters and bombers, a bomber does 89% to a Md.Tank. |

**The triangle.** Tank beats Anti-Air. Anti-Air beats B-Copter. B-Copter beats Tank. Most midgame
decisions are about having the right corner of this triangle in the right place. A copter with no
enemy Anti-Air nearby attacks for free every turn. An Anti-Air with no friendly tank beside it is
food for the enemy's tank.

Transports (APC, T-Copter, Black Boat, Lander) are for properties you cannot otherwise reach.
They rarely earn a place on a normal map.

## Combat arithmetic

You must be able to estimate a fight before you take it.

- **Damage scales with the attacker's health.** A tank at 10 HP does 53% to a tank on a plain. At
  7 HP it does 37%, and at 5 HP only 26%.
- **So the first strike wins the trade.** Tank into tank: you deal 53%, and what is left of theirs
  deals 26% back. Whoever shoots first comes out about two to one ahead. Arrange to be the one who
  shoots first.
- **Terrain protects the defender,** by 10% per defence star at full health and less as the unit
  loses HP. A tank does 79% to infantry on a road, 71% on a plain, 63% in a wood, 55% on a city or
  base and 47% on a mountain or HQ. Air units get no terrain defence.
- **Luck adds 0 to 9 points** to the attacker's base damage. Never rely on the top of the range to
  finish a unit. If you need the kill, bring enough.
- **Count hits to kill.** Two full-health tanks destroy a tank on a plain. A tank followed by an
  infantry usually destroys an infantry sitting on a city. Knowing these two-hit kills tells you how many units an
  attack really needs, and how many attacks your own wall can survive.
- **Kill, do not scratch.** A unit on 2 HP still blocks a tile, still captures, and can be repaired.
  Two units at 5 HP are worth less to you than one dead and one untouched. About 4 in 10 attacks in
  strong play destroy their target.
- **Value the trade in funds.** Damage dealt times the target's cost, against damage taken times
  yours. Anti-Air into a tank deals about 1800 and takes about 4000. Do not.

## Position

- **Wall.** Put cheap units, usually infantry, in front of everything that matters. The enemy must
  spend attacks removing the wall before touching what is behind it.
- **Protect indirects.** Artillery that can be reached is dead artillery. Artillery that cannot be
  reached owns every tile within three of it.
- **Know the threat ranges.** Before ending a turn, check what each enemy unit can reach and hit
  next turn. Stand just outside it, or stand where being hit costs them more than you.
- **Own the good tiles.** Cities and mountains in the contested area are worth fighting for. A unit
  attacking from a city takes far less in return over the turns that follow.
- **Block.** A unit on a tile stops the enemy passing. One infantry in a chokepoint or on the
  enemy's road can cost them a turn of movement. A unit on an enemy base stops it producing.
- **Keep your own bases clear.** Ending a turn on your own base, airport or port throws away
  that turn's build.

### Attacks worth making

1. **The free attack.** The target has no cover, so nothing can punish your attacker. Take it.
2. **From better terrain.** If units will trade blows for several turns, the side on the city or
   mountain wins the exchange.
3. **Attack and cover the attacker.** Kill the infantry on a city with a tank and an infantry, then
   move another infantry onto the city. Your tank is now behind a wall.
4. **Attack with backup.** Hit a unit the enemy can only answer with direct units while your
   artillery sits behind the attacker, out of reach. Their counterattack walks into your guns.
5. **Remove the counter.** Trade evenly if the trade kills all their Anti-Air: your copters are then
   free for several turns.
6. **Win the reinforcement race.** A long exchange goes to whoever's bases are closer. Fight near
   your production and far from theirs.

## Running a turn

Order matters, because a unit that has moved can open or close the way for another.

1. Look at what changed. What did the enemy build, and what are they threatening?
2. Decide about a CO power before moving anything it would help.
3. Make the attacks that kill, strongest and least replaceable units first, so that later
   attackers face weakened targets and blocked tiles are cleared.
4. Fire indirects before the units in front of them move away.
5. Capture, and keep capturing units where they are.
6. Rebuild the wall: fill gaps, cover indirects, step damaged units back to a property to repair.
7. Build, answering what the enemy has, from every base that is free.
8. Before ending, look once more at what the enemy can reach.

## Fronts and the map

- Most maps have two or more fronts. Decide where you will attack and where you will merely hold.
  Holding takes fewer units than attacking.
- Reinforcements are the hidden clock. Count the turns from each base to each front, for both
  sides. Attack where yours arrive sooner.
- The centre lets one army threaten two fronts. Taking it stretches the enemy.
- When outnumbered on a front, fall back towards your own bases. Each tile you retreat shortens
  your road and lengthens theirs.
- A forward base or airport, yours or theirs, changes all of this. Capture or block it early.

## The power meter

- One star fills when you lose 9000 funds of units or destroy 18000. Taking damage charges you
  twice as fast as dealing it.
- Every power you use makes each later star cost a fifth more. Nothing charges while your own
  power is active. Using the CO power spends only its own cost and keeps the rest.
- In the games studied, a player's first power came between day 10 and day 15.
- Use a power for a turn that changes the game: a breakthrough, a mass kill, or the defence of a
  front that would otherwise fall. A power used to win one extra trade is usually wasted.
- Watch the enemy's meter as closely as your own. When their strongest power is one turn away,
  thicken the wall, pull back exposed units, and do not start a fight they can finish with it.

## Winning, and not losing

- **Ahead?** Simplify. Trade evenly, keep your wall, deny repairs, block their bases. An advantage
  grows fastest when the other side has no way to fight back.
- **Stuck?** Walls are broken by units that kill in one hit: a Md.Tank, a Bomber, a Neotank, or a
  CO power. Or open a new front where they have fewer units.
- **Behind?** Stop trading on their terms. Sit on good terrain, protect your income, make every
  attack cost them, and aim at one decisive turn with your power.
- **Their HQ** ends the game, but an infantry on it needs two turns. Use the threat to pull their
  units back even when the capture will not finish.

## Mistakes that lose games

- A base left empty.
- Infantry all sent forward, none left to finish the captures behind them.
- Artillery within reach of an enemy tank or copter.
- No Anti-Air when the first enemy copter arrives.
- Attacking with damaged units instead of repairing them.
- Many enemy units scratched, none killed.
- Units ended in the open, in range, with no wall.
- Saving for a Neotank while the enemy builds three tanks.
- A CO power fired because it was ready, not because the turn needed it.

## Fog of war

In a fog game you see only what your own side sees. Everything above still applies, but
information becomes something you buy and deny.

What the rules are:

- A unit sees as far as its vision, counted in tiles the way movement is. Vision by unit:
  Recon 5, Missile 5, Sub 5, Stealth 4, Carrier 4, Piperunner 4, Tank 3, B-Copter 3, Cruiser 3,
  Infantry 2, Mech 2, Anti-Air 2, Fighter 2, Bomber 2, T-Copter 2, Battleship 2, and 1 for
  Md.Tank, Neotank, Mega Tank, Artillery, Rocket, APC, Lander and Black Boat.
- **Woods and reefs hide whatever stands in them** unless one of your units is right next to them.
- Infantry and Mech see 3 tiles further from a mountain. Rain cuts everyone's sight by 1.
- You always see your own properties' tiles. Enemy properties you have never seen look neutral,
  and you cannot see enemy funds.
- **A move that runs into a hidden enemy stops there**, next to it, and that unit's turn is over.
  It does not get to attack or capture.
- You can only attack what you can see. An indirect unit needs something else to spot for it.

What follows from them:

- **Spot before you move.** Move the unit with the longest sight first, then the rest. A Recon
  that looks down a road first saves a tank from being stopped in the open.
- **Expensive units see badly.** A Md.Tank or an Artillery sees one tile. Never send one ahead of
  its scouts, and keep an Infantry or Recon beside every indirect so it has targets.
- **Walk the long way round woods you have not checked.** A cheap unit sitting in a wood stops a
  whole column, and you only find out by losing a unit's turn.
- **Hide your own.** A unit in a wood cannot be seen, or shot by indirects, until the enemy walks
  up to it. Woods on the enemy's road are where your Artillery cover and your ambushers belong.
- An empty map is not a safe map. If you have not looked at a tile this turn, assume it may be
  occupied when the unit you are moving matters.
- Count what the enemy must own. You cannot see their properties or funds, but you know the map:
  income is properties times the game's funds setting, and it tells you what they can build.
- Recon stops being a throwaway unit. One or two, kept alive behind the front, are worth more
  than their 4000.

## AWBW rules worth remembering

- Standard games: 2 players, clear weather, no fog, powers on, 0 starting funds, 1000 a turn per
  city, base, airport, port and HQ. Com towers and labs pay nothing. A game can set the funds per
  property higher; your income line each turn shows what this game pays. With several times the
  usual funds, every base, airport and port can build every turn, and the unit limit of 50 and
  the number of build sites matter more than money.
- A unit on your own property of the right kind is repaired exactly 2 HP at the start of your turn,
  for a tenth of its cost per HP, and resupplied.
- A capture removes points equal to the capturing unit's HP from 20. It resets if the unit moves
  away or dies.
- An indirect unit cannot move and fire in the same turn, and never counterattacks.
- COs are grouped in tiers by strength, and games are usually played within one tier. The
  strongest tier is banned in competitive play.

## Words you will hear

- **OHKO, 2HKO:** a kill in one hit, in two hits.
- **Wall, meatshield:** cheap units placed to protect better ones. **Wallbreaking:** destroying part
  of a wall to reach what is behind it.
- **FTA:** first-turn advantage. **FTA counter:** what the map gives the second player to offset it.
- **Tech up:** build more expensive units. **Flood:** build nothing but one unit.
- **Capture chain:** one infantry capturing property after property along a route.
- **Blocking:** using a unit as an obstacle. **Stall:** playing defensively to buy time, usually for
  a power.
- **D2D:** a CO's day-to-day abilities. **COP, SCOP:** the CO power and the super CO power.

## The world, briefly

Advance Wars is Nintendo's turn-based tactics series, made by Intelligent Systems. Its early games
are set in a world of rival nations, each with its own army colour: Orange Star, Blue Moon, Green
Earth and Yellow Comet. In the first game (2001) Blue Moon invades Orange Star and the war spreads
to all four, until it emerges that an outside force, the Black Hole army, has been setting them
against each other. In the second (2003) Black Hole invades openly and the four nations fight it
together. Dual Strike (2005) continues the story on a new continent, and Days of Ruin (2008)
starts again in a darker setting with new characters. Each army is led by commanding officers
whose personalities are written into how their units fight, which is where the idea of a CO with
strengths, weaknesses and powers comes from. Advance Wars By Web is a fan-run site, online since
2004, where people play by those rules against each other.
