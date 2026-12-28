import { describe, expect, it } from "vitest";
import {
  NET_SWITCHED_TEXT,
  WIFI_SWITCH_DEDUPE_MS,
  activeNetworkLabel,
  isNetworkSwitch,
  shouldRaiseWifiSwitchPrompt,
} from "./wifiSwitch";

describe("wifiSwitch (R-27-01 rules)", () => {
  it("uses the short text 'Net switched' (12 chars, fits car 15 / remote 20)", () => {
    expect(NET_SWITCHED_TEXT).toBe("Net switched");
    expect(NET_SWITCHED_TEXT.length).toBeLessThanOrEqual(15);
    expect(NET_SWITCHED_TEXT.length).toBeLessThanOrEqual(20);
  });

  it("reads the active network: joined router first, own AP next, null offline", () => {
    expect(
      activeNetworkLabel({ linked: true, carSsid: "home_2.4", carApName: "BalanceBot_WiFi" }),
    ).toBe("home_2.4");
    expect(
      activeNetworkLabel({ linked: true, carSsid: "", carApName: "BalanceBot_WiFi" }),
    ).toBe("BalanceBot_WiFi");
    expect(activeNetworkLabel({ linked: false, carSsid: "home_2.4" })).toBeNull();
    expect(activeNetworkLabel({ linked: true, carSsid: " ", carApName: " " })).toBeNull();
  });

  it("flags only a real change between two networks", () => {
    expect(isNetworkSwitch("BalanceBot_WiFi", "home_2.4")).toBe(true);
    expect(isNetworkSwitch("home_2.4", "HOME_2.4")).toBe(false);
    expect(isNetworkSwitch(null, "home_2.4")).toBe(false);
    expect(isNetworkSwitch("home_2.4", null)).toBe(false);
  });

  it("dedupes an app-issued switch echoed by telemetry within 5 s", () => {
    const now = 100_000;
    expect(
      shouldRaiseWifiSwitchPrompt({
        network: "home_2.4",
        lastPromptNet: "home_2.4",
        nowMs: now,
        lastPromptAt: now - (WIFI_SWITCH_DEDUPE_MS - 1),
      }),
    ).toBe(false);
    expect(
      shouldRaiseWifiSwitchPrompt({
        network: "home_2.4",
        lastPromptNet: "home_2.4",
        nowMs: now,
        lastPromptAt: now - WIFI_SWITCH_DEDUPE_MS,
      }),
    ).toBe(true);
    expect(
      shouldRaiseWifiSwitchPrompt({
        network: "office",
        lastPromptNet: "home_2.4",
        nowMs: now,
        lastPromptAt: now - 10,
      }),
    ).toBe(true);
  });
});
