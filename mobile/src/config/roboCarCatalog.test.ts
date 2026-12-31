import { describe, expect, it } from "vitest";

import {
  LOCAL_CAR_MODES,
  TOKEN_TO_MODE_ID,
  MODE_NAMES,
  REMOTE_MODE_ORDER,
  resolveModeByToken,
  resolveModeByIndex,
  nextMode,
  nextRemoteModeToken,
  nextCyclableToken,
  isModeToken,
  sortRemoteModes,
  resolveModeForProduct,
  type CarModeId,
} from "../config/roboCarCatalog";

describe("TOKEN_TO_MODE_ID", () => {
  it("maps the live firmware tokens to a CarModeId", () => {
    const tokens = [
      "BT",
      "PATH",
      "OBS_US",
      "OBS_IR",
      "MAN",
      "AUTO",
      "2WD1M",
      "GSTR_CNTRL",
    ];
    for (const t of tokens) {
      expect(TOKEN_TO_MODE_ID[t]).toBeDefined();
    }
  });

  it("maps BT to the canonical 4wd4m id", () => {
    expect(TOKEN_TO_MODE_ID["BT"]).toBe("4wd4m");
  });

});

describe("MODE_NAMES", () => {
  it("maps legacy BT to the display name 4WD4M", () => {
    expect(MODE_NAMES["BT"]).toBe("4WD4M");
  });

  it("does not list the retired ESP_SER / ESP_CLI modes", () => {
    expect(MODE_NAMES["ESP_SER"]).toBeUndefined();
    expect(MODE_NAMES["ESP_CLI"]).toBeUndefined();
  });

  it("has a name for every token in TOKEN_TO_MODE_ID", () => {
    for (const token of Object.keys(TOKEN_TO_MODE_ID)) {
      expect(MODE_NAMES[token]).toBeDefined();
    }
  });
});

describe("LOCAL_CAR_MODES", () => {
  it("exposes exactly 8 modes", () => {
    expect(LOCAL_CAR_MODES).toHaveLength(8);
  });

  it("every mode has a unique id", () => {
    const ids = LOCAL_CAR_MODES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every mode has a non-empty name and blurb", () => {
    for (const m of LOCAL_CAR_MODES) {
      expect(m.name.length).toBeGreaterThan(0);
      expect(m.blurb.length).toBeGreaterThan(0);
    }
  });

  it("the 4WD4M car advertises only transports supported by its firmware", () => {
    const fourWd = LOCAL_CAR_MODES.find((mode) => mode.token === "4WD4M");
    expect(fourWd?.transport).toEqual(["classic-bt", "wifi"]);
    expect(fourWd?.transport).not.toContain("ble");
  });

  it("every mode has a deviceIndex in the firmware cycle", () => {
    const idxs = LOCAL_CAR_MODES.map((m) => m.deviceIndex);
    expect(idxs.sort((a, b) => a - b)).toEqual([0, 2, 3, 4, 5, 6, 8, 9]);
  });
});

describe("resolveModeByToken", () => {
  it("resolves legacy BT to 4wd4m", () => {
    const m = resolveModeByToken("BT");
    expect(m).toBeDefined();
    expect(m!.id).toBe("4wd4m");
  });

  it("returns undefined for unknown tokens", () => {
    expect(resolveModeByToken("bogus")).toBeUndefined();
  });

  it("does NOT lowercase the token (case-sensitive lookup)", () => {
    expect(resolveModeByToken("esp_ser")).toBeUndefined();
  });
});

describe("resolveModeByIndex", () => {
  it("resolves index 0 to 4wd4m", () => {
    const m = resolveModeByIndex(0);
    expect(m).toBeDefined();
    expect(m!.id).toBe("4wd4m");
  });

  it("resolves index 8 to 2wd1m", () => {
    const m = resolveModeByIndex(8);
    expect(m).toBeDefined();
    expect(m!.id).toBe("2wd1m");
  });

  it("returns undefined for out-of-range indexes", () => {
    expect(resolveModeByIndex(99)).toBeUndefined();
    expect(resolveModeByIndex(-1)).toBeUndefined();
  });
});

describe("nextMode", () => {
  it("wraps from the last mode back to the first", () => {
    const last = LOCAL_CAR_MODES[LOCAL_CAR_MODES.length - 1];
    expect(nextMode(last).id).toBe(LOCAL_CAR_MODES[0].id);
  });

  it("advances to the next mode in order", () => {
    const first = LOCAL_CAR_MODES[0];
    expect(nextMode(first).id).toBe(LOCAL_CAR_MODES[1].id);
  });

  it("returns the first mode for an unknown id", () => {
    const unknown = { ...LOCAL_CAR_MODES[0], id: "bogus" as CarModeId };
    expect(nextMode(unknown).id).toBe(LOCAL_CAR_MODES[0].id);
  });
});

describe("REMOTE_MODE_ORDER", () => {
  it("has exactly 8 entries (retired modes removed)", () => {
    expect(REMOTE_MODE_ORDER).toHaveLength(8);
    expect(REMOTE_MODE_ORDER).not.toContain("ESP_SER");
    expect(REMOTE_MODE_ORDER).not.toContain("ESP_CLI");
  });

  it("starts with 4WD4M and ends with GSTR_CNTRL", () => {
    expect(REMOTE_MODE_ORDER[0]).toBe("4WD4M");
    expect(REMOTE_MODE_ORDER[7]).toBe("GSTR_CNTRL");
  });

  it("every entry has a name in MODE_NAMES", () => {
    for (const t of REMOTE_MODE_ORDER) {
      expect(MODE_NAMES[t]).toBeDefined();
    }
  });
});

describe("nextRemoteModeToken", () => {
  it("advances through the fleet order and wraps", () => {
    expect(nextRemoteModeToken("4WD4M")).toBe("PATH");
    expect(nextRemoteModeToken("PATH")).toBe("OBS_US");
    expect(nextRemoteModeToken("OBS_US")).toBe("OBS_IR");
    expect(nextRemoteModeToken("OBS_IR")).toBe("MAN");
    expect(nextRemoteModeToken("MAN")).toBe("AUTO");
    expect(nextRemoteModeToken("AUTO")).toBe("2WD1M");
    expect(nextRemoteModeToken("2WD1M")).toBe("GSTR_CNTRL");
    expect(nextRemoteModeToken("GSTR_CNTRL")).toBe("4WD4M");
  });

  it("is case-insensitive", () => {
    expect(nextRemoteModeToken("4wd4m")).toBe("PATH");
  });

  it("unknown tokens start from the head of the order", () => {
    expect(nextRemoteModeToken("bogus")).toBe("PATH");
    expect(nextRemoteModeToken("")).toBe("PATH");
  });
});

describe("nextCyclableToken (U-113 P1 — the GONE-aware rotate cycle)", () => {
  /** Tokens a car can refuse in its CAPS table (absent => GONE). */
  const GONE_ON_CAR = new Set(["PATH", "OBS_IR"]);

  it("is identical to nextRemoteModeToken when nothing is unavailable", () => {
    for (const t of REMOTE_MODE_ORDER) {
      expect(nextCyclableToken(t, () => false)).toBe(nextRemoteModeToken(t));
    }
    // Legacy / unknown inputs keep the old "start from the head" behavior.
    expect(nextCyclableToken("BT", () => false)).toBe("PATH");
    expect(nextCyclableToken("bogus", () => false)).toBe("PATH");
    expect(nextCyclableToken("", () => false)).toBe("PATH");
  });

  it("skips GONE tokens — the rotate button still advances", () => {
    expect(nextCyclableToken("4WD4M", (t) => GONE_ON_CAR.has(t))).toBe(
      "OBS_US",
    );
    expect(nextCyclableToken("OBS_US", (t) => GONE_ON_CAR.has(t))).toBe(
      "MAN",
    );
    expect(nextCyclableToken("2WD1M", (t) => GONE_ON_CAR.has(t))).toBe(
      "GSTR_CNTRL",
    );
    expect(nextCyclableToken("GSTR_CNTRL", (t) => GONE_ON_CAR.has(t))).toBe(
      "4WD4M",
    );
  });

  it("only skips what the caller marks — WIP/CS stay cyclable (R-10)", () => {
    expect(nextCyclableToken("4WD4M", (t) => GONE_ON_CAR.has(t))).toBe(
      "OBS_US",
    );
    expect(nextCyclableToken("PATH", (t) => GONE_ON_CAR.has(t))).toBe(
      "OBS_US",
    );
  });

  it("lands on the current token when it is the only cyclable mode", () => {
    // A car that announced only 4WD4M (every other token gone) must not
    // dead-end on a sent token — the button honestly stays on 4WD4M.
    expect(nextCyclableToken("4WD4M", (t) => t !== "4WD4M")).toBe("4WD4M");
  });

  it("falls back to the plain successor when EVERY token is filtered", () => {
    expect(nextCyclableToken("4WD4M", () => true)).toBe("PATH");
  });

  it("calls the predicate with canonical uppercase order tokens only", () => {
    const seen: string[] = [];
    nextCyclableToken("4wd4m", (t) => {
      seen.push(t);
      return false;
    });
    expect(seen).toEqual(["PATH"]);
    for (const t of seen) {
      expect(REMOTE_MODE_ORDER).toContain(t);
    }
  });
});

describe("sortRemoteModes", () => {
  it("sorts modes into fleet cycle order", () => {
    const shuffled = [
      { token: "2WD1M" },
      { token: "4WD4M" },
      { token: "AUTO" },
    ];
    const sorted = sortRemoteModes(shuffled);
    expect(sorted.map((m) => m.token)).toEqual([
      "4WD4M",
      "AUTO",
      "2WD1M",
    ]);
  });

  it("drops unknown tokens to the tail", () => {
    const list = [{ token: "OLD_TOKEN" }, { token: "MYSTERY" }, { token: "MAN" }];
    expect(sortRemoteModes(list).map((m) => m.token)).toEqual([
      "MAN",
      "OLD_TOKEN",
      "MYSTERY",
    ]);
  });

  it("preserves a stable order for already-sorted lists", () => {
    const list = [{ token: "4WD4M" }, { token: "PATH" }];
    expect(sortRemoteModes(list)).toEqual(list);
  });
});

describe("resolveModeForProduct", () => {
  it("resolves by exact CarModeId match", () => {
    const m = resolveModeForProduct({ id: "2wd1m" });
    expect(m).toBeDefined();
    expect(m!.id).toBe("2wd1m");
  });

  it("resolves by mode token (case-insensitive)", () => {
    const m = resolveModeForProduct({ badge: "AUTO" });
    expect(m).toBeDefined();
    expect(m!.id).toBe("self-balancing");
  });

  it("resolves by id prefix", () => {
    const m = resolveModeForProduct({ id: "2wd1m-basic" });
    expect(m).toBeDefined();
    expect(m!.id).toBe("2wd1m");
  });

  it("returns undefined for non-car products", () => {
    expect(resolveModeForProduct({ id: "starter-kit" })).toBeUndefined();
    expect(resolveModeForProduct({ badge: "materials" })).toBeUndefined();
  });

  it("returns undefined for empty input", () => {
    expect(resolveModeForProduct({})).toBeUndefined();
    expect(resolveModeForProduct({ id: "" })).toBeUndefined();
  });
});

describe("isModeToken (F-52 guard)", () => {
  it("accepts every fleet mode token, case- and space-insensitively", () => {
    for (const t of REMOTE_MODE_ORDER) {
      expect(isModeToken(t)).toBe(true);
      expect(isModeToken(t.toLowerCase())).toBe(true);
      expect(isModeToken(` ${t} `)).toBe(true);
    }
  });

  it("accepts the X-8 legacy BT alias (canonicalised to 4WD4M by the caller)", () => {
    expect(isModeToken("BT")).toBe(true);
  });

  // The car answers every UNRECOGNISED line with NACK;E=UNKNOWN_MODE, because
  // handleCommand() falls through to setModeFromString(). These are real
  // command families this screen sends that the 4WD4M does NOT implement -
  // each one used to raise a red "not supported by this car" toast, most
  // alarmingly on the EMERGENCY STOP button.
  it("rejects non-mode command tokens the car NACKs on the 4WD4M", () => {
    for (const t of [
      "ESTOP",
      "SERVO90",
      "TRIM5",
      "TRIM-5",
      "STEER30",
      "F",
      "SPD0",
    ]) {
      expect(isModeToken(t)).toBe(false);
    }
  });

  it("rejects empty and unknown tokens", () => {
    expect(isModeToken("")).toBe(false);
    expect(isModeToken("   ")).toBe(false);
    expect(isModeToken("NOPE")).toBe(false);
  });
});
