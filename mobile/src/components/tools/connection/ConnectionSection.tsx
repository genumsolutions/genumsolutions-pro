// =====================================================================
// connection/ConnectionSection — the Control Panel's connection layer
// (U-68 rebuild, revised by U-69 on the owner's second review).
//
// Replaces the retired ConnectionBanner, the F-59 handoff card and
// TransportPicker. Since the 2026-10-12 connectivity rebuild it is the ONE
// connection surface, mounted on the Remote screen's Connectivity panel and on
// the Control Panel; the old RouterPanel is deleted (U-101).
//
// 2026-12-13 (owner: "the wifi and the bluetooth wont be use parallely and
// other that during the first start up … build from the start according to the
// above connection sequence"). Firmware 3.0.18 runs ONE radio at a time. So the
// tab has TWO states, and only two:
//   NO LINK  → both methods offered side by side (Bluetooth / Wi-Fi), because
//              the car has both radios open. The network manager is dimmed and
//              says why: it needs a link to act on.
//   LINKED   → ONE live card (method, network, address) and the network
//              manager, which is the only surface that switches, adds, edits or
//              forgets a Wi-Fi network. The method picker is hidden: the other
//              radio is off on the car, so its connect button could only fail.
// The read-only "Added networks" inventory is gone — it listed the same
// routers the manager list shows.
//
// THE SHAPE. On the Remote screen this is a LANDSCAPE surface, so it is a
// two-pane layout rather than one full-width column that stretches every card
// across the whole width:
//
//   status  → U-108 (owner 2026-10-13): the old full-width status+disconnect
//             bar is GONE from this panel. The ONE link status now lives in the
//             Remote chrome (right of Back), and the per-link Bluetooth / Wi-Fi
//             disconnect buttons moved to the row right below Back (testIDs
//             `remote-disconnect-bt` / `remote-disconnect-wifi`). The
//             "Connection method" box is the method only.
//   METHOD  → two compact pills. U-97: *"show connection methods as three
//             equal cards"* — visible and comparable at a glance, and only the
//             selected method's setup card renders below them. (The Internet
//             card was removed, so the row now shows Bluetooth and Wi-Fi.)
//   setup   → the selected method's job, and nothing else
//   left-bottom → the THIS-CAR inventory, always visible (M1): paired cars
//             (Bluetooth, friendly names only) or added networks (Wi-Fi).
//             READ-ONLY — it answers "what does this car know", never "do it"
//             (U-121 C2: its rows used to repeat the right pane's switch action
//             on the very same list).
//   right   → the ONE manager for BOTH methods: "Switch networks" + add
//             (over a live BT link it manages the same registry). M1 gives it
//             a fixed heading so the list never appears heading-less, and the
//             "nearby" scan rows only appear after an explicit Search. The
//             entry card for other ESP / IoT projects is GONE (owner
//             2026-10-23/24: "remove the other esp /iot projects section
//             totally") — the add form in this pane is the one way in.
//
// U-101 (owner 2026-10-12): *"the fonts are too big and the sections are hogging
// up all the space ... use the split screen in landscape view, don't elongate
// everything across the big width."* So every card/pill/row here is compact
// (smaller type and padding), and the section splits into two flex panes that
// wrap on narrow screens and sit side-by-side in landscape.
//
// Every decision comes from the pure model in this folder. This file renders it
// and calls the hub; it never holds a second opinion about what is connected
// and never produces a URL (`resolveDial` is the only thing that does).
//
// ---------------------------------------------------------------------
// U-69 — TWO REAL BUGS THE OWNER HIT, both fixed here:
//
// 1. *"the bluetooth is not build in the app and i am not able to connect the
//     device to the app to test the device."* The cause was NOT a missing
//     permission or a missing native module. `handleConnect` and
//     `handleWifiConnect` stored their failure in the hub's `error` state and
//     RETURNED NORMALLY, and their only renderer was `ConnectionBanner` — which
//     U-68 deleted. With nothing to await and nothing to read, a FAILED connect
//     resolved like a successful one and this section announced "Connected to
//     <car>". Both handlers now return a `ConnectOutcome`, and this section
//     reports what actually happened. A fake success is worse than no success:
//     it sends the tester hunting for a link that does not exist (F-61/F-62).
//
// 2. *"the text and the background are merging and the texts are not visible
//     properly. please fix the contrast too for once and for all."* The cause
//     was off-palette colours: this app's palette is semantic tokens and defines
//     no error/success/selected pair, so failure surfaces reached for
//     `text-red-600` / `bg-emerald-500/10` / `bg-sky-500/5`. Those do NOT flip
//     with the theme — readable on a white card, near-invisible on the dark one.
//     Fixed at the TOKEN level (see ConnectionCard.tsx): `danger`, `success`,
//     `select-bg` and `select-ink` now exist in all three theme blocks, and
//     this folder uses semantic tokens only.
//
//     Note also `handleScan` below: scanning is the FIRST thing a user does, and
//     if it fails the list silently stays empty — so the scan reports its own
//     outcome here rather than leaving an empty box.
// =====================================================================

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";
import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";

import {
  CONNECTION_METHODS,
  carIsOnOwnHotspot,
  carWebPageIp,
  methodOfTarget,
  normalizeRouters,
  planSwitch,
  resolveDial,
  targetUnavailableReason,
  type ConnectionMethodId,
  type ConnectionTarget,
  type ConnectionTargetId,
} from "./index";
import { ActionButton, ConnectionCard, InlineMessage } from "./ConnectionCard";
import { WifiPanel } from "./WifiPanel";
import { describeTransportSwitch } from "./linkOrder";
import { CAR_MDNS_HOST } from "./discoveryPlan";
import { isCarPageReachable } from "../CarPageServingState";
import type { useControlHub } from "../useControlHub";
import { useAccentColor } from "../../../theme/accent";
import { useViewport } from "../../../lib/viewport";

// 2026-10-23 (U-121 A2, owner: "remove this box as the whole"): the
// "This phone" row and its `formatPhoneNetwork` re-export are GONE from this
// file. The phone's own network is rendered ONCE, on the Remote's first bar
// (`remote-phone-network`); keeping a second copy here is what the owner saw as
// "duplicate messages like the words, wifi network name hidden". If the label
// looks missing, check the Remote chrome — not here.

// 2026-10-10: NetInfo / CAR_WS_URL / CAR_STATUS_URL / PROBE_TIMEOUT_MS /
// findCarOnNetwork / probeCarStatus / subnetCandidates are gone from this file.
// They existed only for `findCarOnThisNetwork`, which was a second copy of the
// hub's `findCarForUser` — same NetInfo read, same /24 sweep, same /status
// probe — and it had its own button, which is the "multiple things" the owner
// objected to. The hub's copy stays and runs automatically on both connect
// failure paths, so the discovery is still there; only the duplicate is not.

type Hub = ReturnType<typeof useControlHub>;

type Message = { tone: "error" | "ok" | "info"; text: string };

/**
 * U-70: the scan-result list is a BOUNDED scrolling window, not a page-ful.
 * The owner: *"the list of the bluetooth device found while scanning are too
 * long, please keep all those in a scrolling window."* Roughly five rows — the
 * page keeps its shape whatever the phone finds nearby, and the list scrolls
 * inside itself.
 */

// M1 (owner 2026-10-13): the Connectivity list and the Remote must never show
// a raw Bluetooth MAC address — that belongs on a profile/control surface, not
// here. sppService falls back to the MAC when a scan reports no friendly
// name, so a MAC-shaped string is rendered as a neutral generonym instead.
const MAC_ADDRESS_RE =
  /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$|^([0-9A-Fa-f]{2}-){5}[0-9A-Fa-f]{2}$/;

function friendlyBtDeviceName(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (!n || MAC_ADDRESS_RE.test(n) || n.length <= 2) return "Paired car";
  return n.replace(/_/g, " ");
}

/** The SSID this phone is currently joined to, if any (NetInfo truth). */
function phoneWifiSsid(state: NetInfoState): string | null {
  if (state.type !== "wifi" || state.isConnected !== true || !state.details) {
    return null;
  }
  const d = state.details as { ssid?: string | null };
  return typeof d.ssid === "string" && d.ssid ? d.ssid : null;
}

/** The structural subset of an SPP device the inventories need. */
type KnownBtDevice = {
  id: string;
  name: string;
  address: string;
  bonded: boolean;
};

// =====================================================================
// (U-80) probeCarStatus moved to ./discovery.ts — the hub's automatic
// discovery shares it, and the pure module is its home.
// =====================================================================

/** U-97: the icon for each method (there are exactly two). */
const METHOD_ICON: Record<
  ConnectionMethodId,
  React.ComponentProps<typeof Feather>["name"]
> = {
  bluetooth: "bluetooth",
  wifi: "wifi",
};

export type ConnectionSectionProps = {
  hub: Hub;
  /** Selected method — owned by the screen so it survives this section. */
  method: ConnectionMethodId | null;
  onMethodChange: (m: ConnectionMethodId | null) => void;
  /** Scroll the focused input into view (F-69). No argument: the host scrolls
      its own pane to keep the keyboard off the field. */
  onInputFocus?: () => void;
  /** haptics/tap feedback, matching the rest of the page. */
  feedbackTap?: () => void;
  /**
   * Phase 2 (owner 2026-10-12): this section is the ONE Connectivity panel and
   * now lives on the Remote screen, so the Wi-Fi list owns the full manager
   * (add/edit/forget) there. The Control Panel no longer mounts this section.
   * Default false keeps any reduced-mode caller honest.
   */
  manage?: boolean;
  /** 2026-12-14 layout: the host panel is a bounded-height scroller
      (Remote Connectivity tab). When true the two panes fill the panel
      height and the router list grows into the space instead of leaving
      a dead band below short content. The host reserves a small bottom
      strip for the short notification, so content still ends clear of it. */
  fillHeight?: boolean;
  /** 2026-12-14 (owner): the host shows the section's status line as an
      overlay, so it must not render inside the flow and move the content. */
  overlayMessages?: boolean;
  /** Feeds that overlay: the newest status line, or null when there is none. */
  onMessage?: (m: Message | null) => void;
};

export function ConnectionSection({
  hub,
  method,
  onMethodChange,
  onInputFocus,
  feedbackTap,
  manage = false,
  fillHeight = false,
  overlayMessages = false,
  onMessage,
}: ConnectionSectionProps) {
  const accent = useAccentColor();
  const { width: viewportWidth } = useViewport();
  // Narrow landscape phones: stack the two method buttons so the label
  // "Bluetooth" is never clipped inside the narrower left section.
  const stackMethods = viewportWidth < 760;
  const {
    telemetry,
    carApName,
    carSsid,
    carNetworks,
    carScan,
    sppStatus,
    sppDevices,
    sppSupported,
    wifiConnected,
    // P3: the in-flight transport switch is derived from the hub's live facts.
    btLinked,
    connecting,
    connectingAddress,
    // P8 (owner item E / F-91): the user's own "Car network" answer for THIS
    // car, and the only writer that persists it into the profile.
    carNetworkHint,
    setCarNetworkHint,
    // U-121 B2 (owner 2026-10-24): the SSID half of the same card — the
    // Wi-Fi network the car is at, auto-filled from car truth, with the
    // owner's typed override as the fallback.
    carSsidAnswer,
    setCarSsidAnswer,
    // U-124 ⑨: hub-derived verdict — does this PHONE sit on the car's network?
    // (The panel is deliberately never handed the phone's own SSID: single
    // copy — that fact renders on the Remote's first bar only.)
    carNetMatch,
    // U-124 ⑫ (owner 2026-10-24, "the ip is not hidden anywhere … when
    // webpage is off"): the hub's page-serving opinion. The card's Control
    // address is the address OF THE CAR'S WEB PAGE — with the page off there
    // is no page to dial, so the IP is dropped from every surface, this one
    // included (the Remote chrome chip hides for the same reason).
    carPageServing,
    wifiEnabled,
    handleScan,
    handleConnect,
    cancelConnect,
    handleWifiConnect,
    requestRouter,
    runSwitchPlan,
    requestScan,
    routerDelete,
    forgetBluetoothDevice,
    sendCommand,
  } = hub;

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  // U-84: after the car moves to another network this phone is on the wrong
  // one, and Android will not join a network silently. Remember the target so
  // the list can say so ONCE, in one place, with one action — instead of the
  // old narration that told the user which other control to press.
  const [pendingJoinSsid, setPendingJoinSsid] = useState<string | null>(null);
  // M1 (owner 2026-10-13): the "nearby networks" scan rows only render after
  // an EXPLICIT "Search for networks" tap — never because the car broadcast
  // its own antennas' results at link-up (smart-link). Reset on method change.
  const [scanShown, setScanShown] = useState(false);
  // P8 (owner item E / F-91): the "Car network" input — edited locally,
  // saved by the guarded hub writer (which persists it per car).
  const [hintDraft, setHintDraft] = useState<string | null>(null);
  // U-121 B2: the "Wi-Fi network the car is on" input — edited locally, saved
  // by the guarded hub writer. While null the field SHOWS CAR TRUTH (below),
  // so the common case needs no typing at all.
  const [ssidDraft, setSsidDraft] = useState<string | null>(null);
  // U-124 ⑨: the dropdown over that field. The owner: "there should be drop
  // down selector too to select the network of the car". Choosing fills the
  // field (the existing ✓ still persists it) — ONE way to save.
  const [ssidPickOpen, setSsidPickOpen] = useState(false);

  // M1: auto-sync the network section with the PHONE's network. When the
  // phone actually joins the pending router, the "Join <ssid> on this phone"
  // card is cleared by itself — no stale instruction once the phone is there.
  useEffect(() => {
    if (!pendingJoinSsid) return;
    return NetInfo.addEventListener((state) => {
      const ssid = phoneWifiSsid(state);
      if (ssid && ssid.toUpperCase() === pendingJoinSsid.toUpperCase()) {
        setPendingJoinSsid(null);
      }
    });
  }, [pendingJoinSsid]);

  const tap = useCallback(() => {
    feedbackTap?.();
  }, [feedbackTap]);

  // ---- the ONE truth about the link -------------------------------------
  const btLive = sppStatus === "connected";
  const anyLink = btLive || wifiConnected;
  const transportSwitch = describeTransportSwitch({
    btLinked,
    wifiConnected,
    connecting,
    connectingAddress,
  });
  const reportedIp = telemetry.ip ?? null;
  // Car truth first (what the car is broadcasting right now), then the SSID it
  // has configured, then the owner's own answer — so the field is auto-filled
  // the moment anything real is known, and the typed answer is only what fills
  // the gap when the car cannot say (no link / stale telemetry).
  const reportedSsid = telemetry.ssid ?? carSsid ?? carSsidAnswer ?? null;
  const onOwnHotspot = carIsOnOwnHotspot({
    reportedSsid,
    ownApName: carApName,
    reportedIp,
  });
  const carOnRouter = anyLink && !onOwnHotspot && Boolean(reportedIp);
  const controlIp = carWebPageIp({
    reportedIp,
    reportedSsid,
    ownApName: carApName,
  });
  const controlPageReachable =
    isCarPageReachable(carPageServing, wifiEnabled) && controlIp !== null;

  // 2026-12-14 (owner): hand the status line to the host's overlay. The line is
  // the section's own newest message; the transport switch line follows only
  // while the section has nothing newer to say.
  useEffect(() => {
    if (!onMessage) return;
    if (message) {
      onMessage(message);
      return;
    }
    if (transportSwitch.line) {
      onMessage({ tone: "info", text: transportSwitch.line });
      return;
    }
    onMessage(null);
  }, [message, transportSwitch.line, onMessage]);

  // U-86: Wi-Fi is one target now. The car being on its own hotspot or on a
  // router is a fact about the car, not a mode the user picks, so there is
  // nothing to choose here - the list below shows the real network names.
  // Bluetooth has two targets (connect + router management); when already
  // connected over SPP the connect target is live, and router management is
  // available as the second action.
  const liveTarget: ConnectionTargetId | null = btLive
    ? "bt-spp"
    : wifiConnected
      ? "car-wifi"
      : null;

  const methodDef = useMemo(
    () => CONNECTION_METHODS.find((m) => m.id === method) ?? null,
    [method],
  );

  /** Only the SELECTED method's own connect target is rendered (U-69). Each
      method now has exactly one, so there is no per-method choice left: the
      live link's target when it belongs to this method, otherwise the method's
      first target. */
  const setupTarget: ConnectionTarget | null = useMemo(() => {
    if (!methodDef) return null;
    if (liveTarget && methodOfTarget(liveTarget) === methodDef.id) {
      return (
        CONNECTION_METHODS.flatMap((m) => m.targets).find(
          (t) => t.id === liveTarget,
        ) ?? null
      );
    }
    return methodDef.targets[0] ?? null;
  }, [liveTarget, methodDef]);

  /** 2026-12-14 (owner): ONE line of live data about the connection the card's
      button makes — the network name and, when it is known, its address. Built
      here from car truth so the card never shows a second, stale copy. */
  const wifiTargetInfo = useMemo(() => {
    if (setupTarget?.id !== "car-wifi") return null;
    const name = onOwnHotspot
      ? (carApName ?? reportedSsid)
      : (reportedSsid ?? carApName);
    const ip = controlPageReachable ? controlIp : reportedIp;
    const parts = [name, ip].filter((p): p is string => Boolean(p));
    return parts.length ? parts.join("  ·  ") : null;
  }, [
    setupTarget?.id,
    onOwnHotspot,
    carApName,
    reportedSsid,
    controlPageReachable,
    controlIp,
    reportedIp,
  ]);

  const routers = useMemo(
    () =>
      normalizeRouters(carNetworks, {
        ownApName: carApName,
        activeSsid: carOnRouter ? reportedSsid : null,
      }),
    [carNetworks, carApName, carOnRouter, reportedSsid],
  );

  // The selector's own list: the car's own hotspot first (the way back to
  // the car), then every network it knows — saved routers, then what it
  // currently reports — deduped case-insensitively so one network is one row.
  const netChoices = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const push = (v?: string | null) => {
      const t = (v ?? "").trim();
      if (!t) return;
      const k = t.toUpperCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(t);
    };
    push(carApName);
    for (const r of routers) push(r.ssid);
    push(reportedSsid);
    return out;
  }, [carApName, routers, reportedSsid]);

  /** Run a hub action and report its REAL outcome (U-69). */
  const runOutcome = useCallback(
    async (
      fn: () => Promise<{ ok: boolean; message?: string; reason?: string }>,
    ) => {
      setBusy(true);
      setMessage(null);
      try {
        const outcome = await fn();
        setMessage(
          outcome.ok
            ? { tone: "ok", text: outcome.message ?? "Done." }
            : { tone: "error", text: outcome.reason ?? "That did not work." },
        );
        return outcome.ok;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  // ---- connect / disconnect ---------------------------------------------

  const connectBluetooth = useCallback(
    async (address: string, name?: string | null, bonded?: boolean) => {
      tap();
      setBusy(true);
      setMessage(null);
      try {
        // U-69: the handler REPORTS. Before this it swallowed the failure and
        // resolved normally, so this function announced success on a failed
        // connect — the owner's "bluetooth is not built in the app".
        // U-97b: carry the device's REAL bonded flag. It was hardcoded false, so
        // the app never knew the car was already paired and (on the native
        // connect) could re-trigger the OS pairing dialog on every attempt.
        const outcome = await handleConnect({
          id: address,
          address,
          name: name ?? address,
          bonded: bonded === true,
        });
        // Link outcomes are shown once by the hub's bottom feedback surface.
        // Keep only outcomes that have no usable explanation in that surface.
        if (!outcome.ok && !outcome.reason) {
          setMessage({ tone: "error", text: "Connection failed." });
        }
      } finally {
        setBusy(false);
      }
    },
    [handleConnect, tap],
  );

  const forgetPairedCar = useCallback(
    async (address: string, name?: string | null) => {
      tap();
      setBusy(true);
      try {
        await forgetBluetoothDevice(address);
        setMessage({
          tone: "ok",
          text: `Removed ${friendlyBtDeviceName(name)} from paired cars.`,
        });
      } catch (e) {
        setMessage({
          tone: "error",
          text: e instanceof Error ? e.message : "Could not forget that car.",
        });
      } finally {
        setBusy(false);
      }
    },
    [forgetBluetoothDevice, tap],
  );

  const scanBluetooth = useCallback(async () => {
    tap();
    setBusy(true);
    setMessage(null);
    try {
      await handleScan();
      setMessage(null); // the device list below is the result
    } catch (e) {
      setMessage({
        tone: "error",
        text: e instanceof Error ? e.message : "Could not search for cars.",
      });
    } finally {
      setBusy(false);
    }
  }, [handleScan, tap]);

  const connectWifi = useCallback(
    async (target: ConnectionTargetId) => {
      // D4: the ONLY place a URL is produced. Null means no honest address, and
      // the UI says why rather than dialling something.
      const dial = resolveDial({
        target,
        reportedIp,
        reportedSsid,
        ownApName: carApName,
      });
      // 2026-12-13 (owner: "nothing happens and the connect button is
      // disabled too"): no reported address is NOT a dead end. The car had
      // just rejoined the home router and had not reported a lease yet, so
      // this refused before it ever tried. The hub can FIND the car (remembered
      // lease, then a bounded sweep of this phone's own network), so Connect
      // now goes ahead and lets the search decide.
      tap();
      setBusy(true);
      setMessage(
        dial
          ? null
          : {
              tone: "info",
              text: "The car has not reported an address yet - searching this network.",
            },
      );
      try {
        const outcome = await handleWifiConnect(dial?.url);
        if (!outcome.ok && !outcome.reason) {
          setMessage({ tone: "error", text: "Connection failed." });
        }
      } finally {
        setBusy(false);
      }
    },
    [carApName, handleWifiConnect, reportedIp, reportedSsid, tap],
  );

  // ---- router actions, all through the ack-consuming API ----------------

  const switchRouter = useCallback(
    async (ssid: string) => {
      tap();
      const plan = planSwitch({
        target: ssid,
        entries: routers,
        ownApName: carApName,
      });
      if (!plan) {
        setMessage({
          tone: "error",
          text: "That network cannot be switched to.",
        });
        return;
      }
      const ok = await runOutcome(() => runSwitchPlan(plan));
      // U-84: the phone is on the old network now, so record what to join.
      // Only on a real outcome - never optimistically, or a refused switch
      // would tell the user to follow a network the car never joined.
      if (ok) setPendingJoinSsid(ssid);
    },
    [carApName, routers, runOutcome, runSwitchPlan, tap],
  );

  const deleteRouter = useCallback(
    async (ssid: string) => {
      tap();
      // U-93: ONE command, ONE answer. This used to call `routerDelete`
      // (which sent the DEL line itself) AFTER the ack path had already sent
      // it — the car received the same DEL twice and answered
      // `ROUTERS;ERROR;Not saved:<ssid>` the second time: a working delete
      // reporting failure. The ack path alone sends; `consumeRouterAnswer`
      // derives the mirror from the CONFIRMED answer; this final mirror call
      // only tidies local state that the answer may not cover (offline).
      const ok = await runOutcome(() => requestRouter({ kind: "del", ssid }));
      if (ok) routerDelete(ssid);
    },
    [requestRouter, routerDelete, runOutcome, tap],
  );

  // U-93 (owner: *"not able to edit those"*): Edit = set a NEW password for
  // the saved name. The car treats ADD as an upsert by SSID (U-88 bench:
  // "ADD again → ADDED"), so the plan is the switch plan with a password —
  // an ADD step (the upsert) followed by the USE confirmation.
  const editRouter = useCallback(
    async (ssid: string, newPass: string) => {
      tap();
      const plan = planSwitch({
        target: ssid,
        pass: newPass,
        entries: routers,
        ownApName: carApName,
      });
      if (!plan) {
        setMessage({ tone: "error", text: "That network cannot be edited." });
        return;
      }
      const ok = await runOutcome(() => runSwitchPlan(plan));
      if (ok) {
        setMessage({
          tone: "ok",
          text: `Password for “${ssid}” saved on the car.`,
        });
      }
    },
    [carApName, routers, runOutcome, runSwitchPlan, tap],
  );

  // U-84: "clear all" is gone. It was reachable only from the old manager's
  // Manage card, and a bulk destructive action does not belong in a list whose
  // whole point is that each row does one obvious thing. Removing a network is
  // a per-row action now.

  const scanNearby = useCallback(async () => {
    tap();
    const ok = await runOutcome(() => requestScan());
    // M1: the car acknowledged the search — only then do the found networks
    // earn rows (owner 2026-10-13: nearby beacons must not appear otherwise).
    if (ok) setScanShown(true);
  }, [requestScan, runOutcome, tap]);

  // -----------------------------------------------------------------------
  // STATUS — U-108: this panel no longer draws a status bar.
  // The ONE link status lives in the Remote chrome (right of Back); the panel is
  // method / setup / inventory only. `anyLink` and `btLive` stay for the
  // reachability gates below.
  // -----------------------------------------------------------------------

  // Only paired/known devices for Bluetooth — no scan results list.
  // Pairing is done in phone Settings; the app observes bonded devices.
  // U-120 Phase D (owner item 6, 2026-10-22): "the list of the paired device
  // contains dummy name paired car which is not needed." friendlyBtDeviceName
  // INVENTS "Paired car" for a device with no usable name (empty, a raw MAC —
  // sppService falls back to the MAC when the OS reports no name — or ≤2
  // chars). Those invented placeholders ARE the dummy rows: exclude exactly
  // them, so every remaining row shows a real name. (The previous guard tested
  // `d.address`, which is ALWAYS a MAC — it emptied the whole list.)
  const knownDevices = sppDevices.filter(
    (d) => friendlyBtDeviceName(d.name) !== "Paired car",
  );

  return (
    <>
      {connecting && (
        <View className="mb-2 flex-row items-center justify-between rounded-xl border border-line bg-card px-3 py-2">
          <Text className="text-[11px] font-bold text-ink">
            Connecting{connectingAddress ? ` to ${connectingAddress}` : "…"}
          </Text>
          <Pressable
            onPress={() => {
              tap();
              cancelConnect?.();
            }}
            hitSlop={6}
            className="rounded-full border border-line px-2.5 py-1"
          >
            <Text className="text-[10px] font-bold text-muted">Cancel</Text>
          </Pressable>
        </View>
      )}
      {/* 2026-12-20 (owner): THREE separate sections. They do not have to be
        equal widths: Connection (method + setup + paired cars), Networks (the
        list manager) and Car network (the settings shared by both methods).
        Every section scrolls on its own so nothing is squashed on short
        landscape screens. */}
      <View
        className={
          fillHeight
            ? "w-full min-h-0 flex-1 flex-row items-stretch gap-2"
            : "w-full flex-row items-start gap-2"
        }
      >
        {/* ── Section 1: Connection — method + setup + paired cars ── */}
        <View
          testID="conn-section-connection"
          className={
            fillHeight
              ? "min-h-0 min-w-0 rounded-xl border border-line bg-surface p-2"
              : "min-w-0 rounded-xl border border-line bg-surface p-2"
          }
          style={{ flexGrow: 1.05, flexShrink: 1, flexBasis: 0 }}
        >
          <Text className="mb-1 flex-shrink-0 text-[11px] font-black uppercase tracking-widest text-navy">
            Connection
          </Text>
          <ScrollView
            className={fillHeight ? "min-h-0 flex-1" : "min-h-0"}
            contentContainerStyle={{ gap: 6, paddingBottom: 2 }}
            showsVerticalScrollIndicator
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            {/* 2026-12-13 (owner: the car runs ONE radio at a time now). While a
            link is live there is nothing to choose: the tab shows the live
            link, and the network manager below it. Both methods come back
            only when the car has no link — the same sequence the firmware
            follows. */}
            {anyLink ? (
              <LinkedCard
                btLive={btLive}
                reportedSsid={reportedSsid}
                carApName={carApName}
                controlIp={controlPageReachable ? controlIp : null}
              />
            ) : (
              <>
                {/* M1: the method row is the METHOD ONLY — no status text, no
            disconnect, no Bluetooth details (all in the strip above). */}

                {/* U-97: the two methods, equal cards. Choosing one swaps the setup
            card below (and the right pane follows). Narrow screens stack
            them so neither label clips. */}
                <View
                  className={
                    stackMethods ? "flex-col gap-1.5" : "flex-row gap-1.5"
                  }
                  testID="conn-methods"
                >
                  {CONNECTION_METHODS.map((m) => {
                    const selected = m.id === method;
                    return (
                      <Pressable
                        key={m.id}
                        onPress={() => {
                          if (selected) return;
                          tap();
                          onMethodChange(m.id);
                          setMessage(null);
                          // M1: a method swap is a fresh surface — drop the explicit
                          // scan rows and any stale "join this network" instruction.
                          setScanShown(false);
                          setPendingJoinSsid(null);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={m.label}
                        accessibilityState={{ selected }}
                        testID={`conn-method-${m.id}`}
                        className={`min-h-11 min-w-[108px] flex-1 flex-row items-center justify-center gap-1 rounded-xl border-2 px-2 py-2 ${
                          selected
                            ? "border-select-ink bg-select-bg"
                            : "border-line bg-card"
                        } active:opacity-70`}
                      >
                        <Feather
                          name={METHOD_ICON[m.id]}
                          size={13}
                          color={selected ? accent : "#475569"}
                        />
                        <Text
                          numberOfLines={1}
                          className={`text-[12px] font-black ${
                            selected ? "text-select-ink" : "text-ink"
                          }`}
                        >
                          {m.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {/* Stub: other communication types the ESP/Arduino family can use.
                    These are placeholders only; they are not connectable yet. */}
                <View className="flex-row flex-wrap gap-1.5" testID="conn-other-methods">
                  {[
                    { id: "ble", label: "BLE", icon: "bluetooth" as const },
                    { id: "espnow", label: "ESP-NOW", icon: "zap" as const },
                    { id: "mqtt", label: "MQTT", icon: "send" as const },
                    { id: "lora", label: "LoRa", icon: "radio" as const },
                    { id: "zigbee", label: "Zigbee", icon: "share-2" as const },
                    { id: "thread", label: "Thread", icon: "layers" as const },
                    { id: "uart", label: "UART", icon: "terminal" as const },
                    { id: "i2c", label: "I2C", icon: "git-branch" as const },
                    { id: "spi", label: "SPI", icon: "activity" as const },
                    { id: "can", label: "CAN", icon: "truck" as const },
                    { id: "rs485", label: "RS485", icon: "repeat" as const },
                    { id: "modbus", label: "Modbus", icon: "sliders" as const },
                    { id: "coap", label: "CoAP", icon: "globe" as const },
                    { id: "rf", label: "RF", icon: "radio" as const },
                    { id: "esp32", label: "ESP32", icon: "cpu" as const },
                    { id: "arduino", label: "Arduino", icon: "code" as const },
                  ].map((s) => (
                    <View
                      key={s.id}
                      className="min-h-8 flex-row items-center gap-1 rounded-full border border-dashed border-line bg-card px-2 py-1"
                    >
                      <Feather name={s.icon} size={11} color="#94a3b8" />
                      <Text className="text-[10px] font-bold text-muted">
                        {s.label}
                      </Text>
                      <Text className="text-[9px] text-muted">soon</Text>
                    </View>
                  ))}
                </View>

              </>
            )}

            {transportSwitch.line && !overlayMessages ? (
              <InlineMessage tone="info">{transportSwitch.line}</InlineMessage>
            ) : null}

            {/* ONE message surface for the whole section — it sits at the top of
            the LEFT pane so a confirmation or a failure is never below the
            fold of either pane. */}
            {message && !overlayMessages ? (
              <InlineMessage tone={message.tone}>{message.text}</InlineMessage>
            ) : null}
          </ScrollView>
        </View>

        {/* ── Section 2: Networks — the one network list manager ── */}
        {method === "wifi" || method === "bluetooth" ? (
          <View
            testID="conn-section-networks"
            className={
              fillHeight
                ? "min-h-0 min-w-0 rounded-xl border border-line bg-surface p-2"
                : "min-w-0 rounded-xl border border-line bg-surface p-2"
            }
            style={{ flexGrow: 1.55, flexShrink: 1, flexBasis: 0 }}
          >
            <Text className="mb-1 flex-shrink-0 text-[11px] font-black uppercase tracking-widest text-navy">
              Networks
            </Text>
            <ScrollView
              className={fillHeight ? "min-h-0 flex-1" : "min-h-0"}
              contentContainerStyle={{ gap: 6, paddingBottom: 2 }}
              showsVerticalScrollIndicator
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              {method === "bluetooth" ? (
                <>
                  <BtInventory
                    devices={knownDevices}
                    busy={busy}
                    linked={anyLink}
                    onConnect={connectBluetooth}
                    onForget={forgetPairedCar}
                  />
                  {!anyLink ? (
                    <View className="flex-row items-center gap-2">
                      {sppSupported === false ? (
                        <InlineMessage tone="error">
                          Classic Bluetooth is not available in this build of the app. It
                          needs the latest APK — an update over Wi-Fi cannot add it. Use
                          WiFi (LAN) in the meantime.
                        </InlineMessage>
                      ) : (
                        <ActionButton
                          label={(sppStatus as string) === "scanning" ? "Searching…" : "Find my car"}
                          icon="bluetooth"
                          onPress={() => void scanBluetooth()}
                          disabled={busy || (sppStatus as string) === "scanning"}
                          testID="conn-bt-scan"
                        />
                      )}
                    </View>
                  ) : null}
                </>
              ) : null}
              {method === "wifi" && !anyLink && setupTarget ? (
                <View
                  className="min-h-10 min-w-0 flex-row items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2"
                  testID="conn-wifi-target-info"
                >
                  <Feather name="wifi" size={13} color="#475569" />
                  <Text
                    numberOfLines={1}
                    className="min-w-0 flex-1 text-[11px] text-muted"
                  >
                    {wifiTargetInfo ?? "Network not known yet"}
                  </Text>
                </View>
              ) : null}
              {anyLink ? (
                <View testID="switch-networks">
                  <WifiPanel
                    phoneSsid={hub.phoneSsid}
                    routers={routers}
                    scanned={carScan ?? []}
                    busy={busy}
                    reachable={anyLink}
                    pendingSsid={pendingJoinSsid}
                    manage={manage}
                    fillHeight={false}
                    inlineList
                    showScanned={scanShown}
                    sendCmd={sendCommand}
                    onSwitch={(s) => void switchRouter(s)}
                    onForget={(s) => void deleteRouter(s)}
                    onEdit={(s, p) => void editRouter(s, p)}
                    onAdd={(ssid, pass) =>
                      void (async () => {
                        const plan = planSwitch({
                          target: ssid,
                          pass,
                          entries: routers,
                          ownApName: carApName,
                        });
                        if (!plan) {
                          setMessage({
                            tone: "error",
                            text: "That network cannot be used.",
                          });
                          return;
                        }
                        const ok = await runOutcome(() => runSwitchPlan(plan));
                        if (ok) {
                          setPendingJoinSsid(ssid);
                          setMessage({
                            tone: "ok",
                            text: `The car is switching to “${ssid}”.`,
                          });
                        }
                      })()
                    }
                    onScan={() => void scanNearby()}
                    onInputFocus={onInputFocus}
                  />
                </View>
              ) : (
                <ConnectionCard
                  title="Networks"
                  subtitle="Connect to the car to add, edit or switch Wi-Fi networks."
                  icon="wifi"
                  testID="networks-locked"
                />
              )}
            </ScrollView>
          </View>
        ) : null}

        {/* ── Section 3: Car network — common to both methods ── */}
        <View
          testID="conn-section-common"
          className={
            fillHeight
              ? "min-h-0 min-w-0 rounded-xl border border-line bg-surface p-2"
              : "min-w-0 rounded-xl border border-line bg-surface p-2"
          }
          style={{ flexGrow: 0.95, flexShrink: 1, flexBasis: 0 }}
        >
          <Text className="mb-1 flex-shrink-0 text-[11px] font-black uppercase tracking-widest text-navy">
            Car network
          </Text>
          <ScrollView
            className={fillHeight ? "min-h-0 flex-1" : "min-h-0"}
            contentContainerStyle={{ gap: 6, paddingBottom: 2 }}
            showsVerticalScrollIndicator
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            <View
              className="rounded-lg border border-line bg-card p-2"
              testID="car-network-card"
            >
              {/* U-121 B2 (owner 2026-10-24): *"add the feature of the entering
                  the wifi network the car is at for the user along with the
                  broadcast ip address for the control and most of the time set
                  automatically and auto filled too"* — BOTH facts, in this one
                  card, auto-filled most of the time:
                    1. THE CAR'S WI-FI NETWORK — editable, persisted per car
                       (carSsidAnswer), auto-filled from car truth so the
                       common case needs no typing;
                    2. THE BROADCAST IP FOR THE CONTROL — read-only, read from
                       the car, the fleet default only as a last resort (never
                       a free-text guess: the car uses it to find its own WS
                       client, not to be reconfigured). */}
              <View className="flex-row items-center gap-1">
                <Feather name="map-pin" size={12} color="#475569" />
                <Text className="text-[10px] font-black text-ink">
                  The car is on
                </Text>
                {carNetworkHint || carSsidAnswer ? (
                  <Text className="ml-auto text-[9px] font-bold text-success">
                    saved
                  </Text>
                ) : null}
              </View>
              <View className="mt-0.5 flex-row items-center gap-1.5">
                <TextInput
                  value={ssidDraft ?? reportedSsid ?? ""}
                  onChangeText={setSsidDraft}
                  onFocus={onInputFocus}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="the network the car is on"
                  placeholderTextColor="#94a3b8"
                  className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1.5 text-[11px] text-ink"
                  testID="car-network-ssid-input"
                />
                <Pressable
                  onPress={() => {
                    tap();
                    setSsidPickOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Choose the car's network from a list"
                  accessibilityState={{ expanded: ssidPickOpen }}
                  className="self-stretch items-center justify-center rounded-md border border-line bg-surface px-2"
                  testID="car-network-ssid-picker"
                >
                  <Feather name="chevron-down" size={16} color={accent} />
                </Pressable>
                <Feather
                  name="check"
                  size={16}
                  color={accent}
                  onPress={() => {
                    tap();
                    setCarSsidAnswer(ssidDraft ?? "");
                    setSsidDraft(null);
                    setMessage({
                      tone: "ok",
                      text: (ssidDraft ?? "").trim()
                        ? "Car's network saved — used whenever the car cannot report it."
                        : "Car's network cleared — the app follows the car's own report.",
                    });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Save the car's Wi-Fi network"
                  testID="car-network-ssid-save"
                />
              </View>
              <Text className="mt-0.5 text-[9px] leading-3 text-muted">
                {reportedSsid
                  ? `From the car ("${reportedSsid}").`
                  : "Not reported yet — type the network it is on."}
              </Text>

              {/* U-124 ⑨: the MATCH, and the prompt it earns. Same one-line
                  shape the owner approved for "Join <ssid> on this phone" —
                  short, imperative, no paragraph. It names the CAR's network
                  only: the PHONE's own network has exactly one home on this
                  screen (the Remote's first bar), so the single-copy rule
                  holds while the owner's "prompt to change the phone's
                  network if the two networks doesn match" is answered. */}
              {carNetMatch === "different" && reportedSsid ? (
                <View
                  className="mt-1.5 rounded-lg border border-line bg-card p-2"
                  testID="car-net-mismatch"
                >
                  <View className="flex-row items-center gap-1.5">
                    <Feather name="smartphone" size={12} color={accent} />
                    <Text className="flex-1 text-[11px] leading-4 text-ink">
                      Switch this phone's Wi-Fi to{" "}
                      <Text className="font-bold">{reportedSsid}</Text> to match
                      the car
                    </Text>
                  </View>
                </View>
              ) : null}

              {controlPageReachable ? (
                <>
                  <View
                    className="mt-1.5 flex-row items-center gap-1"
                    testID="car-network-ip"
                  >
                    <Feather name="radio" size={11} color="#475569" />
                    <Text className="text-[10px] font-black text-ink">
                      Control address
                    </Text>
                    <Text
                      numberOfLines={1}
                      className="ml-auto text-[10px] font-bold text-navy"
                    >
                      {controlIp}
                    </Text>
                  </View>
                  <Text className="mt-0.5 text-[9px] leading-3 text-muted">
                    Read from the car.
                  </Text>
                </>
              ) : null}

              <Text className="mt-1.5 text-[9px] leading-3 text-muted">
                Car address (IP or {CAR_MDNS_HOST}) — Empty = automatic.
              </Text>
              <View className="mt-1 flex-row items-center gap-1.5">
                <TextInput
                  value={hintDraft ?? carNetworkHint ?? ""}
                  onChangeText={setHintDraft}
                  onFocus={onInputFocus}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="IP or hostname"
                  placeholderTextColor="#94a3b8"
                  className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1.5 text-[11px] text-ink"
                  testID="car-network-input"
                />
                <Feather
                  name="check"
                  size={16}
                  color={accent}
                  onPress={() => {
                    tap();
                    setCarNetworkHint(hintDraft ?? "");
                    setHintDraft(null);
                    setMessage({
                      tone: "ok",
                      text: (hintDraft ?? "").trim()
                        ? "Car network saved — discovery will look there first."
                        : "Car network cleared — discovery is automatic again.",
                    });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Save the car network"
                  testID="car-network-save"
                />
              </View>
            </View>
            {/* Phone network (this phone) — shown here so the car's and the
                phone's networks sit together before Connect. */}
            {hub.phoneSsid ? (
              <View className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5">
                <Feather name="smartphone" size={11} color="#475569" />
                <Text className="text-[10px] font-black text-ink">Phone network</Text>
                <Text numberOfLines={1} className="ml-auto text-[10px] font-bold text-navy">
                  {hub.phoneSsid}
                </Text>
              </View>
            ) : null}

            {/* Connect action on the third half, after car + phone network + ip. */}
            {!anyLink && method === "wifi" && methodDef && setupTarget ? (
              <MethodSetup
                method={methodDef}
                target={setupTarget}
                busy={busy}
                carOnRouter={carOnRouter}
                sppSupported={sppSupported}
                sppStatus={sppStatus}
                onScanBluetooth={() => void scanBluetooth()}
                onConnectBluetooth={connectBluetooth}
                onConnectWifi={connectWifi}
                targetInfo={wifiTargetInfo}
              />
            ) : null}

            {/* U-124 ⑨ — the dropdown itself: one list, one tap, the field
                fills. The card keeps its own typing path (a network the car
                has never heard of can still be named), so the selector is an
                addition, not a replacement. */}
          </ScrollView>
        </View>
      </View>
      <Modal
        transparent
        visible={ssidPickOpen}
        animationType="fade"
        onRequestClose={() => setSsidPickOpen(false)}
        statusBarTranslucent
      >
        <View
          className="flex-1 items-center justify-center"
          style={{ backgroundColor: "rgba(15,23,42,0.55)" }}
        >
          <Pressable
            className="absolute inset-0"
            onPress={() => setSsidPickOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close the network list"
          />
          <View className="relative w-[88%] max-w-[340px] rounded-2xl border border-line bg-card p-3">
            <Text className="text-[10px] font-black uppercase tracking-widest text-muted">
              Which network is the car on?
            </Text>
            <ScrollView
              className="mt-2 max-h-[240px]"
              nestedScrollEnabled
              showsVerticalScrollIndicator
            >
              {netChoices.length === 0 ? (
                <Text className="py-1 text-[11px] text-muted">
                  No networks known yet — type it below instead.
                </Text>
              ) : (
                netChoices.map((c) => {
                  const active =
                    c.toUpperCase() ===
                    (ssidDraft ?? reportedSsid ?? "").trim().toUpperCase();
                  return (
                    <Pressable
                      key={c}
                      onPress={() => {
                        tap();
                        setSsidDraft(c);
                        setSsidPickOpen(false);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`The car is on ${c}`}
                      accessibilityState={{ selected: active }}
                      className="flex-row items-center gap-2 rounded-lg px-2 py-2"
                      testID={`car-network-ssid-option-${c}`}
                    >
                      <Feather
                        name={active ? "check-circle" : "wifi"}
                        size={13}
                        color={active ? "#059669" : accent}
                      />
                      <Text
                        numberOfLines={1}
                        className={`flex-1 text-[11px] font-semibold text-ink ${
                          active ? "font-bold" : ""
                        }`}
                      >
                        {c}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
            <Pressable
              onPress={() => setSsidPickOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Keep what is typed"
              className="mt-2 items-center rounded-lg border border-line bg-surface py-1.5"
              testID="car-network-ssid-picker-cancel"
            >
              <Text className="text-[11px] font-bold text-navy">Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

// =====================================================================
// LinkedCard — the one link the car has, and the rule that follows from it.
//
// 2026-12-13: firmware 3.0.18 runs ONE radio at a time. Bluetooth owns the link
// ⇒ the car's Wi-Fi radio is off; Wi-Fi owns it ⇒ Bluetooth is stopped. So while
// a link is live there is nothing to choose, and offering the other method's
// connect button would only fail. This card states which link is live, where it
// is, and that disconnecting brings both methods back.
// =====================================================================
function LinkedCard({
  btLive,
  reportedSsid,
  carApName,
  controlIp,
}: {
  btLive: boolean;
  reportedSsid: string | null;
  carApName: string | null;
  controlIp: string | null;
}) {
  const methodLabel = btLive ? "Bluetooth" : "Wi-Fi";
  const network = reportedSsid ?? (btLive ? null : carApName);
  return (
    <ConnectionCard
      title={`${methodLabel} connected`}
      subtitle={network}
      icon={btLive ? "bluetooth" : "wifi"}
      tone="live"
      testID="conn-live"
    >
      {controlIp ? (
        <View className="flex-row items-center gap-1" testID="conn-live-ip">
          <Feather name="radio" size={11} color="#475569" />
          <Text className="text-[10px] font-black text-ink">Address</Text>
          <Text
            numberOfLines={1}
            className="ml-auto text-[10px] font-bold text-navy"
          >
            {controlIp}
          </Text>
        </View>
      ) : null}
      <Text className="mt-1 text-[10px] leading-3 text-muted">
        {`The car's ${btLive ? "Wi-Fi" : "Bluetooth"} radio is off while ` +
          `${methodLabel} is connected. Disconnect to offer both methods again.`}
      </Text>
    </ConnectionCard>
  );
}

// =====================================================================
// BtInventory — the paired/known cars, ALWAYS visible left-bottom.
// Friendly names only (M1: no raw hex MAC here — that belongs on a profile
// surface). U-70's bounded window is kept: a long paired list scrolls inside
// its own box and never stretches the page ("the list of the bluetooth device
// found while scanning are too long, please keep all those in a scrolling
// window").
// =====================================================================
function BtInventory({
  devices,
  busy,
  linked = false,
  onConnect,
  onForget,
}: {
  devices: readonly KnownBtDevice[];
  busy: boolean;
  linked?: boolean;
  onConnect: (
    address: string,
    name?: string | null,
    bonded?: boolean,
  ) => Promise<void>;
  onForget?: (address: string, name?: string | null) => Promise<void>;
}) {
  const accent = useAccentColor();
  return (
    <View className="gap-1" testID="conn-bt-paired">
      <Text className="text-[10px] font-black uppercase tracking-wide text-muted">
        Paired cars
      </Text>
      {devices.length === 0 ? (
        <Text className="py-0.5 text-[11px] text-muted">
          No paired cars yet — scan to find the car.
        </Text>
      ) : (
        <View className="overflow-hidden rounded-lg border border-line bg-card">
          {devices.map((d, i) => (
            <View
              key={d.id}
              className={`flex-row items-center ${i === 0 ? "" : "border-t border-line"}`}
            >
              <Pressable
                onPress={() => void onConnect(d.id, d.name, d.bonded)}
                disabled={busy || linked}
                accessibilityRole="button"
                accessibilityLabel={`Connect to ${friendlyBtDeviceName(d.name)}`}
                accessibilityState={{ disabled: busy || linked }}
                testID={`conn-bt-device-${d.id}`}
                className="min-h-12 min-w-0 flex-1 flex-row items-center gap-2 px-3 py-3"
              >
                <Feather name="bluetooth" size={15} color={accent} />
                <Text
                  numberOfLines={1}
                  className="min-w-0 flex-1 text-[13px] font-semibold text-ink"
                >
                  {friendlyBtDeviceName(d.name)}
                </Text>
                <Text className="shrink-0 text-[10px] text-muted">
                  {d.bonded ? "Paired" : "Found"}
                </Text>
              </Pressable>
              {onForget ? (
                <Pressable
                  onPress={() => void onForget(d.id, d.name)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Forget ${friendlyBtDeviceName(d.name)}`}
                  accessibilityState={{ disabled: busy }}
                  testID={`conn-bt-forget-${d.id}`}
                  className="h-10 w-10 items-center justify-center"
                >
                  <Feather name="trash-2" size={15} color="#64748b" />
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

// =====================================================================
// MethodSetup — the selected method's card. Nothing from any other method.
// =====================================================================

function MethodSetup({
  method,
  target,
  busy,
  carOnRouter,
  sppSupported,
  sppStatus,
  onScanBluetooth,
  onConnectBluetooth,
  onConnectWifi,
  targetInfo,
}: {
  method: (typeof CONNECTION_METHODS)[number];
  target: ConnectionTarget;
  busy: boolean;
  carOnRouter: boolean;
  sppSupported: boolean;
  sppStatus: string;
  onScanBluetooth: () => void;
  onConnectBluetooth: (
    address: string,
    name?: string | null,
    bonded?: boolean,
  ) => Promise<void>;
  onConnectWifi: (t: ConnectionTargetId) => Promise<void>;
  /** The live name (and address) of the connection this card makes. */
  targetInfo?: string | null;
}) {
  // U-84: the "Where is the car?" split is GONE, and 2026-10-12 the Bluetooth
  // "What do you want to do?" chooser is gone with it. Each method now renders
  // ONE connect card on the LEFT; the router / "switch to" list lives on the
  // RIGHT pane (the section renders it for both Wi-Fi AND Bluetooth). One
  // action per method, one list — the same shape for both, exactly like the
  // phone's own Wi-Fi settings.
  return (
    <ConnectionCard
      title={method.label}
      icon={method.id === "bluetooth" ? "bluetooth" : "wifi"}
      tone="busy"
      testID={`conn-setup-${method.id}`}
    >
      <TargetBody
        target={target}
        busy={busy}
        carOnRouter={carOnRouter}
        sppSupported={sppSupported}
        sppStatus={sppStatus}
        onScanBluetooth={onScanBluetooth}
        onConnectBluetooth={onConnectBluetooth}
        onConnectWifi={onConnectWifi}
        targetInfo={targetInfo}
      />

      {/* 2026-10-10 (owner: "it show multiple things like connect and find
          the car on the network ..."). The two buttons that used to sit here -
          "Connect to the car (<ip>)" and "Find the car on this network" - were
          redundant, not extra capability: handleWifiConnect already runs the
          same remembered-lease + /24 sweep on BOTH failure paths (refused and
          half-open), and resolveDial already dials the car-reported lease.
          Connect is now the single action, and it covers what both did. */}

      {/* 2026-10-12: the Bluetooth router surface moved OUT of this card — the
          SAME networks list (ROUTERS;… commands over the live link) now always
          renders in the section's RIGHT pane for Bluetooth, mirroring Wi-Fi. */}
    </ConnectionCard>
  );
}

function TargetBody({
  target,
  busy,
  carOnRouter,
  sppSupported,
  sppStatus,
  onScanBluetooth,
  onConnectWifi,
  targetInfo,
}: {
  target: ConnectionTarget;
  busy: boolean;
  carOnRouter: boolean;
  sppSupported: boolean;
  sppStatus: string;
  onScanBluetooth: () => void;
  onConnectBluetooth: (
    address: string,
    name?: string | null,
    bonded?: boolean,
  ) => Promise<void>;
  onConnectWifi: (t: ConnectionTargetId) => Promise<void>;
  targetInfo?: string | null;
}) {
  const unavailable = targetUnavailableReason(target.id, {
    carOnOwnRouter: carOnRouter,
  });

  // Keep the alternate method available while another transport is live;
  // the hub closes that transport before dialing this one.
  const btLive = sppStatus === "connected";

  return (
    <View>
      {/* U-84: the per-target "requirement" paragraph is gone. It was guidance
          text describing the control directly beneath it — the owner named
          subtitles like this as part of the mess. If a target genuinely cannot
          be used, TargetBody says why in place, where it applies. */}
      {target.id === "bt-spp" && !btLive ? (
        <View className="mt-2 gap-2">
          {/* U-69: if classic Bluetooth is not in this build, say so HERE with
              the reason, instead of offering a button that can only fail. */}
          {sppSupported === false ? (
            <InlineMessage tone="error">
              Classic Bluetooth is not available in this build of the app. It
              needs the latest APK — an update over Wi-Fi cannot add it. Use
              WiFi (LAN) in the meantime.
            </InlineMessage>
          ) : (
            <View className="flex-row items-center gap-2">
              <ActionButton
                label={sppStatus === "scanning" ? "Searching…" : "Find my car"}
                icon="bluetooth"
                onPress={onScanBluetooth}
                disabled={
                  busy || sppStatus === "scanning" || Boolean(unavailable)
                }
                testID="conn-bt-scan"
              />
            </View>
          )}
          {unavailable ? (
            <InlineMessage tone="info">{unavailable}</InlineMessage>
          ) : null}
          {/* The found-device LIST is not rendered here (U-70 put it in the
              RIGHT pane, M1 then moved it to the left-bottom BtInventory where
              "the paired list must not vanish when a link comes up"). This
              card is the ONE action; keeping a list comment here as a warning,
              because every earlier layout left a copy of the list behind when
              it moved. */}
        </View>
      ) : null}
      {/* U-86: one Connect action, whatever network the car is on. */}
      {target.id === "car-wifi" ? (
        <View className="mt-2 gap-2">
          {/* 2026-12-14 (owner): the network this button joins comes FIRST, as
              one live line, then the action as a proper-sized button. */}
          <View
            className="min-h-10 min-w-0 flex-row items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2"
            testID="conn-wifi-target-info"
          >
            <Feather name="wifi" size={13} color="#475569" />
            <Text
              numberOfLines={1}
              className="min-w-0 flex-1 text-[11px] text-muted"
            >
              {targetInfo ?? "Network not known yet"}
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            <ActionButton
              label="Connect"
              icon="wifi"
              onPress={() => void onConnectWifi(target.id)}
              disabled={busy || Boolean(unavailable)}
              testID={`conn-wifi-connect-${target.id}`}
            />
          </View>
          {unavailable ? (
            <InlineMessage tone="info">{unavailable}</InlineMessage>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
