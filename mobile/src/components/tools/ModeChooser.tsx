// ModeChooser — car mode selector matching the ESP32 remote's mode UI.
// Mode order, names, and available status match the remote firmware
// (state.cpp MODE_CMDS[] / MODE_NAMES[], ui_core.cpp isModeAvailable()).
import React, { useRef, useState } from "react";
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useViewport } from "../../lib/viewport";
import { Feather } from "@expo/vector-icons";
import {
  LOCAL_CAR_MODES,
  MODE_NAMES,
  sortRemoteModes,
  type CarMode,
} from "../../config/roboCarCatalog";
import { modeAvailStatus } from "../../services/carProtocol";
import { useApp } from "../../context/AppContext";
import { feedbackTap } from "../../services/hapticsService";
import type { ModeChooserProps } from "./types";

// Scroll/display order = the SINGLE shared fleet order (roboCarCatalog
// REMOTE_MODE_ORDER, mirrors state.cpp MODE_CMDS[]). Availability is CAR
// truth (carAvailMap / carStubMap + fleet fallback via modeAvailStatus),
// NOT a static table: every row stays SELECTABLE, the state only changes
// the badge.

export function ModeChooser({
  activeMode,
  onSelect,
  onCycle,
  modes,
  highlighted = false,
  previewMode = null,
  locked = false,
  carStubMap,
  carAvailMap,
}: ModeChooserProps) {
  const [open, setOpen] = useState(false);
  const { height } = useViewport();
  // A-44: the trigger + cycle button skin via theme tokens so they stay
  // visible in BOTH themes (the old bg-white/5 + text-white vanished on a
  // light bg-surface). The dropdown stays a fixed dark fly-out (slate-900):
  // its row text is tuned for that surface, so it reads the same in light
  // mode — matching the ESP32 remote's hardware UI this component mirrors.
  const { themeMode } = useApp();
  // Pro (dark) and Remote (cockpit) both use the high-contrast icon palette.
  const darkSurface =
    themeMode === "dark" || (themeMode as string) === "cockpit";
  const catalogue = modes && modes.length > 0 ? modes : LOCAL_CAR_MODES;
  const spin = useRef(new Animated.Value(0)).current;
  const spinDeg = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });
  // A-37: while the dropdown is open we freeze the shown selection to the mode
  // captured at open time (previewMode still wins in NAV) — a stale car echo
  // arriving mid-open can't snap the highlight back to the old mode.
  const openModeRef = useRef<CarMode | null>(null);
  const shown =
    previewMode ?? (open ? (openModeRef.current ?? activeMode) : activeMode);
  const shortName = MODE_NAMES[shown.token] ?? shown.name.split("·")[0].trim();
  const shortToken = shown.token;

  const triggerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const openDropdown = () => {
    if (open) {
      setOpen(false);
      return;
    }
    openModeRef.current = activeMode;
    triggerRef.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ x, y, w: Math.max(w, 236), h });
      setOpen(true);
    });
  };

  const closeDropdown = () => setOpen(false);

  const sortedCatalogue = sortRemoteModes(catalogue);
  const listMaxHeight = anchor
    ? Math.max(
        120,
        Math.min(height - (anchor.y + anchor.h) - 20, height * 0.55),
      )
    : height * 0.55;

  return (
    <View className="flex-row items-center gap-1.5">
      {/* Trigger button */}
      <Pressable
        ref={triggerRef}
        onPress={openDropdown}
        disabled={locked}
        accessibilityRole="button"
        accessibilityLabel="Choose car mode"
        className={`min-w-0 max-w-[240px] flex-row items-center justify-between gap-1.5 rounded-xl px-4 py-3 ${
          highlighted ? "bg-slate-200" : "border border-line bg-card"
        }`}
      >
        <Text
          numberOfLines={1}
          className={`min-w-0 flex-1 text-[12px] font-bold ${highlighted ? "text-slate-900" : "text-ink"}`}
        >
          {shortName}
        </Text>
        <Text
          numberOfLines={1}
          className={`text-[10px] font-mono ${highlighted ? "text-slate-600" : "text-muted"}`}
        >
          {shortToken}
        </Text>
        <Feather
          name="chevron-down"
          size={15}
          color={
            highlighted
              ? "#334155"
              : darkSurface
                ? "#cbd5e1"
                : "#475569"
          }
        />
      </Pressable>

      {/* Cycle button — walks the remote's mode order like the physical remote.
          Owner U-102: gated exactly like the dropdown rows (locked only) so it
          advances for every listed mode even before a link is live; the icon
          spins a full turn on each press so the "rotate" is visible. */}
      <Pressable
        onPress={() => {
          feedbackTap();
          spin.setValue(0);
          Animated.timing(spin, {
            toValue: 1,
            duration: 500,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }).start();
          onCycle();
        }}
        disabled={locked}
        accessibilityRole="button"
        accessibilityLabel="Cycle mode"
        className={`h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-card disabled:opacity-40 active:opacity-70`}
      >
        <Animated.View style={{ transform: [{ rotate: spinDeg }] }}>
          <Feather
            name="rotate-ccw"
            size={16}
            color={
              darkSurface
                ? "#e2e8f0"
                : "#334155"
            }
          />
        </Animated.View>
      </Pressable>

      {/* Dropdown — Modal with flex:1 root so the overlay covers the screen */}
      <Modal
        transparent
        visible={open}
        animationType="fade"
        onRequestClose={closeDropdown}
      >
        <View style={{ flex: 1 }}>
          {/* Tap-away overlay */}
          <Pressable style={{ flex: 1 }} onPress={closeDropdown} />
          {/* Dropdown list anchored below the trigger */}
          <View
            style={{
              position: "absolute",
              left: anchor?.x ?? 16,
              top: (anchor?.y ?? 96) + (anchor?.h ?? 0) + 8,
              width: anchor?.w ?? 236,
            }}
          >
            <ScrollView
              className="rounded-xl border border-white/10 bg-slate-900 shadow-xl"
              contentContainerStyle={{ padding: 2 }}
              style={{ maxHeight: listMaxHeight }}
            >
              {sortedCatalogue.map((m: CarMode) => {
                const isActive = shown.id === m.id;
                // R-10: availability is CAR truth (CAPS table → stub map →
                // fleet fallback). The state styles the row + badge — the row
                // is ALWAYS selectable.
                //
                // U-81, one exception: `GONE` means the token is absent from
                // this car's own registry, so the car CANNOT accept it. The
                // 2026-09-15 ruling was made when every car had all nine
                // modes and a CS/WIP tap was still worth allowing. U-79 deleted
                // ESP_SER/ESP_CLI outright, which made the ruling cover sending
                // a token that is guaranteed to be refused. So a GONE row is
                // shown for honesty but cannot be selected.
                const avail = modeAvailStatus(
                  m.token,
                  carStubMap ?? {},
                  carAvailMap,
                );
                const gone = avail === "GONE";
                const notLive = avail !== "LIVE";
                const badge = gone
                  ? {
                      text: "Not on this car",
                      cls: "bg-white/10",
                      txt: "text-slate-400",
                    }
                  : avail === "WIP"
                    ? {
                        text: "Work in progress",
                        cls: "bg-sky-500/15",
                        txt: "text-sky-400",
                      }
                    : {
                        text: "Coming soon",
                        cls: "bg-amber-500/15",
                        txt: "text-amber-400",
                      };
                const markLine = gone
                  ? " · this car does not have this mode"
                  : avail === "WIP"
                    ? " · work in progress on this car"
                    : " · coming soon on this car";
                return (
                  <Pressable
                    key={m.id}
                    onPress={() => {
                      if (locked || gone) return;
                      feedbackTap();
                      onSelect(m);
                      closeDropdown();
                    }}
                    disabled={locked || gone}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: locked || gone }}
                    className={`mt-0.5 flex-row items-center justify-between rounded-lg px-2 py-1 ${
                      isActive
                        ? "bg-navy"
                        : notLive
                          ? "border border-white/5 bg-white/[0.02] opacity-60"
                          : "border border-white/10 bg-white/5"
                    }`}
                  >
                    <View className="min-w-0 flex-1 pr-1.5">
                      <View className="flex-row items-center gap-1.5">
                        <Text
                          className={`text-[11px] font-bold ${isActive ? "text-white" : notLive ? "text-slate-500" : "text-slate-300"}`}
                          numberOfLines={1}
                        >
                          {MODE_NAMES[m.token] ?? m.name.split("·")[0].trim()}
                        </Text>
                        {notLive && !isActive && (
                          <View
                            className={`rounded-full px-1.5 py-0.5 ${badge.cls}`}
                          >
                            <Text
                              className={`text-[8px] font-black uppercase tracking-wide ${badge.txt}`}
                            >
                              {badge.text}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text
                        className={`text-[9px] ${isActive ? "text-white/70" : "text-slate-400"}`}
                        numberOfLines={1}
                      >
                        {m.token}
                        {notLive ? markLine : ` · ${m.transport.join(" / ")}`}
                      </Text>
                    </View>
                    {isActive && (
                      <Feather name="check" size={12} color="#fff" />
                    )}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
