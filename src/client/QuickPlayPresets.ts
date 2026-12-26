import {
  Difficulty,
  GameMapType,
  GameMode,
} from "@openfront/engine-api/game/GameTypes";
import { LOBBY_DEFAULTS } from "@openfront/shared/Room";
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
    goldMultiplierValue: LOBBY_DEFAULTS.goldMultiplier,
    startingGold: true,
    startingGoldValue: LOBBY_DEFAULTS.startingGold / 1_000_000,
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

// What the default presets had for gold before: browsers that opened the
// homepage back then saved them.
const FORMER_GOLD = { goldMultiplierValue: 5, startingGoldValue: 1 };

/** Is this a default preset as it was saved, never changed by the player? */
function isFormerDefault(
  saved: LobbyPreset,
  { name, config }: LobbyPreset,
): boolean {
  const former: LobbyPresetConfig = { ...config, ...FORMER_GOLD };
  const keys = new Set([
    ...Object.keys(former),
    ...Object.keys(saved.config),
  ]) as Set<keyof LobbyPresetConfig>;
  return (
    saved.name === name &&
    [...keys].every((key) => saved.config[key] === former[key])
  );
}

/**
 * The presets the homepage offers: the ones saved in the Solo and Create
 * Lobby screens. With none saved, the defaults are saved first, so those
 * screens can load, change and delete them too.
 */
export function quickPlayPresets(
  userSettings: UserSettings,
): readonly LobbyPreset[] {
  const saved = userSettings.getLobbyPresets();
  if (saved.length > 0) {
    const outdated = DEFAULT_QUICK_PLAY_PRESETS.filter((preset) =>
      saved.some((other) => isFormerDefault(other, preset)),
    );
    if (outdated.length === 0) return saved;
    for (const { name, config } of outdated) {
      saveLobbyPreset(name, config, userSettings);
    }
    return userSettings.getLobbyPresets();
  }
  for (const { name, config } of DEFAULT_QUICK_PLAY_PRESETS) {
    saveLobbyPreset(name, config, userSettings);
  }
  return DEFAULT_QUICK_PLAY_PRESETS;
}
