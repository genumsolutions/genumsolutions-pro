import React from "react";
import { Text, View } from "react-native";
import type { CarMode } from "../../config/roboCarCatalog";
import { modeAvailStatus, type CarTelemetry } from "../../services/carProtocol";

type CarOledDisplayProps = {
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
};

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
  return mode.name ? mode.name.split("·")[0].trim() : token || "Mode";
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
  const token = (args.modeToken ?? "").trim().toUpperCase();
  if (token === "4WD4M" || token === "BT") return "4WD4M Car";
  if (token === "2WD1M") return "2WD1M Car";
  if (token === "AUTO") return "Self-Balance Car";
  const name = (args.deviceName ?? "").trim();
  if (name) return name;
  return args.fallback ?? "Car";
}

function fmt(value: number | undefined, digits = 2): string {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(digits)
    : "--";
}

export function CarOledDisplay(props: CarOledDisplayProps) {
  const {
    connected,
    wifiConnected,
    deviceName,
    activeMode,
    speed,
    driveStatus,
    telemetry,
    previewMode,
    projectLabel = "Car",
    carStubMap,
    carAvailMap,
  } = props;

  const mono = (extra = "") => `font-mono ${extra}`;

  const shown = previewMode ?? activeMode;
  const carToken = (telemetry?.mode ?? "").trim().toUpperCase();
  const shownToken = (shown.token ?? "").trim().toUpperCase();
  const modeToken = previewMode ? shownToken : carToken || shownToken;
  const modeLabel = FW_MODE_NAMES[modeToken] ?? firmwareModeName(shown);
  const isAuto = modeToken === "AUTO";

  // Match the physical OLED: a mode whose firmware is not LIVE (COMING SOON /
  // WORK IN PROGRESS) shows only the large centred mark, never the dashboard.
  const modeAvail = modeAvailStatus(modeToken, carStubMap ?? {}, carAvailMap);
  const isStub = modeAvail !== "LIVE";
  const stubText = modeAvail === "WIP" ? "WORK IN PROGRESS" : "COMING SOON";

  const headerLabel = resolveCarProjectLabel({
    deviceName,
    carApName: telemetry?.ap,
    modeToken: carToken || null,
    fallback: projectLabel,
  });

  const linked = connected || wifiConnected;
  const ssidText = telemetry?.ssid || telemetry?.ap || "No Network";
  const ipText = telemetry?.ip || "0.0.0.0";
  // Status line follows the live link: a dropped link reads Disconnected
  // instead of keeping the last drive word; a live link shows the newest
  // status (car truth or local action such as a router/setting change).
  const statusText = linked ? driveStatus || telemetry?.status || "Ready" : "Disconnected";

  return (
    <View className="h-full w-full flex-col rounded-md border border-emerald-400/70 bg-slate-900 px-1.5 py-1">
      {/* Header 1: project name (firmware FW_NAME) + underline */}
      <View className="items-center">
        <Text
          numberOfLines={1}
          className={mono("text-[11px] font-bold leading-[13px] text-emerald-300")}
        >
          {headerLabel}
        </Text>
        <View className="mt-0.5 h-px w-full bg-emerald-300/60" />
      </View>
      {/* Header 2: "Mode : <firmware display name>" + underline */}
      <View className="items-center">
        <Text
          numberOfLines={1}
          className={mono("text-[9px] leading-[11px] text-emerald-300/90")}
        >
          Mode : {modeLabel}
        </Text>
        <View className="mt-0.5 h-px w-full bg-emerald-300/60" />
      </View>
      {/* Body: 4 rows, matching the firmware 128x64 layout */}
      <View className="min-h-0 flex-1 justify-between pt-0.5">
        {isStub ? (
          <View className="flex-1 items-center justify-center">
            <Text
              numberOfLines={1}
              className={mono("text-[11px] font-bold leading-[13px] text-emerald-300")}
            >
              {stubText}
            </Text>
          </View>
        ) : isAuto ? (
          <>
            <View className="flex-row justify-between">
              <Text className={mono("text-[8px] leading-[10px] text-emerald-300")}>
                Kp: {fmt(telemetry?.kp)}
              </Text>
              <Text className={mono("text-[8px] leading-[10px] text-emerald-300")}>
                Ki: {fmt(telemetry?.ki)}
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text className={mono("text-[8px] leading-[10px] text-emerald-300")}>
                Kd: {fmt(telemetry?.kd)}
              </Text>
              <Text className={mono("text-[8px] leading-[10px] text-emerald-300")}>
                OFF: {fmt(telemetry?.off)}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              className={mono("text-center text-[8px] leading-[10px] text-emerald-300")}
            >
              Angle:{" "}
              {typeof telemetry?.angle === "number" &&
              Number.isFinite(telemetry.angle)
                ? `${telemetry.angle >= 0 ? "+" : ""}${telemetry.angle.toFixed(2)}`
                : "--"}
            </Text>
            <View className="flex-row justify-between">
              <Text className={mono("text-[8px] leading-[10px] text-emerald-300")}>
                Speed: {speed}
              </Text>
              <Text className={mono("text-[8px] leading-[10px] text-emerald-300")}>
                OUT:{" "}
                {typeof telemetry?.out === "number" &&
                Number.isFinite(telemetry.out)
                  ? `${String(Math.max(0, Math.round(telemetry.out))).padStart(3, "0")}%`
                  : "---"}
              </Text>
            </View>
          </>
        ) : (
          <>
            <Text
              numberOfLines={1}
              className={mono("text-[8px] leading-[10px] text-emerald-300")}
            >
              Status : {statusText}
            </Text>
            <View className="flex-row items-end justify-between">
              <Text
                numberOfLines={1}
                className={mono("text-[8px] leading-[10px] text-emerald-300")}
              >
                Speed : {speed}
              </Text>
              {linked ? (
                <View className="flex-row items-end gap-[2px]">
                  {[4, 6, 8, 10].map((h, i) => (
                    <View
                      key={i}
                      style={{ width: 3, height: h }}
                      className="bg-emerald-300"
                    />
                  ))}
                </View>
              ) : null}
            </View>
            {connected ? (
              <>
                <Text
                  numberOfLines={1}
                  className={mono("text-[8px] leading-[10px] text-emerald-300")}
                >
                  Bluetooth : {deviceName || "SPP"}
                </Text>
                <Text
                  numberOfLines={1}
                  className={mono("text-[8px] leading-[10px] text-emerald-300")}
                >
                  Type : SPP
                </Text>
              </>
            ) : (
              <>
                <Text
                  numberOfLines={1}
                  className={mono("text-[8px] leading-[10px] text-emerald-300")}
                >
                  WiFi : {ssidText}
                </Text>
                <Text
                  numberOfLines={1}
                  className={mono("text-[8px] leading-[10px] text-emerald-300")}
                >
                  IP : {ipText}
                </Text>
              </>
            )}
          </>
        )}
      </View>
    </View>
  );
}
