import { GameMapType, GameType } from "@openfront/engine-api/game/GameTypes";
import { RoomSchema } from "@openfront/shared/Room";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  describeRoom,
  EMPTY_LOBBY_GRACE_MS,
  LIVE_CLIENT_MS,
  MAX_WAIT_MS,
  roomGame,
  START_GRACE_MS,
  waitForChange,
} from "../../src/server/Room";
import {
  makeClient,
  makeGame,
  mockWsOf,
  startGame,
} from "../util/GameServerHarness";

describe("waitForChange", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers at once when the client knows nothing or something else", async () => {
    expect(
      await waitForChange(
        () => "a",
        undefined,
        () => false,
      ),
    ).toBe("a");
    expect(
      await waitForChange(
        () => "a",
        "b",
        () => false,
      ),
    ).toBe("a");
  });

  it("holds the answer until the room changes", async () => {
    let room = "a";
    const done = vi.fn();
    void waitForChange(
      () => room,
      "a",
      () => false,
    ).then(done);
    await vi.advanceTimersByTimeAsync(5000);
    expect(done).not.toHaveBeenCalled();
    room = "b";
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toHaveBeenCalledWith("b");
  });

  it("gives up after a while, or when the client is gone", async () => {
    const done = vi.fn();
    void waitForChange(
      () => "a",
      "a",
      () => false,
    ).then(done);
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
    expect(done).toHaveBeenCalledWith("a");
    expect(
      await waitForChange(
        () => "a",
        "a",
        () => true,
      ),
    ).toBe("a");
  });
});

describe("the one room", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("is free with no games, or only public ones", () => {
    expect(roomGame([])).toBeNull();
    const game = makeGame({ config: { gameType: GameType.Public } });
    game.joinClient(makeClient());
    expect(roomGame([game])).toBeNull();
    expect(describeRoom(null)).toEqual({ state: "free" });
  });

  it("is a lobby anyone can join until the game starts", () => {
    const host = makeClient({ username: "Giulia" });
    const game = makeGame({
      creatorPersistentID: host.persistentID,
      config: { gameMap: GameMapType.Ventotene },
    });
    game.joinClient(host);
    game.joinClient(makeClient());

    expect(roomGame([game])).toBe(game);
    const lobby = describeRoom(game);
    expect(lobby).toEqual({
      state: "lobby",
      gameID: game.id,
      host: "Giulia",
      players: 2,
      map: GameMapType.Ventotene,
    });
    expect(RoomSchema.parse(lobby)).toEqual(lobby);

    startGame(game);
    expect(roomGame([game])).toBe(game);
    // No id: there is nothing to join.
    expect(describeRoom(game)).toEqual({
      state: "playing",
      players: 2,
      map: GameMapType.Ventotene,
    });
  });

  it("is free again when the host leaves the lobby or the game ends", async () => {
    const game = makeGame();
    game.joinClient(makeClient());
    await game.end();
    expect(roomGame([game])).toBeNull();
  });

  it("is free once the game has a winner, even with players still in it", () => {
    const game = makeGame();
    game.joinClient(makeClient());
    startGame(game);
    vi.spyOn(game, "isDecided").mockReturnValue(true);
    expect(roomGame([game])).toBeNull();
  });

  it("is free as soon as the last player leaves the game", async () => {
    const client = makeClient();
    const game = makeGame();
    game.joinClient(client);
    startGame(game);
    vi.advanceTimersByTime(START_GRACE_MS);
    expect(roomGame([game])).toBe(game);
    await mockWsOf(client).trigger("close");
    expect(roomGame([game])).toBeNull();
  });

  it("is not held by a player whose connection died", () => {
    const game = makeGame();
    game.joinClient(makeClient());
    startGame(game);
    vi.advanceTimersByTime(LIVE_CLIENT_MS);
    expect(roomGame([game])).toBeNull();
  });

  it("is not held by a lobby whose host never arrives", () => {
    const game = makeGame();
    expect(roomGame([game])).toBe(game);
    vi.advanceTimersByTime(EMPTY_LOBBY_GRACE_MS);
    expect(roomGame([game])).toBeNull();
  });

  it("is the successor when a host reuses the lobby mid-game", () => {
    const old = makeGame({ createdAt: Date.now() });
    old.joinClient(makeClient());
    startGame(old);
    const next = makeGame({ createdAt: Date.now() + 1 });
    next.joinClient(makeClient());
    expect(roomGame([next, old])).toBe(next);
  });
});
