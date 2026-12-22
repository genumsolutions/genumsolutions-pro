import { readFileSync } from "node:fs";
import { fileURLToPath, URL as NodeURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  describeTransportSwitch,
  type TransportSwitchFacts,
} from "./linkOrder";

const facts = (over: Partial<TransportSwitchFacts>): TransportSwitchFacts => ({
  btLinked: false,
  wifiConnected: false,
  connecting: false,
  connectingAddress: null,
  ...over,
});

describe("describeTransportSwitch", () => {
  it("reports switching from Wi-Fi to Bluetooth, then connecting after Wi-Fi closes", () => {
    const switching = describeTransportSwitch(
      facts({
        wifiConnected: true,
        connectingAddress: "AA:BB:CC:DD:EE:FF",
      }),
    );
    expect(switching).toEqual({
      target: "bluetooth",
      line: "Switching from Wi-Fi to Bluetooth…",
    });

    expect(
      describeTransportSwitch(
        facts({ connectingAddress: "AA:BB:CC:DD:EE:FF" }),
      ),
    ).toEqual({ target: "bluetooth", line: "Bluetooth connecting…" });
  });

  it("reports switching from Bluetooth to Wi-Fi", () => {
    expect(
      describeTransportSwitch(facts({ btLinked: true, connecting: true })),
    ).toEqual({
      target: "wifi",
      line: "Switching from Bluetooth to Wi-Fi…",
    });
  });

  it("returns no status when no transport is being connected", () => {
    expect(describeTransportSwitch(facts({ wifiConnected: true }))).toEqual({
      target: null,
      line: null,
    });
  });
});

const RAW_HUB = readFileSync(
  fileURLToPath(new NodeURL("../useControlHub.ts", import.meta.url)),
  "utf8",
).replace(/\r\n/g, "\n");

const hub = RAW_HUB.replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .map((line) => line.replace(/\/\/.*$/, ""))
  .join("\n");

function callbackBody(startMarker: string, endMarker: string): string {
  const start = hub.indexOf(startMarker);
  const end = hub.indexOf(endMarker, start);
  return start >= 0 && end > start ? hub.slice(start, end) : "";
}

describe("transport handoff ordering", () => {
  it("exclusive: Bluetooth closes a live Wi-Fi link, then settles, then dials", () => {
    const body = callbackBody(
      "const handleConnect = useCallback(",
      "const handleSppsRetry = useCallback(",
    );
    const closeAt = body.indexOf("await closeWifiForHandoff()");
    const settleAt = body.indexOf("await waitForTransportHandoff()");
    const dialAt = body.indexOf("await sppService.connect(device.address)");
    // Owner 2026-12-22 (firmware 1.0.9): one method at a time on the car.
    expect(closeAt).toBeGreaterThan(-1);
    expect(settleAt).toBeGreaterThan(closeAt);
    expect(dialAt).toBeGreaterThan(settleAt);
  });

  it("exclusive: Wi-Fi closes a live Bluetooth link, then settles, then dials", () => {
    const body = callbackBody(
      "const handleWifiConnect = useCallback(",
      "const handleWifiDisconnect = useCallback(",
    );
    const closeAt = body.indexOf("await closeBluetoothForHandoff()");
    const settleAt = body.indexOf("await waitForTransportHandoff()");
    const dialAt = body.indexOf("await wifiService.connect(wsUrl)");
    expect(closeAt).toBeGreaterThan(-1);
    expect(settleAt).toBeGreaterThan(closeAt);
    expect(dialAt).toBeGreaterThan(settleAt);
  });

  it("marks the outgoing link as manual and sends a safe stop before closing", () => {
    expect(hub).toContain("wifiService.markManualClose();");
    expect(hub).toContain("sppService.manualClose = true;");
    expect(hub).toContain('"LINK;DROP;WIFI"');
    expect(hub).toContain('"LINK;DROP;BT"');
    expect(hub).toContain('"S", "SPD0"');
    expect(hub).toContain("await wifiService.disconnect();");
    expect(hub).toContain("await sppService.disconnect();");
  });
});

const RAW_SECTION = readFileSync(
  fileURLToPath(new NodeURL("./ConnectionSection.tsx", import.meta.url)),
  "utf8",
).replace(/\r\n/g, "\n");
const section = RAW_SECTION.replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .map((line) => line.replace(/\/\/.*$/, ""))
  .join("\n");

describe("ConnectionSection", () => {
  it("keeps method switching available regardless of the live LINKCAP report", () => {
    expect(section).not.toContain("linkCap");
    expect(section).not.toContain("secondLinkRefused");
    expect(section).toContain("describeTransportSwitch");
    expect(section).toContain("onConnectWifi={connectWifi}");
    expect(section).toContain("onConnectBluetooth={connectBluetooth}");
  });
});
