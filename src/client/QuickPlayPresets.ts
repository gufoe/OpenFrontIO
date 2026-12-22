import {
  Difficulty,
  GameMapType,
  GameMode,
} from "@openfront/engine-api/game/GameTypes";
import {
  type LobbyPreset,
  type LobbyPresetConfig,
  saveLobbyPreset,
} from "./LobbyPresets";
import type { UserSettings } from "./UserSettings";

function houseRules(gameMap: GameMapType): LobbyPresetConfig {
  return {
    gameMap,
    difficulty: Difficulty.Medium,
    gameMode: GameMode.FFA,
    teamCount: 2,
    bots: 400,
    nations: "default",
    goldMultiplier: true,
    goldMultiplierValue: 5,
    startingGold: true,
    startingGoldValue: 1,
  };
}

/** What the homepage's Solo and Create Lobby screens open with. */
export const DEFAULT_GAME_PRESET: LobbyPreset = {
  name: "Ventotene",
  config: houseRules(GameMapType.Ventotene),
};

/** The homepage's presets until the player has saved any of their own. */
export const DEFAULT_QUICK_PLAY_PRESETS: readonly LobbyPreset[] = [
  DEFAULT_GAME_PRESET,
  { name: "World", config: houseRules(GameMapType.World) },
];

/**
 * The presets the homepage offers: the ones saved in the Solo and Create
 * Lobby screens. With none saved, the defaults are saved first, so those
 * screens can load, change and delete them too.
 */
export function quickPlayPresets(
  userSettings: UserSettings,
): readonly LobbyPreset[] {
  const saved = userSettings.getLobbyPresets();
  if (saved.length > 0) return saved;
  for (const { name, config } of DEFAULT_QUICK_PLAY_PRESETS) {
    saveLobbyPreset(name, config, userSettings);
  }
  return DEFAULT_QUICK_PLAY_PRESETS;
}
