import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { CONNECTION_METHODS, METHOD_IDS } from "./methods";
import { SETUP_ROWS } from "./setupKinds";

const setupSource = readFileSync(
  resolve(__dirname, "../../../screens/DeviceSetupScreen.tsx"),
  "utf8",
);
const connectionSource = readFileSync(
  resolve(__dirname, "../../../screens/DeviceConnectionScreen.tsx"),
  "utf8",
);

describe("setupKinds — DeviceSetup rows follow the canonical methods", () => {
  it("has one row per connection method, in the same order", () => {
    expect(SETUP_ROWS.map((r) => r.methodId)).toEqual([...METHOD_IDS]);
  });

  it("takes every label and blurb from CONNECTION_METHODS", () => {
    for (const row of SETUP_ROWS) {
      const method = CONNECTION_METHODS.find((m) => m.id === row.methodId);
      expect(method).toBeTruthy();
      expect(row.label).toBe(method!.label);
      expect(row.blurb).toBe(method!.blurb);
    }
  });

  it("opens only built DeviceConnectionScreen kinds", () => {
    expect(SETUP_ROWS.map((r) => r.id)).toEqual(["bluetooth-spp", "wifi-sta"]);
    for (const row of SETUP_ROWS) {
      expect(connectionSource).toContain(`case "${row.id}"`);
      expect(row.status).toBe("built");
    }
  });

  it("DeviceSetupScreen no longer keeps its own method list", () => {
    expect(setupSource).toContain("SETUP_ROWS");
    expect(setupSource).not.toContain("CONNECTION_KINDS");
    expect(setupSource).not.toContain("bluetooth-ble");
    expect(setupSource).not.toContain("wifi-ap");
    expect(setupSource).not.toContain("Placeholder —");
    expect(setupSource).not.toContain('status: "placeholder"');
  });
});
