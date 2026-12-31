// =====================================================================
// oledMirrors.ts — pixel-exact simulations of the two real OLEDs.
//
// drawCarOled()    ports Genum_2WD1M_CAR/Oled_1_3.cpp redrawNow() (the
//                  fleet-standard car layout; 4WD4M is the same and the
//                  Balance Bot adds the AUTO dashboard) for SH1106 128x64.
// drawRemoteOled() ports Genum_REMOTE_ESP32 ui_core.cpp (drawTopLine),
//                  ui_misc.cpp (drawDashboard / drawBottomStatus /
//                  drawModePreview / drawAvailMarkBody / AUTO) and
//                  ui_bluetooth.cpp (drawBluetoothDashboard).
//
// Pure functions: no React, no timers — easy to test pixel by pixel.
// =====================================================================
import { OLED_FONTS } from "./oledFonts";
import { OledFrame } from "./oledFrame";

const FONT_H1 = OLED_FONTS["6x13B_tr"]!;
const FONT_H2 = OLED_FONTS["6x10_tr"]!;
const FONT_BODY = OLED_FONTS["5x8_tr"]!;
const FONT_MARK_BIG = OLED_FONTS["9x18B_tr"]!;
const FONT_SMALL = OLED_FONTS["6x10_tf"]!;
const FONT_TINY = OLED_FONTS["5x8_tf"]!;
const FONT_BIG = OLED_FONTS["9x18_tf"]!;

const SCREEN_W = 128;
const SCREEN_H = 64;

// ───────────────────────────── car / bot OLED ─────────────────────────────

export type CarOledLinkMethod = "bt" | "wifi" | "both" | null;

export type CarOledModel = {
  /** FW_NAME — the firmware project name ("2WD1M Car", "Balance Bot", …). */
  fwName: string;
  /** modeBuf — firmware display mode name ("2WD1M", "AUTONOMOUS", …). */
  modeLabel: string;
  /** Canonical mode token ("AUTO" picks the Balance Bot AUTO dashboard). */
  modeToken: string;
  /** statusBuf — raw status text ("Idle" or "" draws " !!! Ready !!! "). */
  status: string;
  speed: number;
  /** linkConnected. */
  linked: boolean;
  linkMethod: CarOledLinkMethod;
  wifiOn: boolean;
  btOn: boolean;
  /** Idle rotation phase: true = Wi-Fi frame, false = Bluetooth frame. */
  rotatePhase: boolean;
  /** Joined SSID (netBuf); "" when the car reported none. */
  ssid: string;
  ip: string;
  /** WIFI_AP_NAME / WIFI_AP_IP fallbacks when no network was reported. */
  apName: string;
  apIp: string;
  /** BT_SPP_NAME (same as FW_NAME on the fleet). */
  btName: string;
  /** modeIsStub / modeIsWip — the COMING SOON / WORK IN PROGRESS mark. */
  stub: "CS" | "WIP" | null;
  /** Balance Bot AUTO dashboard values (only used when modeToken=AUTO). */
  auto?: {
    kp: number;
    ki: number;
    kd: number;
    off: number;
    out: number | null;
    spd: number | null;
    angle: number | null;
  } | null;
  /** Obstacle-Avoidance Car OBS_US dashboard values. */
  obs?: {
    left: number | null;
    center: number | null;
    right: number | null;
    direction: string;
    connected: boolean;
    paused: boolean;
    id: string;
  } | null;
};

function fmt2(v: number): string {
  return Number.isFinite(v) ? v.toFixed(2) : "0.00";
}

function fmtSigned2(v: number): string {
  return `${v >= 0 ? "+" : ""}${fmt2(v)}`;
}

/** OBS_US-only car OLED dashboard: sensor readings, proximity bars, direction,
 *  speed and the car's unique ID. Kept separate from the fleet 4WD4M screen. */
function drawObsUsCarOled(model: CarOledModel, frame: OledFrame): OledFrame {
  const o = model.obs!;
  frame.clear();
  frame.drawColor = 1;
  frame.drawFrame(0, 0, SCREEN_W, SCREEN_H);

  // Inverted header band: "OBSTACLE CAR" on the left, "OBS_US" on the right.
  frame.drawBox(0, 0, SCREEN_W, 12);
  frame.drawColor = 0;
  frame.setFont(FONT_H2);
  frame.drawStr(3, 9, "OBSTACLE CAR");
  const tag = "OBS_US";
  frame.drawStr(SCREEN_W - 3 - frame.getStrWidth(tag), 9, tag);
  frame.drawColor = 1;

  const fmt = (v: number | null) => (v == null ? "--" : String(Math.round(v)));
  const cols = [
    { label: "L", val: o.left, x: 6 },
    { label: "C", val: o.center, x: 49 },
    { label: "R", val: o.right, x: 92 },
  ];
  frame.setFont(FONT_BODY);
  for (const c of cols) {
    frame.drawStr(c.x, 25, `${c.label}:${fmt(c.val)}`);
    // Proximity bar: 0 = 200 cm clear, 1 = 20 cm (threshold) close.
    const near = c.val == null ? 0 : Math.max(0, Math.min(1, (200 - c.val) / 180));
    frame.drawFrame(c.x, 29, 30, 8);
    const fill = Math.round(28 * near);
    if (c.val != null && fill > 0) frame.drawBox(c.x + 1, 30, fill, 6);
  }

  frame.setFont(FONT_BODY);
  const dirText = `DIR:${o.direction}`.slice(0, 12);
  frame.drawStr(4, 50, dirText);
  frame.drawStr(79, 50, `SPD:${model.speed}`);

  const linkText = o.paused ? "PAUSED" : o.connected ? "OBS_US_CAR" : "NO LINK";
  frame.drawStr(4, 60, linkText);
  if (o.id) {
    const idText = o.id.slice(0, 12);
    frame.drawStr(SCREEN_W - 4 - frame.getStrWidth(idText), 60, idText);
  }
  return frame;
}

/** Port of Oled_1_3::redrawNow() (Genum_2WD1M_CAR / 4WD4M / Balance Bot). */
export function drawCarOled(model: CarOledModel, frame = new OledFrame()): OledFrame {
  frame.clear();
  frame.drawColor = 1;
  frame.drawFrame(0, 0, SCREEN_W, SCREEN_H);

  const TOP_MARGIN = 2;
  const BOTTOM_MARGIN = 2;
  const LEFT_MARGIN = 4;
  const RIGHT_MARGIN = 4;

  frame.setFont(FONT_H1);
  const h1H = frame.getMaxCharHeight();
  frame.setFont(FONT_H2);
  const h2H = frame.getMaxCharHeight();
  frame.setFont(FONT_BODY);
  const bodyH = frame.getMaxCharHeight();

  const usableTop = TOP_MARGIN;
  const usableBottom = SCREEN_H - BOTTOM_MARGIN;
  const usableW = SCREEN_W - LEFT_MARGIN - RIGHT_MARGIN;

  const h1Baseline = usableTop + h1H;
  const h2Baseline = h1Baseline + h2H;

  const bodyTop = h2Baseline + 1;
  const bodyBottom = usableBottom - 1;
  const bodyHeight = bodyBottom - bodyTop + 1;

  const bodyLines = 4;
  const totalTextHeight = bodyLines * bodyH;
  let spare = bodyHeight - totalTextHeight;
  if (spare < 0) spare = 0;
  const gapBetween = Math.trunc(spare / (bodyLines - 1));
  const topInset = spare - gapBetween * (bodyLines - 1);

  const lineBaseline: number[] = [];
  let curY = bodyTop + topInset;
  for (let i = 0; i < bodyLines; ++i) {
    const lineTop = curY;
    lineBaseline.push(lineTop + bodyH);
    curY += bodyH + gapBetween;
  }

  // Header 1: bold project name + underline.
  frame.setFont(FONT_H1);
  const h1 = model.fwName;
  let h1W = frame.getStrWidth(h1);
  if (h1W > usableW) {
    frame.setFont(FONT_BODY);
    h1W = frame.getStrWidth(h1);
  }
  let h1X = Math.trunc((SCREEN_W - h1W) / 2);
  if (h1X < 1) h1X = 1;
  frame.drawStr(h1X, h1Baseline, h1);
  frame.drawHLine(LEFT_MARGIN, h1Baseline + 2, usableW);

  // Header 2: "Mode : <display name>" + underline.
  frame.setFont(FONT_H2);
  const heading2 = `Mode : ${model.modeLabel || ""}`;
  let h2W = frame.getStrWidth(heading2);
  if (h2W > usableW) {
    frame.setFont(FONT_BODY);
    h2W = frame.getStrWidth(heading2);
  }
  let h2X = Math.trunc((SCREEN_W - h2W) / 2);
  if (h2X < 1) h2X = 1;
  frame.drawStr(h2X, h2Baseline, heading2);
  frame.drawHLine(LEFT_MARGIN, h2Baseline + 2, usableW);

  if (model.stub) {
    // Large centred placeholder: 9x18B → 6x13B → 5x8 (same cascade as FW).
    const placeholder = model.stub === "WIP" ? "WORK IN PROGRESS" : "COMING SOON";
    frame.setFont(FONT_MARK_BIG);
    let pW = frame.getStrWidth(placeholder);
    let pHeight = frame.getMaxCharHeight();
    let pY = bodyTop + Math.trunc(bodyHeight / 2) + Math.trunc(pHeight / 2);
    if (pW <= usableW && pY + 1 <= usableBottom) {
      frame.drawStr(Math.trunc((SCREEN_W - pW) / 2), pY, placeholder);
    } else {
      frame.setFont(FONT_H1);
      pW = frame.getStrWidth(placeholder);
      pHeight = frame.getMaxCharHeight();
      pY = bodyTop + Math.trunc(bodyHeight / 2) + Math.trunc(pHeight / 2);
      if (pW > usableW || pY > usableBottom) {
        frame.setFont(FONT_BODY);
        pW = frame.getStrWidth(placeholder);
        pHeight = frame.getMaxCharHeight();
        pY = bodyTop + Math.trunc(bodyHeight / 2) + Math.trunc(pHeight / 2);
      }
      frame.drawStr(Math.trunc((SCREEN_W - pW) / 2), pY, placeholder);
    }
    return frame;
  }

  if (model.modeToken === "OBS_US" && model.obs) {
    return drawObsUsCarOled(model, frame);
  }

  if (model.modeToken === "AUTO" && model.auto) {
    const a = model.auto;
    frame.setFont(FONT_BODY);
    const leftX = LEFT_MARGIN;
    const rightX = Math.trunc(SCREEN_W / 2) + 2;
    frame.drawStr(leftX, lineBaseline[0]!, `Kp: ${fmt2(a.kp)}`);
    frame.drawStr(rightX, lineBaseline[0]!, `Ki: ${fmt2(a.ki)}`);
    frame.drawStr(leftX, lineBaseline[1]!, `Kd: ${fmt2(a.kd)}`);
    frame.drawStr(rightX, lineBaseline[1]!, `OFF: ${fmt2(a.off)}`);

    const l2 =
      a.angle != null && Number.isFinite(a.angle)
        ? `Angle: ${fmtSigned2(a.angle)}`
        : "Angle: --";
    const aw = frame.getStrWidth(l2);
    let ax = Math.trunc((SCREEN_W - aw) / 2);
    if (ax < LEFT_MARGIN) ax = LEFT_MARGIN;
    frame.drawStr(ax, lineBaseline[2]!, l2);

    const displaySpeed = a.spd != null && a.spd >= 0 ? a.spd : model.speed;
    const l3 = `Speed: ${displaySpeed}`;
    let r3 = "OUT: ---";
    if (a.out != null && a.out >= 0) {
      const outInt = Math.round(a.out);
      r3 = `OUT: ${String(outInt).padStart(3, "0")}%`;
    }
    frame.drawStr(leftX, lineBaseline[3]!, l3);
    frame.drawStr(rightX, lineBaseline[3]!, r3);
    return frame;
  }

  // Normal dashboard: 4 body rows, left margin 4.
  const leftX = LEFT_MARGIN;
  frame.setFont(FONT_BODY);
  const statusBuf =
    model.status === "" || model.status === "Idle" ? " !!! Ready !!! " : model.status;
  frame.drawStr(leftX, lineBaseline[0]!, `Status : ${statusBuf}`);
  frame.drawStr(leftX, lineBaseline[1]!, `Speed : ${model.speed}`);

  // Link bars: 4 filled boxes on the right of the Speed row.
  if (model.linked) {
    const maxBars = 4;
    const barW = 4;
    const spacing = 2;
    const rightMargin = SCREEN_W - RIGHT_MARGIN;
    for (let i = 0; i < maxBars; ++i) {
      const barH = (i + 1) * 3;
      const x = rightMargin - (maxBars - i) * (barW + spacing);
      const y = lineBaseline[1]! - barH;
      frame.drawFrame(x, y, barW, barH);
      frame.drawBox(x, y, barW, barH);
    }
  }

  const ssidText = model.ssid !== "" ? model.ssid : model.apName;
  const ipText = model.ip !== "" ? model.ip : model.apIp;

  let line3 = "";
  let line4 = "";
  const linkBt = model.linkMethod === "bt";
  const linkWifi = model.linkMethod === "wifi";
  const linkBoth = model.linkMethod === "both";

  if (model.linked && (linkBt || linkWifi || linkBoth)) {
    if (linkBt) {
      line3 = `Bluetooth : ${model.btName}`;
      line4 = "Type : SPP";
    } else if (linkWifi) {
      line3 = `WiFi : ${ssidText}`;
      line4 = `IP : ${ipText}`;
    } else {
      line3 = "BT + WiFi connected";
      line4 = `IP : ${ipText}`;
    }
  } else {
    const showWifiFrame = model.wifiOn !== model.btOn ? model.wifiOn : model.rotatePhase;
    if (showWifiFrame) {
      line3 = `WiFi : ${ssidText}`;
      line4 = `IP : ${ipText}`;
    } else {
      line3 = `Bluetooth : ${model.btName}`;
      line4 = "Type : SPP";
    }
  }

  frame.setFont(FONT_BODY);
  line3 = frame.clipStr(line3, usableW, 5);
  line4 = frame.clipStr(line4, usableW, 5);
  frame.drawStr(leftX, lineBaseline[2]!, line3);
  frame.drawStr(leftX, lineBaseline[3]!, line4);
  return frame;
}

// ─────────────────────────── ESP remote OLED ───────────────────────────

const TOP_BAR_HEIGHT = 14;
const BOTTOM_STATUS_HEIGHT = 10;
const BODY_TOP_PADDING = 6;

export type RemoteOledBody =
  | { kind: "mark"; label: string }
  | { kind: "dir"; dir: "F" | "B" | "L" | "R" | "S" }
  | { kind: "obs"; left: number | null; center: number | null; right: number | null; direction: string; paused: boolean; id: string; threshold: number | null }
  | { kind: "preview-title"; title: string }
  | { kind: "title"; title: string }
  | {
      kind: "auto";
      angleDeg: number;
      kp: number;
      ki: number;
      kd: number;
      out: number;
      off: number;
    };

export type RemoteOledModel = {
  /** Top-left mode name (MODE_NAMES entry; preview name when browsing). */
  modeName: string;
  /** Right field value (speedValue, shown in every mode). */
  speed: number;
  topField: "none" | "mode" | "speed" | "steer";
  body: RemoteOledBody;
  /** statusMessage shown in the inverted bottom bar. */
  statusMessage: string;
};

/** Port of drawBottomStatus() (ui_misc.cpp). */
function drawBottomStatus(frame: OledFrame, bottomText: string): void {
  const displayW = SCREEN_W;
  const displayH = SCREEN_H;
  const margin = 2;
  const y = displayH - BOTTOM_STATUS_HEIGHT; // 54

  frame.drawColor = 1;
  frame.drawBox(0, y - 2, displayW, BOTTOM_STATUS_HEIGHT + 4);

  let buf = bottomText || "";
  frame.setFont(FONT_SMALL);
  if (frame.getStrWidth(buf) > displayW - margin * 2) {
    frame.setFont(FONT_TINY);
    buf = frame.clipStr(buf, displayW - margin * 2, 1);
  } else {
    buf = frame.clipStr(buf, displayW - margin * 2, 1);
  }

  frame.drawColor = 0;
  frame.drawStr(margin, y + (BOTTOM_STATUS_HEIGHT - 2), buf); // baseline 62
  frame.drawColor = 1;
}

/** Port of drawTopLine() (ui_core.cpp). */
function drawTopLine(frame: OledFrame, model: RemoteOledModel): void {
  const margin = 4;
  const padding = 4;
  const displayW = SCREEN_W;

  const rightStr = String(model.speed);
  let modeBuf = model.modeName || "";
  frame.setFont(FONT_SMALL);

  const rightW = frame.getStrWidth(rightStr);
  let maxModeArea = displayW - margin * 2 - rightW - padding * 2 - 4;
  if (maxModeArea < 20) maxModeArea = 20;
  modeBuf = frame.clipStr(modeBuf, maxModeArea, 1);
  const modeW = frame.getStrWidth(modeBuf);

  if (model.topField === "mode") {
    const w = modeW + padding * 2;
    const h = 12;
    frame.drawBox(margin - 2, 4, w, h);
    frame.drawColor = 0;
    frame.setFont(FONT_SMALL);
    frame.drawStr(margin + padding, TOP_BAR_HEIGHT - 2, modeBuf);
    frame.drawColor = 1;
  } else {
    frame.setFont(FONT_SMALL);
    frame.drawStr(margin, TOP_BAR_HEIGHT - 2, modeBuf);
  }

  const rightX = displayW - margin - rightW;
  const highlightRight = model.topField === "speed" || model.topField === "steer";
  if (highlightRight) {
    const w = rightW + padding * 2;
    const h = 12;
    frame.drawBox(rightX - padding - 2, 4, w, h);
    frame.drawColor = 0;
    frame.setFont(FONT_SMALL);
    frame.drawStr(rightX, TOP_BAR_HEIGHT - 2, rightStr);
    frame.drawColor = 1;
  } else {
    frame.setFont(FONT_SMALL);
    frame.drawStr(rightX, TOP_BAR_HEIGHT - 2, rightStr);
  }
}

function centeredBodyBaseline(frame: OledFrame): number {
  const bodyY = TOP_BAR_HEIGHT;
  const bodyH = SCREEN_H - TOP_BAR_HEIGHT - BOTTOM_STATUS_HEIGHT;
  const asc = frame.getAscent();
  const dsc = frame.getDescent();
  return bodyY + Math.trunc((bodyH - (asc + dsc)) / 2) + asc;
}

function clearBody(frame: OledFrame): void {
  const bodyY = TOP_BAR_HEIGHT;
  const bodyH = SCREEN_H - TOP_BAR_HEIGHT - BOTTOM_STATUS_HEIGHT;
  frame.drawColor = 0;
  frame.drawBox(0, bodyY, SCREEN_W, bodyH);
  frame.drawColor = 1;
}

/** Draw a centred title sized like the firmware: BIG → SMALL → TINY + clip. */
function drawCenteredTitle(
  frame: OledFrame,
  titleIn: string,
  baseline: number,
  width: number,
): void {
  let title = titleIn;
  frame.setFont(FONT_BIG);
  if (frame.getStrWidth(title) > width) {
    frame.setFont(FONT_SMALL);
    if (frame.getStrWidth(title) > width) {
      frame.setFont(FONT_TINY);
      title = frame.clipStr(title, width, 1);
    } else {
      title = frame.clipStr(title, width, 1);
    }
  }
  const tw = frame.getStrWidth(title);
  const tx = Math.trunc((SCREEN_W - tw) / 2);
  frame.drawStr(tx, baseline, title);
}

/** The "previewed dashboard mode shows its title" baseline (14+6+17+2 = 39). */
const PREVIEW_DASH_BASELINE =
  TOP_BAR_HEIGHT +
  BODY_TOP_PADDING +
  Math.trunc((SCREEN_H - TOP_BAR_HEIGHT - BOTTOM_STATUS_HEIGHT - BODY_TOP_PADDING) / 2) +
  2;

/** Port of drawAvailMarkBody() (ui_misc.cpp, non-preview path). */
function drawAvailMark(frame: OledFrame, label: string): void {
  clearBody(frame);
  let buf = label;
  frame.setFont(FONT_MARK_BIG);
  if (frame.getStrWidth(buf) > SCREEN_W - 8) {
    frame.setFont(FONT_H1);
    if (frame.getStrWidth(buf) > SCREEN_W - 8) {
      frame.setFont(FONT_TINY);
      buf = frame.clipStr(buf, SCREEN_W - 8, 1);
    }
  }
  const tw = frame.getStrWidth(buf);
  const tx = Math.trunc((SCREEN_W - tw) / 2);
  const ty = centeredBodyBaseline(frame);
  frame.drawStr(tx, ty, buf);
}

/** Direction label from the dashboard body (currentDir parity). */
export function remoteDirLabel(dir: "F" | "B" | "L" | "R" | "S"): string {
  switch (dir) {
    case "F":
      return "Forward";
    case "B":
      return "Backward";
    case "L":
      return "Left";
    case "R":
      return "Right";
    default:
      return "Stop";
  }
}

function drawDirBody(frame: OledFrame, dir: "F" | "B" | "L" | "R" | "S"): void {
  clearBody(frame);
  frame.drawColor = 1;
  // Firmware fits the direction inside bodyW - 8 = 120 px (BIG → SMALL → TINY + clip).
  drawCenteredTitle(frame, remoteDirLabel(dir), PREVIEW_DASH_BASELINE, SCREEN_W - 8);
}

/** Port of drawAutoDashboard() (ui_autonomous.cpp, non-calibration path). */
function drawAutoBody(
  frame: OledFrame,
  a: { angleDeg: number; kp: number; ki: number; kd: number; out: number; off: number },
): void {
  clearBody(frame);
  const bodyY = TOP_BAR_HEIGHT;
  const bodyW = SCREEN_W;
  const bodyH = SCREEN_H - TOP_BAR_HEIGHT - BOTTOM_STATUS_HEIGHT;

  let kp = a.kp;
  let ki = a.ki;
  let kd = a.kd;
  let outVal = a.out;
  let offVal = a.off;
  let angleF = -a.angleDeg;
  if (!Number.isFinite(angleF)) angleF = 0;
  if (angleF < -180) angleF = -180;
  if (angleF > 180) angleF = 180;
  if (!Number.isFinite(kp) || kp < 0) kp = 0;
  if (kp > 10000) kp = 10000;
  if (!Number.isFinite(ki) || ki < 0) ki = 0;
  if (ki > 10000) ki = 10000;
  if (!Number.isFinite(kd) || kd < 0) kd = 0;
  if (kd > 10000) kd = 10000;
  if (!Number.isFinite(outVal)) outVal = 0;
  if (outVal < -10000) outVal = -10000;
  if (outVal > 10000) outVal = 10000;
  if (!Number.isFinite(offVal)) offVal = 0;
  if (offVal < -10000) offVal = -10000;
  if (offVal > 10000) offVal = 10000;

  const angleBuf = `Angle:${Math.round(angleF)}\u00b0`;
  const pBuf = `P:${kp.toFixed(2)}`;
  const dBuf = `D:${kd.toFixed(3)}`;
  const iBuf = `I:${ki.toFixed(3)}`;
  let outInt = Math.round(outVal);
  if (outInt < -999) outInt = -999;
  if (outInt > 999) outInt = 999;
  const outBuf = `OUT:${outInt}`;
  let offBuf = `OFF:${offVal.toFixed(1)}`;

  const reservedBottom = BOTTOM_STATUS_HEIGHT + 4;
  const usableTop = bodyY + BODY_TOP_PADDING;
  const usableBottom = bodyY + bodyH - reservedBottom;
  let usableH = usableBottom - usableTop;
  if (usableH < 36) usableH = 36;

  const bands = 3;
  let bandH = Math.trunc(usableH / bands);
  if (bandH < 12) bandH = 12;

  let row1Y = usableTop + Math.trunc(bandH / 2);
  let row2Y = usableTop + bandH + Math.trunc(bandH / 2);
  let row3Y = usableTop + bandH * 2 + Math.trunc(bandH / 2);

  const extra = usableH - bandH * bands;
  const nudgeUp = Math.trunc(extra / 2);
  row1Y -= nudgeUp;
  row2Y -= nudgeUp;
  row3Y -= nudgeUp;

  // Angle (big, falls back to small).
  frame.setFont(FONT_BIG);
  if (frame.getStrWidth(angleBuf) > bodyW - 8) frame.setFont(FONT_SMALL);
  const angleW = frame.getStrWidth(angleBuf);
  const angleX = Math.trunc((bodyW - angleW) / 2);
  frame.drawColor = 1;
  frame.drawStr(angleX, row1Y, angleBuf);

  // P and D row.
  frame.setFont(FONT_TINY);
  const hB = frame.getMaxCharHeight();
  const wP = frame.getStrWidth(pBuf);
  const wD = frame.getStrWidth(dBuf);
  const margin = 6;
  const availableW = bodyW - margin * 2;
  const colP_center = margin + Math.trunc(availableW / 4);
  const colD_center = margin + Math.trunc((availableW * 3) / 4);
  const pX = colP_center - Math.trunc(wP / 2);
  const dX = colD_center - Math.trunc(wD / 2);
  void hB;
  frame.drawStr(pX, row2Y, pBuf);
  frame.drawStr(dX, row2Y, dBuf);

  // OUT / I / OFF row.
  frame.setFont(FONT_TINY);
  const hC = frame.getMaxCharHeight();
  let wOut = frame.getStrWidth(outBuf);
  const wI = frame.getStrWidth(iBuf);
  let wOff = frame.getStrWidth(offBuf);

  const leftStart = margin;
  const rightEdge = margin + availableW;

  let offX_final = rightEdge - wOff;
  if (offX_final < leftStart + 8) {
    let spaceForOff = rightEdge - (leftStart + 8);
    if (spaceForOff < 8) spaceForOff = 8;
    offBuf = frame.clipStr(offBuf, spaceForOff, 1);
    wOff = frame.getStrWidth(offBuf);
    offX_final = rightEdge - wOff;
  }

  const desiredGap = 10;
  let iX_final = offX_final - desiredGap - wI;
  let outX_final = leftStart;

  const minInterFieldGap = 6;
  if (outX_final + wOut + minInterFieldGap > iX_final) {
    const availableBetween = offX_final - (outX_final + wOut);
    if (availableBetween >= minInterFieldGap + wI) {
      const space = availableBetween;
      const leftPos = outX_final + wOut + minInterFieldGap;
      const iCenter = leftPos + Math.trunc((space - wI) / 2);
      iX_final = iCenter;
    } else {
      let spaceForOut = offX_final - wI - minInterFieldGap - leftStart;
      if (spaceForOut < 8) spaceForOut = 8;
      let outClamped = outBuf;
      while (frame.getStrWidth(outClamped) > spaceForOut && outClamped.length > 1) {
        outClamped = outClamped.slice(0, -1);
      }
      const newWOut = frame.getStrWidth(outClamped);
      if (newWOut !== wOut) {
        wOut = newWOut;
      }
      iX_final = offX_final - desiredGap - wI;
      if (outX_final + wOut + minInterFieldGap > iX_final) {
        const shift = outX_final + wOut + minInterFieldGap - iX_final;
        iX_final += shift;
        if (iX_final + wI + minInterFieldGap > offX_final) {
          let spaceForOff = rightEdge - (iX_final + wI + minInterFieldGap);
          if (spaceForOff < 8) spaceForOff = 8;
          offBuf = frame.clipStr(offBuf, spaceForOff, 1);
          wOff = frame.getStrWidth(offBuf);
          offX_final = rightEdge - wOff;
          iX_final = offX_final - desiredGap - wI;
        }
      }
    }
  }

  if (outX_final < 2) outX_final = 2;
  if (iX_final < outX_final + wOut + minInterFieldGap)
    iX_final = outX_final + wOut + minInterFieldGap;
  if (iX_final + wI + minInterFieldGap > offX_final) {
    const newGap = offX_final - (iX_final + wI);
    if (newGap < minInterFieldGap) {
      const shiftLeft = minInterFieldGap - newGap;
      if (iX_final - shiftLeft >= outX_final + wOut + minInterFieldGap) {
        iX_final -= shiftLeft;
      } else {
        let spaceForOff = rightEdge - (iX_final + wI + minInterFieldGap);
        if (spaceForOff < 8) spaceForOff = 8;
        offBuf = frame.clipStr(offBuf, spaceForOff, 1);
        wOff = frame.getStrWidth(offBuf);
        offX_final = rightEdge - wOff;
      }
    }
  }

  frame.setFont(FONT_TINY);
  frame.drawColor = 1;
  void hC;
  frame.drawStr(outX_final, row3Y, outBuf);
  frame.drawStr(iX_final, row3Y, iBuf);
  frame.drawStr(offX_final, row3Y, offBuf);
}

/** OBS_US remote OLED body (design for the ESP remote firmware; mirrors the
 *  car's L/C/R distances, direction, avoid distance and unique ID). */
function drawObsRemoteBody(
  frame: OledFrame,
  body: Extract<RemoteOledBody, { kind: "obs" }>,
): void {
  frame.drawColor = 1;
  frame.setFont(FONT_BODY);
  const cm = (v: number | null) => {
    if (v == null) return "  -";
    const s = String(Math.max(0, Math.min(999, Math.round(v))));
    return s.length >= 3 ? s.slice(0, 3) : `  ${s}`.slice(-3);
  };
  frame.drawStr(3, 26, `L:${cm(body.left)} C:${cm(body.center)} R:${cm(body.right)}`);
  const dir = `DIR:${body.direction || "Stop"}`.slice(0, 11);
  frame.drawStr(3, 37, dir);
  const thr = body.threshold != null ? `T:${Math.round(body.threshold)}cm` : "T:--";
  frame.drawStr(SCREEN_W - 3 - frame.getStrWidth(thr), 37, thr);
  const id = body.id ? `ID:${body.id}` : "ID:--";
  frame.drawStr(3, 48, id.slice(0, 20));
}

/** Port of drawDashboard() + bottom status (ui_misc.cpp), no preview logic. */
export function drawRemoteOled(model: RemoteOledModel, frame = new OledFrame()): OledFrame {
  frame.clear();
  frame.drawColor = 1;
  drawTopLine(frame, model);

  const bodyW = SCREEN_W;

  if (model.body.kind === "mark") {
    drawAvailMark(frame, model.body.label);
  } else if (model.body.kind === "dir") {
    drawDirBody(frame, model.body.dir);
  } else if (model.body.kind === "obs") {
    clearBody(frame);
    drawObsRemoteBody(frame, model.body);
  } else if (model.body.kind === "preview-title") {
    // Dashboard-mode preview: title centred on the body band baseline 39.
    frame.drawColor = 1;
    drawCenteredTitle(frame, model.body.title, PREVIEW_DASH_BASELINE, bodyW - 8);
  } else if (model.body.kind === "title") {
    clearBody(frame);
    frame.drawColor = 1;
    let title = model.body.title;
    frame.setFont(FONT_BIG);
    if (frame.getStrWidth(title) > bodyW - 8) {
      frame.setFont(FONT_SMALL);
      if (frame.getStrWidth(title) > bodyW - 8) {
        frame.setFont(FONT_TINY);
        title = frame.clipStr(title, bodyW - 8, 1);
      } else {
        title = frame.clipStr(title, bodyW - 8, 1);
      }
    }
    const tw = frame.getStrWidth(title);
    const tx = Math.trunc((bodyW - tw) / 2);
    const ty = centeredBodyBaseline(frame);
    frame.drawStr(tx, ty, title);
  } else {
    drawAutoBody(frame, model.body);
  }

  drawBottomStatus(frame, model.statusMessage);
  return frame;
}

