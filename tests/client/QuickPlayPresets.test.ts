import { Difficulty, GameMapType } from "@openfront/engine-api/game/GameTypes";
import type { Room } from "@openfront/shared/Room";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/client/Cosmetics", () => ({
  fetchCosmetics: vi.fn(async () => null),
  getCachedCosmetics: vi.fn(() => null),
  getPlayerCosmetics: vi.fn(async () => ({})),
  prewarmCosmetics: vi.fn(async () => {}),
}));

vi.mock("../../src/client/TerrainMapFileLoader", () => ({
  terrainMapFileLoader: {
    getMapData: () => ({ manifest: async () => ({ nations: [{}, {}, {}] }) }),
  },
}));

vi.mock("../../src/client/LazyModals", () => ({
  whenModalLoaded: (_tag: string, open: () => void) => open(),
}));

vi.mock("../../src/client/LobbySocket", () => ({
  PublicLobbySocket: class {
    start = vi.fn().mockResolvedValue(undefined);
    stop = vi.fn();
  },
}));

import { ClientEnv } from "../../src/client/ClientEnv";
// The modals render map cards, which wait to be seen.
vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { GameModeSelector } from "../../src/client/GameModeSelector";
import { HostLobbyModal } from "../../src/client/HostLobbyModal";
import { JoinLobbyModal } from "../../src/client/JoinLobbyModal";
import {
  deleteLobbyPreset,
  saveLobbyPreset,
} from "../../src/client/LobbyPresets";
import {
  DEFAULT_GAME_PRESET,
  DEFAULT_QUICK_PLAY_PRESETS,
  quickPlayPresets,
} from "../../src/client/QuickPlayPresets";
import { SinglePlayerModal } from "../../src/client/SinglePlayerModal";
import { UserSettings } from "../../src/client/UserSettings";

const world = DEFAULT_QUICK_PLAY_PRESETS.find((p) => p.name === "World")!;

// The modals' map cards watch for being scrolled into view; jsdom can't.
vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

beforeEach(() => {
  (window as any).BOOTSTRAP_CONFIG = {
    gameEnv: "dev",
    turnstileSiteKey: "test",
    jwtAudience: "localhost",
    gitCommit: "test",
    numWorkers: 1,
  };
  new UserSettings().setLobbyPresets([]);
});

afterEach(() => {
  document.body.innerHTML = "";
  delete (window as any).BOOTSTRAP_CONFIG;
  ClientEnv.reset();
  vi.restoreAllMocks();
});

describe("quickPlayPresets", () => {
  it("saves the defaults when the player has no presets, so they can be edited", () => {
    const settings = new UserSettings();
    expect(quickPlayPresets(settings)).toEqual(DEFAULT_QUICK_PLAY_PRESETS);
    expect(settings.getLobbyPresets().map((p) => p.name)).toEqual([
      "Ventotene",
      "World",
    ]);
  });

  it("leaves the player's own presets alone", () => {
    const settings = new UserSettings();
    saveLobbyPreset("Mine", world.config, settings);
    expect(quickPlayPresets(settings).map((p) => p.name)).toEqual(["Mine"]);
  });

  it("brings defaults saved with the former gold up to date, unless edited", () => {
    const settings = new UserSettings();
    const former = {
      ...world.config,
      goldMultiplierValue: 5,
      startingGoldValue: 1,
    };
    saveLobbyPreset("World", former, settings);
    saveLobbyPreset("Ventotene", { ...former, bots: 7 }, settings);
    const gold = () =>
      Object.fromEntries(
        quickPlayPresets(settings).map(({ name, config }) => [
          name,
          [config.goldMultiplierValue, config.startingGoldValue],
        ]),
      );
    expect(gold()).toEqual({ World: [3, 0.5], Ventotene: [5, 1] });
    expect(gold()).toEqual({ World: [3, 0.5], Ventotene: [5, 1] });
  });
});

describe("the simple homepage", () => {
  async function mount() {
    const selector = new GameModeSelector();
    selector.simple = true;
    document.body.appendChild(selector);
    await selector.updateComplete;
    return selector;
  }

  const names = (el: HTMLElement) =>
    [...el.querySelectorAll("[data-preset]")].map((s) =>
      s.getAttribute("data-preset"),
    );

  it("follows presets saved and deleted elsewhere", async () => {
    const selector = await mount();
    expect(names(selector)).toEqual(["Ventotene", "World"]);

    saveLobbyPreset("Mine", world.config, new UserSettings());
    await selector.updateComplete;
    expect(names(selector)).toEqual(["Ventotene", "World", "Mine"]);

    deleteLobbyPreset("World", new UserSettings());
    await selector.updateComplete;
    expect(names(selector)).toEqual(["Ventotene", "Mine"]);
  });

  it("starts a solo game or opens a lobby with the preset", async () => {
    const solo = new SinglePlayerModal();
    const host = new HostLobbyModal();
    const startPreset = vi.spyOn(solo, "startPreset").mockResolvedValue();
    const open = vi.spyOn(host, "open").mockImplementation(() => {});
    document.body.append(solo, host);
    const selector = await mount();

    selector
      .querySelector<HTMLButtonElement>(
        "[data-preset='World'] [data-action='preset-solo']",
      )!
      .click();
    selector
      .querySelector<HTMLButtonElement>(
        "[data-preset='World'] [data-action='preset-lobby']",
      )!
      .click();

    expect(startPreset).toHaveBeenCalledWith(world.config);
    expect(open).toHaveBeenCalledWith({
      preset: expect.objectContaining({ name: "World", config: world.config }),
    });
  });
});

describe("the one room on the simple homepage", () => {
  async function mountWith(room: Room) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(room))),
    );
    const selector = new GameModeSelector();
    selector.simple = true;
    document.body.appendChild(selector);
    await vi.waitFor(() => expect((selector as any).room).toEqual(room));
    await selector.updateComplete;
    return selector;
  }

  const realFetch = globalThis.fetch;
  afterEach(() => {
    vi.stubGlobal("fetch", realFetch);
  });

  const actions = (el: HTMLElement) =>
    new Set(
      [...el.querySelectorAll("[data-action]")].map((b) =>
        b.getAttribute("data-action"),
      ),
    );

  it("lets anyone open a lobby while it is free", async () => {
    const selector = await mountWith({ state: "free" });
    expect(selector.querySelector("[data-room]")).toBeNull();
    expect(actions(selector)).toEqual(
      new Set(["preset-solo", "preset-lobby", "solo", "create-lobby"]),
    );
  });

  it("joins the open lobby with one click, and offers no second one", async () => {
    const join = new JoinLobbyModal();
    const open = vi.spyOn(join, "open").mockImplementation(() => {});
    document.body.append(join);
    const selector = await mountWith({
      state: "lobby",
      gameID: "aGame12345",
      host: "Giulia",
      players: 2,
    });
    expect(actions(selector)).toEqual(
      new Set(["join-room", "preset-solo", "solo"]),
    );
    selector
      .querySelector<HTMLButtonElement>("[data-action='join-room']")!
      .click();
    expect(open).toHaveBeenCalledWith({ lobbyId: "aGame12345" });
  });

  it("still opens lobbies when the server list API can't be reached", async () => {
    const host = new HostLobbyModal();
    const open = vi.spyOn(host, "open").mockImplementation(() => {});
    document.body.append(host);
    const selector = await mountWith({ state: "free" });
    (selector as any).backendOutage = true;
    await selector.updateComplete;
    const button = selector.querySelector<HTMLButtonElement>(
      "[data-action='create-lobby']",
    )!;
    expect(button.getAttribute("aria-disabled")).toBe("false");
    button.click();
    expect(open).toHaveBeenCalled();
  });

  it("only says to wait while a game is being played", async () => {
    const selector = await mountWith({ state: "playing", players: 3 });
    expect(selector.querySelector("[data-room='playing']")).not.toBeNull();
    expect(actions(selector)).toEqual(new Set(["preset-solo", "solo"]));
  });
});

describe("the default game", () => {
  it("is what the plain Solo and Create Lobby buttons open with", async () => {
    const solo = new SinglePlayerModal();
    const host = new HostLobbyModal();
    const openSolo = vi.spyOn(solo, "open").mockImplementation(() => {});
    const openHost = vi.spyOn(host, "open").mockImplementation(() => {});
    document.body.append(solo, host);
    const selector = new GameModeSelector();
    selector.simple = true;
    document.body.appendChild(selector);
    await selector.updateComplete;

    for (const action of ["solo", "create-lobby"]) {
      selector
        .querySelector<HTMLButtonElement>(`[data-action='${action}']`)!
        .click();
    }

    expect(openSolo).toHaveBeenCalledWith({ preset: DEFAULT_GAME_PRESET });
    expect(openHost).toHaveBeenCalledWith({ preset: DEFAULT_GAME_PRESET });
  });

  it("fills in the Solo screen", async () => {
    const modal = new SinglePlayerModal() as any;
    modal.onOpen({ preset: DEFAULT_GAME_PRESET });
    await vi.waitFor(() => expect(modal.nations).toBe(3));
    expect(modal.selectedMap).toBe(GameMapType.Ventotene);
    expect(modal.selectedDifficulty).toBe(Difficulty.Medium);
    expect(modal.goldMultiplierValue).toBe(3);
    expect(modal.startingGoldValue).toBe(0.5);
  });
});

describe("starting with a preset", () => {
  beforeEach(() => localStorage.clear());

  it("starts the solo game on the preset's settings", async () => {
    const modal = new SinglePlayerModal();
    const starts: any[] = [];
    modal.addEventListener("join-lobby", (e) =>
      starts.push((e as CustomEvent).detail),
    );

    await modal.startPreset(world.config);

    expect(starts).toHaveLength(1);
    expect(starts[0].gameStartInfo.config).toMatchObject({
      gameMap: GameMapType.World,
      difficulty: Difficulty.Medium,
      goldMultiplier: 3,
      startingGold: 500_000,
      nations: "default",
      bots: 400,
    });
  });

  it("opens the next lobby as the last one was left, on the map clicked", async () => {
    const open = async (preset: typeof world) => {
      const modal = new HostLobbyModal() as any;
      modal.lobbyId = "ABCD1234";
      modal.openingPreset = preset;
      // Still loading: nothing the host chose, so nothing to remember.
      await modal.putGameConfig();
      modal.handleLobbyInfo({
        lobby: { gameID: "ABCD1234", clients: [] },
        myClientID: "client01",
      });
      await vi.waitFor(() =>
        expect(localStorage.getItem("lastLobbyConfig")).toContain(
          `"gameMap":"${preset.config.gameMap}"`,
        ),
      );
      return modal;
    };

    const first = await open(DEFAULT_GAME_PRESET);
    expect(first.goldMultiplierValue).toBe(3);
    first.goldMultiplierValue = 7;
    first.donateGold = false;
    first.disabledUnits = [];
    await first.putGameConfig();

    const next = await open(world);
    expect(next.selectedMap).toBe(GameMapType.World);
    expect(next.goldMultiplierValue).toBe(7);
    expect(next.donateGold).toBe(false);
    expect(next.disabledUnits).toEqual([]);
  });

  it("puts the preset on the lobby once, at its first lobby info", async () => {
    const modal = new HostLobbyModal() as any;
    const put = vi.spyOn(modal, "putGameConfig").mockResolvedValue(undefined);
    modal.lobbyId = "ABCD1234";
    modal.openingPreset = world;
    const info = {
      lobby: { gameID: "ABCD1234", clients: [] },
      myClientID: "client01",
    };

    modal.handleLobbyInfo(info);
    await vi.waitFor(() => expect(put).toHaveBeenCalledOnce());
    expect(modal.selectedDifficulty).toBe(Difficulty.Medium);
    expect(modal.goldMultiplierValue).toBe(3);
    expect(modal.startingGoldValue).toBe(0.5);
    expect(modal.selectedPresetName).toBe("World");

    modal.selectedDifficulty = Difficulty.Hard;
    modal.handleLobbyInfo(info);
    await Promise.resolve();
    expect(modal.selectedDifficulty).toBe(Difficulty.Hard);
  });
});
