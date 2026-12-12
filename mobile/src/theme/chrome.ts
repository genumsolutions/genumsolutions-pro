// =====================================================================
// chrome.ts - colours for NATIVE chrome that Tailwind cannot style: the
// stack screen background and the header bar (background + title).
//
// AUDIT-2026-12-09 (R-05): the native stack headers were white/light inside
// the cockpit app, so the chrome and the content disagreed. These values are
// the SAME tokens global.css defines (surface / card / ink / line) — keep
// them in sync if the palette moves.
//
// "cockpit" is forced to dark via Appearance.setColorScheme, so
// useColorScheme() alone cannot tell dark from cockpit; the theme MODE is
// passed in explicitly.
// =====================================================================

export type ChromeMode = "system" | "light" | "dark" | "cockpit";

export type ChromeColors = {
  /** Page background behind every screen. */
  surface: string;
  /** Card-level surface (header bar sits one step above the page). */
  card: string;
  /** Primary text / header title. */
  ink: string;
  /** Hairline separators. */
  line: string;
};

const LIGHT: ChromeColors = {
  surface: "#f5f8fc",
  card: "#ffffff",
  ink: "#0f172a",
  line: "#e2e8f0",
};

const DARK: ChromeColors = {
  surface: "#0f1a2e",
  card: "#16223a",
  ink: "#e4eaf3",
  line: "#334155",
};

const COCKPIT: ChromeColors = {
  surface: "#070e19",
  card: "#0e1929",
  ink: "#e9f0fa",
  line: "#23344a",
};

/** Resolve chrome colours for a theme mode (and the OS scheme for "system"). */
export function chromeFor(
  mode: ChromeMode,
  scheme?: "light" | "dark" | null,
): ChromeColors {
  if (mode === "cockpit") return COCKPIT;
  if (mode === "dark") return DARK;
  if (mode === "light") return LIGHT;
  return scheme === "dark" ? DARK : LIGHT;
}
