// =====================================================================
// palette.ts - pure accent tokens (no react-native import, so this file is
// safe to import from unit tests).
//
// The palette used to be a literal "#1e3a8a" at every call site. That navy is
// fine on white/light cards but nearly invisible on the cockpit/dark surfaces
// (#0e1929), which is now the remote app's default. Components ask
// `useAccentColor()` (theme/accent.ts) instead, so one change lifts every tint.
// =====================================================================

/** Accent on light surfaces (navy-900). */
export const ACCENT_LIGHT = "#1e3a8a";
/** Accent on cockpit/dark surfaces (blue-400) - readable on #0e1929. */
export const ACCENT_DARK = "#60a5fa";

/** Resolve the accent for an effective colour scheme. */
export function accentFor(scheme: "light" | "dark" | null | undefined): string {
  return scheme === "dark" ? ACCENT_DARK : ACCENT_LIGHT;
}
