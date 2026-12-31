// =====================================================================
// ObsUsControls — the OBS_US deck for the Obstacle Avoidance Car.
//
// The OBS_US mode is autonomous: the car does not accept manual F/B/L/R.
// This deck shows the three HC-SR04 distances (L/C/R), the direction the
// car is currently taking, the unique car ID, Pause (S) / Resume (OBS_US),
// speed + max-speed + ramp settings (remembered by the Uno in EEPROM), and
// Restart / Factory reset actions for the same car.
// =====================================================================
import React from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import Slider from "@react-native-community/slider";
import {
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  quantizeSpeedToStep,
} from "../../services/carProtocol";
import { useAccentColor } from "../../theme/accent";

export type ObsUsControlsProps = {
  canControl: boolean;
  linked: boolean;
  speed: number;
  maxSpeedCap: number;
  rampEnabled: boolean;
  distanceThreshold?: number | null;
  direction?: string | null;
  status?: string | null;
  leftDist?: number | null;
  centerDist?: number | null;
  rightDist?: number | null;
  deviceId?: string | null;
  onSpeed: (v: number) => void;
  onCommitSpeed: (v?: number) => void;
  onMaxSpeedCap?: (v: number) => void;
  onRampToggle?: (on: boolean) => void;
  onDistanceThreshold?: (v: number) => void;
  onRun?: () => void;
  onPause?: () => void;
  onRestart?: () => void;
  onFactoryReset?: () => void;
};

function clampSpeed(v: number, cap: number) {
  return quantizeSpeedToStep(
    Math.max(SPEED_MIN, Math.min(Math.min(cap, SPEED_MAX), Math.round(v))),
  );
}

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
  speed,
  maxSpeedCap,
  rampEnabled,
  distanceThreshold,
  direction,
  status,
  leftDist,
  centerDist,
  rightDist,
  deviceId,
  onSpeed,
  onCommitSpeed,
  onMaxSpeedCap,
  onRampToggle,
  onDistanceThreshold,
  onRun,
  onPause,
  onRestart,
  onFactoryReset,
}: ObsUsControlsProps) {
  const accent = useAccentColor();
  const paused = String(status || "").toLowerCase() === "paused";
  const cap = Math.max(SPEED_MIN, Math.min(SPEED_MAX, maxSpeedCap || SPEED_MAX));
  const shownSpeed = clampSpeed(speed, cap);
  const dist = Math.max(
    5,
    Math.min(150, Math.round(distanceThreshold ?? 20)),
  );

  const nudgeSpeed = (delta: number) => {
    if (!canControl) return;
    const next = clampSpeed(shownSpeed + delta, cap);
    onSpeed(next);
    onCommitSpeed(next);
  };

  return (
    <ScrollView
      className="min-h-0 flex-1"
      contentContainerStyle={{ gap: 10, paddingBottom: 8 }}
      showsVerticalScrollIndicator
      nestedScrollEnabled
    >
      {/* Header: mode + live state + unique ID */}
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

      {/* Speed slider, max speed cap, ramp */}
      <View className="rounded-xl border border-line bg-surface p-3">
        <View className="flex-row items-center justify-between">
          <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
            Speed
          </Text>
          <Text className="font-mono text-sm font-black text-navy">
            {shownSpeed}
          </Text>
        </View>
        <Slider
          value={shownSpeed}
          minimumValue={SPEED_MIN}
          maximumValue={cap}
          step={SPEED_STEP}
          onValueChange={(v: number) => onSpeed(clampSpeed(v, cap))}
          onSlidingComplete={(v: number) => {
            const next = clampSpeed(v, cap);
            onSpeed(next);
            onCommitSpeed(next);
          }}
          disabled={!canControl}
          minimumTrackTintColor={accent}
          maximumTrackTintColor="#cbd5e1"
          thumbTintColor={accent}
        />
        <View className="mt-1 flex-row items-center justify-between">
          <Pressable
            onPress={() => nudgeSpeed(-SPEED_STEP)}
            disabled={!canControl}
            className="h-8 w-8 items-center justify-center rounded-full border border-line bg-card disabled:opacity-40"
          >
            <Feather name="minus" size={14} color={accent} />
          </Pressable>
          {onRampToggle ? (
            <Pressable
              onPress={() => onRampToggle(!rampEnabled)}
              disabled={!canControl}
              className="flex-row items-center gap-1 rounded-full border border-line bg-card px-3 py-1 disabled:opacity-40"
            >
              <Feather name="activity" size={11} color={accent} />
              <Text className="text-[10px] font-bold text-navy">
                Ramp {rampEnabled ? "ON" : "OFF"}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => nudgeSpeed(SPEED_STEP)}
            disabled={!canControl}
            className="h-8 w-8 items-center justify-center rounded-full border border-line bg-card disabled:opacity-40"
          >
            <Feather name="plus" size={14} color={accent} />
          </Pressable>
        </View>

        {onMaxSpeedCap ? (
          <View className="mt-3 border-t border-line pt-2">
            <View className="flex-row items-center justify-between">
              <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                Max speed
              </Text>
              <Text className="font-mono text-xs font-bold text-ink">
                {cap}
              </Text>
            </View>
            <Slider
              value={cap}
              minimumValue={SPEED_MIN}
              maximumValue={SPEED_MAX}
              step={SPEED_STEP}
              onSlidingComplete={(v: number) => {
                // Do NOT clamp to the OLD cap here, or raising the cap would
                // be impossible.
                const next = quantizeSpeedToStep(
                  Math.max(SPEED_MIN, Math.min(SPEED_MAX, Math.round(v))),
                );
                if (shownSpeed > next) {
                  onSpeed(next);
                  onCommitSpeed(next);
                }
                onMaxSpeedCap(next);
              }}
              disabled={!canControl}
              minimumTrackTintColor={accent}
              maximumTrackTintColor="#cbd5e1"
              thumbTintColor={accent}
            />
          </View>
        ) : null}
      </View>

      {/* Car memory controls: restart + factory reset (ID is kept) */}
      {onRestart || onFactoryReset ? (
        <View className="flex-row gap-2">
          {onRestart ? (
            <Pressable
              onPress={onRestart}
              className="min-h-9 flex-1 flex-row items-center justify-center gap-1.5 rounded-full border border-line bg-card px-3 active:opacity-70"
            >
              <Feather name="refresh-cw" size={12} color={accent} />
              <Text className="text-[11px] font-bold text-navy">
                Restart car
              </Text>
            </Pressable>
          ) : null}
          {onFactoryReset ? (
            <Pressable
              onPress={onFactoryReset}
              className="min-h-9 flex-1 flex-row items-center justify-center gap-1.5 rounded-full border border-red-200 bg-card px-3 active:opacity-70"
            >
              <Feather name="trash-2" size={12} color="#dc2626" />
              <Text className="text-[11px] font-bold text-red-600">
                Factory reset
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}
