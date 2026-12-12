// =====================================================================
// accent.ts - the brand accent for icon tints, small labels, slider tracks and
// switch tracks, resolved against the effective colour scheme.
//
// "cockpit" is forced to dark via Appearance.setColorScheme in AppContext, so
// useColorScheme() already reports "dark" for both dark themes and this hook
// re-renders whenever the theme changes.
// =====================================================================
import { useColorScheme } from "react-native";
import { accentFor } from "./palette";

export { ACCENT_DARK, ACCENT_LIGHT, accentFor } from "./palette";

/** Hook form: re-renders when the effective colour scheme changes. */
export function useAccentColor(): string {
  return accentFor(useColorScheme());
}
