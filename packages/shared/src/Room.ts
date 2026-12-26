import { GameMapType, UnitType } from "@openfront/engine-api/game/GameTypes";
import { z } from "zod";

/**
 * This deployment runs one multiplayer room at a time. One worker owns it, so
 * two rooms can't be opened at once on different workers.
 */
export const ROOM_WORKER = 0;

/** What a new lobby starts with, unless its preset says otherwise. */
export const LOBBY_DEFAULTS = {
  donateGold: true,
  donateTroops: true,
  disabledUnits: [UnitType.MIRV],
  goldMultiplier: 3,
  startingGold: 500_000,
};

/** Answer of GET /w0/api/room: what the homepage shows about the room. */
export const RoomSchema = z.discriminatedUnion("state", [
  // Nobody has a room open: anyone may open one.
  z.object({ state: z.literal("free") }),
  // Waiting for its host to start: anyone may join.
  z.object({
    state: z.literal("lobby"),
    gameID: z.string(),
    host: z.string().optional(),
    players: z.number(),
    map: z.enum(GameMapType).optional(),
  }),
  // Being played: everyone else waits for it to end.
  z.object({
    state: z.literal("playing"),
    players: z.number(),
    map: z.enum(GameMapType).optional(),
  }),
]);

export type Room = z.infer<typeof RoomSchema>;
