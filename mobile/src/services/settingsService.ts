// =====================================================================
// settingsService — per-user preferences shared by the app + website
// through Supabase only (no direct app↔website calls; the bridge rule).
//
// Two pieces of shared truth:
//   • profiles.theme_preference — the flat theme choice. Canonical DB
//     values going forward: 'light' | 'dim' (2-mode, owner decision
//     2026-09-22). The legacy 'system' (OS-follow) value migrates to
//     'dim' on read; never stored again. The app's ThemeMode is
//     'system' | 'light' | 'dark', so map at this boundary: the app's
//     'dark' ↔ the canonical 'dim', and any legacy 'system' reads as
//     'dark'. Never store 'system'/'dark' in the DB.
//   • user_preferences.preferences — a JSONB bag for arbitrary per-user
//     preferences (e.g. robot command keywords, notification quirks).
//     The website mirrors the same rows via /api/user-settings, so a
//     preference set here shows up on the website and vice versa.
//
// Offline-first: the last saved value is cached in AsyncStorage so the
// app keeps its look and feel with no session and no network; cloud
// values are adopted opportunistically on sign-in (cloud wins only
// when the user has actually saved a preference there).
// =====================================================================
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../config/supabase";
import type { ThemeMode } from "../context/AppContext";

const THEME_CACHE_KEY = "genum-theme-mode"; // existing AppContext cache key
const SETTINGS_CACHE_KEY = "genum-user-settings";

/** App ThemeMode -> canonical DB value (2-mode: 'dark' → 'dim', 'system' never stored). */
export function themeModeToPreference(mode: ThemeMode): "light" | "dim" {
  return mode === "light" ? "light" : "dim";
}

/** Canonical DB value -> app ThemeMode (legacy 'system' → 'dark'; unknown → 'light'). */
export function preferenceToThemeMode(value: unknown): ThemeMode {
  if (value === "light") return "light";
  if (value === "dark") return "dark";
  if (value === "dim" || value === "system") return "dark";
  return "light";
}

export type UserSettings = Record<
  string,
  string | number | boolean | (string | number | boolean)[]
>;

function cacheSettings(value: UserSettings) {
  void AsyncStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(value)).catch(
    () => undefined,
  );
}

// ---------------------------------------------------------------------
// Theme preference (profiles.theme_preference)
// ---------------------------------------------------------------------

export async function saveThemePreference(mode: ThemeMode): Promise<boolean> {
  // Cache holds the app's own ThemeMode (light/dark) — NOT the canonical
  // DB value — so a restart restores the same look (was writing 'dim' here,
  // which the restore effect never recognized → dark never survived restarts).
  await AsyncStorage.setItem(THEME_CACHE_KEY, mode);
  try {
    const { error } = await supabase
      .from("profiles")
      .update({ theme_preference: themeModeToPreference(mode) })
      .eq(
        "id",
        (await supabase.auth.getUser().then((r) => r.data.user?.id)) ?? "",
      );
    return !error;
  } catch {
    return false;
  }
}

/**
 * Adopt the cloud preference on sign-in: fetch theme + settings, apply,
 * and cache. Cloud wins only when the user has actually saved something
 * there — an absent profile value falls back to the local choice.
 */
export async function syncOnSignIn(
  applyTheme: (mode: ThemeMode) => void,
): Promise<void> {
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("theme_preference")
      .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
      .maybeSingle();
    if (error || !data) return;
    const stored = data.theme_preference;
    // Unknown or absent cloud value — the local choice stays authoritative.
    // Legacy 'system' rows are accepted and read as 'dark' (= 'dim').
    if (stored !== "system" && stored !== "light" && stored !== "dim") return;
    const mode = preferenceToThemeMode(stored);
    await AsyncStorage.setItem(THEME_CACHE_KEY, mode);
    applyTheme(mode);
    const settingsResult = await supabase
      .from("user_preferences")
      .select("preferences")
      .eq(
        "user_id",
        (await supabase.auth.getUser().then((r) => r.data.user?.id)) ?? "",
      )
      .maybeSingle();
    // Server authoritative: if the preference row was deleted by an admin
    // Danger Zone action, clear the local cache so the app reflects it.
    if (!settingsResult.error && !settingsResult.data) {
      await AsyncStorage.removeItem(SETTINGS_CACHE_KEY).catch(() => undefined);
      return;
    }
    if (settingsResult.error || !settingsResult.data?.preferences) return;
    cacheSettings(settingsResult.data.preferences as UserSettings);
  } catch {
    /* offline or not configured — local values stay authoritative */
  }
}
