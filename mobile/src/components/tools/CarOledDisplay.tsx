import React from "react";
import { Text, View } from "react-native";
import type { CarMode } from "../../config/roboCarCatalog";
import type { CarTelemetry } from "../../services/carProtocol";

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

export function CarOledDisplay(props: CarOledDisplayProps) {
  const {
    connected,
    wifiConnected,
    activeMode,
    speed,
    driveStatus,
    telemetry,
    carStubMap = {},
    carAvailMap = {},
    previewMode,
    projectLabel = "Car",
  } = props;

  const mono = (extra = "") => `font-mono ${extra}`;

  const shown = previewMode ?? activeMode;
  const shownModeName = shown.name.split("·")[0].trim();

  // Check if mode is stub or WIP
  const avail = carAvailMap?.[shown.token.toUpperCase()];
  const isStub = avail === "CS" || avail === "GONE" || (carStubMap?.[shown.token.toUpperCase()] === true);
  const isWip = avail === "WIP";

  const ssidText = telemetry?.ssid || "No Network";
  const ipText = telemetry?.ip || "0.0.0.0";

  const statusText = driveStatus || "Ready";

  return (
    <View className="h-full w-full flex-col rounded-xl bg-slate-900 px-1.5 pb-1 pt-1 shadow-inner">
      {/* Header 1: Project name */}
      <View className="items-center pb-0.5">
        <Text className={mono("text-[11px] font-bold text-emerald-300")}>{projectLabel}</Text>
        <View className="h-px w-full bg-slate-600 mt-0.5" />
      </View>
      {/* Header 2: Mode name */}
      <View className="items-center pb-0.5">
        <Text className={mono("text-[10px] text-slate-400")}>Mode: {shownModeName}</Text>
        <View className="h-px w-full bg-slate-600 mt-0.5" />
      </View>
      {/* Body */}
      <View className="min-h-0 flex-1 items-start justify-center px-1">
        {isStub || isWip ? (
          <Text className={mono("text-[11px] font-bold text-emerald-300 text-center w-full")}>
            {isWip ? "WORK IN PROGRESS" : "COMING SOON"}
          </Text>
        ) : (
          <View className="w-full">
            <Text className={mono("text-[9px] text-emerald-300")}>Status : {statusText}</Text>
            <Text className={mono("text-[9px] text-emerald-300")}>Speed : {speed}</Text>
            {connected ? (
              <>
                <Text className={mono("text-[9px] text-emerald-300")}>Bluetooth : SPP</Text>
                <Text className={mono("text-[9px] text-emerald-300")}>Type : SPP</Text>
              </>
            ) : wifiConnected ? (
              <>
                <Text className={mono("text-[9px] text-emerald-300")}>WiFi : {ssidText}</Text>
                <Text className={mono("text-[9px] text-emerald-300")}>IP : {ipText}</Text>
              </>
            ) : (
              <>
                <Text className={mono("text-[9px] text-emerald-300")}>WiFi : {ssidText}</Text>
                <Text className={mono("text-[9px] text-emerald-300")}>IP : {ipText}</Text>
              </>
            )}
          </View>
        )}
      </View>
      {/* Bottom status */}
      <View className="items-center rounded-sm bg-slate-200 py-0.5">
        <Text className={mono("text-[9px] font-bold text-slate-900")}>
          {connected ? (driveStatus || "READY").toUpperCase() : wifiConnected ? "CONNECTED" : "READY"}
        </Text>
      </View>
    </View>
  );
}