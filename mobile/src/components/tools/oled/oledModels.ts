// =====================================================================
// oledModels.ts — maps the app's live control state to the two OLED
// mirror models (pure, framework-free, easy to test).
//
// The values follow the firmware truth:
//   - remote OLED: Genum_REMOTE_ESP32 state.cpp MODE_NAMES + telemetry
//   - car OLED:    Genum_*_CAR Config.h FW_NAME / BT_SPP_NAME /
//                  WIFI_AP_NAME / WIFI_AP_IP + Oled_1_3.cpp mode names
// =====================================================================
import { MODE_NAMES } from "../../../config/roboCarCatalog";
import type { CarTelemetry, ModeAvailReport } from "../../../services/carProtocol";
import { modeAvailStatus } from "../../../services/carProtocol";
import type { CarMode } from "../../../config/roboCarCatalog";
import type { OledDisplayProps } from "../types";
import type {
  CarOledLinkMethod,
  CarOledModel,
  RemoteOledBody,
  RemoteOledModel,
} from "./oledMirrors";

// Firmware MODE_REGISTRY display names (Oled_1_3.cpp shows modeBuf, which is
// the firmware display name, not the app's catalogue name).
const FW_MODE_NAMES: Record<string, string> = {
  "4WD4M": "4WD4M",
  BT: "4WD4M",
  "2WD1M": "2WD1M",
  AUTO: "AUTONOMOUS",
  PATH: "PATH",
  OBS_US: "OBSTACLE(US)",
  OBS_IR: "OBSTACLE(IR)",
  MAN: "MANUAL (RF)",
};

/** Firmware OLED mode label for a mode token (falls back to the mode name). */
export function firmwareModeName(mode: {
  token?: string | null;
  name?: string | null;
}): string {
  const token = (mode.token ?? "").trim().toUpperCase();
  if (FW_MODE_NAMES[token]) return FW_MODE_NAMES[token];
  return mode.name ? mode.name.split("·")[0]!.trim() : token || "Mode";
}

/**
 * Firmware OLED header label (FW_NAME). The app header used to show the
 * category ("Robo Car") for every car; this resolves the real car name from
 * the live link identity and the car-reported mode token.
 */
export function resolveCarProjectLabel(args: {
  deviceName?: string | null;
  carApName?: string | null;
  modeToken?: string | null;
  fallback?: string;
}): string {
  const hay = `${args.deviceName ?? ""} ${args.carApName ?? ""}`.toLowerCase();
  if (hay.includes("balance")) return "Balance Bot";
  if (hay.includes("2wd1m")) return "2WD1M Car";
  if (hay.includes("4wd4m")) return "4WD4M Car";
  if (hay.includes("obs_us") || hay.includes("obstacle")) return "Obstacle Avoidance Car";
  const token = (args.modeToken ?? "").trim().toUpperCase();
  if (token === "4WD4M" || token === "BT") return "4WD4M Car";
  if (token === "2WD1M") return "2WD1M Car";
  if (token === "AUTO") return "Self-Balance Car";
  if (token === "OBS_US") return "Obstacle Avoidance Car";
  const name = (args.deviceName ?? "").trim();
  if (name) return name;
  return args.fallback ?? "Car";
}

type FirmwareIdentity = {
  fwName: string;
  btName: string;
  apName: string;
  apIp: string;
};

/** Config.h identity of the car for a resolved FW_NAME. */
export function firmwareIdentity(fwName: string): FirmwareIdentity {
  const lower = fwName.toLowerCase();
  if (lower.includes("obstacle") || lower.includes("obs_us")) {
    return {
      // Config.h FW_NAME of the Arduino Uno obstacle car.
      fwName: "Obstacle Avoidance Car",
      btName: "OBS_US_CAR",
      apName: "",
      apIp: "",
    };
  }
  if (lower.includes("balance")) {
    return {
      fwName: "Balance Bot",
      btName: "Balance Bot",
      apName: "BalanceBot_WiFi",
      apIp: "192.168.245.1",
    };
  }
  if (lower.includes("4wd4m")) {
    return {
      fwName: "4WD4M Car",
      btName: "4WD4M Car",
      apName: "4WD4MCar_WiFi",
      apIp: "192.168.245.1",
    };
  }
  if (lower.includes("2wd1m")) {
    return {
      fwName: "2WD1M Car",
      btName: "2WD1M Car",
      apName: "2WD1MCar_WiFi",
      apIp: "192.168.245.1",
    };
  }
  return {
    fwName,
    btName: fwName,
    apName: `${fwName.replace(/\s+/g, "")}_WiFi`,
    apIp: "192.168.245.1",
  };
}

const DASHBOARD_TOKENS = new Set(["4WD4M", "BT", "AUTO", "2WD1M"]);

function markLabel(avail: ModeAvailReport | null | undefined): string | null {
  if (avail === "GONE") return "NOT ON THIS CAR";
  if (avail === "CS") return "COMING SOON";
  if (avail === "WIP") return "WORK IN PROGRESS";
  return null;
}

/** Remote (ESP32 hand-held) OLED model from the deck props. */
export function buildRemoteOledModel(props: OledDisplayProps): RemoteOledModel {
  const linked = props.connected || props.wifiConnected;
  const shown = props.previewMode ?? props.activeMode;
  const token = (shown.token ?? "").trim().toUpperCase();
  const modeName =
    MODE_NAMES[token] ?? (shown.name ? shown.name.split("·")[0]!.trim() : token || "Mode");

  const previewMark = props.previewMode
    ? markLabel(props.previewModeAvail ?? (props.previewComingSoon ? "CS" : null))
    : null;
  const activeMark = markLabel(props.activeModeAvail);
  const mark = props.previewMode ? previewMark : activeMark;

  let body: RemoteOledBody;
  if (mark) {
    body = { kind: "mark", label: mark };
  } else if (props.previewMode) {
    const isDashboard =
      DASHBOARD_TOKENS.has(token) || shown.controls.includes("drive-2wd1m");
    body = isDashboard
      ? { kind: "preview-title", title: modeName }
      : { kind: "title", title: modeName };
  } else if (token === "OBS_US") {
    const t = props.telemetry;
    body = {
      kind: "obs",
      left: typeof t.leftDist === "number" && Number.isFinite(t.leftDist) ? Math.round(t.leftDist) : null,
      center: typeof t.centerDist === "number" && Number.isFinite(t.centerDist) ? Math.round(t.centerDist) : null,
      right: typeof t.rightDist === "number" && Number.isFinite(t.rightDist) ? Math.round(t.rightDist) : null,
      direction: t.direction || "Stop",
      paused: String(t.status || "").toLowerCase() === "paused",
      id: t.id || "",
      threshold: typeof t.distNear === "number" && Number.isFinite(t.distNear) ? Math.round(t.distNear) : null,
    };
  } else if (token === "AUTO") {
    body = {
      kind: "auto",
      angleDeg: props.telemetry.angle ?? 0,
      kp: props.telemetry.kp ?? 12,
      ki: props.telemetry.ki ?? 3,
      kd: props.telemetry.kd ?? 1,
      out: props.telemetry.out ?? 0,
      off: props.telemetry.off ?? 0,
    };
  } else if (
    DASHBOARD_TOKENS.has(token) ||
    shown.controls.includes("drive-2wd1m")
  ) {
    body = { kind: "dir", dir: props.driveDir ?? "S" };
  } else {
    body = { kind: "title", title: modeName };
  }

  // Bottom-bar status follows the ecosystem wording. Direction words
  // (Forward/Stop/...) belong to the BODY, not the status bar, so manual
  // driving shows "Connected" like the real remote.
  const DIRECTION_WORDS = new Set([
    "Forward",
    "Backward",
    "Left",
    "Right",
    "Stop",
  ]);
  const normalStatus = (s: string | undefined) =>
    s && !DIRECTION_WORDS.has(s) ? s : null;
  const statusMessage =
    token === "OBS_US" && !mark
      ? linked
        ? String(props.telemetry.status || "").toLowerCase() === "paused"
          ? "PAUSED"
          : "AVOIDING"
        : "NO LINK"
      : linked
        ? normalStatus(props.driveStatus) ||
          normalStatus(props.telemetry.status) ||
          "Connected"
        : "Disconnected";

  return {
    modeName,
    speed: props.speed,
    topField: props.topField ?? "none",
    body,
    statusMessage,
  };
}

export type CarOledMirrorProps = {
  connected: boolean;
  wifiConnected: boolean;
  deviceName: string;
  activeMode: CarMode;
  speed: number;
  driveStatus: string;
  telemetry: CarTelemetry;
  isDrone: boolean;
  isNonRobocar: boolean;
  carStubMap?: Record<string, boolean>;
  carAvailMap?: Record<string, string>;
  previewMode?: CarMode | null;
  projectLabel?: string;
  /** Idle rotation phase (true = Wi-Fi frame). Driven by a 1 s timer. */
  rotatePhase?: boolean;
};

/** Car / bot OLED model from the deck props. */
export function buildCarOledModel(props: CarOledMirrorProps): CarOledModel {
  const shown = props.previewMode ?? props.activeMode;
  const carToken = (props.telemetry?.mode ?? "").trim().toUpperCase();
  const shownToken = (shown.token ?? "").trim().toUpperCase();
  const modeToken = props.previewMode ? shownToken : carToken || shownToken;

  const fwName = resolveCarProjectLabel({
    deviceName: props.deviceName,
    carApName: props.telemetry?.ap,
    modeToken: carToken || null,
    fallback: props.projectLabel,
  });
  const ident = firmwareIdentity(fwName);

  const linked = props.connected || props.wifiConnected;
  const linkMethod: CarOledLinkMethod =
    props.connected && props.wifiConnected
      ? "both"
      : props.connected
        ? "bt"
        : props.wifiConnected
          ? "wifi"
          : null;

  const avail = modeAvailStatus(
    modeToken,
    props.carStubMap ?? {},
    props.carAvailMap,
  );
  const stub: CarOledModel["stub"] =
    avail === "WIP" ? "WIP" : avail === "LIVE" ? null : "CS";

  const t = props.telemetry ?? {};
  return {
    fwName: ident.fwName,
    modeLabel: FW_MODE_NAMES[modeToken] ?? firmwareModeName(shown),
    modeToken,
    status: linked ? props.driveStatus || t.status || "" : "Disconnected",
    speed: props.speed,
    linked,
    linkMethod,
    wifiOn: t.wifiEnabled ?? true,
    btOn: t.btEnabled ?? true,
    rotatePhase: props.rotatePhase ?? false,
    ssid: t.ssid ?? "",
    ip: t.ip ?? "",
    apName: ident.apName,
    apIp: ident.apIp,
    btName: ident.btName,
    stub,
    auto:
      modeToken === "AUTO"
        ? {
            kp: t.kp ?? 0,
            ki: t.ki ?? 0,
            kd: t.kd ?? 0,
            off: t.off ?? 0,
            out: typeof t.out === "number" && Number.isFinite(t.out) ? t.out : null,
            spd: typeof t.speed === "number" ? t.speed : null,
            angle: typeof t.angle === "number" && Number.isFinite(t.angle) ? t.angle : null,
          }
        : null,
    obs:
      modeToken === "OBS_US"
        ? {
            left: typeof t.leftDist === "number" && Number.isFinite(t.leftDist) ? Math.round(t.leftDist) : null,
            center: typeof t.centerDist === "number" && Number.isFinite(t.centerDist) ? Math.round(t.centerDist) : null,
            right: typeof t.rightDist === "number" && Number.isFinite(t.rightDist) ? Math.round(t.rightDist) : null,
            direction: t.direction || t.status || "Stop",
            connected: linked,
            paused: String(t.status || "").toLowerCase() === "paused",
            id: t.id || "",
          }
        : null,
  };
}
