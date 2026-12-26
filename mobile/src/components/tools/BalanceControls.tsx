// =====================================================================
// BalanceControls — self-balancing (AUTO) deck for the per-package Car
// Remote.
//
// Layout (2026-12-20): a compact, scrollable deck that fits the short
// landscape content area instead of scattering tall cards:
//   Top:   [ANGLE +12.3° / status / OUT]   [OLED telemetry mirror]
//   Grid:  2×2 PID cards, each ONE horizontal row:
//            [Kp] [value] [«−] [−] [+] [»+]
//          so every button keeps a real touch size on a short screen.
// The whole deck scrolls vertically when the phone is shorter than the
// content, so nothing is ever squashed or clipped.
//
// Step sizes match the firmware's significant bits.
// OUT is display-only (computed by firmware, not user-adjustable).
// =====================================================================
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRef } from "react";
import { Feather } from "@expo/vector-icons";
import type { BalanceControlsProps } from "./types";
import { PidInputModal } from "./PidInputModal";

function pidStatus(angle: number | null): {
  label: string;
  dot: string;
  text: string;
} {
  if (angle == null)
    return { label: "NO TEL", dot: "bg-red-500", text: "text-red-400" };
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

/** One PID card: label, value field, and four large buttons — one row. */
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

  const repeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startRepeat = (fn: () => void) => {
    fn();
    repeatRef.current = setInterval(fn, 150);
  };
  const stopRepeat = () => {
    if (repeatRef.current) { clearInterval(repeatRef.current); repeatRef.current = null; }
  };
  return (
    <View className="min-w-0 flex-1 flex-row items-center gap-1.5 rounded-xl border border-line bg-mist p-1">
      <Text className="w-[26px] text-[11px] font-black uppercase tracking-wide text-muted">
        {def.label}
      </Text>
      <Pressable
        onPress={() => onOpenModal(pidKey)}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`Set ${def.label} value`}
        className="h-10 w-[74px] items-center justify-center rounded-lg border border-line bg-slate-800 px-2 active:bg-slate-700"
      >
        <Text className="font-mono text-[14px] font-bold text-emerald-300">
          {display}
        </Text>
      </Pressable>

      {/* Four large touch targets, separated: coarse − · fine − · fine + · coarse + */}
      <View className="min-w-0 flex-1 flex-row items-center gap-1">
        <Pressable
          onPressIn={() => startRepeat(() => adjust(-def.bigStep))}
          onPressOut={stopRepeat}
          disabled={!canControl}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${def.label} by ${def.bigStep}`}
          className="h-10 flex-1 items-center justify-center rounded-lg border border-line bg-card active:bg-line disabled:opacity-30"
        >
          <Feather name="chevrons-left" size={16} color="#64748b" />
        </Pressable>
        <Pressable
          onPressIn={() => startRepeat(() => adjust(-def.step))}
          onPressOut={stopRepeat}
          disabled={!canControl}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${def.label} by ${def.step}`}
          className="h-10 flex-1 items-center justify-center rounded-lg border border-line bg-card active:bg-line disabled:opacity-30"
        >
          <Feather name="minus" size={16} color="#64748b" />
        </Pressable>
        <Pressable
          onPressIn={() => startRepeat(() => adjust(def.step))}
          onPressOut={stopRepeat}
          disabled={!canControl}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${def.label} by ${def.step}`}
          className="h-10 flex-1 items-center justify-center rounded-lg border border-line bg-card active:bg-line disabled:opacity-30"
        >
          <Feather name="plus" size={16} color="#64748b" />
        </Pressable>
        <Pressable
          onPressIn={() => startRepeat(() => adjust(def.bigStep))}
          onPressOut={stopRepeat}
          disabled={!canControl}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${def.label} by ${def.bigStep}`}
          className="h-10 flex-1 items-center justify-center rounded-lg border border-line bg-card active:bg-line disabled:opacity-30"
        >
          <Feather name="chevrons-right" size={16} color="#64748b" />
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
      testID="balance-controls"
      className={`min-h-0 flex-1 rounded-2xl border border-line bg-card shadow-card ${
        compact ? "p-2" : "mt-4 p-5"
      }`}
    >
      <ScrollView
        className="min-h-0 flex-1"
        contentContainerStyle={{ gap: 6 }}
        showsVerticalScrollIndicator
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
      >
        {/* ── Top strip: angle/OUT card + telemetry mirror (72 px tall) ── */}
        <View className="flex-shrink-0 flex-row items-stretch gap-2">
          {/* Left: angle + status + OUT in one compact dark card. */}
          <View className="h-[72px] w-[164px] max-w-[45%] justify-between rounded-xl bg-slate-900 px-3 py-1.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
                Angle
              </Text>
              <View className="flex-row items-center gap-1">
                <View className={`h-2 w-2 rounded-full ${st.dot}`} />
                <Text className={`text-[10px] font-black ${st.text}`}>
                  {st.label}
                </Text>
              </View>
            </View>
            <Text className="font-mono text-[24px] font-black leading-none text-emerald-300">
              {angleText}
            </Text>
            <View className="flex-row items-center justify-between border-t border-white/10 pt-0.5">
              <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
                OUT
              </Text>
              <Text className="font-mono text-[12px] font-bold text-slate-200">
                {out}
              </Text>
            </View>
          </View>

          {/* Right: telemetry readout slot, shown at 80% (144×72) so it fits
              the short landscape deck without pushing the PID grid down. */}
          {telemetrySlot && (
            <View className="min-w-0 flex-1 items-center justify-center">
              <View
                style={{ width: 144, height: 72 }}
                className="overflow-hidden"
              >
                <View
                  style={{
                    width: 180,
                    height: 90,
                    transform: [{ scale: 0.8 }],
                    transformOrigin: "top left",
                  }}
                >
                  {telemetrySlot}
                </View>
              </View>
            </View>
          )}
        </View>

        {/* ── PID grid: 2×2, each card one horizontal row ── */}
        <View className="gap-1.5">
          <View className="flex-row gap-1.5">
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
          <View className="flex-row gap-1.5">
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
      </ScrollView>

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
