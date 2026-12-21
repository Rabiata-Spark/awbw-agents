# How the AWBW game page works

AWBW has no public API and its code is closed. Everything here was learned by inspecting the game
page (`game.php?games_id=…`) in December 2026 and confirmed by playing a full casual game with it.
It is unofficial and can break whenever the site changes.

## Reading a position

The game page keeps its state in top-level variables that any script on the page can read:

| Variable | Contents |
| --- | --- |
| `maxX`, `maxY` | Map width and height. |
| `terrainInfo[x][y]` | Terrain of each tile (`terrain_name`, `terrain_defense`). Tiles holding a building are absent. |
| `buildingsInfo[x][y]` | Buildings: `terrain_name`, `buildings_players_id`, `buildings_capture` (20 = untouched), `buildings_id`. |
| `unitsInfo[unitId]` | Units: `units_name`, `units_players_id`, `units_x`, `units_y`, `units_hit_points` (1–10), `units_fuel`, `units_moved`, `units_carried`. |
| `playersInfo[playerId]` | Per player: `players_order`, `players_funds`, `co_name`, `players_eliminated`. |
| `playerKeys` | Player ids in the game. |
| `currentTurn` | Player id whose turn it is. |
| `viewerPId` | The signed-in player's id in this game; 0 for a spectator. |
| `gameDay`, `gameFog`, `gameEndDate` | Day number, `"Y"`/`"N"`, and a date once the game is over. |
| `genericUnits[name]` | Unit definitions; `units_id` here is the type id used in Build messages. |
| `banUnits` | Unit names banned in this game. |

`src/awbw/snapshot.ts` holds two expressions to evaluate on the page: `DUMP_SNAPSHOT_JS` returns
the whole position, and `DUMP_DYN_JS` only the parts that change.

The page also carries the rules data: `genericUnits` (unit stats), `moveCosts[terrainId][weather][movementType]`
(movement costs, for the weather in play only) and `labUnits` (units that need a lab). The damage
charts are served as `js/damage_inc.json`, with `ATTACK1` for primary weapons and `ATTACK2` for
secondary ones, keyed by unit type id.

## Replays

The page's replay mode loads one turn at a time:

```
POST api/game/load_replay.php
{"gameId": G, "turn": N, "turnPId": <player id>, "turnDay": D, "initial": true|false}
```

`turn` counts from 0 across all players. The answer has `actions`, each with its full result
(a moved unit's new fuel, both units' HP and ammo after a fight, the capture points left, the
next player's funds and repaired units), and with `initial` set, a `gameState` holding the
position at the start of that turn. It works for a spectator on a public game.
`dumpReplayJs` in `src/awbw/replay.ts` records a game this way.

## Sending actions

The page talks to the server over a WebSocket held in the variable `webSocket`
(`wss://awbw.amarriner.com/node/game/<gameId>`). Each action is one JSON message. A **path** is
the list of tile indexes walked, start and end included, where a tile's index is
`y * maxX + x`.

| Action | Message |
| --- | --- |
| Move | `{"action":"Move","playerID":P,"unitID":U,"path":[…]}` |
| Capture | `{"action":"Capt","playerID":P,"unitID":U,"path":[…]}` |
| Attack | `{"action":"Fire","attacker":{"playerID":P,"unitID":U,"path":[…]},"defender":{"playerID":Q,"unitID":V}}` |
| Build | `{"action":"Build","playerID":P,"unitID":<unit type id>,"buildingID":B}` |
| End turn | `{"action":"End","playerID":P}` |
| Use a power | `{"action":"Power","coName":"Andy","coPower":"Y","playerID":P}` (`"Y"` CO power, `"S"` super CO power) |

Other actions exist in the page's code and are not used yet: `Load`, `Unload`, `Join`, `Supply`,
`Hide`, `Unhide`, `Repair`, `Launch`, `Explode`, `Delete`, `Resign`, `SetDraw`. The Power message
is built from the page's code and has not been sent in a live game yet.

## COs, powers and weather

`playersInfo[playerId]` carries the CO and its meter. Power values are funds of damage times ten,
and one star is 9,000 funds:

| Field | Meaning |
| --- | --- |
| `co_name` | The CO. |
| `players_co_power` | The meter. |
| `players_co_power_on` | `"N"`, `"Y"` (CO power active) or `"S"` (super CO power active). |
| `players_co_max_power`, `players_co_max_spower` | What the two powers cost this player now. |
| `co_max_power`, `co_max_spower` | What they cost before any use. |

`gameWeather.code` is `"C"`, `"R"` or `"S"`.

AWBW's damage calculator answers `POST api/calculator/calculate_new.php` with the lowest and
highest damage for any attacker and defender (unit, HP, CO, power, terrain). It is the reference
the engine's formula is tested against.

## What the live game taught us

- **A unit that acts without moving sends an empty path.** `Capt` and `Fire` with `"path":[]`
  are accepted.
- **`Move` with an empty path is silently ignored.** No error comes back and the unit is not
  marked as moved. A unit that stays put needs no message at all.
- **The page pauses in a background tab.** The server accepts actions, but the page applies the
  responses inside `requestAnimationFrame`, which does not run while the tab is hidden. Reload
  the page to see the true position, or keep the tab visible.
- **Rejected actions are quiet.** When the server refuses an action nothing visible changes, so
  always confirm progress by re-reading the position.
- **Teams and fog.** Each player in `playersInfo` has a `players_team` letter. A unit may pass
  through units of its own team and is blocked by any other. In a fog game (`gameFog` is `"Y"`)
  the page holds only the units the viewer's team can see, `fogInfo[x][y]` is 1 for a tile in
  sight, enemy funds read `"?"`, and enemy properties not yet seen carry no owner. An answer to a
  move carries `trapped: true` when a hidden unit stopped it, and `discovered: { units, buildings }`
  for what came into view. A player may grant their vision to a friend with
  `POST api/game/grant_vision.php { action: "add", gamesId, selectedFriend }`.
- **Signing in from a program works.** `POST login.php` with `username`, `password` and an empty
  `url` starts a session cookie. The game page's variables are plain declarations in its HTML, one
  per line, and the game socket accepts a connection that carries the session cookie.
