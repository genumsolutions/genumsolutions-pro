// =====================================================================
// wifiSwitch.ts — R-27-01 Wi-Fi network switch rules (pure).
//
// Owner decisions (2026-12-28): the app shows a popup dialog when the
// active Wi-Fi network changes — on an app-issued switch AND on a switch
// the car makes on its own. Short status text: "Net switched". The text
// stays on the status line until the next status change (no timer).
//
// The firmware status rows are 15 chars (car) and 20 chars (remote);
// "Net switched" (12) fits both.
// =====================================================================
export const NET_SWITCHED_TEXT = "Net switched";

/** An app-issued switch is echoed by telemetry; count it once. */
export const WIFI_SWITCH_DEDUPE_MS = 5000;

export type WifiSwitchFacts = {
  /** Any real link is up (BT or Wi-Fi). */
  linked: boolean;
  /** Joined router SSID reported by the car. */
  carSsid?: string | null;
  /** The car's own AP name. */
  carApName?: string | null;
  /** Optional fallback label when the car reported no network name. */
  fallback?: string | null;
};

/**
 * The network the car is on right now (the joined router first, then its own
 * hotspot). Null while no link is up — a reconnect never counts as a switch.
 */
export function activeNetworkLabel(f: WifiSwitchFacts): string | null {
  if (!f.linked) return null;
  const ssid = (f.carSsid ?? "").trim();
  if (ssid) return ssid;
  const ap = (f.carApName ?? "").trim();
  if (ap) return ap;
  const fb = (f.fallback ?? "").trim();
  return fb || null;
}

/** True when the active network went from one real network to another. */
export function isNetworkSwitch(
  prev: string | null,
  next: string | null,
): boolean {
  if (!prev || !next) return false;
  return prev.trim().toLowerCase() !== next.trim().toLowerCase();
}

/** One popup per switch: skip a repeat for the same network inside the window. */
export function shouldRaiseWifiSwitchPrompt(args: {
  network: string | null;
  lastPromptNet: string | null;
  nowMs: number;
  lastPromptAt: number;
  dedupeMs?: number;
}): boolean {
  const dedupe = args.dedupeMs ?? WIFI_SWITCH_DEDUPE_MS;
  const net = (args.network ?? "").trim().toLowerCase();
  const last = (args.lastPromptNet ?? "").trim().toLowerCase();
  if (net && last && net === last && args.nowMs - args.lastPromptAt < dedupe) {
    return false;
  }
  return true;
}
