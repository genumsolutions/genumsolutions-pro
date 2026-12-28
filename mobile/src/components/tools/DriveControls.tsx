// =====================================================================
// DriveControls — the drive deck shared by the Remote window (compact)
// and legacy portrait callers (full mode).
//
// Rebuilt from scratch: clean touch handling, standard gamepad layout.
//
// Two input modes:
//   Joystick: two sticks on one PanResponder surface (locationX/Y local)
//   D-pad: two cross-pads on one PanResponder surface (locationX/Y local)
//
// Touch model: PanResponder reads locationX/locationY — coordinates in
// the SURFACE's own space. No window/page math, no measureInWindow.
// Both sticks/pads work together via touch identifiers.
//
// Compact mode (Remote window): fills flex parent, no speed slider/PID.
// Full mode (Control Panel): includes speed, PID, start/stop, E-stop.
// =====================================================================
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PanResponder, Pressable, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import Slider from "@react-native-community/slider";
import type { DriveControlsProps, SafetyLimits } from "./types";
import { DRIVE_CMD_MIN_INTERVAL_MS } from "./controlConstants";
import {
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  quantizeSpeedToStep,
} from "../../services/carProtocol";
import { feedbackTap } from "../../services/hapticsService";
import { useAccentColor } from "../../theme/accent";

type IconName = ComponentProps<typeof Feather>["name"];

const DEFAULT_LIMITS: SafetyLimits = {
  maxSpeed: 255,
  maxSignedDrive: 255,
  servoCenter: 90,
  maxSteerDeviation: 60, // 2026-12-13: the car's STEER ceiling (was 90)
  maxTrim: 90,
};

function clampSpeed(v: number, l: SafetyLimits) {
  // Owner round 2026-09-29: the speed strip is LINEAR over the window the
  // car actually accepts — SPEED_MIN (100) from the shared car protocol
  // (same constant the ESP remote's config.h uses), not a magic number.
  // What the strip shows is exactly what commitSpeed sends as SPD<n>;
  // nothing re-scales it between here and the car.
  return quantizeSpeedToStep(
    Math.max(SPEED_MIN, Math.min(Math.min(l.maxSpeed, SPEED_MAX), v)),
  );
}
function clampSigned(v: number, l: SafetyLimits) {
  return Math.max(-l.maxSignedDrive, Math.min(l.maxSignedDrive, Math.round(v)));
}
function clampServo(v: number, l: SafetyLimits) {
  return Math.max(
    l.servoCenter - l.maxSteerDeviation,
    Math.min(180, l.servoCenter + l.maxSteerDeviation, Math.round(v)),
  );
}

// ── D-pad helpers ──
type PadZone = "F" | "B" | "L" | "R" | "C";
type PadId = "L" | "R";

const PAD_ICONS: Record<PadZone, IconName> = {
  F: "chevron-up",
  B: "chevron-down",
  L: "chevron-left",
  R: "chevron-right",
  C: "stop-circle",
};

function enabledZones(is2wd1m: boolean): { L: PadZone[]; R: PadZone[] } {
  if (is2wd1m) return { L: ["F", "B", "C"], R: ["L", "R", "C"] };
  return { L: ["F", "B", "L", "R", "C"], R: [] };
}

// ── D-pad cell: one square tile in the 3×3 cross ──
function DpadCell({
  icon,
  active,
  enabled,
}: {
  icon: IconName;
  active: boolean;
  enabled: boolean;
}) {
  const accent = useAccentColor();
  return (
    <View
      pointerEvents="none"
      className={`items-center justify-center rounded-xl ${
        active
          ? "bg-blue-600 border-2 border-blue-300"
          : enabled
            ? "border-2 border-border bg-mist"
            : "border border-line bg-mist opacity-40"
      }`}
      style={{ aspectRatio: 1 }}
    >
      <Feather
        name={icon}
        size={22}
        color={active ? "#fff" : enabled ? accent : "rgba(100,116,139,0.6)"}
      />
    </View>
  );
}

// ── Empty cell (corner gap in the cross) ──
function DpadGap({ size }: { size: number }) {
  return <View style={{ width: size, height: size }} />;
}

// =====================================================================
// DualDpad — two complete d-pads on ONE raw multi-touch surface.
// One PanResponder, locationX/Y surface-local. Left pad x < split,
// right pad x >= split. Each maps to a 3×3 zone: C=center(stop),
// F/B/L/R=directions.
// =====================================================================
function DualDpad({
  canControl,
  speed,
  steerLimit,
  is2wd1m,
  onSignedDrive,
  sendDir,
  onServo,
  limits,
  compact,
  navActiveRef,
  onNavInput,
  telemetrySlot,
}: {
  canControl: boolean;
  speed: number;
  steerLimit: number;
  is2wd1m: boolean;
  onSignedDrive?: (s: number) => void;
  sendDir: (d: "F" | "B" | "L" | "R" | "S") => void;
  onServo: (v: number) => void;
  limits: SafetyLimits;
  compact?: boolean;
  /** Ramp speed toggle callback: true = smoothed, false = manual instant. */
  onRampToggle?: (on: boolean) => void;
  navActiveRef?: { current: boolean };
  onNavInput?: (a: "x" | "y", v: -1 | 0 | 1) => void;
  telemetrySlot?: React.ReactNode;
}) {
  const [surf, setSurf] = useState<{ w: number; h: number } | null>(null);
  const [activeCells, setActiveCells] = useState<
    Partial<Record<"L1" | "L2" | "R1" | "R2", PadZone>>
  >({});

  const stRef = useRef({ canControl, speed, steerLimit, is2wd1m });
  stRef.current = { canControl, speed, steerLimit, is2wd1m };
  const canControlRef = useRef(canControl);
  canControlRef.current = canControl;
  const onSignedDriveRef = useRef(onSignedDrive);
  onSignedDriveRef.current = onSignedDrive;
  const sendDirRef = useRef(sendDir);
  sendDirRef.current = sendDir;
  const onServoRef = useRef(onServo);
  onServoRef.current = onServo;
  const limitsRef = useRef(limits);
  limitsRef.current = limits;
  const onNavInputRef = useRef(onNavInput);
  onNavInputRef.current = onNavInput;

  // Cache for hold-resend: preserve the other pad's last command.
  const lastDriveRef = useRef(0);
  const lastServoRef = useRef(limits.servoCenter);

  const touchesRef = useRef(new Map<string, { pad: PadId; zone: PadZone }>());

  const resolvePoint = useCallback(
    (x: number, y: number): { pad: PadId; zone: PadZone } | null => {
      if (!surf || surf.w <= 0) return null;
      const cell = Math.max(
        48,
        Math.min(88, (surf.h - 12) / 3, (surf.w / 2 - 28) / 3),
      );
      const padW = cell * 3 + 6 * 2;
      const pad: PadId = x < surf.w / 2 ? "L" : "R";
      const cx =
        pad === "L"
          ? Math.min(padW / 2, surf.w / 2)
          : surf.w - Math.min(padW / 2, surf.w / 2);
      const pw = surf.w / 2;
      const dx = x - cx;
      const dy = y - surf.h / 2;
      const threshold = Math.min(pw, surf.h) * 0.2;
      const zone: PadZone =
        Math.abs(dx) < threshold && Math.abs(dy) < threshold
          ? "C"
          : Math.abs(dy) >= Math.abs(dx)
            ? dy < 0
              ? "F"
              : "B"
            : dx < 0
              ? "L"
              : "R"; // Standard: left arrow = left, right arrow = right on BOTH pads
      return { pad, zone };
    },
    [surf],
  );

  const emit = useCallback(
    (touches: Map<string, { pad: PadId; zone: PadZone }>) => {
      const s = stRef.current;
      if (!s.canControl) return;
      const en = enabledZones(s.is2wd1m);
      const lZones: PadZone[] = [];
      const rZones: PadZone[] = [];
      for (const [, cell] of touches) {
        if (cell.pad === "L" && en.L.includes(cell.zone))
          lZones.push(cell.zone);
        else if (cell.pad === "R" && en.R.includes(cell.zone))
          rZones.push(cell.zone);
      }
      const has = (arr: PadZone[], z: PadZone) => arr.includes(z);

      // NAV routing
      if (navActiveRef?.current && onNavInputRef.current) {
        const nav = (z: PadZone) => {
          if (z === "F") onNavInputRef.current!("y", -1);
          else if (z === "B") onNavInputRef.current!("y", 1);
          else if (z === "L") onNavInputRef.current!("x", -1);
          else if (z === "R") onNavInputRef.current!("x", 1);
        };
        if (lZones.length) nav(lZones[lZones.length - 1]!);
        if (rZones.length) nav(rZones[rZones.length - 1]!);
        return;
      }

      if (s.is2wd1m) {
        if (lZones.length === 0 && rZones.length === 0) {
          // Both pads released — send explicit stop.
          lastDriveRef.current = 0;
          lastServoRef.current = limitsRef.current.servoCenter;
          if (onSignedDriveRef.current) onSignedDriveRef.current(0);
          else sendDirRef.current("S");
          onServoRef.current(limitsRef.current.servoCenter);
          return;
        }
        const fwd = has(lZones, "F"),
          back = has(lZones, "B");
        const spd =
          lZones.length === 0
            ? 0
            : has(lZones, "C")
              ? 0
              : fwd && back
                ? 0
                : fwd
                  ? s.speed
                  : back
                    ? -s.speed
                    : 0;
        const l = has(rZones, "L"),
          r = has(rZones, "R");
        const servo =
          rZones.length === 0
            ? limitsRef.current.servoCenter
            : l === r
              ? limitsRef.current.servoCenter
              : l
                ? limitsRef.current.servoCenter - s.steerLimit
                : limitsRef.current.servoCenter + s.steerLimit;
        const sd = clampSigned(spd, limitsRef.current);
        lastDriveRef.current = sd;
        lastServoRef.current = clampServo(servo, limitsRef.current);
        if (onSignedDriveRef.current) onSignedDriveRef.current(sd);
        else sendDirRef.current(sd > 0 ? "F" : sd < 0 ? "B" : "S");
        onServoRef.current(lastServoRef.current);
      } else {
        const d: PadZone | "S" = has(lZones, "C")
          ? "C"
          : has(lZones, "F")
            ? "F"
            : has(lZones, "B")
              ? "B"
              : has(lZones, "L")
                ? "L"
                : has(lZones, "R")
                  ? "R"
                  : "S";
        sendDirRef.current(d === "C" ? "S" : d);
      }
    },
    [navActiveRef],
  );

  const publishState = useCallback(() => {
    const next: Partial<Record<"L1" | "L2" | "R1" | "R2", PadZone>> = {};
    const seen = new Set<string>();
    for (const [, cell] of touchesRef.current) {
      const sig = cell.pad + cell.zone;
      if (seen.has(sig)) continue;
      seen.add(sig);
      const key = (cell.pad +
        (next[(cell.pad + "1") as "L1" | "R1"] ? "2" : "1")) as
        "L1" | "L2" | "R1" | "R2";
      next[key] = cell.zone;
    }
    const sig = Object.keys(next)
      .sort()
      .map((k) => `${k}:${next[k as keyof typeof next]}`)
      .join(",");
    setActiveCells((prev) => {
      const prevSig = Object.keys(prev)
        .sort()
        .map((k) => `${k}:${prev[k as keyof typeof prev]}`)
        .join(",");
      return sig === prevSig ? prev : next;
    });
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          for (const t of evt.nativeEvent.touches) {
            const id = String(t.identifier);
            if (touchesRef.current.has(id)) continue;
            const hit = resolvePoint(t.locationX, t.locationY);
            if (hit) touchesRef.current.set(id, hit);
          }
          publishState();
          emit(touchesRef.current);
        },
        onPanResponderMove: (evt) => {
          if (!canControlRef.current) return;
          const prev = new Map(touchesRef.current);
          const nowActive = new Set<string>();

          for (const t of evt.nativeEvent.touches) {
            const id = String(t.identifier);
            nowActive.add(id);
            const hit = resolvePoint(t.locationX, t.locationY);
            if (!hit) continue;
            touchesRef.current.set(id, hit);
          }

          // Clean up stale touches that disappeared between frames.
          for (const [id] of prev) {
            if (!nowActive.has(id)) touchesRef.current.delete(id);
          }

          publishState();
          emit(touchesRef.current);
        },
        onPanResponderRelease: (evt) => {
          for (const t of evt.nativeEvent.changedTouches) {
            touchesRef.current.delete(String(t.identifier));
          }
          publishState();
          emit(touchesRef.current);
          if (touchesRef.current.size === 0) setActiveCells({});
        },
        onPanResponderTerminate: (evt) => {
          for (const t of evt.nativeEvent.changedTouches) {
            touchesRef.current.delete(String(t.identifier));
          }
          publishState();
          emit(touchesRef.current);
          if (touchesRef.current.size === 0) setActiveCells({});
        },
      }),
    [resolvePoint, publishState, emit],
  );

  // Hold-resend at 30ms
  const anyActive = Object.keys(activeCells).length > 0;
  useEffect(() => {
    if (!canControl || !anyActive) return;
    const id = setInterval(() => {
      if (stRef.current.is2wd1m) {
        let hasL = false,
          hasR = false;
        for (const [, cell] of touchesRef.current) {
          if (cell.pad === "L") hasL = true;
          if (cell.pad === "R") hasR = true;
        }
        if (hasL) {
          if (onSignedDriveRef.current)
            onSignedDriveRef.current(lastDriveRef.current);
          else
            sendDirRef.current(
              lastDriveRef.current > 0
                ? "F"
                : lastDriveRef.current < 0
                  ? "B"
                  : "S",
            );
        }
        if (hasR) onServoRef.current(lastServoRef.current);
      } else {
        emit(touchesRef.current);
      }
    }, DRIVE_CMD_MIN_INTERVAL_MS + 8); // 2026-12-18: +8 ms so the resend is never dropped by the 30 ms send throttle
    return () => clearInterval(id);
  }, [canControl, anyActive, emit]);

  useEffect(() => {
    if (canControl) return;
    touchesRef.current.clear();
    publishState();
  }, [canControl, publishState]);

  const cellActive = (pad: PadId, zone: PadZone) =>
    Object.entries(activeCells).some(
      ([k, z]) => k.startsWith(pad) && z === zone,
    );

  const en = enabledZones(is2wd1m);

  const gap = 6;
  // D-pads keep their original size (pre-OLED-fix, half-width based). The
  // status box stays centered between the two pads as an overlay so all three
  // (left pad, status box, right pad) remain equally spaced.
  const cellSize = surf
    ? Math.max(48, Math.min(88, (surf.h - 12) / 3, (surf.w / 2 - 28) / 3))
    : 68;

  // Keep BOTH d-pads on the surface even when only one is used (owner
  // 2026-12-28): the unused pad stays visible but greyed/disabled, so the
  // layout (and thumb reach) is identical in every mode and the pads never
  // jump around. The right pad's cells are disabled when it has no zones.
  const hasRightPad = true;
  const padView = (pad: PadId) => (
    <View
      className={`flex-1 ${
        pad === "L"
          ? hasRightPad
            ? "items-start pl-2"
            : "items-center"
          : "items-end pr-2"
      } justify-center`}
    >
      <View style={{ width: cellSize * 3 + gap * 2 }}>
        {compact ? (
          <Text
            className={`mb-1 text-[9px] font-black uppercase tracking-[0.22em] text-muted ${pad === "L" ? "text-left" : "text-right"}`}
          >
            {pad === "L" ? "Drive" : en.R.length > 0 ? "Steer" : "Unused"}
          </Text>
        ) : null}
        {/* Row 0: empty · F · empty */}
        <View style={{ flexDirection: "row", gap, marginBottom: gap }}>
          <DpadGap size={cellSize} />
          <View style={{ width: cellSize, height: cellSize }}>
            <DpadCell
              icon={PAD_ICONS.F}
              active={cellActive(pad, "F")}
              enabled={en[pad].includes("F")}
            />
          </View>
          <DpadGap size={cellSize} />
        </View>
        {/* Row 1: L · C · R (standard on both pads: left arrow left, right arrow right) */}
        <View style={{ flexDirection: "row", gap, marginBottom: gap }}>
          <View style={{ width: cellSize, height: cellSize }}>
            <DpadCell
              icon={PAD_ICONS.L}
              active={cellActive(pad, "L")}
              enabled={en[pad].includes("L")}
            />
          </View>
          <View style={{ width: cellSize, height: cellSize }}>
            <DpadCell
              icon="stop-circle"
              active={cellActive(pad, "C")}
              enabled={en[pad].includes("C")}
            />
          </View>
          <View style={{ width: cellSize, height: cellSize }}>
            <DpadCell
              icon={PAD_ICONS.R}
              active={cellActive(pad, "R")}
              enabled={en[pad].includes("R")}
            />
          </View>
        </View>
        {/* Row 2: empty · B · empty */}
        <View style={{ flexDirection: "row", gap }}>
          <DpadGap size={cellSize} />
          <View style={{ width: cellSize, height: cellSize }}>
            <DpadCell
              icon={PAD_ICONS.B}
              active={cellActive(pad, "B")}
              enabled={en[pad].includes("B")}
            />
          </View>
          <DpadGap size={cellSize} />
        </View>
      </View>
    </View>
  );

  return (
    <View className="min-h-0 flex-1">
      <View
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setSurf((s) =>
            s && s.w === width && s.h === height
              ? s
              : { w: width || 1, h: height || 1 },
          );
        }}
        {...panResponder.panHandlers}
        className="relative min-h-0 flex-1 flex-row items-center"
      >
        {padView("L")}
        {hasRightPad && telemetrySlot && (
          <View
            pointerEvents="none"
            className="absolute items-center justify-center"
            style={{
              left: "50%",
              top: "50%",
              transform: [{ translateX: -184 }, { translateY: -100 }],
              width: 368,
              height: 200,
            }}
          >
            {telemetrySlot}
          </View>
        )}
        {hasRightPad && padView("R")}
      </View>
    </View>
  );
}

// =====================================================================
// DualJoystick — two sticks on ONE PanResponder surface.
// locationX/Y surface-local. Touch model: every touch in every move
// event is resolved to a stick by nearest-center. When a touch leaves
// a stick's zone, that stick resets. When all touches leave, center.
// =====================================================================
function DualJoystick({
  canControl,
  rightEnabled,
  onLeft,
  onRight,
  fill = false,
  navActiveRef,
  onNavInput,
  telemetrySlot,
}: {
  canControl: boolean;
  rightEnabled: boolean;
  onLeft: (x: number, y: number) => void;
  onRight: (x: number) => void;
  fill?: boolean;
  navActiveRef?: { current: boolean };
  onNavInput?: (a: "x" | "y", v: -1 | 0 | 1) => void;
  telemetrySlot?: React.ReactNode;
}) {
  const [geo, setGeo] = useState<{ w: number; h: number } | null>(null);
  const touchesRef = useRef(new Map<string, { stick: "L" | "R" }>());
  const [knobL, setKnobL] = useState({ x: 0, y: 0 });
  const [knobR, setKnobR] = useState({ x: 0, y: 0 });
  // Ref mirrors for the 30 ms hold-resend interval: keeping the timer stable
  // (no knob state in the effect deps) stops it restarting on every move.
  const knobLRef = useRef({ x: 0, y: 0 });
  const knobRRef = useRef({ x: 0, y: 0 });

  const canControlRef = useRef(canControl);
  canControlRef.current = canControl;
  const rightEnabledRef = useRef(rightEnabled);
  rightEnabledRef.current = rightEnabled;
  const onLeftRef = useRef(onLeft);
  onLeftRef.current = onLeft;
  const onRightRef = useRef(onRight);
  onRightRef.current = onRight;
  const onNavInputRef = useRef(onNavInput);
  onNavInputRef.current = onNavInput;

  const radius = geo ? Math.min(geo.w * 0.18, geo.h * 0.42, 110) : 0;
  // Compact (Remote) mode: stick centres hug the screen ends for thumb
  // reach, one guide radius in from the edge. Full mode keeps quarter points.
  const centerOf = (stick: "L" | "R") =>
    geo
      ? {
          cx: fill
            ? stick === "L"
              ? radius + 10
              : geo.w - radius - 10
            : geo.w * (stick === "L" ? 0.25 : 0.75),
          cy: geo.h * 0.5,
        }
      : { cx: 0, cy: 0 };

  const resolveStick = (x: number, y: number): "L" | "R" => {
    if (!geo) return "L";
    const l = centerOf("L"),
      r = centerOf("R");
    return Math.hypot(x - l.cx, y - l.cy) <= Math.hypot(x - r.cx, y - r.cy)
      ? "L"
      : "R";
  };

  const applyKnob = useCallback(
    (stick: "L" | "R", dx: number, dy: number, report = true) => {
      const cap = radius || 1;
      let nx = dx,
        ny = dy;
      const dist = Math.hypot(nx, ny);
      if (dist > cap) {
        nx = (nx / dist) * cap;
        ny = (ny / dist) * cap;
      }
      if (stick === "L") {
        knobLRef.current = { x: nx, y: ny };
        setKnobL({ x: nx, y: ny });
        if (report) {
          const nX = nx / cap,
            nY = ny / cap;
          if (navActiveRef?.current && onNavInputRef.current) {
            if (Math.abs(nX) >= Math.abs(nY)) {
              if (Math.abs(nX) > 0.35)
                onNavInputRef.current("x", nX < 0 ? -1 : 1);
            } else if (Math.abs(nY) > 0.35)
              onNavInputRef.current("y", nY < 0 ? -1 : 1);
            return;
          }
          onLeftRef.current(nX, nY);
        }
      } else {
        knobRRef.current = { x: nx, y: ny };
        setKnobR({ x: nx, y: ny });
        if (report) {
          const nX = nx / cap;
          if (navActiveRef?.current && onNavInputRef.current) {
            if (Math.abs(nX) > 0.35)
              onNavInputRef.current("x", nX < 0 ? -1 : 1);
            return;
          }
          onRightRef.current(nX);
        }
      }
    },
    [radius, navActiveRef],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          for (const t of evt.nativeEvent.touches) {
            const id = String(t.identifier);
            if (touchesRef.current.has(id)) continue;
            const stick = resolveStick(t.locationX, t.locationY);
            if (stick === "R" && !rightEnabledRef.current) continue;
            touchesRef.current.set(id, { stick });
          }
        },
        onPanResponderMove: (evt) => {
          const prev = new Map(touchesRef.current);
          const nowActive = new Set<string>();

          for (const t of evt.nativeEvent.touches) {
            if (!canControlRef.current) continue;
            const id = String(t.identifier);
            nowActive.add(id);
            const stick = resolveStick(t.locationX, t.locationY);
            if (stick === "R" && !rightEnabledRef.current) continue;

            const was = prev.get(id);
            if (was && was.stick !== stick) {
              // Touch crossed into the other stick's zone — reset the old stick.
              if (was.stick === "L") applyKnob("L", 0, 0, true);
              else applyKnob("R", 0, 0, true);
            }
            touchesRef.current.set(id, { stick });

            const center = centerOf(stick);
            applyKnob(stick, t.locationX - center.cx, t.locationY - center.cy);
          }

          // Any touch that disappeared between grant/move — clean up.
          for (const [id] of prev) {
            if (!nowActive.has(id)) touchesRef.current.delete(id);
          }

          // Reset sticks with zero remaining touches.
          let hasL = false,
            hasR = false;
          for (const [, v] of touchesRef.current) {
            if (v.stick === "L") hasL = true;
            if (v.stick === "R") hasR = true;
          }
          if (!hasL) applyKnob("L", 0, 0, true);
          if (!hasR) applyKnob("R", 0, 0, true);
        },
        onPanResponderRelease: (evt) => {
          for (const t of evt.nativeEvent.changedTouches) {
            touchesRef.current.delete(String(t.identifier));
          }
          let hasL = false,
            hasR = false;
          for (const [, v] of touchesRef.current) {
            if (v.stick === "L") hasL = true;
            if (v.stick === "R") hasR = true;
          }
          if (!hasL) {
            applyKnob("L", 0, 0, true);
            setKnobL({ x: 0, y: 0 });
          }
          if (!hasR) {
            applyKnob("R", 0, 0, true);
            setKnobR({ x: 0, y: 0 });
          }
        },
        onPanResponderTerminate: (evt) => {
          for (const t of evt.nativeEvent.changedTouches) {
            touchesRef.current.delete(String(t.identifier));
          }
          let hasL = false,
            hasR = false;
          for (const [, v] of touchesRef.current) {
            if (v.stick === "L") hasL = true;
            if (v.stick === "R") hasR = true;
          }
          if (!hasL) {
            applyKnob("L", 0, 0, true);
            setKnobL({ x: 0, y: 0 });
          }
          if (!hasR) {
            applyKnob("R", 0, 0, true);
            setKnobR({ x: 0, y: 0 });
          }
        },
      }),
    [geo, radius, applyKnob, resolveStick, centerOf],
  );

  // Hold-resend at 30ms
  useEffect(() => {
    if (!canControl) return;
    const id = setInterval(() => {
      if (touchesRef.current.size === 0) return;
      if (navActiveRef?.current) return;
      let hasL = false,
        hasR = false;
      for (const [, v] of touchesRef.current) {
        if (v.stick === "L") hasL = true;
        if (v.stick === "R") hasR = true;
      }
      if (hasL) {
        const knob = knobLRef.current;
        const cap = radius || 1;
        onLeftRef.current(knob.x / cap, knob.y / cap);
      }
      if (hasR && rightEnabledRef.current) {
        const knob = knobRRef.current;
        const cap = radius || 1;
        onRightRef.current(knob.x / cap);
      }
    }, DRIVE_CMD_MIN_INTERVAL_MS + 8); // 2026-12-18: +8 ms so the resend is never dropped by the 30 ms send throttle
    return () => clearInterval(id);
  }, [canControl, navActiveRef, radius]);

  const base = radius + 8;
  const knobSize = fill ? 52 : 40;

  return (
    <View
      onLayout={(e) => {
        const { width, height: h } = e.nativeEvent.layout;
        setGeo((g) =>
          g && g.w === width && g.h === h ? g : { w: width || 1, h: h || 1 },
        );
      }}
      {...panResponder.panHandlers}
      style={fill ? { flex: 1 } : { height: 220 }}
      className="relative overflow-hidden rounded-2xl border border-line bg-surface"
    >
      {geo && radius > 0 && (
        <>
          {(["L", "R"] as const).map((stick) => {
            const c = centerOf(stick);
            const enabled = stick === "L" || rightEnabled;
            const dim = !enabled;
            const knob = stick === "L" ? knobL : knobR;
            const tag =
              stick === "L" ? "DRIVE" : rightEnabled ? "STEER" : "UNUSED";
            const guide = radius * 0.46;
            return (
              <View key={stick}>
                <View
                  pointerEvents="none"
                  className={dim ? "opacity-50" : "opacity-90"}
                  style={{
                    position: "absolute",
                    left: c.cx - 30,
                    width: 60,
                    alignItems: "center",
                    top: Math.max(4, c.cy - radius - 26),
                  }}
                >
                  <Text className="text-[9px] font-black uppercase tracking-[0.22em] text-muted">
                    {tag}
                  </Text>
                </View>
                <View
                  pointerEvents="none"
                  className="absolute items-center justify-center rounded-full border-2"
                  style={{
                    left: c.cx - base,
                    top: c.cy - base,
                    width: base * 2,
                    height: base * 2,
                    borderColor: dim
                      ? "rgba(148,163,184,0.25)"
                      : "rgba(148,163,184,0.45)",
                    backgroundColor: dim
                      ? "rgba(148,163,184,0.08)"
                      : "rgba(148,163,184,0.12)",
                    opacity: dim ? 0.45 : 1,
                  }}
                >
                  <View
                    className="absolute rounded-full border"
                    style={{
                      width: radius * 0.92,
                      height: radius * 0.92,
                      borderRadius: radius * 0.46,
                      top: base - guide,
                      left: base - guide,
                      borderColor: "rgba(148,163,184,0.35)",
                    }}
                  />
                  <View
                    style={{
                      position: "absolute",
                      left: base * 0.15,
                      top: base - 1,
                      width: base * 1.7,
                      height: 1,
                      backgroundColor: "rgba(148,163,184,0.30)",
                    }}
                  />
                  <View
                    style={{
                      position: "absolute",
                      left: base - 1,
                      top: base * 0.15,
                      width: 1,
                      height: base * 1.7,
                      backgroundColor: "rgba(148,163,184,0.30)",
                    }}
                  />
                  <View
                    style={{
                      position: "absolute",
                      left: base - 6,
                      top: base - 6,
                      width: 12,
                      height: 12,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: "rgba(59,130,246,0.9)",
                      backgroundColor: "rgba(30,58,138,0.35)",
                    }}
                  />
                </View>
                <View
                  pointerEvents="none"
                  className="absolute rounded-full bg-white"
                  style={{
                    left: c.cx + knob.x - knobSize / 2,
                    top: c.cy + knob.y - knobSize / 2,
                    width: knobSize,
                    height: knobSize,
                    borderWidth: 2,
                    borderColor: enabled ? "#3b82f6" : "rgba(100,116,139,0.9)",
                    opacity: dim ? 0.55 : 1,
                    shadowColor: "#0f172a",
                    shadowOffset: { width: 0, height: 3 },
                    shadowOpacity: 0.4,
                    shadowRadius: 8,
                    elevation: 8,
                  }}
                >
                  <View className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -ml-1.25 -mt-1.25 rounded-full bg-navy shadow-sm" />
                </View>
              </View>
            );
          })}
          {telemetrySlot && geo && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: geo.w * 0.5 - 184,
                top: geo.h * 0.5 - 100,
                width: 368,
                height: 200,
              }}
            >
              {telemetrySlot}
            </View>
          )}
        </>
      )}
    </View>
  );
}

// =====================================================================
// DriveControls — public component.
// =====================================================================
export function DriveControls({
  canControl,
  isDrone,
  activeMode,
  speed,
  servo: _servo,
  pidKp,
  pidKi,
  pidKd,
  pidOut,
  pidOff,
  useJoystick,
  onDirection,
  onSpeed,
  onServo,
  onPid,
  onRun,
  onStop,
  onSignedDrive,
  steerLimit,
  safetyLimits,
  compact = false,
  navActiveRef,
  onNavInput,
  telemetrySlot,
  onRampToggle,
}: DriveControlsProps & { safetyLimits?: SafetyLimits }) {
  const accent = useAccentColor();
  const limits = safetyLimits ?? DEFAULT_LIMITS;
  const [rampOn, setRampOn] = useState(false);
  const showSpeed =
    activeMode.controls.includes("drive-tank") ||
    activeMode.controls.includes("drive-2wd1m");
  const showPid = activeMode.controls.includes("pid-auto");
  const showStartStop =
    activeMode.controls.includes("start-stop") ||
    activeMode.controls.includes("tuning");
  const is2wd1m = activeMode.controls.includes("drive-2wd1m");

  const lastDirRef = useRef<string>("S");
  const lastDirTimeRef = useRef(0);
  const sendDir = useCallback(
    (d: "F" | "B" | "L" | "R" | "S") => {
      const now = Date.now();
      if (lastDirRef.current === d && now - lastDirTimeRef.current < 100)
        return;
      lastDirRef.current = d;
      lastDirTimeRef.current = now;
      onDirection(d);
    },
    [onDirection],
  );

  // C7: haptic tap routes through hapticsService (respects the Menu →
  // Feedback toggle; expo-haptics impact when available, Vibration fallback).
  const hapticTap = useCallback(() => {
    feedbackTap();
  }, []);

  const maxSteer =
    steerLimit != null
      ? Math.min(steerLimit, limits.maxSteerDeviation)
      : limits.maxSteerDeviation;

  const stopAll2wd1m = useCallback(() => {
    hapticTap();
    if (onSignedDrive) onSignedDrive(0);
    onServo(limits.servoCenter);
  }, [hapticTap, onSignedDrive, onServo, limits]);

  // Stick dead zones + haptics: small thumb rest must not move the car, and a
  // short tap tells the user the stick engaged / released.
  const prevDriveEngagedRef = useRef(false);
  const prevSteerEngagedRef = useRef(false);
  const LEFT_STICK_DEADZONE = 0.15;
  const RIGHT_STICK_DEADZONE = 0.08;

  const handleLeftJoy = useCallback(
    (x: number, y: number) => {
      if (!canControl) return;
      const wasEngaged = prevDriveEngagedRef.current;
      const engaged = Math.abs(y) > LEFT_STICK_DEADZONE;
      if (engaged !== wasEngaged) {
        prevDriveEngagedRef.current = engaged;
        hapticTap();
      }
      if (is2wd1m && onSignedDrive) {
        if (!engaged) {
          // 2026-12-18: send the stop ONCE on the release edge. The hold-resend
          // calls this every 38 ms, so re-sending SPD0 for a resting thumb only
          // flooded the link.
          if (wasEngaged) onSignedDrive(0);
          return;
        }
        const raw = Math.round((Math.min(1, Math.abs(y)) * 255) / 5) * 5;
        const mag = clampSigned(raw, limits);
        onSignedDrive(y < 0 ? mag : -mag);
        return;
      }
      const d = is2wd1m
        ? y < -LEFT_STICK_DEADZONE
          ? "F"
          : y > LEFT_STICK_DEADZONE
            ? "B"
            : "S"
        : Math.abs(x) < 0.25 && Math.abs(y) < 0.25
          ? "S"
          : Math.abs(y) >= Math.abs(x)
            ? y < 0
              ? "F"
              : "B"
            : x < 0
              ? "L"
              : "R";
      sendDir(d);
    },
    [canControl, is2wd1m, onSignedDrive, sendDir, limits],
  );

  const handleRightJoy = useCallback(
    (x: number) => {
      if (!canControl || !is2wd1m) return;
      const wasEngaged = prevSteerEngagedRef.current;
      const engaged = Math.abs(x) > RIGHT_STICK_DEADZONE;
      if (engaged !== wasEngaged) {
        prevSteerEngagedRef.current = engaged;
        hapticTap();
      }
      if (!engaged) {
        // 2026-12-18: centre ONCE on the release edge (the 38 ms hold-resend
        // must not repeat SERVO90 for a resting thumb).
        if (wasEngaged) onServo(limits.servoCenter);
        return;
      }
      // 2026-12-18: 2WD1M steering uses a 0.7 response curve over the stick
      // travel: a small deflection turns the wheel visibly, and the steer cap
      // is reached at ~80% travel instead of only at the very end.
      const curve = Math.sign(x) * Math.pow(Math.min(1, Math.abs(x)), 0.7);
      let dev = Math.round(curve * 90);
      if (onSignedDrive) {
        const cap =
          steerLimit != null
            ? Math.min(steerLimit, limits.maxSteerDeviation)
            : limits.maxSteerDeviation;
        dev = Math.round(curve * cap);
      }
      const rawServo = limits.servoCenter + dev;
      onServo(clampServo(rawServo, limits));
    },
    [canControl, is2wd1m, onSignedDrive, steerLimit, onServo, limits],
  );

  if (isDrone) return null;

  return (
    <View
      className={
        canControl
          ? compact
            ? "min-h-0 flex-1"
            : ""
          : compact
            ? "min-h-0 flex-1 opacity-40"
            : "opacity-40"
      }
    >
      {compact && onRampToggle ? (
        <Pressable
          onPress={() => {
            const next = !rampOn;
            setRampOn(next);
            hapticTap();
            onRampToggle(next);
          }}
          disabled={!canControl}
          className="mb-1 self-end flex-row items-center gap-1 rounded-full border border-line bg-card px-3 py-1 disabled:opacity-40"
        >
          <Feather name="activity" size={11} color={accent} />
          <Text className="text-[10px] font-bold text-navy">
            Ramp {rampOn ? "ON" : "OFF"}
          </Text>
        </Pressable>
      ) : null}
      {useJoystick ? (
        <View className={compact ? "min-h-0 flex-1" : ""}>
          {!compact && (
            <View className="mb-2 flex-row items-center justify-center gap-12">
              <Text className="text-sm font-bold uppercase tracking-wide text-muted">
                Drive {is2wd1m ? "(Motor)" : "(Left)"}
              </Text>
              <Text className="text-sm font-bold uppercase tracking-wide text-muted">
                Steer {is2wd1m ? "(Servo)" : "(Unused)"}
              </Text>
            </View>
          )}
          <DualJoystick
            canControl={canControl}
            rightEnabled={is2wd1m}
            onLeft={handleLeftJoy}
            onRight={handleRightJoy}
            fill={compact}
            navActiveRef={navActiveRef}
            onNavInput={onNavInput}
            telemetrySlot={telemetrySlot}
          />
          {!compact && (
            <Text className="mt-3 text-center text-sm text-muted">
              {is2wd1m && onSignedDrive
                ? "Both sticks work together · release a stick to stop it"
                : is2wd1m
                  ? "Left drives · Right steers (2WD1M)"
                  : "Left drives · Right is unused in this mode"}
            </Text>
          )}
        </View>
      ) : (
        <View className={compact ? "min-h-0 flex-1" : ""}>
          <DualDpad
            canControl={canControl}
            speed={clampSpeed(speed, limits)}
            steerLimit={maxSteer}
            is2wd1m={is2wd1m}
            onSignedDrive={onSignedDrive}
            sendDir={sendDir}
            onServo={onServo}
            limits={limits}
            compact={compact}
            navActiveRef={navActiveRef}
            onNavInput={onNavInput}
            telemetrySlot={telemetrySlot}
          />
          {!compact && (
            <View className="mt-3 flex-row items-center justify-center">
              <Pressable
                onPress={stopAll2wd1m}
                disabled={!canControl}
                className="flex-row items-center gap-2 rounded-full bg-slate-200 px-6 py-3 disabled:opacity-40"
              >
                <Feather name="stop-circle" size={16} color={accent} />
                <Text className="text-sm font-black text-navy">Stop</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}

      {/* Speed slider (full mode only) */}
      {showSpeed && !compact && (
        <View className="mt-4 rounded-xl border border-line bg-surface p-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-bold uppercase tracking-wide text-muted">
              Speed
            </Text>
            <View className="flex-row items-center gap-2">
              {onRampToggle ? (
                <Pressable
                  onPress={() => {
                    const next = !rampOn;
                    setRampOn(next);
                    hapticTap();
                    onRampToggle(next);
                  }}
                  disabled={!canControl}
                  className="flex-row items-center gap-1 rounded-full border border-line bg-card px-3 py-1 disabled:opacity-40"
                >
                  <Feather name="activity" size={11} color={accent} />
                  <Text className="text-[10px] font-bold text-navy">
                    Ramp {rampOn ? "ON" : "OFF"}
                  </Text>
                </Pressable>
              ) : null}
              <Text className="font-mono text-sm font-bold text-navy">
                {clampSpeed(speed, limits)}
              </Text>
            </View>
          </View>
          <Slider
            value={speed}
            minimumValue={SPEED_MIN}
            maximumValue={SPEED_MAX}
            step={SPEED_STEP}
            onValueChange={(v: number) => onSpeed(clampSpeed(v, limits))}
            disabled={!canControl}
            minimumTrackTintColor={accent}
            maximumTrackTintColor="#cbd5e1"
            thumbTintColor={accent}
          />
          <View className="mt-1 flex-row items-center justify-center gap-3">
            <MiniStepperBtn
              onPress={() => onSpeed(clampSpeed(speed - SPEED_STEP, limits))}
              disabled={!canControl}
              icon="minus"
            />
            <MiniStepperBtn
              onPress={() => onSpeed(clampSpeed(speed + SPEED_STEP, limits))}
              disabled={!canControl}
              icon="plus"
            />
          </View>
        </View>
      )}

      {/* PID (full mode only) */}
      {showPid && !compact && (
        <View className="mt-4 flex-row flex-wrap gap-3">
          {[
            { label: "Kp", val: pidKp, max: 50, step: 0.1, key: "kp" as const },
            { label: "Ki", val: pidKi, max: 20, step: 0.1, key: "ki" as const },
            { label: "Kd", val: pidKd, max: 20, step: 0.1, key: "kd" as const },
            {
              label: "OUT",
              val: pidOut,
              max: 255,
              step: 1,
              key: "out" as const,
            },
            {
              label: "OFF",
              val: pidOff,
              max: 5,
              step: 0.05,
              key: "off" as const,
            },
          ].map((p) => (
            <View
              key={p.key}
              className="w-[48%] rounded-xl border border-line bg-surface p-4"
            >
              <Text className="text-sm font-bold uppercase tracking-wide text-muted">
                {p.label}
              </Text>
              <Slider
                value={p.val}
                minimumValue={p.key === "off" ? -5 : 0}
                maximumValue={p.max}
                step={p.step}
                onValueChange={(v: number) => onPid(p.key, v)}
                disabled={!canControl}
                minimumTrackTintColor={accent}
                maximumTrackTintColor="#cbd5e1"
                thumbTintColor={accent}
              />
              <Text className="mt-1 text-right font-mono text-sm text-navy">
                {p.key === "off"
                  ? `${p.val >= 0 ? "+" : ""}${p.val.toFixed(2)}°`
                  : p.key === "out"
                    ? p.val
                    : p.val.toFixed(1)}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Start/Stop (full mode only) */}
      {showStartStop && !compact && (
        <View className="mt-4 flex-row flex-wrap gap-3">
          <Pressable
            onPress={() => {
              hapticTap();
              onRun?.();
            }}
            disabled={!canControl}
            className="rounded-full bg-navy px-6 py-3"
          >
            <Text className="text-sm font-black text-white">Run</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              hapticTap();
              onStop?.();
            }}
            disabled={!canControl}
            className="rounded-full border border-line bg-card px-6 py-3"
          >
            <Text className="text-sm font-black text-ink">Stop</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

/** Compact minus/plus stepper for the speed slider row. */
function MiniStepperBtn({
  onPress,
  disabled,
  icon,
}: {
  onPress: () => void;
  disabled: boolean;
  icon: "minus" | "plus";
}) {
  const accent = useAccentColor();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      className="h-9 w-9 items-center justify-center rounded-full border border-line bg-card shadow-sm disabled:opacity-40"
    >
      <Feather name={icon} size={16} color={accent} />
    </Pressable>
  );
}
