import { describe, expect, it } from "vitest";
import { OLED_FONTS } from "./oledFonts";
import { OLED_H, OLED_W, OledFrame } from "./oledFrame";
import { drawCarOled, drawRemoteOled } from "./oledMirrors";
import {
  firmwareIdentity,
  firmwareModeName,
  resolveCarProjectLabel,
} from "./oledModels";

function countLit(f: OledFrame): number {
  let n = 0;
  for (let i = 0; i < f.fb.length; i++) n += f.fb[i]!;
  return n;
}

describe("OledFrame (U8g2 parity)", () => {
  it("has the 128x64 frame and draws the border", () => {
    const f = new OledFrame();
    f.drawFrame(0, 0, OLED_W, OLED_H);
    expect(f.getPixel(0, 0)).toBe(1);
    expect(f.getPixel(127, 0)).toBe(1);
    expect(f.getPixel(0, 63)).toBe(1);
    expect(f.getPixel(127, 63)).toBe(1);
    expect(f.getPixel(64, 32)).toBe(0);
  });

  it("uses the real U8g2 font metrics (5x8_tf: maxH 8, asc 6, desc -1)", () => {
    const f = new OledFrame();
    f.setFont(OLED_FONTS["5x8_tf"]!);
    expect(f.getMaxCharHeight()).toBe(8);
    expect(f.getAscent()).toBe(6);
    expect(f.getDescent()).toBe(-1);
    // Every visible ASCII glyph exists.
    for (let c = 32; c < 127; c++) expect(OLED_FONTS["5x8_tf"]!.glyphs[c]).toBeTruthy();
    // Degree sign (AUTO angle) exists in the big remote font.
    expect(OLED_FONTS["9x18_tf"]!.glyphs[176]).toBeTruthy();
  });

  it("draws text inside its box and clips to a pixel width", () => {
    const f = new OledFrame();
    f.setFont(OLED_FONTS["5x8_tr"]!);
    f.drawStr(4, 10, "Status : Net switched");
    expect(countLit(f)).toBeGreaterThan(0);
    // The whole line fits the 120 px car row (15-char status max).
    expect(f.getStrWidth("Status : Net switched")).toBeLessThanOrEqual(120);
    const clipped = f.clipStr("Bluetooth : 2WD1M Car", 120, 5);
    expect(f.getStrWidth(clipped)).toBeLessThanOrEqual(120);
  });

  it("keeps the status text limits from the spec", () => {
    const small = new OledFrame();
    small.setFont(OLED_FONTS["6x10_tf"]!);
    // Remote bottom bar: max 20 chars fit in 124 px ("Not supported by car").
    expect(small.getStrWidth("Not supported by car")).toBeLessThanOrEqual(124);
    expect(small.getStrWidth("Net switched")).toBeLessThanOrEqual(124);
    // One char longer than the longest normal status does not fit.
    expect(small.getStrWidth("Not supported by cars")).toBeGreaterThan(110);
  });

  it("builds a compact SVG path from lit runs", () => {
    const f = new OledFrame();
    f.setPixel(10, 20, 1);
    f.setPixel(11, 20, 1);
    f.setPixel(12, 20, 1);
    expect(f.svgPath()).toBe("M10 20h3v1h-3z");
  });
});

describe("drawCarOled (Oled_1_3.cpp parity)", () => {
  const base = {
    fwName: "2WD1M Car",
    modeLabel: "2WD1M",
    modeToken: "2WD1M",
    status: "",
    speed: 128,
    linked: true,
    linkMethod: "bt" as const,
    wifiOn: true,
    btOn: true,
    rotatePhase: false,
    ssid: "",
    ip: "",
    apName: "2WD1MCar_WiFi",
    apIp: "192.168.245.1",
    btName: "2WD1M Car",
    stub: null,
  };

  it("draws the frame, headers, 4 body rows and link bars when linked", () => {
    const f = drawCarOled(base);
    expect(f.getPixel(0, 0)).toBe(1);
    expect(f.getPixel(127, 63)).toBe(1);
    expect(countLit(f)).toBeGreaterThan(400);
    // Link bars sit in the right zone of the Speed row (x >= 102).
    let bars = 0;
    for (let x = 102; x < 128; x++) {
      for (let y = 30; y < 45; y++) bars += f.getPixel(x, y);
    }
    expect(bars).toBeGreaterThan(0);
  });

  it("shows the firmware Ready fallback when status is empty or Idle", () => {
    const a = drawCarOled({ ...base, status: "" });
    const b = drawCarOled({ ...base, status: "Idle" });
    expect(a.svgPath()).toBe(b.svgPath());
  });

  it("shows the new short status 'Net switched' on the Status row", () => {
    const f = drawCarOled({ ...base, status: "Net switched" });
    // The row-0 text starts at x=4; the first glyph is 'S' (some pixels lit).
    let row0 = 0;
    for (let x = 4; x < 120; x++) {
      for (let y = 27; y < 35; y++) row0 += f.getPixel(x, y);
    }
    expect(row0).toBeGreaterThan(0);
    // Different status text => different pixels.
    expect(f.svgPath()).not.toBe(drawCarOled({ ...base, status: "Ready" }).svgPath());
  });

  it("shows the Bluetooth link rows when linked over SPP", () => {
    const f = drawCarOled(base);
    const g = drawCarOled({ ...base, linked: false, linkMethod: null, status: "Disconnected" });
    expect(f.svgPath()).not.toBe(g.svgPath());
  });

  it("renders the stub mark instead of the dashboard", () => {
    const f = drawCarOled({ ...base, stub: "CS" });
    const g = drawCarOled({ ...base, stub: "WIP" });
    expect(f.svgPath()).not.toBe(g.svgPath());
    expect(countLit(f)).toBeGreaterThan(100);
  });

  it("renders the Balance Bot AUTO dashboard (Kp/Ki/Kd/OFF/Angle/Speed/OUT)", () => {
    const f = drawCarOled({
      ...base,
      fwName: "Balance Bot",
      btName: "Balance Bot",
      apName: "BalanceBot_WiFi",
      modeLabel: "AUTONOMOUS",
      modeToken: "AUTO",
      auto: { kp: 12, ki: 3, kd: 1, off: 0.5, out: 42, spd: 170, angle: -1.25 },
    });
    const g = drawCarOled({
      ...base,
      fwName: "Balance Bot",
      modeLabel: "AUTONOMOUS",
      modeToken: "AUTO",
      auto: { kp: 12, ki: 3, kd: 1, off: 0.5, out: null, spd: null, angle: null },
    });
    expect(f.svgPath()).not.toBe(g.svgPath());
    expect(countLit(f)).toBeGreaterThan(200);
  });

  it("clips long rows to the 120 px usable width", () => {
    const f = drawCarOled({
      ...base,
      ssid: "A_very_long_home_router_network_name_2.4",
      ip: "192.168.100.254",
      linkMethod: "wifi",
    });
    // The row text ends at most at x=123 (4 px margin + 120 px usable);
    // x 124..126 must stay clear and x=127 is the frame.
    let spill = 0;
    for (let x = 124; x < 127; x++) {
      for (let y = 46; y <= 62; y++) spill += f.getPixel(x, y);
    }
    expect(spill).toBe(0);
  });
});

describe("drawRemoteOled (ui_misc/ui_core/ui_bluetooth parity)", () => {
  it("draws the top bar, a centred direction body and the inverted bottom bar", () => {
    const f = drawRemoteOled({
      modeName: "4WD4M",
      speed: 170,
      topField: "none",
      body: { kind: "dir", dir: "F" },
      statusMessage: "Connected",
    });
    // Bottom bar is an inverted box across the full width (rows 52..63).
    expect(f.getPixel(0, 63)).toBe(1);
    expect(f.getPixel(127, 63)).toBe(1);
    // Top bar text "4WD4M" starts at x=4, baseline 12 (6x10 glyphs end at y=11).
    let top = 0;
    for (let x = 4; x < 10; x++) {
      for (let y = 5; y <= 11; y++) top += f.getPixel(x, y);
    }
    expect(top).toBeGreaterThan(0);
    expect(countLit(f)).toBeGreaterThan(150);
  });

  it("shows 'Net switched' in the bottom status bar", () => {
    const f = drawRemoteOled({
      modeName: "2WD1M",
      speed: 150,
      topField: "none",
      body: { kind: "dir", dir: "S" },
      statusMessage: "Net switched",
    });
    let knockedOut = 0;
    for (let x = 2; x < 120; x++) {
      for (let y = 54; y < 62; y++) knockedOut += f.getPixel(x, y) === 0 ? 1 : 0;
    }
    expect(knockedOut).toBeGreaterThan(0);
  });

  it("inverts the highlighted top-bar field (NAV)", () => {
    const plain = drawRemoteOled({
      modeName: "4WD4M",
      speed: 170,
      topField: "none",
      body: { kind: "dir", dir: "S" },
      statusMessage: "Connected",
    });
    const hl = drawRemoteOled({
      modeName: "4WD4M",
      speed: 170,
      topField: "mode",
      body: { kind: "dir", dir: "S" },
      statusMessage: "Connected",
    });
    expect(hl.getPixel(2, 4)).toBe(1);
    expect(plain.getPixel(2, 4)).toBe(0);
  });

  it("shows the COMING SOON mark body for unavailable modes", () => {
    const f = drawRemoteOled({
      modeName: "Obstacle_US",
      speed: 170,
      topField: "none",
      body: { kind: "mark", label: "COMING SOON" },
      statusMessage: "Connected",
    });
    expect(countLit(f)).toBeGreaterThan(150);
  });

  it("draws the AUTO dashboard rows", () => {
    const f = drawRemoteOled({
      modeName: "Autonomous",
      speed: 170,
      topField: "none",
      body: {
        kind: "auto",
        angleDeg: 1.5,
        kp: 12,
        ki: 3,
        kd: 1,
        out: 42,
        off: 0.5,
      },
      statusMessage: "Connected",
    });
    expect(countLit(f)).toBeGreaterThan(150);
  });
});

describe("drawCarOled OBS_US dashboard (obstacle-avoidance car)", () => {
  const obsModel = {
    fwName: "Obstacle Car",
    modeLabel: "OBSTACLE(US)",
    modeToken: "OBS_US",
    status: "Avoiding",
    speed: 140,
    linked: true,
    linkMethod: "bt" as const,
    wifiOn: false,
    btOn: true,
    rotatePhase: false,
    ssid: "",
    ip: "",
    apName: "",
    apIp: "",
    btName: "OBS_US_CAR",
    stub: null,
    obs: {
      left: 130,
      center: 18,
      right: 85,
      direction: "Left",
      connected: true,
      paused: false,
      id: "OBS-F1B35E",
    },
  };

  it("draws the inverted header band with both labels inside the band", () => {
    const f = drawCarOled(obsModel);
    // Inverted header box spans rows 0..11: its background is lit (1).
    expect(f.getPixel(60, 1)).toBe(1);
    // "OBSTACLE CAR" glyphs are knocked out (0) and sit inside the band.
    let glyph = 0;
    for (let x = 3; x < 75; x++)
      for (let y = 1; y <= 11; y++) glyph += f.getPixel(x, y) === 0 ? 1 : 0;
    expect(glyph).toBeGreaterThan(10);
  });

  it("draws L/C/R values, proximity bars, direction, speed and ID", () => {
    const f = drawCarOled(obsModel);
    const far = drawCarOled({
      ...obsModel,
      obs: { ...obsModel.obs, center: 120 },
    });
    let barNear = 0;
    let barFar = 0;
    for (let x = 50; x < 78; x++)
      for (let y = 30; y <= 35; y++) {
        barNear += f.getPixel(x, y);
        barFar += far.getPixel(x, y);
      }
    expect(barNear).toBeGreaterThan(barFar);
    // A missing reading draws "--" instead of a number.
    const noSensor = drawCarOled({
      ...obsModel,
      obs: { ...obsModel.obs, left: null },
    });
    expect(noSensor.svgPath()).not.toBe(f.svgPath());
    // Direction and speed changes redraw the DIR/SPD row.
    const otherDir = drawCarOled({
      ...obsModel,
      obs: { ...obsModel.obs, direction: "Backward" },
    });
    expect(otherDir.svgPath()).not.toBe(f.svgPath());
    expect(drawCarOled({ ...obsModel, speed: 200 }).svgPath()).not.toBe(
      f.svgPath(),
    );
    // Unique ID is drawn bottom-right and changes those pixels.
    const otherId = drawCarOled({
      ...obsModel,
      obs: { ...obsModel.obs, id: "OBS-AAAAAA" },
    });
    let idDiff = 0;
    for (let x = 70; x < 125; x++)
      for (let y = 53; y <= 62; y++)
        idDiff += otherId.getPixel(x, y) !== f.getPixel(x, y) ? 1 : 0;
    expect(idDiff).toBeGreaterThan(0);
  });

  it("shows PAUSED / NO LINK at bottom-left instead of the BT name", () => {
    const paused = drawCarOled({
      ...obsModel,
      obs: { ...obsModel.obs, paused: true },
    });
    const offline = drawCarOled({
      ...obsModel,
      obs: { ...obsModel.obs, connected: false },
    });
    const live = drawCarOled(obsModel);
    expect(paused.svgPath()).not.toBe(offline.svgPath());
    expect(paused.svgPath()).not.toBe(live.svgPath());
  });

  it("fits the text rows and differs from the fleet 4WD4M layout", () => {
    const f = drawCarOled(obsModel);
    expect(f.getPixel(0, 0)).toBe(1);
    expect(f.getPixel(127, 63)).toBe(1);
    const g = new OledFrame();
    g.setFont(OLED_FONTS["5x8_tr"]!);
    expect(4 + g.getStrWidth("DIR:Backward")).toBeLessThan(79);
    expect(79 + g.getStrWidth("SPD:250")).toBeLessThanOrEqual(124);
    const fleet = drawCarOled({
      ...obsModel,
      modeToken: "4WD4M",
      modeLabel: "4WD4M",
      status: "Forward",
      obs: null,
    });
    expect(f.svgPath()).not.toBe(fleet.svgPath());
  });
});

describe("OLED model builders (firmware identity)", () => {
  it("resolves the car FW_NAME from link identity and mode token", () => {
    expect(resolveCarProjectLabel({ deviceName: "Balance Bot" })).toBe("Balance Bot");
    expect(resolveCarProjectLabel({ modeToken: "AUTO" })).toBe("Self-Balance Car");
    expect(resolveCarProjectLabel({ modeToken: "2WD1M" })).toBe("2WD1M Car");
    expect(resolveCarProjectLabel({ deviceName: "4WD4M Car" })).toBe("4WD4M Car");
    expect(resolveCarProjectLabel({ deviceName: "OBS_US_CAR" })).toBe(
      "Obstacle Avoidance Car",
    );
    expect(firmwareIdentity("Obstacle Avoidance Car").fwName).toBe(
      "Obstacle Avoidance Car",
    );
  });

  it("uses the firmware display mode names", () => {
    expect(firmwareModeName({ token: "AUTO" })).toBe("AUTONOMOUS");
    expect(firmwareModeName({ token: "OBS_US" })).toBe("OBSTACLE(US)");
    expect(firmwareModeName({ token: "MAN" })).toBe("MANUAL (RF)");
  });

  it("maps the fleet Config.h AP names and IP", () => {
    const bot = firmwareIdentity("Balance Bot");
    expect(bot.apName).toBe("BalanceBot_WiFi");
    expect(bot.apIp).toBe("192.168.245.1");
    expect(firmwareIdentity("2WD1M Car").apName).toBe("2WD1MCar_WiFi");
    expect(firmwareIdentity("4WD4M Car").apName).toBe("4WD4MCar_WiFi");
  });
});

describe("drawRemoteOled OBS_US body (ESP remote OLED design)", () => {
  const model = {
    modeName: "Obstacle_US",
    speed: 140,
    topField: "none" as const,
    statusMessage: "AVOIDING",
    body: {
      kind: "obs" as const,
      left: 130,
      center: 18,
      right: 85,
      direction: "Left",
      paused: false,
      id: "OBS-F1B35E",
      threshold: 35,
    },
  };

  it("draws L/C/R, direction, threshold and ID in the body area", () => {
    const f = drawRemoteOled(model);
    let lit = 0;
    for (let x = 2; x < 126; x++)
      for (let y = 16; y <= 50; y++) lit += f.getPixel(x, y);
    expect(lit).toBeGreaterThan(40);
    // A missing reading still draws ("-"), never crashes.
    const noSensor = drawRemoteOled({
      ...model,
      body: { ...model.body, left: null, right: null },
    });
    expect(noSensor.svgPath()).not.toBe(f.svgPath());
    // Threshold, direction, ID and paused state each change the frame.
    expect(
      drawRemoteOled({
        ...model,
        body: { ...model.body, threshold: 60 },
      }).svgPath(),
    ).not.toBe(f.svgPath());
    expect(
      drawRemoteOled({
        ...model,
        body: { ...model.body, direction: "Right" },
      }).svgPath(),
    ).not.toBe(f.svgPath());
    expect(
      drawRemoteOled({
        ...model,
        body: { ...model.body, id: "OBS-AAAAAA" },
      }).svgPath(),
    ).not.toBe(f.svgPath());
    const paused = drawRemoteOled({
      ...model,
      statusMessage: "PAUSED",
      body: { ...model.body, paused: true },
    });
    expect(paused.svgPath()).not.toBe(f.svgPath());
  });
});
