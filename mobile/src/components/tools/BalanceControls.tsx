// =====================================================================
// BalanceControls — self-balancing (AUTO) deck for the per-package Car
// Remote.
//
// Layout (immersive remote, fills the telemetry tab height):
//   Top:   [ANGLE +12.3° / ●BAL / OUT:50]   [telemetry readout]
//   Grid:  2×2 PID cards (Kp/Ki/Kd/OFF), each with a compact value field
//          and four large, separated −/+ buttons (coarse and fine).
//
// Step sizes match the firmware's significant bits.
// OUT is display-only (computed by firmware, not user-adjustable).
// =====================================================================
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import type { BalanceControlsProps } from "./types";
import { PidInputModal } from "./PidInputModal";

function pidStatus(angle: number | null): {
  label: string;
  dot: string;
  text: string;
} {
  if (angle == null)
    return { label: "NO TEL", dot: "bg-border", text: "text-slate-500" };
  const a = Math.abs(angle);
  if (a < 2.5)
    return { label: "BAL", dot: "bg-emerald-500", text: "text-emerald-600" };
  if (a < 10)
    return { label: "ADJ", dot: "bg-amber-500", text: "text-amber-600" };
  return { label: "TILT!", dot: "bg-red-500", text: "text-red-600" };
}

/** PID parameter definitions — range, step sizes, formatting.
 *  Fine step = 1 significant bit, coarse = 10× fine (one significant bit apart). */
export const PID_DEFS = {
  kp: { min: 0, max: 200, step: 0.01, bigStep: 0.1, decimals: 2, label: "Kp" },
  ki: { min: 0, max: 50, step: 0.001, bigStep: 0.01, decimals: 3, label: "Ki" },
  kd: { min: 0, max: 50, step: 0.001, bigStep: 0.01, decimals: 3, label: "Kd" },
  out: { min: 0, max: 255, step: 1, bigStep: 10, decimals: 0, label: "OUT" },
  off: {
    min: -90,
    max: 90,
    step: 0.01,
    bigStep: 0.1,
    decimals: 2,
    label: "OFF",
  },
} as const;

export type PidKey = keyof typeof PID_DEFS;

/** One PID card: [label] [value] on top, then four large separated buttons. */
function PidRow({
  pidKey,
  value,
  canControl,
  onPid,
  onOpenModal,
}: {
  pidKey: PidKey;
  value: number;
  canControl: boolean;
  onPid: (key: PidKey, v: number) => void;
  onOpenModal: (key: PidKey) => void;
}) {
  const def = PID_DEFS[pidKey];
  const display =
    pidKey === "off"
      ? `${value >= 0 ? "+" : ""}${value.toFixed(def.decimals)}`
      : value.toFixed(def.decimals);

  const adjust = (delta: number) => {
    const next = Math.round((value + delta) / def.step) * def.step;
    const clamped = Math.max(
      def.min,
      Math.min(def.max, parseFloat(next.toFixed(def.decimals))),
    );
    onPid(pidKey, clamped);
  };

  return (
    <View className="min-h-0 flex-1 justify-between rounded-xl border border-line bg-mist p-2">
      {/* Label + compact value field (tap to type a value) */}
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-[11px] font-black uppercase tracking-wide text-muted">
          {def.label}
        </Text>
        <Pressable
          onPress={() => onOpenModal(pidKey)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Set ${def.label} value`}
          className="h-10 min-w-[86px] items-center justify-center rounded-lg border border-line bg-slate-800 px-3 active:bg-slate-700"
        >
          <Text className="font-mono text-[15px] font-bold text-emerald-300">
            {display}
          </Text>
        </Pressable>
      </View>

      {/* Four large touch targets, separated: coarse − · fine − · fine + · coarse + */}
      <View className="mt-2 flex-row gap-2">
        <Pressable
          onPress={() => adjust(-def.bigStep)}
          disabled={!canControl}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${def.label} by ${def.bigStep}`}
          className="h-11 flex-1 items-center justify-center rounded-xl border border-line bg-card active:bg-line disabled:opacity-30"
        >
          <Feather name="chevrons-left" size={18} color="#64748b" />
        </Pressable>
        <Pressable
          onPress={() => adjust(-def.step)}
          disabled={!canControl}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${def.label} by ${def.step}`}
          className="h-11 flex-1 items-center justify-center rounded-xl border border-line bg-card active:bg-line disabled:opacity-30"
        >
          <Feather name="minus" size={18} color="#64748b" />
        </Pressable>
        <Pressable
          onPress={() => adjust(def.step)}
          disabled={!canControl}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${def.label} by ${def.step}`}
          className="h-11 flex-1 items-center justify-center rounded-xl border border-line bg-card active:bg-line disabled:opacity-30"
        >
          <Feather name="plus" size={18} color="#64748b" />
        </Pressable>
        <Pressable
          onPress={() => adjust(def.bigStep)}
          disabled={!canControl}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${def.label} by ${def.bigStep}`}
          className="h-11 flex-1 items-center justify-center rounded-xl border border-line bg-card active:bg-line disabled:opacity-30"
        >
          <Feather name="chevrons-right" size={18} color="#64748b" />
        </Pressable>
      </View>
    </View>
  );
}

export function BalanceControls({
  canControl,
  angle,
  kp,
  ki,
  kd,
  out,
  off,
  onPid,
  compact,
  telemetrySlot,
}: BalanceControlsProps) {
  const st = pidStatus(angle);
  const angleText =
    angle == null ? "—" : `${angle >= 0 ? "+" : ""}${angle.toFixed(1)}°`;

  // Modal state
  const [modalKey, setModalKey] = useState<PidKey | null>(null);

  const values: Record<PidKey, number> = { kp, ki, kd, out, off };
  const modalDef = modalKey ? PID_DEFS[modalKey] : null;

  return (
    <View
      className={`min-h-0 flex-1 rounded-2xl border border-line bg-card shadow-card ${
        compact ? "px-2 pt-2 pb-2" : "mt-4 p-5"
      }`}
    >
      {/* ── Top section: angle/OUT card + telemetry ── */}
      <View className="flex-shrink-0 flex-row gap-2">
        {/* Left: angle + OUT single hero card (width-capped, not stretched). */}
        <View className="w-[210px] max-w-[45%] rounded-xl bg-slate-900 px-3 py-2">
          <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-500">
            Angle
          </Text>
          <Text className="mt-1 font-mono text-[30px] font-black leading-none text-emerald-300">
            {angleText}
          </Text>
          <View className="mt-1.5 flex-row items-center gap-1.5">
            <View className={`rounded-full ${st.dot} h-2 w-2`} />
            <Text className={`text-[11px] font-black ${st.text}`}>
              {st.label}
            </Text>
          </View>
          <View className="mt-1.5 border-t border-white/10 pt-1.5">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-500">
              OUT : {out}
            </Text>
          </View>
        </View>

        {/* Right: telemetry readout slot (bounded, centered) */}
        {telemetrySlot && (
          <View className="min-w-0 flex-1 items-center justify-center">
            {telemetrySlot}
          </View>
        )}
      </View>

      {/* ── PID grid: explicit 2×2 columns, fills the remaining height ── */}
      <View className="mt-2 min-h-0 flex-1 gap-2">
        <View className="min-h-0 flex-1 flex-row gap-2">
          <PidRow
            pidKey="kp"
            value={kp}
            canControl={canControl}
            onPid={onPid}
            onOpenModal={setModalKey}
          />
          <PidRow
            pidKey="ki"
            value={ki}
            canControl={canControl}
            onPid={onPid}
            onOpenModal={setModalKey}
          />
        </View>
        <View className="min-h-0 flex-1 flex-row gap-2">
          <PidRow
            pidKey="kd"
            value={kd}
            canControl={canControl}
            onPid={onPid}
            onOpenModal={setModalKey}
          />
          <PidRow
            pidKey="off"
            value={off}
            canControl={canControl}
            onPid={onPid}
            onOpenModal={setModalKey}
          />
        </View>
      </View>

      {/* ── Direct-input modal ── */}
      {modalKey && modalDef && (
        <PidInputModal
          visible
          label={modalDef.label}
          value={values[modalKey]}
          min={modalDef.min}
          max={modalDef.max}
          step={modalDef.step}
          decimals={modalDef.decimals}
          onConfirm={(v) => {
            onPid(modalKey, v);
            setModalKey(null);
          }}
          onCancel={() => setModalKey(null)}
        />
      )}
    </View>
  );
}
