// Joining a game, and the check that it is one a bot may play in.
//
// AWBW allows bots in casual games only. The check runs before anything is sent, because a seat
// taken in a league or tournament game already breaks the rule, whether or not the bot then plays.

/** Why a bot may not take part in a game with this name, or null if nothing speaks against it. */
export function notForBots(gameName: string): string | null {
  return /^(GL |live league|live queue)|tournament|league/i.test(gameName)
    ? '"' + gameName + '" looks like a league, live-queue or tournament game. AWBW does not allow bots in those.'
    : null;
}

/** What joining needs from AWBW. AwbwClient has it; tests supply a stand-in. */
export interface JoinConnection {
  gameName(gameId: number): Promise<string>;
  joinOptions(gameId: number): Promise<{ countries: { id: string; name: string }[]; html: string }>;
  coIds(): Promise<Record<string, number>>;
  join(gameId: number, countryId: string, coId: number): Promise<void>;
}

/**
 * Asks to join a game that is waiting for players, in the first free country. Returns that
 * country's name. Rejects, without joining, when the game is not one a bot may play in or its
 * name cannot be read.
 */
export async function joinGame(conn: JoinConnection, gameId: number, co: string): Promise<string> {
  const name = await conn.gameName(gameId);
  if (!name) throw new Error('Could not read the name of game ' + gameId + ', so there is no telling whether bots may play in it. Check the game id.');
  const refusal = notForBots(name);
  if (refusal) throw new Error(refusal);
  const { countries, html } = await conn.joinOptions(gameId);
  if (!countries.length) throw new Error('Game ' + gameId + ' has no free seat to join. It may be full, started, or need a password.');
  if (/type=["']?password/i.test(html)) throw new Error('Game ' + gameId + ' asks for a password. Join it from a browser signed in to the bot account.');
  const coId = (await conn.coIds())[co];
  if (!coId) throw new Error('AWBW has no CO called ' + co + '.');
  await conn.join(gameId, countries[0].id, coId);
  return countries[0].name;
}
