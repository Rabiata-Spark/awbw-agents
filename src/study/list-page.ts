// Parses AWBW's completed-games list (/gamescompleted.php). Keeps no usernames.

export interface ListedGame {
  id: number;
  /** The game name's prefix before the colon (e.g. "GL STD [T2]"); the rest holds usernames and is dropped. */
  kind: string;
  tier: number | null;
  day: number | null;
  /** CO names in the order shown. */
  cos: string[];
  /** COs of the players marked as victor. */
  winnerCos: string[];
  /** Name of the end icon, e.g. "resign_game". */
  endIcon: string | null;
  mapId: number | null;
}

const titleCo = (s: string) => s === 'vonbolt' ? 'Von Bolt' : s.charAt(0).toUpperCase() + s.slice(1);

/** Reads the games from one completed-games page. */
export function parseCompletedList(html: string): ListedGame[] {
  const parts = html.split(/<a class=norm href=game\.php\?games_id=(?=\d+>)/).slice(1);
  return parts.map(part => {
    const id = Number(/^(\d+)/.exec(part)![1]);
    const name = /<span><b>([^<]*)<\/b><\/span>/.exec(part)?.[1] ?? '';
    const kind = name.split(':')[0].trim();
    const tier = /\[T(\d+)\]/.exec(kind);
    const day = /<b>Day (\d+)<\/b>/.exec(part);
    const cos: string[] = [], winnerCos: string[] = [];
    for (const m of part.matchAll(/(victor\.gif[^>]*>\s*)?<img class='co_portrait' src=terrain\/co-portraits\/ds\/(?:gs_)?([a-z]+)\.png/g)) {
      cos.push(titleCo(m[2]));
      if (m[1]) winnerCos.push(titleCo(m[2]));
    }
    const icon = /terrain\/([a-z]+_game)\.gif/.exec(part);
    const map = /prevmaps\.php\?maps_id=(\d+)/.exec(part);
    return { id, kind, tier: tier ? Number(tier[1]) : null, day: day ? Number(day[1]) : null, cos, winnerCos, endIcon: icon?.[1] ?? null, mapId: map ? Number(map[1]) : null };
  });
}
