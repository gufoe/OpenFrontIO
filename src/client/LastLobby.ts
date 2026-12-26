import {
  type LobbyPresetConfig,
  LobbyPresetConfigSchema,
} from "./LobbyPresets";

const LAST_LOBBY_KEY = "lastLobbyConfig";

/** Remembers how the host set up their lobby, for the next one they open. */
export function saveLastLobby(config: LobbyPresetConfig): void {
  try {
    localStorage.setItem(LAST_LOBBY_KEY, JSON.stringify(config));
  } catch {
    // Storage full or blocked: the next lobby opens with the defaults.
  }
}

/** The settings of the host's last lobby, or null without a usable one. */
export function lastLobby(): LobbyPresetConfig | null {
  try {
    const raw = localStorage.getItem(LAST_LOBBY_KEY);
    if (raw === null) return null;
    return LobbyPresetConfigSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}
