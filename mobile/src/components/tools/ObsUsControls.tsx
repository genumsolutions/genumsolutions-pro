// =====================================================================
// ObsUsControls — compact obstacle telemetry panel for the Obstacle
// Avoidance Car, shown in the Telemetry tab only.
//
// variant="obs"   -> OBS_US autonomous avoidance: sensor tiles, direction,
//                    car ID, Run/Resume + Pause, avoid distance slider.
// variant="guard" -> 4WD4M manual drive with the forward crash guard: the
//                    same live L/C/R values, the avoid distance slider and a
//                    Guard ON/OFF button.
//
// The panel is built for the Telemetry tab's bounded right column (the same
// column the app has always used for mode readouts). Tiles are equal-width
// and values are compact, so nothing stretches across the screen.
//
// Speed, Ramp, Max speed, Restart and Factory reset belong to the top strip
// and Settings. They are NOT repeated here.
// =====================================================================
import React from "react";
import { Pressable, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Slider from "@react-native-community/slider";
import { useAccentColor } from "../../theme/accent";

export type ObsUsControlsProps = {
  variant?: "obs" | "guard";
  canControl: boolean;
  linked: boolean;
  distanceThreshold?: number | null;
  guardEnabled?: boolean;
  direction?: string | null;
  status?: string | null;
  leftDist?: number | null;
  centerDist?: number | null;
  rightDist?: number | null;
  deviceId?: string | null;
  onDistanceThreshold?: (v: number) => void;
  onToggleGuard?: () => void;
  onRun?: () => void;
  onPause?: () => void;
};

function SensorTile({
  name,
  value,
  threshold,
}: {
  name: string;
  value?: number | null;
  threshold: number;
}) {
  const accent = useAccentColor();
  const has = typeof value === "number" && Number.isFinite(value);
  const near = has ? Math.max(0, Math.min(1, (200 - value!) / 180)) : 0;
  const blocked = has && value! < threshold;
  return (
    <View className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1.5">
      <Text
        numberOfLines={1}
        className="text-[9px] font-black uppercase tracking-[0.16em] text-muted"
      >
        {name}
      </Text>
      <Text
        numberOfLines={1}
        className={`mt-0.5 font-mono text-[13px] font-black ${
          blocked ? "text-danger" : "text-ink"
        }`}
      >
        {has ? `${Math.round(value!)}` : "--"}
        <Text className="text-[9px] font-bold text-muted"> cm</Text>
      </Text>
      <View className="mt-1 h-1 overflow-hidden rounded-full bg-slate-200">
        <View
          style={{
            width: `${Math.round(near * 100)}%`,
            height: "100%",
            backgroundColor: blocked ? "#dc2626" : accent,
          }}
        />
      </View>
    </View>
  );
}

function ReadoutRow({
  label,
  value,
  last,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View
      className={`flex-row items-baseline justify-between gap-2 ${
        last ? "" : "border-b border-line pb-1"
      }`}
    >
      <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
        {label}
      </Text>
      <Text
        numberOfLines={1}
        className="min-w-0 flex-1 text-right font-mono text-[13px] font-bold text-ink"
      >
        {value}
      </Text>
    </View>
  );
}

export function ObsUsControls({
  variant = "obs",
  canControl,
  linked,
  distanceThreshold,
  guardEnabled,
  direction,
  status,
  leftDist,
  centerDist,
  rightDist,
  deviceId,
  onDistanceThreshold,
  onToggleGuard,
  onRun,
  onPause,
}: ObsUsControlsProps) {
  const accent = useAccentColor();
  const paused = String(status || "").toLowerCase() === "paused";
  const dist = Math.max(5, Math.min(150, Math.round(distanceThreshold ?? 20)));
  const isGuard = variant === "guard";
  const guardOn = guardEnabled !== false;
  const vals = [leftDist, centerDist, rightDist];
  const anyNear = vals.some(
    (v) => typeof v === "number" && Number.isFinite(v) && v < dist,
  );

  const chipText = !linked
    ? "Offline"
    : isGuard
      ? !guardOn
        ? "Guard OFF"
        : anyNear
          ? "Near"
          : "Guard ON"
      : paused
        ? "Paused"
        : "Avoiding";
  const chipClass = !linked
    ? "bg-slate-200"
    : isGuard
      ? !guardOn
        ? "bg-slate-200"
        : anyNear
          ? "bg-amber-100"
          : "bg-emerald-100"
      : paused
        ? "bg-amber-100"
        : "bg-emerald-100";
  const chipTextClass = !linked
    ? "text-slate-600"
    : isGuard
      ? !guardOn
        ? "text-slate-600"
        : anyNear
          ? "text-amber-700"
          : "text-emerald-700"
      : paused
        ? "text-amber-700"
        : "text-emerald-700";

  return (
    <View style={{ gap: 6 }}>
      {/* Header: mode + live state */}
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
          <Feather
            name={isGuard ? "shield" : "eye"}
            size={12}
            color={accent}
          />
          <Text
            numberOfLines={1}
            className="min-w-0 flex-1 text-[11px] font-black uppercase tracking-wide text-ink"
          >
            {isGuard ? "4WD4M · Guard" : "OBS_US · Avoidance"}
          </Text>
        </View>
        <View className={`shrink-0 rounded-full px-2 py-0.5 ${chipClass}`}>
          <Text
            className={`text-[9px] font-black uppercase tracking-widest ${chipTextClass}`}
          >
            {chipText}
          </Text>
        </View>
      </View>

      {/* Three front HC-SR04 sensors: equal compact tiles */}
      <View className="flex-row" style={{ gap: 6 }}>
        <SensorTile name="Left" value={leftDist} threshold={dist} />
        <SensorTile name="Center" value={centerDist} threshold={dist} />
        <SensorTile name="Right" value={rightDist} threshold={dist} />
      </View>

      {/* Direction + unique identity, same label/value rows as the app readout */}
      <View style={{ gap: 6 }}>
        <ReadoutRow label="Direction" value={direction || "Stop"} last />
        <ReadoutRow label="Car ID" value={deviceId || "OBS-…"} last />
      </View>

      {/* OBS_US autonomous run controls: Pause sends S, Resume sends OBS_US */}
      {!isGuard ? (
        <View className="flex-row" style={{ gap: 6 }}>
          <Pressable
            onPress={onRun}
            disabled={!canControl || !onRun}
            className="min-h-9 flex-1 flex-row items-center justify-center gap-1.5 rounded-lg bg-navy px-2 active:opacity-70 disabled:opacity-40"
          >
            <Feather name="play" size={13} color="#fff" />
            <Text className="text-[11px] font-black text-white">
              Run / Resume
            </Text>
          </Pressable>
          <Pressable
            onPress={onPause}
            disabled={!canControl || !onPause}
            className="min-h-9 flex-1 flex-row items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 active:opacity-70 disabled:opacity-40"
          >
            <Feather name="pause" size={13} color={accent} />
            <Text className="text-[11px] font-black text-ink">Pause</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          onPress={onToggleGuard}
          disabled={!canControl || !onToggleGuard}
          className={`min-h-9 flex-row items-center justify-center gap-1.5 rounded-lg px-2 active:opacity-70 disabled:opacity-40 ${
            guardOn
              ? "bg-navy"
              : "border border-line bg-card"
          }`}
        >
          <Feather
            name={guardOn ? "shield-off" : "shield"}
            size={13}
            color={guardOn ? "#fff" : accent}
          />
          <Text
            className={`text-[11px] font-black ${
              guardOn ? "text-white" : "text-ink"
            }`}
          >
            {guardOn ? "Guard ON · Tap to turn off" : "Guard OFF · Tap to turn on"}
          </Text>
        </Pressable>
      )}

      {/* Avoid distance: stop/turn when a front sensor reads below this value */}
      {onDistanceThreshold ? (
        <View className="rounded-lg border border-line bg-surface px-2.5 py-1.5">
          <View className="flex-row items-center justify-between">
            <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
              Avoid distance
            </Text>
            <Text className="font-mono text-[13px] font-black text-navy">
              {dist} cm
            </Text>
          </View>
          <Slider
            value={dist}
            minimumValue={5}
            maximumValue={150}
            step={5}
            onSlidingComplete={(v: number) =>
              onDistanceThreshold(Math.round(v))
            }
            disabled={!canControl}
            minimumTrackTintColor={accent}
            maximumTrackTintColor="#cbd5e1"
            thumbTintColor={accent}
            style={{ height: 28 }}
          />
          <Text numberOfLines={1} className="text-[9px] font-semibold text-muted">
            {isGuard
              ? "Stops forward below this distance."
              : "Stops and turns below this distance."}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
