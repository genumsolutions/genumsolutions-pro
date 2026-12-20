// =====================================================================
// One radio at a time — the Connectivity tab follows the car's sequence.
//
// 2026-12-13 (firmware 3.0.18): the car runs ONE radio at a time. Bluetooth
// owns the link ⇒ the Wi-Fi radio is OFF on the car; Wi-Fi owns it ⇒ Bluetooth
// is stopped. Both methods are offered only while the car has no link.
//
// So the rule this file pins is the reverse of the old one: the tab must NOT
// offer the other method's connect button while a link is live — that attempt
// can only fail — and it must offer BOTH methods the moment nothing is
// connected.
//
// WHY THIS READS SOURCE (F-83): there is no component test harness in this repo
// (no React Testing Library — see the same note in ../oneActiveLink.test.ts), so
// a rendered assertion is not available. These rules read the raw
// `ConnectionSection.tsx` with comments stripped.
// =====================================================================

import { readFileSync } from "node:fs";
import { fileURLToPath, URL as NodeURL } from "node:url";
import { describe, expect, it } from "vitest";

const RAW = readFileSync(
  fileURLToPath(new NodeURL("./ConnectionSection.tsx", import.meta.url)),
  "utf8",
).replace(/\r\n/g, "\n");

/** Comments stripped, string literals KEPT: these rules match JSX conditions
    built out of literals like "bt-spp". */
const code = RAW.replace(/\/\*[\s\S]*?\*\//g, "")
  .split("\n")
  .map((l) => l.replace(/\/\/.*$/, ""))
  .join("\n");

describe("one radio at a time — the tab follows the car", () => {
  it("has sources to check (the rules must not pass vacuously)", () => {
    expect(RAW.length).toBeGreaterThan(1000);
    expect(code).toContain('testID="conn-bt-scan"');
    expect(code).toContain("<BtInventory");
    expect(code).toContain('testID="conn-methods"');
    // Narrow screens stack the two method cards (2026-12-20).
    expect(code).toContain(
      'stackMethods ? "flex-col gap-1.5" : "flex-row gap-1.5"',
    );
  });

  it("both methods render ONLY while nothing is connected", () => {
    // The method row is the else-branch of the link gate.
    const gateAt = code.indexOf("{anyLink ? (");
    const methodsAt = code.indexOf('testID="conn-methods"');
    const closeAt = code.indexOf(")}", methodsAt);
    expect(gateAt).toBeGreaterThan(0);
    expect(methodsAt).toBeGreaterThan(gateAt);
    // the gate closes after the method row (and its setup card), not before
    expect(closeAt).toBeGreaterThan(methodsAt);
  });

  it("a live link renders the live card, not a method to choose", () => {
    expect(code).toContain("<LinkedCard");
    expect(code).toContain('testID="conn-live"');
    expect(code).toContain("Disconnect to offer both methods again.");
  });

  it("the Bluetooth scan stays keyed on BLUETOOTH's own status", () => {
    // Inside the idle branch the scan may not be gated on any shared flag.
    expect(code).toContain('{target.id === "bt-spp" && !btLive ? (');
    expect(code).not.toContain("linkLive");
  });

  it("the paired-cars inventory is visible while a link is live", () => {
    const at = code.indexOf("<BtInventory");
    expect(at).toBeGreaterThan(0);
    const block = code.slice(at - 120, at + 200);
    expect(block).toContain('method === "bluetooth"');
    expect(block).toContain("linked={anyLink}");
    expect(block).toContain("onForget=");
    expect(block).toContain("devices={knownDevices}");
  });

  it("the Wi-Fi Connect button is not gated on Bluetooth", () => {
    const at = code.indexOf('{target.id === "car-wifi" ? (');
    expect(at).toBeGreaterThan(0);
    // Slice to this button's own testID: the card now shows a live target
    // line before the button, so a fixed 700-character window is too short.
    const end = code.indexOf("conn-wifi-connect-", at);
    const block = code.slice(at, end + 40);
    expect(block).toContain("disabled={busy || Boolean(unavailable)}");
    expect(block).not.toContain("btLive");
    expect(block).not.toContain("sppStatus");
  });
});
