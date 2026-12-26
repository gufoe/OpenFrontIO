import { Room, ROOM_WORKER, RoomSchema } from "@openfront/shared/Room";
import { ClientEnv } from "./ClientEnv";

/** Someone else opened the room first. */
export class RoomTakenError extends Error {
  constructor() {
    super("the room is already taken");
    this.name = "RoomTakenError";
  }
}

/**
 * The state of the one room, or null when the server didn't say. Given the
 * state already known, the server answers once it changes (or after 20s).
 */
export async function fetchRoom(known: Room | null): Promise<Room | null> {
  try {
    const query =
      known === null
        ? ""
        : `?known=${encodeURIComponent(JSON.stringify(known))}`;
    const response = await fetch(
      `${ClientEnv.serverHttpBase()}/w${ROOM_WORKER}/api/room${query}`,
      { signal: AbortSignal.timeout(30_000) },
    );
    if (!response.ok) return null;
    return RoomSchema.safeParse(await response.json()).data ?? null;
  } catch {
    return null;
  }
}
