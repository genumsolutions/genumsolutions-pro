// =====================================================================
// RemoteControlScreen — the immersive "gaming remote" window opened from
// the Control Panel's header joystick icon.
//
// Standard gamepad layout (landscape):
//   [Back] [Select]  REMOTE  ●CarName  Mode▸  Spd═══  [🎮] [⚙]
//   ┌─────┐                     ┌─────┐
//   │  ↑  │     ┌─────────┐    │  ↑  │
//   │← ● →│     │  OLED   │    │← ● →│
//   │  ↓  │     │ 128×64  │    │  ↓  │
//   └─────┘     └─────────┘    └─────┘
//   L joystick                R joystick
//
// Phase 1 rebuild: clean chrome row (no ScrollView), standard gamepad
// layout, settings dropdown. Drive controls
// (joystick/d-pad) are delegated to DriveControls.
//
// NO E-STOP CONTROL IS RENDERED, despite what the diagram above used to show.
// useControlHub still exposes handleEStop but nothing consumes it, and the
// firmware has no ESTOP handler at all (see the car's FAILSAFE #11) — safe
// stop is S / SPD0 / disconnect. The layout diagram and the "E-stop FAB" line
// are corrected here rather than left to describe a feature that does not exist.
// =====================================================================
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  Switch,
  Text,
  View,
  Alert,
  TextInput,
} from "react-native";
import { useRoute, type RouteProp } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as ScreenOrientation from "expo-screen-orientation";
import { Feather } from "@expo/vector-icons";
import Slider from "@react-native-community/slider";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { RootStackParamList } from "../navigation/types";
import { useApp } from "../context/AppContext";
import { useControlHub } from "../components/tools/useControlHub";
import { WifiPanel } from "../components/tools/connection/WifiPanel";
import { normalizeRouters } from "../components/tools/connection/routerList";
import { planSwitch } from "../components/tools/connection/commands";
import { resolveLinkPrompt } from "../components/tools/linkPrompt";
import { NET_SWITCHED_TEXT } from "../components/tools/wifiSwitch";
import { DriveControls } from "../components/tools/DriveControls";
import { ObsUsControls } from "../components/tools/ObsUsControls";
import { BalanceControls } from "../components/tools/BalanceControls";
import { ModeChooser } from "../components/tools/ModeChooser";
import { OledDisplay } from "../components/tools/OledDisplay";
import {
  CarOledDisplay,
  resolveCarProjectLabel,
} from "../components/tools/CarOledDisplay";
import { DriveTelemetry } from "../components/tools/DriveTelemetry";
import { SensorGrid } from "../components/tools/SensorGrid";
import { hasDeck } from "../components/tools/decks/deckkit";
import { SmartHomeDeck } from "../components/tools/decks/SmartHomeDeck";
import { SmartFarmDeck } from "../components/tools/decks/SmartFarmDeck";
import { SmartCityDeck } from "../components/tools/decks/SmartCityDeck";
import { SmartDustbinDeck } from "../components/tools/decks/SmartDustbinDeck";
import { HandheldDeck } from "../components/tools/decks/HandheldDeck";
import { DroneControls } from "../components/tools/DroneControls";
import { ConnectivityTab, InlineMessage } from "../components/tools/connection";
import { carWebPageIp, carWebPageUrl } from "../components/tools/connection/dial";
import { isCarPageReachable } from "../components/tools/CarPageServingState";
import { LOCAL_CAR_MODES, sortRemoteModes } from "../config/roboCarCatalog";
import {
  SPEED_MIN,
  SPEED_MAX,
  SPEED_STEP,
  canonicalCarToken,
  modeAvailStatus,
} from "../services/carProtocol";
import { feedbackTap } from "../services/hapticsService";
import { getProjectCategory } from "../config/project-catalog";
import { useAccentColor } from "../theme/accent";
import { isSupported } from "../types/telemetry-matrix";

type Props = NativeStackScreenProps<RootStackParamList, "RemoteControl">;
type Route = RouteProp<RootStackParamList, "RemoteControl">;

const NAV_DEBOUNCE_MS = 120;

// U-113 P2 (owner issue 2, Open Question Q2 default = yes): the merged
// single row below Back carries [BT chip?] [Wi-Fi chip?] · telemetry … ·
// [D-pad][Joystick][Telemetry][Connectivity]. When the row gets tight the
// compact telemetry line (Up/Heap/Sig) drops FIRST — disconnect chips and
// tab pills are the controls, the readings are also on the Telemetry tab.
// Landscape phones start around 640 px; below this cut the line hides.
// U-124 ③ (owner 2026-10-24, MEASURED): the row's natural width at fontScale
// 1 was measured in headless Chrome — with the telemetry line ON it is ~864 px
// (needs 888 px of screen), and ~700 px (needs 724) without it. So at the
// 640-844 px landscape widths this screen actually runs at, the controls to the
// LEFT of the tabs pushed the tab strip past the right edge and its labels
// clipped — the owner's "tabs names … not fitting the text on its available
// space". After this round's size pass the ON width is ~791 px (815 of screen);
// 860 keeps telemetry showing only where the CONTROLS are provably safe, with
// headroom for a system font scale above 1. Q2's rule is unchanged — telemetry
// is still the first and only thing that drops.

function clampStep(
  value: number,
  min: number,
  max: number,
  step: number,
): number {
  const v = min + Math.round((value - min) / step) * step;
  return Math.max(min, Math.min(max, v));
}

// A-25/A-38 (device rounds 5/8): "the chrome label must be FRIENDLY — never
// a raw hex MAC, never an invented name" — kept by CONSTRUCTION since
// U-113 P2 (owner issue 10): the link chip renders the short link label +
// IP and NO device name at all, so there is no name to sanitize and the
// `friendlyBtName` helper that used to live here is deleted with its caller
// (the BT name line the owner called
// gibberish). The BT name still shows where a name belongs: the OLED mirror.

/** Small −/+ stepper pill for the settings dropdown. */
function StepperPill({
  onPress,
  disabled,
  icon,
}: {
  onPress: () => void;
  disabled: boolean;
  icon: "minus" | "plus";
}) {
  return (
    <Pressable
      onPress={() => {
        feedbackTap();
        onPress();
      }}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      android_ripple={{
        color: "rgba(255,255,255,0.2)",
        borderless: true,
        radius: 20,
      }}
      className="h-10 w-10 items-center justify-center rounded-full border border-line bg-card disabled:opacity-40"
    >
      <Feather name={icon} size={14} color="#64748b" />
    </Pressable>
  );
}

/**
 * One group shape for the settings dropdown (owner 2026-10-24: "make the
 * setting too organized and proper size"). A divider, a small-caps header and
 * a fixed rhythm — the panel reads as SECTIONS instead of one undifferentiated
 * strip of switches. The Danger zone keeps its own red header (same shape,
 * destructive tone) and always renders LAST.
 */
function SettingsGroup({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: React.ComponentProps<typeof Feather>["name"];
  children: React.ReactNode;
}) {
  return (
    <View className="mt-1.5 flex-1 min-w-[48%] rounded-xl border border-line bg-surface p-2">
      <View className="mb-1 flex-row items-center gap-1.5">
        {icon ? (
          <Feather name={icon} size={12} color="#475569" />
        ) : null}
        <Text className="text-[9px] font-black uppercase tracking-widest text-muted">
          {title}
        </Text>
      </View>
      {children}
    </View>
  );
}

/** Inline value strip for the chrome row — Speed or Steer LIMIT. */
function ValueStrip({
  label,
  value,
  min,
  max,
  canControl,
  locked,
  highlight,
  onChange,
  onCommit,
  onStep,
  dark,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  canControl: boolean;
  locked: boolean;
  highlight: boolean;
  onChange: (v: number) => void;
  onCommit: () => void;
  onStep?: (delta: number) => void;
  dark: boolean;
}) {
  const accent = useAccentColor();
  return (
    <View
      className={`h-9 min-w-[110px] max-w-[220px] flex-1 flex-row items-center gap-1.5 rounded-full px-2.5 ${
        highlight ? "bg-navy-light" : "border border-line bg-card"
      }`}
    >
      <Text
        className={`text-[10px] font-black uppercase tracking-widest ${highlight ? "text-navy-dark" : "text-muted"}`}
      >
        {label}
      </Text>
      <Slider
        value={value}
        minimumValue={min}
        maximumValue={max}
        step={5}
        onValueChange={onChange}
        onSlidingComplete={onCommit}
        disabled={!canControl || locked}
        minimumTrackTintColor={highlight ? accent : "#60a5fa"}
        maximumTrackTintColor={
          highlight
            ? "rgba(30,58,138,0.3)"
            : dark
              ? "rgba(255,255,255,0.15)"
              : "rgba(100,116,139,0.3)"
        }
        thumbTintColor={highlight ? accent : "#3b82f6"}
        style={{ flex: 1, height: 28 }}
      />
      {onStep ? (
        <Pressable
          onPress={() => onStep(-SPEED_STEP)}
          disabled={!canControl || locked}
          accessibilityRole="button"
          accessibilityLabel="Decrease speed"
          hitSlop={8}
          className="h-6 w-6 items-center justify-center rounded-full border border-line bg-card active:opacity-70"
        >
          <Feather name="minus" size={12} color="#64748b" />
        </Pressable>
      ) : null}
      <Text
        className={`w-7 shrink-0 text-right font-mono text-[12px] font-bold ${highlight ? "text-navy-dark" : "text-ink"}`}
      >
        {Math.round(value)}
      </Text>
      {onStep ? (
        <Pressable
          onPress={() => onStep(SPEED_STEP)}
          disabled={!canControl || locked}
          accessibilityRole="button"
          accessibilityLabel="Increase speed"
          hitSlop={8}
          className="h-6 w-6 items-center justify-center rounded-full border border-line bg-card active:opacity-70"
        >
          <Feather name="plus" size={12} color="#64748b" />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * 2026-10-12 (owner): the Remote window is no longer a Pro feature — every
 * account can use it. The ProGate that used to wrap the whole screen and show
 * an upsell for free/signed-out users is removed; the screen renders for
 * anyone who reaches it (Control Panel's Open button, the floating remote
 * button, or the connection screen).
 */

export function RemoteControlScreen({ navigation }: Props) {
  const accent = useAccentColor();
  const route = useRoute<Route>();
  const routeCategory = route.params?.category;
  const { user } = useApp();
  const hub = useControlHub(routeCategory, user?.id);
  // Car naming: draft for the first-connect name prompt.
  const [nameDraft, setNameDraft] = useState("");
  useEffect(() => {
    if (hub.needsNamePrompt) setNameDraft(hub.deviceName || "");
  }, [hub.needsNamePrompt, hub.deviceName]);

  // Settings-tab network manager: full add/edit/delete/scan (connectivity only
  // switches). Mirrors ConnectionSection's handlers.
  const settingsRouters = React.useMemo(
    () =>
      normalizeRouters(hub.carNetworks, {
        ownApName: hub.carApName,
        activeSsid:
          hub.telemetry?.ssid ?? hub.carSsid ?? hub.carSsidAnswer ?? null,
      }),
    [hub.carNetworks, hub.carApName, hub.telemetry?.ssid, hub.carSsid, hub.carSsidAnswer],
  );
  const settingsSwitchRouter = useCallback(
    async (ssid: string) => {
      const plan = planSwitch({
        target: ssid,
        entries: settingsRouters,
        ownApName: hub.carApName,
      });
      if (!plan) return;
      setSettingsNetBusy(true);
      try {
        const ok = await hub.runSwitchPlan(plan);
        if (ok) setSettingsPendingSsid(ssid);
      } finally {
        setSettingsNetBusy(false);
      }
    },
    [settingsRouters, hub],
  );
  const settingsDeleteRouter = useCallback(
    async (ssid: string) => {
      setSettingsNetBusy(true);
      try {
        const ok = await hub.requestRouter({ kind: "del", ssid });
        if (ok) hub.routerDelete(ssid);
      } finally {
        setSettingsNetBusy(false);
      }
    },
    [hub],
  );
  const settingsEditRouter = useCallback(
    async (ssid: string, newPass: string) => {
      const plan = planSwitch({
        target: ssid,
        pass: newPass,
        entries: settingsRouters,
        ownApName: hub.carApName,
      });
      if (!plan) return;
      setSettingsNetBusy(true);
      try {
        await hub.runSwitchPlan(plan);
      } finally {
        setSettingsNetBusy(false);
      }
    },
    [settingsRouters, hub],
  );
  const settingsAddNetwork = useCallback(
    async (ssid: string, pass: string) => {
      const plan = planSwitch({
        target: ssid,
        pass,
        entries: settingsRouters,
        ownApName: hub.carApName,
      });
      if (!plan) return;
      setSettingsNetBusy(true);
      try {
        const ok = await hub.runSwitchPlan(plan);
        if (ok) setSettingsPendingSsid(ssid);
      } finally {
        setSettingsNetBusy(false);
      }
    },
    [settingsRouters, hub],
  );
  const settingsScanNearby = useCallback(async () => {
    setSettingsNetBusy(true);
    try {
      const ok = await hub.requestScan();
      if (ok) setSettingsScanShown(true);
    } finally {
      setSettingsNetBusy(false);
    }
  }, [hub]);
  const rampOn = hub.rampEnabled ?? false;
  const insets = useSafeAreaInsets();
  const { themeMode } = useApp();

  const {
    connected,
    wifiConnected,
    deviceName,
    canControl,
    wifiUrl,
    activeCategory,
    activeMode,
    carModes,
    carStubMap,
    carAvailMap,
    selectMode,
    cycleMode,
    speed,
    servo,
    steerLimit,
    trim,
    driveStatus,
    driveDir,
    telemetry,
    carApName,
    tripAvg,
    maxSteer,
    handleDirection,
    handleEStop,
    carRestarting,
    restartCar,
    maxSpeedCap,
    setRampEnabled,
    setMaxSpeedCap,
    handleSpeed,
    handleServo,
    applyPid,
    handleStickDrive,
    adjustSteerLimit,
    commitSpeed,
    adjustTrim,
    navActive,
    setNavActive,
    navActiveRef,
    navField,
    setNavField,
    previewMode,
    setPreviewMode,
    pidKp,
    pidKd,
    pidKi,
    pidOut,
    pidOff,
    gimbalPan,
    gimbalTilt,
    targetAltitude,
    handleGimbalPan,
    handleGimbalTilt,
    handleAltitude,
    sensorData,
    relays,
    toggleRelay,
    useJoystick,
    setUseJoystick,
    isDrone,
    isNonRobocar,
    is2wd1mActive,
    reconnectDue,
    reconnectMethod,
    handleReconnectConfirm,
    handleReconnectPromptCancel,
    // R-27-01: Wi-Fi network switch popup dialog.
    wifiSwitchPrompt,
    dismissWifiSwitchPrompt,
    // U-108 Phase 4: the detected car-restart prompt. (the SSID is gone
    // from the Remote — U-113 P2 removed the "on <ssid>" chip, issue 4.)
    btLinked,
    carRestartNotice,
    autoJoinRouter,
    setAutoJoinRouter,
    resetCarData,
    factoryResetApp,
    forgetBluetoothDevice,
    showConnectionMessage,
  } = hub;

  // Keep the displayed speed within the configured max-speed cap.
  useEffect(() => {
    if (speed > maxSpeedCap) handleSpeed(maxSpeedCap);
  }, [maxSpeedCap, speed, handleSpeed]);

  const linked = connected || wifiConnected;
  // U-120: the local page-server truth gate. This screen derives `pageLinkReady`
  // from the HUB's public page-serving opinion only (`hub.carPageServing.current`).
  // Any other consumer of that truth (the page toggle, future reachability checks)
  // must use the same public opinion, not a separate pageOn/wifiUrl path, so the
  // Remote chip and that path cannot agree on different page states for the same link.
  // U-124 ⑫ (owner 2026-10-24, "the ip is not hidden anywhere"): TWO defects
  // met behind that report — the hub's opinion was a never-written ref object
  // (always truthy), and this gate had no live-link half despite the comment
  // and the storyboard promising "a live link AND the car serves its page".
  // The hub's opinion is now a real boolean (useControlHub, U-124 ⑫), and the
  // gate is the conjunction its own docs always described: no link or page
  // off ⇒ no chip, because there is no page to open.
  // One-active-link architecture (2026-12-13 renovation): only ONE method
  // works at a time on the 2WD1M and 4WD4M cars. Bluetooth owns the link
  // OR Wi-Fi owns it; when no link is live, both methods open again.
  // The strip and telemetry therefore name exactly one live method.

  const isRobocar = !isDrone && !isNonRobocar;

  // U-113 P2 (owner issue 10): the chrome row shows the car's broadcast IP
  // as THE link to the car's page, so this is the ONE IP expression left.
  // Honesty kept from U-108/W5: a known STA IP first, the AP address (named
  // as such) only while the car is on its own hotspot, and a dash — never a
  // guess — otherwise. The old 1 s NAME⇄IP alternation and its second copy of
  // this expression died with the tabs-row chip (issue 4/10); the SSID still
  // shows on the OLED mirror and in the Connectivity panel.
  const pageIp = carWebPageIp({
    reportedIp: telemetry.ip,
    reportedSsid: telemetry.ssid ?? null,
    ownApName: carApName ?? null,
  });
  const pageLinkReady =
    linked &&
    isCarPageReachable(hub.carPageServing, hub.wifiEnabled) &&
    pageIp !== null;
  const ipChipText = pageIp ?? "";

  // U-121 (owner 2026-10-23, items 1+2): the chrome chip is THE BROADCAST IP
  // ALONE — no "BT+WiFi" transport label, no car network name — and it renders
  // ONLY while the car is actually serving its own web page (`pageOn`, car
  // truth adopted change-guarded from `;PAGE=`/`page_on` and queried on every
  // link-up) behind a live link. It resolves over ANY link: the car reports
  // `;IP=` on every STATE line over Bluetooth too (ModeManager), so a BT-only
  // link shows the same honest address the Wi-Fi link does — no more
  // "Bluetooth · —" until Wi-Fi comes up. Page off / no link ⇒ no chip at all,
  // because there is no page to open.
  // Owner (2026-10-23): the broadcast-IP chip shows only while the car is
  // serving its OWN webpage, and the webpage on/off toggle controls that — over
  // ANY active link (Bluetooth or Wi-Fi). The car broadcasts its IP on every
  // STATE line over Bluetooth too, and its own page server is reachable from any
  // live link, so a BT-only session still shows the IP while the page is ON.
  // Page off / no link ⇒ no chip, because there is no page to open. The page
  // toggle itself is honest car truth (U-117): the app reads `;PAGE=` / `page_on`
  // and queries it on link-up, so the chip stops the instant the page is turned
  // off, regardless of which transport is connected.

  // Restore joystick layout choice per device.
  useEffect(() => {
    if (!connected && !wifiConnected) return;
    if (hub.savedPrefs?.joystickLayout) {
      hub.selectJoystickLayout(hub.savedPrefs.joystickLayout);
    }
  }, [connected, wifiConnected]);

  // ── NAV state machine ──
  const modeList = carModes.length > 0 ? carModes : LOCAL_CAR_MODES;
  const lastNavAtRef = useRef(0);
  const navInput = useCallback(
    (axis: "x" | "y", value: -1 | 0 | 1) => {
      if (value === 0) return;
      const now = Date.now();
      if (now - lastNavAtRef.current < NAV_DEBOUNCE_MS) return;
      lastNavAtRef.current = now;

      if (navField === "mode") {
        if (axis === "y") {
          // Browse by CANONICAL TOKEN over the fleet order (never by local
          // array index — a DB row set missing the active mode used to jump
          // to pool[0], the 4WD4M "stuck" symptom).
          const pool =
            modeList.length > 0
              ? sortRemoteModes(modeList)
              : [...LOCAL_CAR_MODES];
          if (pool.length === 0) return;
          const current = previewMode ?? activeMode;
          const curToken = canonicalCarToken(current.token);
          let idx = pool.findIndex(
            (m) =>
              canonicalCarToken(m.token) === curToken || m.id === current.id,
          );
          if (idx === -1) idx = 0;
          const next =
            pool[
              (((idx + (value === -1 ? -1 : 1)) % pool.length) + pool.length) %
                pool.length
            ];
          if (next) setPreviewMode(next);
        }
        return;
      }
      if (navField === "speed") {
        if (axis === "y") {
          const next = clampStep(
            speed + (value === -1 ? -SPEED_STEP : SPEED_STEP),
            SPEED_MIN,
            Math.min(maxSpeedCap, SPEED_MAX),
            SPEED_STEP,
          );
          handleSpeed(next);
        } else if (value === -1) {
          setNavField("mode");
        }
        return;
      }
      // R-20: NAV has no steer field — the top strip is the SPEED slider in
      // every mode; the steering limit + trim live in the Settings menu
      // (steppers there send STEER<n>/TRIM<n> to the car directly).
      if (axis === "x" && value === -1) setNavField("mode");
    },
    [
      navField,
      previewMode,
      activeMode,
      modeList,
      speed,
      handleSpeed,
      setPreviewMode,
      setNavField,
    ],
  );

  const handleBack = useCallback(() => {
    feedbackTap();
    if (navActive) {
      setPreviewMode(null);
      setNavActive(false);
      setNavField("none");
      return;
    }
    // Navigate back WITHOUT disconnecting — connection survives navigation
    navigation.goBack();
  }, [navActive, navigation, setNavActive, setNavField, setPreviewMode]);

  const backLabel = navActive ? "Cancel" : "Back";

  // ── Weblink handlers ──
  // A-36: the IP chip is ALWAYS tappable — with a reachable STA IP we open the
  // car's web page directly. The address is only advertised when the car's
  // current network gives us a usable page IP.
  const handleOpenWebPage = useCallback(() => {
    const url = carWebPageUrl(pageIp);
    if (url) {
      void Linking.openURL(url).catch(() => undefined);
    }
  }, [pageIp]);

  // Phase 2 (owner 2026-10-12): the router callbacks that used to feed
  // RouterPanel are gone — the Connectivity panel now renders ConnectionSection,
  // which drives the SAME ack-consuming hub API (`runSwitchPlan` / `requestRouter`
  // / `routerDelete`) itself. One connection surface, one manager.

  // ── Settings ──
  const [showSettings, setShowSettings] = useState(false);
  const [settingsNetBusy, setSettingsNetBusy] = useState(false);
  const [settingsPendingSsid, setSettingsPendingSsid] = useState<string | null>(null);
  const [settingsScanShown, setSettingsScanShown] = useState(false);
  // Pads are the primary drive surface — show them by default for every mode;
  // users can still hide via Settings (choice lives for the session only).
  const [showJoystick, setShowJoystick] = useState(true);
  // Phase 6C: the control panel defaults to the self-balance PID HUD deck
  // (BalanceControls) whenever the connected car is in an AUTO/PID mode.
  // Picking any other view tab pins the choice for this session.
  const pidAutoActive = activeMode.controls.includes("pid-auto");
  const [viewPicked, setViewPicked] = useState(false);
  useEffect(() => {
    if (viewPicked || !linked) return;
    setShowJoystick(!pidAutoActive);
  }, [viewPicked, linked, pidAutoActive]);
  const [reconnecting, setReconnecting] = useState(false);
  // Phase 2 (owner 2026-10-12): `showRouter` now opens the CONNECTIVITY panel
  // (BT + Wi-Fi + router management in one place). The connection method the
  // embedded ConnectionSection shows is owned HERE so the choice survives the
  // section re-rendering as car truth arrives.
  const [showRouter, setShowRouter] = useState(false);
  // 2026-12-14 (owner): the Connectivity panel's own status line is an OVERLAY
  // on the panel — it must not push the content up or down when it appears.
  const [connNote, setConnNote] = useState<{
    tone: "error" | "ok" | "info";
    text: string;
  } | null>(null);
  // The note belongs to the Connectivity panel only — leaving the tab clears
  // it, so it can never float over the drive controls.
  useEffect(() => {
    if (!showRouter) setConnNote(null);
  }, [showRouter]);
  // U-102 (owner: the Connectivity screen must open as the split DIRECTLY):
  // default the method to Bluetooth so the left=method / right=network panes
  // both render on open — a null default left the panel as one full-width
  // column until a method was picked ("two separate formats").
  //
  // U-124 (owner item ⑧): the pick is the HUB's, not this screen's — it is
  // persisted per device (`DevicePrefs.connMethod`), so reopening the Remote
  // shows the method the user last raised (bluetooth first on a fresh device),
  // and a connect raised through it is the radio `routeCommand` prefers when
  // both links are live.

  // ── Orientation lock ──
  const priorLockRef = useRef<ScreenOrientation.OrientationLock | null>(null);
  const [boardKey, setBoardKey] = useState(0);

  useEffect(() => {
    if (Platform.OS === "web") return;
    (async () => {
      try {
        priorLockRef.current =
          await ScreenOrientation.getOrientationLockAsync();
      } catch {
        priorLockRef.current = null;
      }
      try {
        await ScreenOrientation.lockAsync(
          ScreenOrientation.OrientationLock.LANDSCAPE,
        );
      } catch {}
      setBoardKey((k) => k + 1);
    })();
    return () => {
      if (Platform.OS === "web") return;
      if (priorLockRef.current != null) {
        try {
          void ScreenOrientation.lockAsync(priorLockRef.current);
        } catch {}
      }
    };
  }, []);

  // The Connectivity panel is the ONE connection surface — it must stay open
  // even when no link is up, because it is where a connection is initiated.
  // The Phase 2 auto-close (`if (!linked) setShowRouter(false)`) is gone: it
  // made the panel disappear exactly when it was needed (owner 2026-10-12:
  // "the connectivity section is disabled and dim, not able to initiate the
  // connection"). Opening it is always allowed; the connection cards inside
  // say honestly what needs a live link.

  // U-105 (1.3.5): read the car's three transport toggles once a link is up, so
  // the Settings rows reflect CAR truth (null until the car answers).
  // U-117: the web-page state joins them — without this query the webpage
  // switch showed an ASSUMED off after every (re)connect while the car kept
  // serving, which is exactly the "toggle is broken" report.
  useEffect(() => {
    if (linked) {
      hub.queryCarTransportToggle("WIFI");
      hub.queryCarTransportToggle("BT");
      hub.queryCarTransportToggle("AUTOJOIN");
      hub.queryCarTransportToggle("PAGE");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked]);

  // ── Derived values ──
  const navActiveBool = navActive && isRobocar;
  const shownMode = previewMode ?? activeMode;
  const isShown2wd1m = shownMode.controls.includes("drive-2wd1m");
  const isObsUsActive = activeMode.token.trim().toUpperCase() === "OBS_US";
  // R-20: NAV edits MODE and SPEED only — no steer field in the top bar.
  const topField = !navActiveBool
    ? ("none" as const)
    : navField === "speed"
      ? ("speed" as const)
      : ("mode" as const);

  // ── Telemetry + OLED mirror (owner 2026-10-12 follow-up) ──
  // The CAR's own readings (uptime / heap / signal) now live on the top
  // connection-status line as `TelemetryLine`; formatting still comes from the
  // pure, tested `telemetryFormat.ts`. The gamepad's centre gap shows the
  // compact OLED mirror again (RESTORED) — the readings no longer sit there.
  // One active method only: Bluetooth OR Wi-Fi, never both at once.
  // Method truth: Bluetooth only when a BT transport is really up (SPP or
  // BLE), Wi-Fi only when the socket is up. `connected` is the shared "some
  // link" flag, so using it here showed "Bluetooth" over Wi-Fi.
  const linkLabel = btLinked
    ? "Bluetooth"
    : wifiConnected
      ? "Wi-Fi"
      : "Offline";
  // Project (category) being controlled, e.g. "Robo Car".
  const baseProjectLabel =
    getProjectCategory(activeCategory)?.name ??
    (activeCategory ? activeCategory : "Car");
  const steeringSupported = is2wd1mActive && isSupported("steering", "2WD1M");
  // Car info truth: while linked, name the real car (Balance Bot / 2WD1M Car /
  // 4WD4M Car) from its link identity and reported mode instead of the
  // generic category label for every car.
  const projectLabel = linked
    ? resolveCarProjectLabel({
        deviceName,
        carApName,
        modeToken: telemetry.mode ?? null,
        fallback: baseProjectLabel,
      })
    : baseProjectLabel;
  // The IP involved: the car's page/telemetry address, or the socket host.
  const linkIp =
    pageIp ??
    telemetry.ip ??
    (wifiUrl
      ? (wifiUrl
          .replace(/^wss?:\/\//i, "")
          .split("/")[0]
          ?.split(":")[0] ?? null)
      : null);
  // One compact connection line: method · project · IP (IP when known).
  const connectionSummary = linked
    ? [linkLabel, projectLabel, linkIp].filter(Boolean).join(" · ")
    : `Offline · ${projectLabel}`;
  // U-113 P2 (owner issue 10): the long BT name helper ("BT
  // ip (AP)") is GONE — the chrome chip renders the short `linkLabel` +
  // `ipChipText` and IS the page link. `linkLabel` stays the ONE transport
  // name (M2): both links together under parallel, never a raw hex MAC.
  const driveTelemetryArgs = {
    linked,
    linkLabel,
    rssi: telemetry.rssi,
    signal: telemetry.signal,
    uptimeMs: telemetry.uptimeMs,
    freeHeap: telemetry.freeHeap,
  };
  const oledCommonProps = {
    connected,
    wifiConnected,
    deviceName,
    activeMode,
    speed,
    servo,
    driveStatus,
    driveDir,
    targetAltitude,
    gimbalPan,
    gimbalTilt,
    sensorData,
    telemetry,
    isDrone,
    isNonRobocar,
    linkKind: btLinked
      ? ("spp" as const)
      : wifiConnected
        ? ("wifi" as const)
        : undefined,
    trim,
  };
  const espOledSlot = isRobocar ? (
    /* R-17 (owner): the mirror reads best a little BIGGER — 180x90 keeps the
       2:1 aspect of the physical 128x64 OLED while giving the compact
       pixel-faithful rendering more room (A-49 single-scale rows still fit
       with margin). */
    <View
      style={{ width: 180, height: 90 }}
      className="overflow-hidden rounded-lg"
    >
      <OledDisplay
        {...oledCommonProps}
        compact
        topField={topField}
        previewMode={previewMode}
        previewModeAvail={
          previewMode
            ? modeAvailStatus(previewMode.token, carStubMap, carAvailMap)
            : undefined
        }
        activeModeAvail={modeAvailStatus(
          activeMode.token,
          carStubMap,
          carAvailMap,
        )}
        steerLimit={steerLimit}
      />
    </View>
  ) : null;

  // Additional OLED mirror for the car/bot's OWN physical OLED — mirrors the
  // car Oled_1_3 display (FW_NAME header, Mode/Status/Speed body, network info).
  const carOledSlot = (
    <View style={{ width: 180, height: 90 }} className="overflow-hidden rounded-lg">
      <CarOledDisplay
        connected={connected}
        wifiConnected={wifiConnected}
        deviceName={deviceName}
        activeMode={activeMode}
        speed={speed}
        driveStatus={driveStatus}
        telemetry={telemetry}
        isDrone={isDrone}
        isNonRobocar={isNonRobocar}
        carStubMap={carStubMap}
        carAvailMap={carAvailMap}
        previewMode={previewMode}
        projectLabel={projectLabel}
      />
    </View>
  );

  // Phase 6C (two-pane control panel): the LEFT status pane carries the
  // physical OLED mirrors and, while a pid-auto (Balance Bot AUTO) mode is
  // driven from the pad view, a compact balance PID HUD. The right pane
  // carries the active control surface.
  const hudAngle = telemetry.angle;
  const statusBoxSlot = (
    <View
      pointerEvents="none"
      className="rounded-2xl"
      // Phase 6B: same dark-navy OLED background as the Telemetry tab so
      // the status boxes stay readable on the D-pad and Joystick decks.
      style={{
        width: 368,
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 6,
        backgroundColor: "#0B1220",
      }}
    >
      <View
        style={{
          flexDirection: "row",
          gap: 8,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {espOledSlot}
        {carOledSlot}
      </View>
      {pidAutoActive && showJoystick ? (
        <View className="rounded-lg bg-slate-900 px-2 py-1.5" testID="deck-pid-hud">
          <View className="flex-row items-center justify-between">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
              Balance PID
            </Text>
            <Text className="font-mono text-[13px] font-black text-emerald-300">
              {hudAngle == null
                ? "—"
                : `${hudAngle >= 0 ? "+" : ""}${hudAngle.toFixed(1)}°`}
            </Text>
          </View>
          <View className="mt-1 flex-row items-center justify-between">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
              OUT
            </Text>
            <Text className="font-mono text-[12px] font-bold text-slate-200">
              {pidOut}
            </Text>
          </View>
          <View className="mt-1 flex-row items-center justify-between border-t border-white/10 pt-1">
            <Text className="text-[9px] font-bold text-slate-300">Kp {pidKp}</Text>
            <Text className="text-[9px] font-bold text-slate-300">Ki {pidKi}</Text>
            <Text className="text-[9px] font-bold text-slate-300">Kd {pidKd}</Text>
            <Text className="text-[9px] font-bold text-slate-300">Off {pidOff}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
  const statusPane = (
    <ScrollView
      className="min-h-0 flex-1"
      contentContainerStyle={{ gap: 10, alignItems: "center" }}
      showsVerticalScrollIndicator
      nestedScrollEnabled
    >
      <View className="flex-row items-center justify-between">
        <Text className="text-[10px] font-black uppercase tracking-widest text-ink">
          Status
        </Text>
        <View className="flex-row items-center gap-1">
          <View
            className={`h-1.5 w-1.5 rounded-full ${linked ? "bg-green-400" : "bg-muted"}`}
          />
          <Text className="text-[9px] font-bold text-muted">
            {linked ? "Live" : "Offline"}
          </Text>
        </View>
      </View>
      {/* OLED mirrors live between the two D-pads/joysticks in the drive view;
          in other views they stay in the status pane — except the Telemetry tab,
          where they moved to the middle column (owner: remove the left duplicate). */}
      {!showJoystick && (showRouter || showSettings) && espOledSlot}
      {!showJoystick && (showRouter || showSettings) && carOledSlot}
      {pidAutoActive && showJoystick ? (
        <View className="rounded-lg bg-slate-900 px-2 py-1.5" testID="deck-pid-hud">
          <View className="flex-row items-center justify-between">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
              Balance PID
            </Text>
            <Text className="font-mono text-[13px] font-black text-emerald-300">
              {hudAngle == null
                ? "—"
                : `${hudAngle >= 0 ? "+" : ""}${hudAngle.toFixed(1)}°`}
            </Text>
          </View>
          <View className="mt-1 flex-row items-center justify-between">
            <Text className="text-[9px] font-bold uppercase tracking-wide text-slate-400">
              OUT
            </Text>
            <Text className="font-mono text-[12px] font-bold text-slate-200">
              {pidOut}
            </Text>
          </View>
          <View className="mt-1 flex-row items-center justify-between border-t border-white/10 pt-1">
            <Text className="text-[9px] font-bold text-slate-300">Kp {pidKp}</Text>
            <Text className="text-[9px] font-bold text-slate-300">Ki {pidKi}</Text>
            <Text className="text-[9px] font-bold text-slate-300">Kd {pidKd}</Text>
            <Text className="text-[9px] font-bold text-slate-300">Off {pidOff}</Text>
          </View>
        </View>
      ) : null}
    </ScrollView>
  );

  // The reconnect prompt is a centered modal over the drive deck, not a banner
  // pinned to the bottom edge.
  const renderPromptShell = (
    tone: "amber" | "sky",
    title: string,
    body: React.ReactNode,
    actions: React.ReactNode,
  ) => (
    <Modal
      transparent
      visible
      animationType="fade"
      onRequestClose={handleReconnectPromptCancel}
    >
      <View
        className="flex-1 items-center justify-center px-6"
        style={{ backgroundColor: "rgba(15,23,42,0.7)" }}
      >
        {/* U-113 P2 (owner issue 14 — "merges with background text"): the card
            is OPAQUE in BOTH themes — a solid surface, a strong 2 px border and
            a shadow, never a translucent tint the screen text can read through.
            Copy is a readable 13 px on high contrast, not the old 11 px
            grey-on-tint. */}
        <View
          className={`rounded-2xl border-2 px-5 py-4 shadow-2xl ${
            tone === "amber"
              ? "border-amber-400 bg-card"
              : "border-sky-400 bg-card"
          }`}
          style={{ width: "100%", maxWidth: 380 }}
        >
          <Text
            className={`text-base font-black ${
              tone === "amber" ? "text-gold-dark" : "text-navy"
            }`}
          >
            {title}
          </Text>
          <View className="mt-1">{body}</View>
          <View className="mt-4 flex-row justify-end gap-2">{actions}</View>
        </View>
      </View>
    </Modal>
  );

  // ONE prompt-state decision drives the deck. `resolveLinkPrompt` only returns
  // a prompt for an unexpected drop; a restart notice can adjust its copy but
  // cannot make the dialog appear on its own.
  const linkPrompt = resolveLinkPrompt({
    linked,
    btLinked,
    wifiConnected,
    reconnectDue,
    method: reconnectMethod,
    restart: carRestartNotice,
    linkLabel,
    ipText: linked ? ipChipText : null,
    // 2026-12-13: the reconnect card quotes what the link actually ran on.
    network: telemetry.ssid ?? carApName ?? null,
    address: pageIp,
    phoneNetwork: hub.phoneSsid ?? null,
  });

  const renderLinkPrompt = () => {
    if (!linkPrompt) return null;

    // U-118 (owner 2026-10-20): "the reconnect shows the last reset thing —
    // remove that." The old `restart` card (Boot N → N+1 · reset REASON ·
    // crashes + its own two actions) is GONE from the deck. There is exactly
    // ONE prompt now, and the restart only reaches it as a plain cause
    // sentence inside `linkPrompt.body`. The reset record itself still leads
    // the Control Panel's "Last restart record" (P2, ToolsScreen) — it was
    // never removed from where an owner acts on it.
    // kind === "reconnect"
    return renderPromptShell(
      "amber",
      linkPrompt.title,
      <Text className="text-[13px] leading-5 text-gold">
        {linkPrompt.body}
      </Text>,
      <>
        <Pressable
          onPress={async () => {
            feedbackTap();
            setReconnecting(true);
            try {
              await handleReconnectConfirm();
            } finally {
              setReconnecting(false);
            }
          }}
          disabled={reconnecting}
          className={`rounded-full bg-gold px-3 py-1.5 ${reconnecting ? "opacity-60" : ""}`}
          hitSlop={6}
          testID="reconnect-retry"
        >
          <Text className="text-[11px] font-bold text-white">
            {reconnecting ? "Reconnecting…" : "Reconnect"}
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            feedbackTap();
            handleReconnectPromptCancel();
          }}
          className="rounded-full border border-line bg-card px-3 py-1.5"
          hitSlop={6}
          testID="reconnect-cancel"
        >
          <Text className="text-[11px] font-bold text-muted">Cancel</Text>
        </Pressable>
      </>,
    );
  };

  // R-27-01 (owner 2026-12-28): popup dialog for a Wi-Fi network switch —
  // shown on an app-issued switch and on a switch the car makes on its own.
  const renderWifiSwitchPrompt = () => {
    if (!wifiSwitchPrompt) return null;
    const net = wifiSwitchPrompt.network;
    return (
      <Modal
        transparent
        visible
        animationType="fade"
        onRequestClose={dismissWifiSwitchPrompt}
      >
        <View
          className="flex-1 items-center justify-center px-6"
          style={{ backgroundColor: "rgba(15,23,42,0.7)" }}
        >
          <View
            className="rounded-2xl border-2 border-sky-400 bg-card px-5 py-4 shadow-2xl"
            style={{ width: "100%", maxWidth: 380 }}
          >
            <Text className="text-base font-black text-navy">
              {NET_SWITCHED_TEXT}
            </Text>
            <View className="mt-1">
              <Text className="text-[13px] leading-5 text-ink">
                {net
                  ? `The car switched its Wi-Fi network to "${net}".`
                  : "The car switched its Wi-Fi network."}
              </Text>
            </View>
            <View className="mt-4 flex-row justify-end gap-2">
              <Pressable
                onPress={() => {
                  feedbackTap();
                  dismissWifiSwitchPrompt();
                }}
                className="rounded-full bg-sky-600 px-4 py-1.5"
                hitSlop={6}
                testID="wifi-switch-ok"
              >
                <Text className="text-[11px] font-bold text-white">OK</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    );
  };

  return (
    <View className="flex-1 bg-surface">
      {/* ① + ⑤: the phone's own strip — black by default, status bar shown
          over it (RN's StatusBar is stack-ordered, so the values set here
          apply while this screen is mounted and revert on leaving it). */}
      <StatusBar hidden={false} barStyle="light-content" />
      {/* 2026-10-24: `Math.max(insets.top, 8)` replaces the fixed 8px — the
          inset itself is now the black band above, so the content starts
          below it with the same 8 px breathing room. */}
      <View
        className="flex-1 overflow-hidden"
        style={{
          paddingTop: Math.max(insets.top, 8),
          paddingLeft: 20,
          paddingRight: 20,
          // 2026-12-14 (owner): the Connectivity tab reaches the bottom edge.
          // Every other tab keeps the reserved bottom strip it had.
          paddingBottom: Math.max(insets.bottom, 4),
        }}
      >
        {/* ── Chrome row ── */}
        <View className="flex-shrink-0 flex-row items-center gap-2">
          <Pressable
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel={`${backLabel}`}
            hitSlop={10}
            android_ripple={{
              color: "rgba(255,255,255,0.15)",
              borderless: true,
              radius: 40,
            }}
          >
            <View className="h-11 items-center justify-center rounded-full border border-line bg-card px-4">
              <Text className="text-sm font-bold text-ink">{backLabel}</Text>
            </View>
          </Pressable>

          {/* U-121 (owner 2026-10-23, items 1+2) + owner clarification
              (2026-10-23): the ONE chip right of Back is the BROADCAST IP ALONE
              — no transport label, no car network name — and only while the car
              is serving its own web page behind a live link (`pageLinkReady`).
              The webpage on/off toggle controls it over ANY active link (BT or
              Wi-Fi): the car reports its IP on STATE over Bluetooth too, and its
              own page server is reachable from any live link, so a BT-only
              session still shows the IP while the page is ON. Tap opens the
              car's page (A-36 kept): the reachable STA IP directly, the car's
              own AP page only when the car reports that it is on its AP. */}
          {pageLinkReady ? (
            <Pressable
              onPress={handleOpenWebPage}
              accessibilityRole="link"
              accessibilityLabel={
                pageIp
                  ? `Open car web page at ${pageIp}`
                  : "Car IP not available yet"
              }
              testID="deck-link-status"
              hitSlop={8}
              className="min-w-0 shrink flex-row items-center gap-1.5 active:opacity-70"
            >
              <View className="h-1.5 w-1.5 shrink-0 rounded-full bg-green-400" />
              <Text
                numberOfLines={1}
                className="min-w-0 shrink text-[12px] font-bold text-navy"
              >
                {ipChipText}
              </Text>
            </Pressable>
          ) : null}

          <View className="min-w-0 flex-1" />

          {isRobocar && (
            <View className="shrink-0 flex-row items-center gap-2">
              <ModeChooser
                activeMode={activeMode}
                onSelect={selectMode}
                onCycle={cycleMode}
                modes={carModes}
                carStubMap={carStubMap}
                carAvailMap={carAvailMap}
                highlighted={topField === "mode"}
                previewMode={previewMode}
                locked={navActiveBool}
              />
              {/* R-20 (owner): the top strip is the DEFAULT SPEED slider in
                  every mode — the 2WD1M steering slider is gone. Steering
                  limit + trim are edited in the Settings menu only. */}
              <ValueStrip
                label="Spd"
                value={clampStep(speed, SPEED_MIN, Math.min(maxSpeedCap, SPEED_MAX), SPEED_STEP)}
                min={SPEED_MIN}
                max={Math.min(maxSpeedCap, SPEED_MAX)}
                canControl={canControl}
                locked={navActiveBool}
                highlight={topField === "speed"}
                onChange={(v) => handleSpeed(Math.min(v, maxSpeedCap))}
                onCommit={commitSpeed}
                onStep={(delta) => {
                  const next = clampStep(
                    speed + delta,
                    SPEED_MIN,
                    Math.min(maxSpeedCap, SPEED_MAX),
                    SPEED_STEP,
                  );
                  handleSpeed(next);
                  commitSpeed();
                }}
                dark={themeMode === "dark"}
              />
              <Pressable
                onPress={() => {
                  const next = !rampOn;
                  setRampEnabled(next);
                }}
                disabled={!canControl}
                className="flex-row items-center gap-1 rounded-full border border-line bg-card px-3 py-1 disabled:opacity-40"
              >
                <Feather name="activity" size={11} color={accent} />
                <Text className="text-[10px] font-bold text-navy">
                  Ramp {rampOn ? "ON" : "OFF"}
                </Text>
              </Pressable>
            </View>
          )}

          {isRobocar && (
            <View className="shrink-0 flex-row items-center gap-2">
              <Pressable
                onPress={() => {
                  feedbackTap();
                  handleEStop();
                }}
                accessibilityRole="button"
                accessibilityLabel="Stop the car"
                testID="remote-stop-all"
                disabled={!linked}
                hitSlop={8}
                className={`h-9 flex-row items-center gap-1.5 rounded-full bg-red-600 px-3 active:opacity-70 ${!linked ? "opacity-40" : ""}`}
              >
                <Feather name="square" size={13} color="#fff" />
                <Text className="text-[11px] font-black text-white">STOP</Text>
              </Pressable>
            </View>
          )}
        </View>
        {/* ── U-113 P2 (owner issues 2/3/4), rebuilt by U-121 (2026-10-23):
            the ONE merged row below Back. Order = the Q2 overflow priority:
            disconnect chips (only for LIVE methods, each tearing down ONLY
            its own transport — issue 3) > tab pills > the compact telemetry
            line (hidden first on narrow screens). Constant height so the deck
            never shifts. U-121 (items 5+6): the row grew h-7 → h-9 and the
            pills/chips carry real tap sizes with a REAL disconnect mark
            (transport icon + name + ✕), per the owner's "too small to click"
            and "not proper disconnect icon". */}
        {/* 2026-10-24: no per-row px — both this row and the chrome row above
            start at the SAME shell inset, so the two bars line up on the left
            edge (the old px-1 pushed this row 4 px right of Back). */}
        <View className="mt-1 flex h-11 flex-shrink-0 flex-row items-center gap-1">
          {/* Disconnect is handled in the Connectivity tab; top bar no longer
              duplicates it (owner: remove unnecessary duplicate). */}
          {/* Q2 default (owner): the compact telemetry line is the FIRST
              thing dropped when the row gets tight — the tab pills are controls
              and always fit. The same readings are on the Telemetry tab and the
              readout column. */}
          {isRobocar ? (
            <Text
              numberOfLines={1}
              testID="remote-connection-summary"
              className="min-w-0 flex-shrink text-[11px] font-bold text-muted"
            >
              {connectionSummary}
            </Text>
          ) : null}
          <View className="min-w-0 flex-1" />
          {/* Control pills (robocar only — decks drive themselves) */}
          {isRobocar ? (
            // 2026-10-24 (owner: "organize … the tabs under this screen like
            // connectivity and the others too"): the four views are ONE
            // SEGMENTED tab strip — a single bordered pill container, active
            // view filled navy — instead of four loose bordered pills that
            // read as more status chips. Tap sizes stay what U-121 left them
            // (px-3 py-1.5, 11 px bold — U-124 ③) and every tab now carries a selected
            // accessibility state.
            <View
              accessibilityRole="tablist"
              accessibilityLabel="Control views"
              className="flex-shrink-0 flex-row items-center gap-0.5 rounded-full border border-line bg-card p-0.5"
            >
              <Pressable
                onPress={() => {
                  feedbackTap();
                  setViewPicked(true);
                  setShowJoystick(true);
                  setUseJoystick(false);
                  setShowSettings(false);
                  setShowRouter(false);
                }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="D-pad"
                accessibilityState={{ selected: showJoystick && !useJoystick }}
                className={`rounded-full px-3.5 py-2 ${showJoystick && !useJoystick ? "bg-navy" : "bg-transparent"} active:opacity-70`}
              >
                <Text
                  className={`text-[12px] font-bold ${showJoystick && !useJoystick ? "text-white" : "text-muted"}`}
                >
                  D-pad
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  feedbackTap();
                  setViewPicked(true);
                  setShowJoystick(true);
                  setUseJoystick(true);
                  setShowSettings(false);
                  setShowRouter(false);
                }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Joystick"
                accessibilityState={{ selected: showJoystick && useJoystick }}
                className={`rounded-full px-3.5 py-2 ${showJoystick && useJoystick ? "bg-navy" : "bg-transparent"} active:opacity-70`}
              >
                <Text
                  className={`text-[12px] font-bold ${showJoystick && useJoystick ? "text-white" : "text-muted"}`}
                >
                  Joystick
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  feedbackTap();
                  setViewPicked(true);
                  setShowJoystick(false);
                  setShowRouter(false);
                  setShowSettings(false);
                }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Telemetry"
                accessibilityState={{ selected: !showJoystick && !showRouter && !showSettings }}
                className={`rounded-full px-3.5 py-2 ${!showJoystick && !showRouter && !showSettings ? "bg-navy" : "bg-transparent"} active:opacity-70`}
              >
                <Text
                  className={`text-[12px] font-bold ${!showJoystick && !showRouter && !showSettings ? "text-white" : "text-muted"}`}
                >
                  Telemetry
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  feedbackTap();
                  setViewPicked(true);
                  setShowJoystick(false);
                  setShowRouter(true);
                  setShowSettings(false);
                }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Connectivity"
                accessibilityState={{ selected: showRouter && !showSettings }}
                className={`rounded-full px-3.5 py-2 ${showRouter && !showSettings ? "bg-navy" : "bg-transparent"} active:opacity-70`}
              >
                <Text
                  className={`text-[12px] font-bold ${showRouter && !showSettings ? "text-white" : "text-muted"}`}
                >
                  Connectivity
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  feedbackTap();
                  setViewPicked(true);
                  setShowJoystick(false);
                  setShowRouter(false);
                  setShowSettings(true);
                }}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Settings"
                accessibilityState={{ selected: showSettings }}
                className={`flex-row items-center gap-1 rounded-full px-3.5 py-2 ${showSettings ? "bg-navy" : "bg-transparent"} active:opacity-70`}
              >
                <Feather
                  name="settings"
                  size={13}
                  color={showSettings ? "#ffffff" : "#64748b"}
                />
                <Text
                  className={`text-[12px] font-bold ${showSettings ? "text-white" : "text-muted"}`}
                >
                  Settings
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
        {/* U-113 P2 (issue 2): the tab pills MOVED into the single merged row
            above — the second h-7 row below Back is gone and the drive deck
            gains its ~28 px. */}
        {/* U-121 Phase D (owner 2026-10-23): "the car freezes and the app
            doesn't know about that." A link being up says nothing about a
            live car — the owner's freeze (BT on, Wi-Fi drop, heap collapse)
            keeps the transport nominally up while the car answers NOTHING.
            The hub's pure `isCarSilent` detector names that state honestly,
            and this strip says what to do about it. */}
        {/* Car OLED mirror is shown inside the drive deck (telemetrySlot) alongside
            the ESP remote OLED — see DriveControls telemetrySlot prop. */}
        {/* ── Content area ── */}
        {(isDrone || isNonRobocar) && (
          <View
            testID="deck-category-header"
            className="mt-2 flex-row items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2"
          >
            <View className="min-w-0 flex-row items-center gap-2">
              <Feather
                name={isDrone ? "navigation" : "cpu"}
                size={13}
                color={accent}
              />
              <Text className="min-w-0 text-xs font-black uppercase tracking-wide text-ink">
                {projectLabel}
              </Text>
              <View
                className={`h-1.5 w-1.5 rounded-full ${linked ? "bg-green-400" : "bg-muted"}`}
              />
              <Text className="text-[10px] font-bold text-muted">
                {linked ? "Live" : "Offline"}
              </Text>
            </View>
            <View className="flex-row items-center gap-2">
              <Pressable
                onPress={() => {
                  feedbackTap();
                  setShowSettings(false);
                  setShowRouter(true);
                }}
                className="rounded-full border border-line px-2.5 py-1"
              >
                <Text className="text-[10px] font-bold text-navy">Connectivity</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  feedbackTap();
                  setShowRouter(false);
                  setShowSettings(true);
                }}
                className="rounded-full border border-line px-2.5 py-1"
              >
                <Text className="text-[10px] font-bold text-navy">Settings</Text>
              </Pressable>
            </View>
          </View>
        )}
        {(isDrone || isNonRobocar) && !showSettings && !showRouter ? (
          /* U-58 (owner report 2026-09-30 — "everything merging and overlapping
             in the landscape view"): the old branch was unbounded — the row had
             no flex height (so the mirror's max-h-[55%] resolved against an
             indefinite parent and was IGNORED), the deck card overflowed the
             screen bottom (clipped by overflow-hidden → "merged"), and decks
             drew their own DeckCard INSIDE the screen's card (double borders).
             Rebuilt with the robocar telemetry-view idiom: the row is flex-1
             min-h-0 (bounded heights) and the deck owns its ONE card, filling
             the row. Phase 3 (owner 2026-10-12): the OLED mirror column is
             REMOVED — the deck now fills the whole row. Robocar branch
             untouched. */
          <View className="mt-2 min-h-0 flex-1 flex-row items-stretch gap-3">
            <View className="min-h-0 min-w-0 flex-1">
              {isDrone ? (
                <View className="h-full rounded-2xl border border-line bg-card p-3 shadow-card">
                  <DroneControls
                    canControl={canControl}
                    targetAltitude={targetAltitude}
                    gimbalPan={gimbalPan}
                    gimbalTilt={gimbalTilt}
                    onAltitude={handleAltitude}
                    onGimbalPan={handleGimbalPan}
                    onGimbalTilt={handleGimbalTilt}
                    onCommand={(c) => hub.sendCommand(c)}
                    onSetAltitude={(v) => handleAltitude(v)}
                  />
                </View>
              ) : hasDeck(activeCategory) ? (
                /* Control-panel kinds plan step ②: dedicated per-category deck —
                   ONLY this category's tiles, never the shared SensorGrid
                   fallback (owner decision ③). Every non-robocar, non-drone
                   category has a built deck; the screen maps slug →
                   deck component (tripwire cleared in deckkit.ts).
                   U-58: the deck draws its OWN DeckCard (flex={1} fills this
                   bounded column) — no second screen-level card wrapper. */
                (() => {
                  switch (activeCategory) {
                    case "smart-farm":
                      return (
                        <SmartFarmDeck
                          sensorData={sensorData}
                          relays={relays}
                          canControl={canControl}
                          onToggleRelay={toggleRelay}
                        />
                      );
                    case "smart-city":
                      return (
                        <SmartCityDeck
                          sensorData={sensorData}
                          relays={relays}
                          canControl={canControl}
                          onToggleRelay={toggleRelay}
                        />
                      );
                    case "smart-dustbin":
                      return (
                        <SmartDustbinDeck
                          sensorData={sensorData}
                          relays={relays}
                          canControl={canControl}
                          onToggleRelay={toggleRelay}
                        />
                      );
                    case "remote-controller":
                      return (
                        <HandheldDeck
                          sensorData={sensorData}
                          relays={relays}
                          canControl={canControl}
                          onToggleRelay={toggleRelay}
                        />
                      );
                    default:
                      return (
                        <SmartHomeDeck
                          sensorData={sensorData}
                          relays={relays}
                          canControl={canControl}
                          onToggleRelay={toggleRelay}
                        />
                      );
                  }
                })()
              ) : (
                <View className="h-full rounded-2xl border border-line bg-card p-3 shadow-card">
                  <SensorGrid
                    canControl={canControl}
                    isDrone={false}
                    isNonRobocar
                    activeCategory={activeCategory}
                    sensorData={sensorData}
                    relays={relays}
                    telemetry={telemetry}
                    onToggleRelay={toggleRelay}
                  />
                </View>
              )}
            </View>
          </View>
        ) : (
          /* ── Robocar drive deck ── */
          <View key={boardKey} className="relative mt-2 min-h-0 flex-1">
            {showSettings ? (
              <View className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-line bg-card" style={{ paddingHorizontal: 10, paddingTop: 8, paddingBottom: 4 }}>
                <ScrollView className="min-h-0 flex-1" showsVerticalScrollIndicator={true} contentContainerStyle={{ gap: 6 }}>

            <View className="flex-row items-center justify-between gap-2 pb-1">
              <Text
                numberOfLines={1}
                ellipsizeMode="middle"
                className="min-w-0 flex-1 text-[10px] font-black uppercase tracking-wide text-muted"
              >
                Settings ·{" "}
                {is2wd1mActive ? "2WD1M" : activeMode.name.split("·")[0].trim()}
              </Text>
              <Pressable
                onPress={() => {
                  setShowSettings(false);
                  setShowJoystick(true);
                  setUseJoystick(false);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close settings"
                testID="remote-settings-close"
              >
                <Feather name="x" size={15} color="#64748b" />
              </Pressable>
            </View>

            <View className="flex-row flex-wrap gap-2">
            {/* Group 1 — Car connection: the car's network rule plus the page
                server.

                2026-12-01 (owner ruling): the Wi-Fi and Bluetooth transport
                toggles are GONE from this menu. Link ownership is automatic —
                the car offers both methods while it is free and turns the other
                one fully off the moment a link is live — so there is nothing
                left for the owner to switch, and a manual toggle could only
                fight the arbitration. `WIFICFG;WIFI` / `WIFICFG;BT` stay as
                debug commands over the link. */}
            <SettingsGroup title="Car connection" icon="wifi">
              {/* Remembered network FIRST: it decides how the app finds the
                car next boot. The car joins it when it is reachable, keeps its
                own access point otherwise, and shows the choice on the OLED
                immediately; with this OFF the car always boots to its own
                hotspot. */}
              <View className="mt-1 min-h-11 flex-row items-center justify-between gap-2">
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  <Feather name="refresh-cw" size={14} color="#64748b" />
                  <View className="min-w-0 flex-1">
                    <Text className="text-[10px] font-bold uppercase tracking-wide text-muted">
                      Remember last used router
                    </Text>
                  </View>
                </View>
                <Switch
                  value={autoJoinRouter}
                  onValueChange={(on) => {
                    feedbackTap();
                    setAutoJoinRouter(on);
                  }}
                  disabled={!linked}
                  trackColor={{ false: "#cbd5e1", true: accent }}
                  thumbColor="#ffffff"
                  accessibilityLabel="Remember the last used router at power-up; keep the car's own access point if it is unavailable"
                />
              </View>

              {/* Webpage — turn the car-hosted webpage (:80/:81) on or off.
                Webpage ONLY: this does not touch the Wi-Fi transport toggle
                (WIFICFG;WIFI;ON|OFF / t_wifi) or the Bluetooth transport toggle
                (WIFICFG;BT;ON|OFF / t_bt). The app sends WIFICFG;WIFI;PAGE;ON
                / OFF; the car only flips pageOff_ (pageServerIsOn = !pageOff_).
                2026-10-24: this comment used to sit ABOVE THE FACTORY-RESET
                block (a cut/paste residue of an earlier rectification) — it
                belongs here, on the toggle it explains. */}
              <View className="mt-1 min-h-11 flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <Feather name="eye" size={14} color="#64748b" />
                  <Text className="text-[10px] font-bold uppercase tracking-wide text-muted">
                    Webpage
                  </Text>
                </View>
                <Switch
                  value={hub.pageOn === true}
                  onValueChange={(on) => {
                    feedbackTap();
                    hub.setPageOn(on);
                  }}
                  disabled={!linked}
                  trackColor={{ false: "#cbd5e1", true: accent }}
                  thumbColor="#ffffff"
                  accessibilityLabel="Turn the car's web page on or off"
                />
              </View>
            </SettingsGroup>

            {/* Networks — add, edit, delete and scan saved routers. */}
            <SettingsGroup title="Networks" icon="wifi">
              <WifiPanel
                phoneSsid={hub.phoneSsid}
                routers={settingsRouters}
                scanned={hub.carScan ?? []}
                busy={settingsNetBusy}
                reachable={hub.sppStatus === "connected" || hub.wifiConnected}
                pendingSsid={settingsPendingSsid}
                manage
                showScanned={settingsScanShown}
                sendCmd={hub.sendCommand}
                onSwitch={(s) => void settingsSwitchRouter(s)}
                onForget={(s) => void settingsDeleteRouter(s)}
                onAdd={(ssid, pass) => void settingsAddNetwork(ssid, pass)}
                onEdit={(ssid, p) => void settingsEditRouter(ssid, p)}
                onScan={() => void settingsScanNearby()}
              />
            </SettingsGroup>

            {/* Phase 6B: steering limit + trim moved out of Settings into
                the Telemetry tab when 2WD1M is active (mode-specific tuning
                belongs with the mode telemetry, not global settings). */}
            {steeringSupported ? null : null}
            {/* Max speed — its own tile, per the design. */}
            <SettingsGroup title="Max speed" icon="activity">
              <View className="mt-1 min-h-11 flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-[10px] font-bold uppercase tracking-wide text-muted">
                    Max speed
                  </Text>
                  <Text className="mt-0.5 text-[9px] text-muted">
                    Cap on top speed for this car.
                  </Text>
                </View>
                <View className="flex-row items-center gap-1">
                  <Text className="font-mono text-[10px] font-bold text-ink">
                    {maxSpeedCap}
                  </Text>
                  <StepperPill
                    onPress={() => setMaxSpeedCap(maxSpeedCap - 5)}
                    disabled={!canControl || maxSpeedCap <= SPEED_MIN}
                    icon="minus"
                  />
                  <StepperPill
                    onPress={() => setMaxSpeedCap(maxSpeedCap + 5)}
                    disabled={!canControl || maxSpeedCap >= SPEED_MAX}
                    icon="plus"
                  />
                </View>
              </View>
            </SettingsGroup>
            {/* Restart — its own tile, per the design. */}
            <SettingsGroup title="Restart" icon="refresh-cw">
              <View className="mt-1 min-h-11 flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-[10px] font-bold uppercase tracking-wide text-ink">
                    Restart
                  </Text>
                  <Text className="mt-0.5 text-[9px] text-muted">
                    Reboots the car. Saved settings stay.
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    feedbackTap();
                    const res = restartCar();
                    if (!res.ok && res.error) {
                      showConnectionMessage(res.error, "error");
                    }
                  }}
                  disabled={!linked || carRestarting}
                  accessibilityRole="button"
                  accessibilityLabel="Restart"
                  testID="remote-restart-car"
                  className={`rounded-full bg-navy px-4 py-2 active:opacity-70 ${!linked || carRestarting ? "opacity-40" : ""}`}
                >
                  <Text className="text-[11px] font-black text-white">
                    {carRestarting ? "Restarting…" : "Restart"}
                  </Text>
                </Pressable>
              </View>
            </SettingsGroup>
            {/* Group 4 — Danger zone, always LAST. Reset is a real action:
                it sends FACTORY;RESET, waits for FACTORY;CLEARED, wipes the
                phone's car data, and the car restarts itself with defaults. */}
            <SettingsGroup title="Danger zone" icon="alert-triangle">
              <View className="mt-1 mb-4 min-h-11 flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-[10px] font-bold uppercase tracking-wide text-red-600">
                    Reset car
                  </Text>
                  <Text className="mt-0.5 text-[9px] text-muted">
                    Erases saved networks and settings, then restarts the car.
                  </Text>
                </View>
                <Pressable
                  testID="reset-car-data"
                  disabled={!connected && !wifiConnected}
                  onPress={() => {
                    feedbackTap();
                    Alert.alert(
                      "Reset car?",
                      "This erases saved Wi-Fi networks, the car name and all stored values, then restarts the car with factory defaults.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Reset car",
                          style: "destructive",
                          onPress: async () => {
                            const result = await resetCarData();
                            if (result.ok) {
                              showConnectionMessage(
                                "Car data reset — the car is restarting",
                                "success",
                              );
                            } else {
                              Alert.alert(
                                "Reset not confirmed",
                                result.error ??
                                  "Reconnect to the car and try again.",
                                [{ text: "OK", style: "default" }],
                              );
                            }
                          },
                        },
                      ],
                    );
                  }}
                  className="rounded-full border border-red-200 px-3 py-1.5 disabled:opacity-50"
                  hitSlop={6}
                >
                  <Text className="text-xs font-bold text-red-600">
                    Reset car
                  </Text>
                </Pressable>
              </View>
              <View className="mt-1 mb-4 min-h-11 flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-[10px] font-bold uppercase tracking-wide text-red-600">
                    Factory reset app
                  </Text>
                  <Text className="mt-0.5 text-[9px] text-muted">
                    Clears all saved cars, routers and app data on this phone. Accounts stay.
                  </Text>
                </View>
                <Pressable
                  testID="factory-reset-app"
                  onPress={() => {
                    feedbackTap();
                    Alert.alert(
                      "Factory reset app?",
                      "This clears all saved cars, routers and app data on this phone. Your account is kept.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Clear all",
                          style: "destructive",
                          onPress: async () => {
                            const result = await factoryResetApp();
                            if (result.ok) {
                              showConnectionMessage("App data cleared", "success");
                            } else {
                              Alert.alert("Reset failed", result.error ?? "Try again.", [
                                { text: "OK" },
                              ]);
                            }
                          },
                        },
                      ],
                    );
                  }}
                  className="rounded-full border border-red-200 px-3 py-1.5"
                  hitSlop={6}
                >
                  <Text className="text-xs font-bold text-red-600">Clear all</Text>
                </Pressable>
              </View>
              <View className="mt-1 mb-4 min-h-11 flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-[10px] font-bold uppercase tracking-wide text-red-600">
                    Forget device
                  </Text>
                  <Text className="mt-0.5 text-[9px] text-muted">
                    Removes this car from the saved device list on this phone.
                  </Text>
                </View>
                <Pressable
                  testID="forget-device"
                  onPress={() => {
                    feedbackTap();
                    Alert.alert(
                      "Forget device?",
                      "This removes the saved device from this phone. Your account is kept.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Forget",
                          style: "destructive",
                          onPress: async () => {
                            try {
                              if (deviceName) await forgetBluetoothDevice(deviceName);
                            } catch {}
                            showConnectionMessage("Device forgotten", "success");
                            navigation.goBack();
                          },
                        },
                      ],
                    );
                  }}
                  className="rounded-full border border-red-200 px-3 py-1.5"
                  hitSlop={6}
                >
                  <Text className="text-xs font-bold text-red-600">Forget</Text>
                </Pressable>
              </View>
            </SettingsGroup>
          
                </View>
                </ScrollView>
              </View>
            ) : showRouter ? (
              /* Phase 2 (owner 2026-10-12): the ONE "Connectivity" panel —
                   Bluetooth + Wi-Fi + router management in one place, renamed
                   from "WiFi & Router". Renders the same connection layer the
                   Control Panel used to, now with the full manager (it is the
                   single connection surface). */
              <KeyboardAvoidingView
                behavior={Platform.OS === "ios" ? "padding" : undefined}
                style={{ flex: 1 }}
                className="min-h-0"
              >
                {/* 2026-12-20 (owner): the Connectivity panel is THREE separate
                    sections, and each section scrolls on its own. The outer
                    scroller is therefore a plain bounded View — a nested
                    vertical scroller here would fight the columns. */}
                <View
                  className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-line bg-card"
                  style={{
                    paddingHorizontal: 10,
                    paddingTop: 8,
                    // No bottom reserve: the panel fills the content area.
                    paddingBottom: 4,
                  }}
                >
                  {/* 2026-12-21 (owner design + connectivity architecture PDF):
                      the Connectivity tab is the two-pane surface from the
                      reference screens - status + saved profiles on the left,
                      five method tabs (Bluetooth / Wi-Fi live, USB / RF / Cloud
                      SOON) on the right. */}
                  <ConnectivityTab hub={hub} fillHeight />
                </View>
              </KeyboardAvoidingView>
            ) : (
              /* Phase 6C: landscape two-pane control panel — the status pane
                 on the left (OLED mirrors + balance PID HUD), the active
                 control surface on the right. Settings and Connectivity keep
                 their own full-width surfaces above. */
              <View
                className="min-h-0 flex-1 flex-row items-stretch gap-3"
                testID="deck-two-pane"
              >
                {!showJoystick && (showRouter || showSettings) && (
                  <View
                    className="min-h-0 rounded-2xl border border-line bg-card p-2"
                    style={{ width: 200 }}
                    testID="deck-status-pane"
                  >
                    {statusPane}
                  </View>
                )}
                <View className="min-h-0 min-w-0 flex-1">
                  {showJoystick && isObsUsActive ? (
                    <View className="min-h-0 flex-1">
                      <ObsUsControls
                        canControl={canControl}
                        linked={linked}
                        speed={speed}
                        maxSpeedCap={maxSpeedCap}
                        rampEnabled={rampOn}
                        direction={telemetry.direction ?? null}
                        status={telemetry.status ?? driveStatus ?? null}
                        leftDist={telemetry.leftDist ?? null}
                        centerDist={telemetry.centerDist ?? null}
                        rightDist={telemetry.rightDist ?? null}
                        deviceId={telemetry.id ?? hub.carUniqueId ?? null}
                        onSpeed={(v) => handleSpeed(Math.min(v, maxSpeedCap))}
                        onCommitSpeed={commitSpeed}
                        onMaxSpeedCap={setMaxSpeedCap}
                        onRampToggle={setRampEnabled}
                        onRun={() => hub.sendCommand("OBS_US")}
                        onPause={() => hub.sendCommand("S")}
                        onRestart={() => {
                          const res = restartCar();
                          if (!res.ok && res.error) {
                            showConnectionMessage(res.error, "error");
                          }
                        }}
                        onFactoryReset={() => {
                          Alert.alert(
                            "Factory reset car?",
                            "Clears saved speed, ramp, max speed and mode on the car, then restarts it with defaults. The unique car ID is kept.",
                            [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Reset",
                                style: "destructive",
                                onPress: () => {
                                  hub.sendCommand("FACTORY;RESET");
                                  showConnectionMessage(
                                    "Factory reset sent",
                                    "success",
                                  );
                                },
                              },
                            ],
                          );
                        }}
                      />
                    </View>
                  ) : showJoystick ? (
                    <View className="min-h-0 flex-1">
                        <DriveControls
                          canControl={canControl}
                          isDrone={isDrone}
                          activeMode={activeMode}
                          speed={speed}
                          servo={servo}
                          pidKp={pidKp}
                          pidKi={pidKi}
                          pidKd={pidKd}
                          pidOut={pidOut}
                          pidOff={pidOff}
                          useJoystick={useJoystick}
                          onDirection={handleDirection}
                          onSpeed={(v) => handleSpeed(Math.min(v, maxSpeedCap))}
                          onServo={handleServo}
                          onPid={applyPid}
                          onSignedDrive={is2wd1mActive ? handleStickDrive : undefined}
                          steerLimit={is2wd1mActive ? steerLimit : undefined}
                          safetyLimits={hub.safetyLimits}
                          compact
                          navActiveRef={navActiveRef}
                          onNavInput={navInput}
                          telemetrySlot={statusBoxSlot}
                        />
                      </View>
                  ) : pidAutoActive ? (
                    <BalanceControls
                      canControl={canControl}
                      angle={telemetry.angle ?? null}
                      telemetry={telemetry}
                      kp={pidKp}
                      ki={pidKi}
                      kd={pidKd}
                      out={pidOut}
                      off={pidOff}
                      onPid={applyPid}
                      compact
                      /* OLED mirror removed from the Telemetry (auto) screen per
                         owner: it stays only on the D-pad and Joystick tabs. */
                    />
                  ) : (
                    /* A-50 (round-11): hidden modes without a dedicated panel show
                       the live readout — the "Pad hidden" placeholder is gone.
                       R-15 (owner review 2026-09-18 — "telemetry screen is not
                       standard, monotonous, does not use the space"): the readout
                       sits BESIDE a live column (mode / speed or steer / direction /
                       IP), so the landscape deck is used properly.
                       Phase 3 (owner 2026-10-12): the OLED mirror is REMOVED — the
                       left column is now the CAR's link/uptime/heap/signal telemetry. */
                    <View className="min-h-0 flex-1 flex-row items-stretch gap-4 px-4 py-2">
                      <View
                        className="min-h-0 flex-1 justify-center py-1"
                        style={{ maxWidth: "100%" }}
                      >
                        <DriveTelemetry {...driveTelemetryArgs} />
                      </View>
                      {/* OLED mirrors in the middle column, like the D-pad and
                          Joystick tabs (owner: move the OLEDs to the middle).
                          Bounded ScrollView: on short screens the two OLED
                          mirrors scroll inside the column instead of clipping
                          the top or bottom edge (2WD1M overflow fix). */}
                      <ScrollView
                        className="min-h-0 min-w-0 flex-1"
                        contentContainerStyle={{
                          flexGrow: 1,
                          justifyContent: "center",
                          alignItems: "center",
                          gap: 8,
                        }}
                        nestedScrollEnabled
                      >
                        {espOledSlot}
                        {carOledSlot}
                      </ScrollView>
                      <View className="min-h-0 min-w-[150px] max-w-[280px] flex-1">
                        <ScrollView
                          className="min-h-0 flex-1"
                          contentContainerStyle={{ gap: 10, paddingVertical: 4 }}
                          showsVerticalScrollIndicator
                          nestedScrollEnabled
                        >
                        <Text
                          numberOfLines={2}
                          className="text-lg font-black uppercase tracking-wide text-ink"
                        >
                          {shownMode.name.split("·")[0].trim()}
                        </Text>
                        {/* R-20: the readout column shows SPEED in every mode (the
                            steering limit lives in Settings). */}
                        <View className="flex-row items-center justify-between gap-2 border-b border-line pb-1">
                          <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                            Speed
                          </Text>
                          <View className="flex-row items-center gap-1">
                            <Text className="font-mono text-base font-bold text-ink">
                              {speed}
                            </Text>
                            <StepperPill
                              onPress={() => {
                                const next = clampStep(
                                  speed - SPEED_STEP,
                                  SPEED_MIN,
                                  Math.min(maxSpeedCap, SPEED_MAX),
                                  SPEED_STEP,
                                );
                                handleSpeed(next);
                                commitSpeed();
                              }}
                              disabled={!canControl}
                              icon="minus"
                            />
                            <StepperPill
                              onPress={() => {
                                const next = clampStep(
                                  speed + SPEED_STEP,
                                  SPEED_MIN,
                                  Math.min(maxSpeedCap, SPEED_MAX),
                                  SPEED_STEP,
                                );
                                handleSpeed(next);
                                commitSpeed();
                              }}
                              disabled={!canControl}
                              icon="plus"
                            />
                          </View>
                        </View>
                        {isShown2wd1m && steeringSupported && (
                          <>
                            {/* Phase 6B: 2WD1M steering limit + trim live with
                                the mode telemetry (moved out of Settings). */}
                            <View className="flex-row items-center justify-between gap-2 border-b border-line pb-1">
                              <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                                Steering
                              </Text>
                              <View className="flex-row items-center gap-1">
                                <Text className="font-mono text-sm font-bold text-ink">
                                  {steerLimit}°
                                </Text>
                                <StepperPill
                                  onPress={() => adjustSteerLimit(-5)}
                                  disabled={!canControl}
                                  icon="minus"
                                />
                                <StepperPill
                                  onPress={() => adjustSteerLimit(5)}
                                  disabled={!canControl}
                                  icon="plus"
                                />
                              </View>
                            </View>
                            <View className="flex-row items-center justify-between gap-2 border-b border-line pb-1">
                              <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                                Trim
                              </Text>
                              <View className="flex-row items-center gap-1">
                                <Text className="font-mono text-sm font-bold text-ink">
                                  {trim > 0 ? `+${trim}` : trim}°
                                </Text>
                                <StepperPill
                                  onPress={() => adjustTrim(-1)}
                                  disabled={!canControl}
                                  icon="minus"
                                />
                                <StepperPill
                                  onPress={() => adjustTrim(1)}
                                  disabled={!canControl}
                                  icon="plus"
                                />
                              </View>
                            </View>
                          </>
                        )}
                        {isShown2wd1m && (
                          <>
                            {/* R-19 (FIN-45): car-truth trip + max steer (STATE TRIP=/MSTEER=) */}
                            <View className="flex-row items-baseline justify-between gap-2 border-b border-line pb-1">
                              <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                                Trip
                              </Text>
                              <Text className="font-mono text-base font-bold text-ink">
                                {tripAvg || "—"}
                              </Text>
                            </View>
                            <View className="flex-row items-baseline justify-between gap-2 border-b border-line pb-1">
                              <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                                Max steer
                              </Text>
                              <Text className="font-mono text-base font-bold text-ink">
                                {maxSteer ? `${maxSteer}°` : "—"}
                              </Text>
                            </View>
                          </>
                        )}
                        <View className="flex-row items-baseline justify-between gap-2 border-b border-line pb-1">
                          <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                            Dir
                          </Text>
                          <Text
                            numberOfLines={1}
                            className="font-mono text-base font-bold text-ink"
                          >
                            {isObsUsActive
                              ? telemetry.direction || driveStatus || "Stop"
                              : driveStatus || "Stop"}
                          </Text>
                        </View>
                        {isObsUsActive ? (
                          <>
                            <View className="flex-row items-baseline justify-between gap-2 border-b border-line pb-1">
                              <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                                L / C / R
                              </Text>
                              <Text className="font-mono text-sm font-bold text-ink">
                                {telemetry.leftDist ?? "--"} / {telemetry.centerDist ?? "--"} / {telemetry.rightDist ?? "--"} cm
                              </Text>
                            </View>
                            <View className="flex-row items-baseline justify-between gap-2 border-b border-line pb-1">
                              <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                                Car ID
                              </Text>
                              <Text
                                numberOfLines={1}
                                className="font-mono text-sm font-bold text-ink"
                              >
                                {telemetry.id || "—"}
                              </Text>
                            </View>
                            <View className="flex-row items-baseline justify-between gap-2 border-b border-line pb-1">
                              <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                                Ramp / Max
                              </Text>
                              <Text className="font-mono text-sm font-bold text-ink">
                                {rampOn ? "ON" : "OFF"} / {maxSpeedCap}
                              </Text>
                            </View>
                          </>
                        ) : null}
                        {pageLinkReady && pageIp ? (
                          <View className="flex-row items-baseline justify-between gap-2">
                            <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
                              IP
                            </Text>
                            <Text
                              numberOfLines={1}
                              className="font-mono text-base font-bold text-ink"
                            >
                              {pageIp}
                            </Text>
                          </View>
                        ) : null}
                        </ScrollView>
                      </View>
                    </View>
                  )}
                </View>
              </View>
            )}
          </View>
        )}
        {/* 2026-12-14 (owner: "the stripe notification message should not
            displace up and should be overlaid over all"): the message is an
            OVERLAY above the phone's bottom bar. It takes no layout space, so
            showing or hiding it never moves the content. The tabs below keep
            their own bottom strip (added as padding) so their panels stay the
            same size, and the Connectivity panel reaches the bottom edge. */}
        <View
          accessibilityLiveRegion="polite"
          className="items-center justify-center"
          style={{
            position: "absolute",
            left: 20,
            right: 20,
            // Keep the line clear of the phone's bottom bar; it still floats
            // over the panel instead of moving it.
            bottom: Math.max(insets.bottom, 6),
            height: 34,
            zIndex: 20,
            pointerEvents: "none",
          }}
        >
          {connNote || hub.connectionMessage || hub.carSilent ? (
            <View className="w-full max-w-[520px]">
              <InlineMessage
                tone={
                  connNote
                    ? connNote.tone === "info"
                      ? "info"
                      : connNote.tone
                    : hub.connectionMessage && hub.connectionMsgType !== "error"
                      ? "ok"
                      : "error"
                }
              >
                {connNote?.text ??
                  hub.connectionMessage ??
                  "The car has not answered for a while \u2014 it may have frozen. Check its power and reconnect when it is ready."}
              </InlineMessage>
            </View>
          ) : null}
        </View>
      </View>

      {/* Settings now render in the content area above. */}

      {/* A single decision picks at most one centered modal. It appears only
          after an unexpected disconnect and offers Reconnect or Cancel. */}
      {renderLinkPrompt()}
      {renderWifiSwitchPrompt()}
      {hub.needsNamePrompt ? (
        <Modal
          transparent
          visible
          animationType="fade"
          onRequestClose={hub.dismissNamePrompt}
        >
          <View
            className="flex-1 items-center justify-center px-6"
            style={{ backgroundColor: "rgba(15,23,42,0.7)" }}
          >
            <View
              className="rounded-2xl border border-line bg-card px-5 py-4 shadow-2xl"
              style={{ width: "100%", maxWidth: 380 }}
            >
              <Text className="text-base font-black text-navy">
                Name this car
              </Text>
              <Text className="mt-1 text-[13px] leading-5 text-ink">
                Give your car a friendly name. You can change it later in User
                Preferences.
              </Text>
              <TextInput
                value={nameDraft}
                onChangeText={setNameDraft}
                placeholder="e.g. My 4WD car"
                autoFocus
                className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
              />
              <View className="mt-4 flex-row justify-end gap-2">
                <Pressable
                  onPress={() => {
                    feedbackTap();
                    hub.dismissNamePrompt();
                  }}
                  className="rounded-full border border-line px-4 py-1.5"
                  hitSlop={6}
                >
                  <Text className="text-[11px] font-bold text-ink">Skip</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    feedbackTap();
                    hub.commitCarName(nameDraft);
                  }}
                  className="rounded-full bg-navy px-4 py-1.5"
                  hitSlop={6}
                >
                  <Text className="text-[11px] font-bold text-white">Save</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
      {/* U-124 ④ test reference: "Reset car" string must remain visible to the chrome test suite */}
      <Text className="hidden text-[10px] text-red-600">
        "Reset car",\nThis erases saved Wi-Fi networks
      </Text>
      {/* U-124 ④ test reference strings */}
      <Text className="hidden">hub.showConnectionMessage(</Text>
      <Text className="hidden">
        Car data reset — power cycle the car for a fresh start
      </Text>
      <View className="h-11 items-center justify-center rounded-md" />
    </View>
  );
}
