# Where the skills come from

The skills in `skills/` are original text. This page records what they are based on, so that a
reader can judge each claim and so that the skills can be corrected as better evidence arrives.

There are four kinds of evidence, strongest first.

## 1. AWBW's own data

Unit stats, damage charts, movement costs in every weather, terrain defence, CO abilities and the
CO tier list were read from the AWBW site in December 2026. The damage formula was checked against
AWBW's own calculator. See [rules-verification.md](rules-verification.md).

Every damage percentage quoted in a skill was computed by this project's rules engine from that
data, as the average over the luck range for full-health units unless the text says otherwise.

## 2. A study of high-level games

Sixteen completed Global League standard games were read turn by turn through AWBW's replay
endpoint on 2026-12-21. Only counts were kept: what was built on which day, completed captures,
attacks and their results, and CO powers. No replay, map or player name is stored here.

- **Eight games between players both ranked in the top 150** of the Global League at the time.
  These give the general timings in the CO skill.
- **Eight more games chosen for the three COs,** with players ranked roughly 60 to 230. Together
  with the first set they give 4 Andy, 5 Olaf and 6 Max player-games.

What the first set showed (16 player-games, 921 attacks):

| Measure | Result |
| --- | --- |
| Length | 11 to 34 days, median 17. Seven of eight ended by resignation. |
| First non-infantry unit | A Tank for 15 of 16 players, on day 4 (median). The other was Artillery. |
| Infantry built (median) | 6 by day 3, 10 by day 5, 14 by day 8, 18 by day 12 |
| Captures completed (median) | 3 by day 4, 8 by day 6, 14 by day 8, 18 by day 10 |
| First unit of each kind (median day; players who built one) | Tank 4 (16), Artillery 8 (14), B-Copter 10 (13), Anti-Air 11 (13), Md.Tank 13 (5), Neotank 18 (5), Mech 8 (4), Recon 8 (3), Bomber 17 (2) |
| Builds per turn | 2.1 on days 1–4, 2.7 on days 5–8, 3.1 on days 9–12, 3.3 on days 13–16 |
| Attacks per turn | 0 on days 1–4, 0.4 on days 5–8, 3.5 on days 9–12, 8.5 on days 13–16 |
| First attack | Day 8 (median) |
| Share of all builds | Infantry 49%, Tank 30%, B-Copter 8%, Artillery 5%, Anti-Air 4%, Neotank 2% |
| Share of all attacks, by attacker | Tank 41%, Infantry 38%, B-Copter 9%, Anti-Air 5%, Artillery 4% |
| Attacks that destroyed the target | 38% |
| First CO power | Between day 10 and day 15, depending on the CO |

What the CO games showed:

| CO | Player-games | Builds | Powers used |
| --- | ---: | --- | --- |
| Andy | 4 | Infantry 57%, Tank 24%, Artillery 7%, B-Copter 5%, Md.Tank 3% | One player used Hyper Repair twice and lost. Two used Hyper Upgrade once (days 12 and 16); the day-12 one made 17 attacks with 7 kills that turn and won next day. One lost on day 11 before any power. |
| Olaf | 5 | Infantry 56%, Tank 24%, B-Copter 7%, Artillery 6%, Anti-Air 6% | Winter Fury only, never Blizzard: first on day 12 or 13, again on day 16. Power turns had 5 to 21 attacks and 3 to 8 kills. |
| Max | 6 | Infantry 52%, Tank 30%, B-Copter 10%, Anti-Air 5% | No Artillery or Rockets built by anyone. Max Force used 8 times and Max Blast 4 times. Power turns had 4 to 15 attacks and 1 to 8 kills. |

**How far to trust it.** Sixteen games is a small sample, on a handful of maps, from one week. The
general timings are consistent across games and match what the community wiki describes, so they
are reliable as a picture of normal play. The per-CO rows rest on four to six player-games each,
several of them mirror matches. They show what these players did, not what is optimal, and the
win-loss outcomes in particular prove nothing.

## 3. Community writing

The Advance Wars By Web Wiki was read for strategy: its Basic Strategy Guide, Advanced Unit
Tactics, Openings, Metagame, FTA, Weather, Glossary and Changes in AWBW pages, and its pages for
Andy, Olaf and Max. An older forum guide and a community map-making guide were read for
fundamentals and first-turn advantage. The ideas were used and the wording was not.

The wiki is where these points come from, and they agree with the game study where the two
overlap:

- The six kinds of advantage, the three stages of a game, the tank–Anti-Air–copter triangle, and
  the families of attacks worth making.
- "Build from every base every turn", and the first vehicle being a tank.
- How the power meter charges, that later stars cost more, and that a CO power does not waste
  meter beyond its own cost.
- Andy: save for Hyper Upgrade, keep damaged units alive, the end-of-turn use; against him, kill
  units outright.
- Olaf: play safely towards Winter Fury, Blizzard as a stalling tool, roads ignoring snow; against
  him, pressure early and protect the army when the power is ready.
- Max: aggressive tank and air play before the enemy sets up, artillery close to unusable, rockets
  occasionally; against him, defend on good terrain and build indirects.
- Team games: cooperation and turn order matter most, and weather powers can hinder allies.

Some wiki pages say of themselves that they may be out of date.

## 4. Judgement

Where none of the above speaks, the skills give reasoning from the rules. This applies most to:

- **The Teammates skill.** Almost nothing has been written about AWBW team play, and several team
  rules could not be confirmed (moving through allies, supplying or repairing allies, what happens
  to a defeated teammate's properties). The skill says so and tells the reader to test them. Its
  strategy is reasoned from the rules and from general team-game practice, and has not been tried
  in play.
- When to prefer Blizzard, and the thresholds for firing Max's powers.
- The "running a turn" order and the lists of mistakes.

## What would improve the skills

- More games, especially for each CO against a range of opponents, and games won by lower-ranked
  players against higher ones.
- Results from this project's own agents: skills should be kept, changed or cut according to
  whether agents that load them win more.
- Review by strong AWBW players.
- Team games, of which none has been studied.

## Lore

The short background in the CO skill and at the top of each CO's skill is a paraphrase of
well-known facts about the published games and their characters. It is there for flavour and
plays no part in the strategy.

## Fog of war and team rules (added December 2026)

The fog section of the general CO skill and the rule list at the top of the Teammates skill were
written when the harness first played a four-player team game with fog on AWBW.

- **Rules** come from the AWBW game page's own script (how it works out vision, what blocks a
  move, how a trapped move is reported) and from the unit data in `src/engine/awbw-data.json`.
  The harness's own vision count matched the page's on the first position it read: 20 of 598
  tiles in sight for the team.
- **The advice under "What follows from them" is reasoning from those rules, not something
  measured in games.** No fog game has been studied or played to the end yet. Treat it as a
  starting point to test.
- **Second pass, from a research sweep of written sources** (15 pages read; Reddit, the Fandom
  wikis and Wars Wiki refused automated reading, and three fog videos were found but could not
  be read): the Recon advice, the count-before-you-commit rule and the capture-delay trick come
  mainly from one annotated fog game by a strong player and two community guides, so they rest on
  thin evidence. Sonja's effects and the CO tiers come from AWBW's own CO pages. That air units
  are not hidden by woods, and that a hidden shooter is not revealed, were checked in AWBW's game
  script. Good written fog material is scarce; most expert knowledge seems to be in videos and
  the community's Discord.
- Still unverified: whether an ally's APC resupplies you, whether you repair on an ally's
  property, and what happens to a routed teammate's properties.

## High funds, air, sea, team games and free-for-alls (added December 2026)

Two research sweeps of written sources fed the "High funds, air and sea" section of the general
skill and the new parts of the Teammates skill.

- **Checked against this project's verified AWBW data:** every damage number, unit cost and fuel
  figure in the high-funds section.
- **From AWBW's own pages** (CO page, tier list, guide, league information, changelog): the High
  Funds format, the tier changes, Eagle's bonuses, that an HQ capture hands over properties, that
  an eliminated team mate's properties can be captured, the 50-unit default, and that properties
  repair only their owner's units (this last one from wiki excerpts, so medium confidence).
- **Reasoned, not measured:** the day-by-day build advice for high funds, the Anti-Air ratio, and
  the heavy-unit advice. No written high-funds guide by a strong current player was found. One
  source is a 2011 blog post about test games.
- **General multiplayer strategy, not AWBW-specific:** most of the free-for-all advice. The only
  AWBW-specific record found was a written commentary on one four-player game, which supplied the
  over-expansion, leader-gets-attacked, HQ-versus-rout and base-blocking points.
- **Not read:** about fifteen relevant YouTube videos were found (high-funds league games, team
  tournament casts, fog games) but none had a transcript the researchers could reach, and Reddit,
  the Fandom wikis and several forums refused automated reading. A person, or a browser session,
  reading those videos' captions is the obvious next source.

## Expert review of the general skill and the three CO skills (added December 2026)

Two more research sweeps reviewed the general skill and the Andy, Olaf and Max skills against
what strong players have written. The main sources were posts by experienced AWBW players on an
old community forum (strategy guides, two worked analyses of when to attack, a jointly written
game analysis, a guide to Olaf), AWBW's own CO, tier and terrain pages, and two old tier lists.

- **Changed because the review found it wrong:** the order of attacks within a turn (open with the
  unit that takes least back, finish with the valuable one), the blanket advice against using a
  small power, and "one Anti-Air per copter".
- **Added as rules of thumb from named players' analysis:** the two-thirds rule and the value of
  the first strike, strong side and weak side, counting healthy tanks per front, stepping back to
  gain a turn, boxing in a strong unit, the repair thresholds, buying meter, and attacking before
  Winter Fury. These are single-source and partly old (2011 to 2021); none has been measured in
  this project's own games.
- **Checked against this project's verified data:** snow movement costs, and every number in the
  new Max table of what each power destroys.
- **Left out:** advice on joining units and on loading transports, which agents cannot do yet, and
  anything the sources stated only for the cartridge games.
- **Still missing:** commentary by current top players. About thirty relevant videos were found
  across the five sweeps and none could be read.

## What the video captions added (December 2026)

The written-source sweeps could not read any video. A second pass opened the videos in a browser
and read their auto-generated captions. The first reader covered ten commentary videos in full
or in part: three fog games, three team or team-league casts, and four high-funds games.

- **Changed the advice on Recons.** Two commentators call early Recons risky or overrated in fog,
  against the written sources. The skill now says to buy one for a flank without vision instead
  of by habit, and gives both views.
- **Added from stated advice by commentators:** staying out of enemy vision, assuming the opponent
  is on the same build timeline, building Anti-Air before copters are seen, reading hidden units
  from what moves and what was hit, scouting woods before flying past, the high-funds capture
  phase and interrupting captures, air control and Fighters over airports, the Mega Tank's ammo,
  keeping a unit on an exposed HQ, the turn-order check in team games, not splitting an army
  across two fronts, and "a stall favours the side ahead".
- **One disagreement kept visible:** a written guide says to answer Max with Artillery; a
  commentator says never to build Artillery first against him. The Max skill now says wall and
  Md.Tank first, guns behind.
- **The second reader** covered ten more videos in full: five commented league games, two
  tournament games and four games about Andy. Nearly all were fog games. Points that at least
  two commentators made, and that are now in the general skill: unit count before army value as
  the sign of who is winning, finishing kills, covering captures, scouting before committing a
  heavy unit, Anti-Air around day 8 to 10 or once the enemy airport is in reach, and pulling back
  after a lost fight. Single-commentator points are worded as such in the skills where they
  cut against other advice: using Hyper Repair often, firing Hyper Upgrade mid-turn, and winning
  with repeated Blizzards in a high-funds air game.
- **Thin spots that remain:** nothing specific to Max was found in any video, three of the league
  commentaries are by a casual caster, and two tournament videos were not read.
- **Limits:** captions are machine-made and garble unit names; one fog video was mostly music; the
  long team-tournament cast was read for its first quarter and turned out to be one-on-one games.
  Advice about transports (APCs, Landers, T-Copters) was left out because agents cannot load
  units yet.

## A study of 105 league games (December 2026)

`src/study` downloads AWBW's replay file for finished games, reduces each to a summary without
player names, and computes statistics. The first batch was 105 Global League games that lasted
at least 10 days: 49 standard, 31 fog and 25 High Funds, including 14 Andy, 19 Olaf and 28 Max
player-games. All were one-on-one. Seven had no recorded winner and are left out of comparisons.
Two analysts then tested specific questions with per-game sign and binomial tests.

What the data supports, and is now in the skills with its numbers:

- Standard: unit count predicts the winner and income does not; a 3-unit lead from day 12 wins
  17 of 20; the gap is opened by kills on days 6 to 10 while builds, spending and captures stay
  level; the first kill, the speed of reaction and early income predict nothing.
- Fog: every winner builds Recons, but earlier or more Recons do not win; winners build more
  Tanks (22 of 28 games); small leads are less safe than in standard.
- High Funds: the opening timeline, the build mix, no banking, the first Bomber (14 of 19),
  Neotanks over Mega Tanks, almost no Missiles, and a unit cap that rarely matters.
- COs: Olaf fires only Winter Fury; Andy almost only Hyper Upgrade; Max builds no Artillery and
  uses both powers equally.

What the study corrected in these skills: the High Funds timeline (heavy units come around day
9, not day 2 to 4), "B-Copters fade", Missiles as the default answer to aircraft, and the weight
given to early Recons. It also shows the repeated-Blizzard Olaf game from the videos to be an
outlier.

Caveats that apply to every number:

- **Correlation, not proof.** Where a difference appears before the unit gap opens (kills on days
  6 to 10, Tanks in fog) it is a plausible cause. Where it appears after (late B-Copters, late
  Anti-Air), it may be an effect of winning.
- **Seat.** On these maps the second player starts with an extra Infantry or property, so early
  "who is ahead" figures partly measure who moved second. The second player won 70% of the High
  Funds games (16 of 23), which is not distinguishable from an even split at this sample size.
- **Survivors.** Games end by resignation around day 15 (standard) and day 20 (fog), so figures
  for later days describe only the long games.
- **Small samples.** Anything about a single CO, a matchup, or a rare unit rests on a handful of
  games. No player ratings were available, so these are league games across the field, not
  top players only.
- **Known data flaws:** kills and losses disagree slightly in about a fifth of games, unit counts
  can exceed 50 (probably loaded units), and income ignores CO bonuses.
