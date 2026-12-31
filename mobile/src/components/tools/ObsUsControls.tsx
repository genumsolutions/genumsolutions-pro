// =====================================================================
// ObsUsControls — the OBS_US telemetry panel for the Obstacle Avoidance Car.
//
// The OBS_US mode is autonomous: the car does not accept manual F/B/L/R.
// This panel shows the three HC-SR04 distances (L/C/R), the direction the
// car is currently taking, the unique car ID, the avoid-distance slider,
// and the OBS-only actions Pause (S) / Resume (OBS_US).
//
// Speed, Ramp and Max speed stay on the top strip / Settings; Restart and
// Factory reset stay in Settings. They are NOT repeated here (owner rule:
// no duplicate controls in the Telemetry tab).
// =====================================================================
import React from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Slider from "@react-native-community/slider";
import { useAccentColor } from "../../theme/accent";

export type ObsUsControlsProps = {
  canControl: boolean;
  linked: boolean;
  distanceThreshold?: number | null;
  direction?: string | null;
  status?: string | null;
  leftDist?: number | null;
  centerDist?: number | null;
  rightDist?: number | null;
  deviceId?: string | null;
  onDistanceThreshold?: (v: number) => void;
  onRun?: () => void;
  onPause?: () => void;
};

function SensorCard({
  label,
  name,
  value,
}: {
  label: string;
  name: string;
  value?: number | null;
}) {
  const accent = useAccentColor();
  const has = typeof value === "number" && Number.isFinite(value);
  const near = has ? Math.max(0, Math.min(1, (200 - value!) / 180)) : 0;
  return (
    <View className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-2 py-1.5">
      <View className="flex-row items-center justify-between">
        <Text className="text-[9px] font-black uppercase tracking-widest text-muted">
          {name}
        </Text>
        <Text className="text-[10px] font-black text-navy">{label}</Text>
      </View>
      <Text
        numberOfLines={1}
        className="mt-0.5 font-mono text-base font-black text-ink"
      >
        {has ? `${Math.round(value!)} cm` : "-- cm"}
      </Text>
      <View className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
        <View
          style={{
            width: `${Math.round(near * 100)}%`,
            height: "100%",
            backgroundColor: near > 0.85 ? "#dc2626" : accent,
          }}
        />
      </View>
    </View>
  );
}

export function ObsUsControls({
  canControl,
  linked,
  distanceThreshold,
  direction,
  status,
  leftDist,
  centerDist,
  rightDist,
  deviceId,
  onDistanceThreshold,
  onRun,
  onPause,
}: ObsUsControlsProps) {
  const accent = useAccentColor();
  const paused = String(status || "").toLowerCase() === "paused";
  const dist = Math.max(5, Math.min(150, Math.round(distanceThreshold ?? 20)));

  return (
    <ScrollView
      className="min-h-0 flex-1"
      contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
      showsVerticalScrollIndicator
      nestedScrollEnabled
    >
      {/* Header: mode + live state */}
      <View className="flex-row items-center justify-between gap-2">
        <View className="min-w-0 flex-row items-center gap-2">
          <Feather name="eye" size={13} color={accent} />
          <Text className="min-w-0 text-xs font-black uppercase tracking-wide text-ink">
            OBS_US · Obstacle Avoidance
          </Text>
        </View>
        <View
          className={`rounded-full px-2.5 py-1 ${
            !linked ? "bg-slate-200" : paused ? "bg-amber-100" : "bg-emerald-100"
          }`}
        >
          <Text
            className={`text-[9px] font-black uppercase tracking-widest ${
              !linked
                ? "text-slate-600"
                : paused
                  ? "text-amber-700"
                  : "text-emerald-700"
            }`}
          >
            {!linked ? "Offline" : paused ? "Paused" : "Avoiding"}
          </Text>
        </View>
      </View>

      {/* Three front HC-SR04 sensors: left, center, right */}
      <View className="flex-row gap-2">
        <SensorCard label="L" name="Left" value={leftDist} />
        <SensorCard label="C" name="Center" value={centerDist} />
        <SensorCard label="R" name="Right" value={rightDist} />
      </View>

      {/* Direction + unique identity */}
      <View className="flex-row items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
        <View className="min-w-0">
          <Text className="text-[9px] font-black uppercase tracking-widest text-muted">
            Direction
          </Text>
          <Text
            numberOfLines={1}
            className="font-mono text-sm font-black text-ink"
          >
            {direction || "Stop"}
          </Text>
        </View>
        <View className="min-w-0 items-end">
          <Text className="text-[9px] font-black uppercase tracking-widest text-muted">
            Car ID
          </Text>
          <Text
            numberOfLines={1}
            className="font-mono text-sm font-black text-navy"
          >
            {deviceId || "OBS-…"}
          </Text>
        </View>
      </View>

      {/* Autonomous run controls: Pause sends S, Resume sends OBS_US */}
      <View className="flex-row gap-2">
        <Pressable
          onPress={onRun}
          disabled={!canControl || !onRun}
          className="min-h-10 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-navy px-3 active:opacity-70 disabled:opacity-40"
        >
          <Feather name="play" size={14} color="#fff" />
          <Text className="text-xs font-black text-white">Run / Resume</Text>
        </Pressable>
        <Pressable
          onPress={onPause}
          disabled={!canControl || !onPause}
          className="min-h-10 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 active:opacity-70 disabled:opacity-40"
        >
          <Feather name="pause" size={14} color={accent} />
          <Text className="text-xs font-black text-ink">Pause</Text>
        </Pressable>
      </View>

      {/* Avoid distance: the car turns when any sensor reads below this value */}
      {onDistanceThreshold ? (
        <View className="rounded-xl border border-line bg-surface p-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
              Avoid distance
            </Text>
            <Text className="font-mono text-sm font-black text-navy">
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
          />
          <Text className="text-[9px] font-bold text-muted">
            The car stops and turns when L, C or R reads below this distance.
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}
