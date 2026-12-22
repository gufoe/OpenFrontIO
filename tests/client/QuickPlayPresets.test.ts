import { Difficulty, GameMapType } from "@openfront/engine-api/game/GameTypes";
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

beforeEach(() => {
  (window as any).BOOTSTRAP_CONFIG = {
    gameEnv: "dev",
    turnstileSiteKey: "test",
    jwtAudience: "localhost",
    gitCommit: "test",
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
    expect(modal.goldMultiplierValue).toBe(5);
    expect(modal.startingGoldValue).toBe(1);
  });
});

describe("starting with a preset", () => {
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
      goldMultiplier: 5,
      startingGold: 1_000_000,
      nations: "default",
      bots: 400,
    });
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
    expect(modal.goldMultiplierValue).toBe(5);
    expect(modal.startingGoldValue).toBe(1);
    expect(modal.selectedPresetName).toBe("World");

    modal.selectedDifficulty = Difficulty.Hard;
    modal.handleLobbyInfo(info);
    await Promise.resolve();
    expect(modal.selectedDifficulty).toBe(Difficulty.Hard);
  });
});
