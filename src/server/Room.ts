import { GameMapType } from "@openfront/engine-api/game/GameTypes";
import { Room } from "@openfront/shared/Room";
import { GamePhase, GameServer } from "./GameServer";

// How long a new lobby holds the room before anyone is connected to it. A
// host whose join never arrives would otherwise hold it for hours.
export const EMPTY_LOBBY_GRACE_MS = 15_000;

// Clients ping every 5s; one silent for this long has left.
export const LIVE_CLIENT_MS = 15_000;

// Players may reconnect as the lobby turns into the game, so a game that just
// started holds the room even with nobody connected.
export const START_GRACE_MS = 5_000;

function holdsRoom(game: GameServer): boolean {
  if (game.isPublic() || game.phase() === GamePhase.Finished) return false;
  // Once there is a winner the game is over, even if some stay to look around.
  if (game.isDecided()) return false;
  if (game.hasLiveClient(LIVE_CLIENT_MS)) return true;
  const now = Date.now();
  if (!game.hasStarted()) return now < game.createdAt + EMPTY_LOBBY_GRACE_MS;
  // Free the moment the last player leaves.
  const startedAt = game.startedAt();
  return startedAt === null || now < startedAt + START_GRACE_MS;
}

/**
 * The game holding the room, or null when it is free. A host reusing their
 * lobby mid-game leaves the old game running next to its successor: the
 * newest is the room.
 */
export function roomGame(games: Iterable<GameServer>): GameServer | null {
  let room: GameServer | null = null;
  for (const game of games) {
    if (!holdsRoom(game)) continue;
    if (room === null || game.createdAt >= room.createdAt) room = game;
  }
  return room;
}

export function describeRoom(game: GameServer | null): Room {
  if (game === null) return { state: "free" };
  const info = game.gameInfo();
  const map = Object.values(GameMapType).find(
    (m) => m === info.gameConfig?.gameMap,
  );
  const players = info.clients?.filter((c) => !c.spectator).length ?? 0;
  if (game.phase() !== GamePhase.Lobby) {
    return { state: "playing", players, map };
  }
  const host = info.clients?.find(
    (c) => c.clientID === info.lobbyCreatorClientID,
  );
  return {
    state: "lobby",
    gameID: game.id,
    host: host?.username,
    players,
    map,
  };
}

const CHECK_MS = 100;
// Below the timeouts of the proxies in between.
export const MAX_WAIT_MS = 20_000;

/**
 * Holds a request until `current()` is no longer what the client already
 * knows, so the homepage hears of a change at once instead of polling.
 * Answers right away without `known`, and unchanged after MAX_WAIT_MS.
 */
export async function waitForChange(
  current: () => string,
  known: string | undefined,
  gone: () => boolean,
): Promise<string> {
  const deadline = Date.now() + MAX_WAIT_MS;
  let now = current();
  while (now === known && !gone() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_MS));
    now = current();
  }
  return now;
}
