// Plays the heuristic bot against itself and prints win counts.
//
//   npm run arena -- [games per pairing, default 20]
import { MAPS, applyAction, newGame } from '../engine';
import type { GameMap } from '../engine';
import { nextAction } from '../bot/heuristic';
import type { LevelName } from '../bot/heuristic';

const DAY_LIMIT = 60;

/** Returns the winning player, or null when the day limit is reached. */
function play(map: GameMap, first: LevelName, second: LevelName): number | null {
  const s = newGame(map);
  while (s.winner === null && s.day <= DAY_LIMIT) applyAction(s, nextAction(s, s.turn === 0 ? first : second));
  return s.winner;
}

const games = Number(process.argv[2]) || 20;
const pairings: [LevelName, LevelName][] = [['hard', 'easy'], ['hard', 'normal'], ['normal', 'easy']];
for (const map of MAPS) {
  for (const [a, b] of pairings) {
    let wins = 0, losses = 0, draws = 0, firstWon = 0;
    for (let i = 0; i < games; i++) {
      const swapped = i % 2 === 1;
      const winner = swapped ? play(map, b, a) : play(map, a, b);
      if (winner === null) { draws++; continue; }
      if (winner === 0) firstWon++;
      if ((winner === 0) !== swapped) wins++; else losses++;
    }
    console.log(map.name + ': ' + a + ' vs ' + b + ' - ' + wins + ' won, ' + losses + ' lost, ' + draws +
      ' unfinished at day ' + DAY_LIMIT + ' | first player won ' + firstWon);
  }
}
