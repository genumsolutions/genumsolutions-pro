// =====================================================================
// connection/ConnectivityTab — the 2026-12-22 action layout.
//
// The owner's design (three reference screens + the connectivity architecture
// PDF, root folder): a LANDSCAPE two-pane surface.
//
//   LEFT (35%)  CONNECTION STATUS card (pill, target, protocol, animated
//               progress while connecting, ONE Disconnect button) + SAVED
//               PROFILES / RECENT DEVICES (one tap to reconnect).
//   RIGHT (65%) five method tabs: Bluetooth | Wi-Fi | Wired USB | RF Bridge |
//               Cloud. Only Bluetooth and Wi-Fi are wired; the other three are
//               marked SOON and open one honest "coming in V2.0" panel.
//
// Owner rule 2026-12-22 (P-05):
//   - the DISCONNECT button lives ONLY in the left half, in the top
//     CONNECTION STATUS card — never in the Bluetooth / Wi-Fi bodies;
//   - the CONNECT button lives ONLY in the right half (the method body), ONE
//     button with the SAME design for every method;
//   - the connect flow shows its steps (Closing…, Waiting…, Opening…) with an
//     animation, and every step is announced once (no duplicate notices).
//
// The car serves ONE method while a client is connected (firmware 1.0.9) and
// turns the other off; both are offered again when nothing is connected. The
// hub's handlers close the live sibling before dialling, so the tab never
// offers a connect that can only fail while a link is live.
// =====================================================================
import React, { useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Alert,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";

import { CAR_MDNS_HOST } from "./discoveryPlan";
import { isOwnApName, normalizeRouters } from "./routerList";
import { planSwitch } from "./commands";
import type { useControlHub } from "../useControlHub";
import { fetchKnownDevices, type KnownDevice } from "../../../services/deviceProfileRegistryService";
import { useAccentColor } from "../../../theme/accent";
import { feedbackTap } from "../../../services/hapticsService";

type Hub = ReturnType<typeof useControlHub>;

export type ConnectivityTabProps = {
  hub: Hub;
  fillHeight?: boolean;
};

type TabId = "bluetooth" | "wifi" | "usb" | "rf" | "cloud";
type WifiMode = "auto" | "ap" | "hotspot";

const TABS: { id: TabId; label: string; icon: React.ComponentProps<typeof Feather>["name"]; soon: boolean }[] = [
  { id: "bluetooth", label: "Bluetooth", icon: "bluetooth", soon: false },
  { id: "wifi", label: "Wi-Fi", icon: "wifi", soon: false },
  { id: "usb", label: "Wired USB", icon: "hard-drive", soon: true },
  { id: "rf", label: "RF Bridge", icon: "radio", soon: true },
  { id: "cloud", label: "Cloud", icon: "cloud", soon: true },
];

const WIFI_MODES: { id: WifiMode; label: string; hint: string; icon: React.ComponentProps<typeof Feather>["name"] }[] = [
  { id: "auto", label: "Auto-Scan (mDNS)", hint: "Scan local network", icon: "search" },
  { id: "ap", label: "Direct Car AP", hint: "Connect to the car hotspot", icon: "wifi" },
  { id: "hotspot", label: "Phone Hotspot", hint: "Car joins your hotspot", icon: "smartphone" },
];

const SOON_CARDS: { title: string; note: string; icon: React.ComponentProps<typeof Feather>["name"] }[] = [
  { title: "Wired USB OTG", note: "Direct serial debugging and OTA control (115200 baud)", icon: "hard-drive" },
  { title: "RF Bridge", note: "Long-range links over ESP-NOW or LoRa (outdoor racing)", icon: "radio" },
  { title: "Cloud MQTT / Internet", note: "Remote control, telemetry and GPS from anywhere", icon: "cloud" },
];

// ONE connect-button design for every method (owner P-05: "same design for
// all the methods"). Bluetooth and Wi-Fi both render this exact block.
const CONNECT_BTN =
  "min-h-11 items-center justify-center rounded-lg bg-success py-2.5";
const CONNECT_BTN_TXT =
  "text-[11px] font-black uppercase tracking-wide text-white";

export function ConnectivityTab({ hub, fillHeight = false }: ConnectivityTabProps) {
  const accent = useAccentColor();
  // Phase 6B: saved devices come from user_devices / control_profiles too,
  // not only from the phone's bonded Bluetooth list.
  const [knownDevices, setKnownDevices] = useState<KnownDevice[]>([]);
  useEffect(() => {
    let active = true;
    void fetchKnownDevices()
      .then((r) => {
        if (active) setKnownDevices(r.devices);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  const [tab, setTab] = useState<TabId>("wifi");
  // Remember the last method the user raised so the Connectivity tab reopens
  // on it instead of always defaulting to Wi-Fi (owner: keep last used).
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const v = await AsyncStorage.getItem("genum.conn.lastMethod");
        if (active && (v === "bluetooth" || v === "wifi")) setTab(v as TabId);
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    AsyncStorage.setItem("genum.conn.lastMethod", tab).catch(() => {});
  }, [tab]);
  const [wifiMode, setWifiMode] = useState<WifiMode>("auto");
  const [hostDraft, setHostDraft] = useState<string | null>(null);
  const [portDraft, setPortDraft] = useState("81");
  // Phone Hotspot: this phone's hotspot name and password. Only the NAME is
  // remembered on the phone; the password is never stored.
  const [hotspotSsid, setHotspotSsid] = useState("");
  const [hotspotPass, setHotspotPass] = useState("");
  const [hotspotBusy, setHotspotBusy] = useState(false);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const v = await AsyncStorage.getItem("genum.conn.hotspot");
        if (active && v) setHotspotSsid(v);
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, []);
  // The Bluetooth device the ONE Connect button dials (default: first paired
  // car). Tapping a paired row selects it; the row itself never dials.
  const [selectedBt, setSelectedBt] = useState<string | null>(null);

  const {
    error,
    sppDevices,
    sppStatus,
    sppSupported,
    btLinked,
    wifiConnected,
    connecting,
    connectStage,
    carApName,
    carSsid,
    carNetworks,
    carNetworkHint,
    phoneSsid,
    handleScan,
    handleConnect,
    handleWifiConnect,
    cancelConnect,
    handleBtDisconnect,
    handleWifiDisconnect,
    forgetBluetoothDevice,
    runSwitchPlan,
    requestRouter,
    setCarNetworkHint,
  } = hub;

  const anyLink = btLinked || wifiConnected;
  // One link at a time: once a method is connected, the other method turns
  // off until the car is free again (owner: save complexity/resources).
  const activeMethod: TabId | null = btLinked
    ? "bluetooth"
    : wifiConnected
      ? "wifi"
      : null;
  // `busy` covers the whole attempt, including the steps after a transport
  // reports disconnected during a handoff (connectStage stays set until the
  // attempt ends, so the progress line never blinks off).
  const busy = connecting || connectStage != null || hotspotBusy;
  const status = busy ? "CONNECTING" : anyLink ? "CONNECTED" : "OFFLINE";
  const liveBt = useMemo(
    () => sppDevices.find((d) => (d as { connected?: boolean }).connected),
    [sppDevices],
  );
  const bondedDevices = useMemo(
    () => sppDevices.filter((d) => d.bonded === true),
    [sppDevices],
  );
  const selectedDevice =
    bondedDevices.find((d) => d.address === selectedBt) ??
    bondedDevices[0] ??
    null;
  // 2026-12-22 (owner): the target line names the network the car is REALLY
  // on (car truth: carSsid / carApName / phoneSsid), never a fixed "Wi-Fi
  // Direct" label. A router link must not read as the car's own hotspot.
  const ownApUpper = (carApName ?? "").trim().toUpperCase();
  const carSsidUpper = (carSsid ?? "").trim().toUpperCase();
  const phoneUpper = (phoneSsid ?? "").trim().toUpperCase();
  const carOnOwnHotspotNow =
    carSsidUpper !== "" &&
    (carSsidUpper === ownApUpper || isOwnApName(carSsid));
  const carOnPhoneNow =
    carSsidUpper !== "" && phoneUpper !== "" && carSsidUpper === phoneUpper;
  // Car truth fixes the Wi-Fi mode while a Wi-Fi link is live: own hotspot ->
  // Direct Car AP; this phone's hotspot (SSID or hotspot name) -> Phone
  // Hotspot; any other network -> Auto-Scan.
  const hotspotUpper = hotspotSsid.trim().toUpperCase();
  const liveWifiMode: WifiMode | null = wifiConnected
    ? carOnOwnHotspotNow
      ? "ap"
      : carOnPhoneNow || (hotspotUpper !== "" && carSsidUpper === hotspotUpper)
        ? "hotspot"
        : "auto"
    : null;
  // A live link owns the tab: never leave the other method selected on screen.
  useEffect(() => {
    if (activeMethod !== null && tab !== activeMethod) setTab(activeMethod);
  }, [activeMethod, tab]);
  useEffect(() => {
    if (liveWifiMode !== null && wifiMode !== liveWifiMode) setWifiMode(liveWifiMode);
  }, [liveWifiMode, wifiMode]);
  // Phase 6D: recent Wi-Fi networks from this car's saved history
  // (car_profiles.wifi_history, synced through the hub's savedPrefs). Entries
  // already listed above as a paired hotspot, a car router or the phone's own
  // network are skipped, so the pane never shows the same network twice.
  const recentNetworks = useMemo(() => {
    const known = new Set(
      [carApName ?? "", ...carNetworks, phoneSsid ?? "", hotspotSsid.trim()]
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    return (hub.savedPrefs?.wifiHistory ?? [])
      .filter((h) => h?.ssid && !known.has(h.ssid.trim().toLowerCase()))
      .slice(0, 3);
  }, [hub.savedPrefs?.wifiHistory, carApName, carNetworks, phoneSsid, hotspotSsid]);

  const target = btLinked
    ? liveBt?.name || liveBt?.address || "Bluetooth car"
    : wifiConnected
      ? carOnOwnHotspotNow
        ? `Car hotspot · ${carSsid || carApName}`
        : carOnPhoneNow
          ? `Phone hotspot · ${carSsid}`
          : carSsid
            ? `Router · ${carSsid}`
            : "Wi-Fi link"
      : "No car selected";
  const protocolLine = busy
    ? connectStage ?? "Opening the link…"
    : btLinked
      ? "Bluetooth SPP"
      : wifiConnected
        ? "WebSocket on port 81"
        : "Pick a method on the right";

  // Direct Car AP always shows the car's own hotspot gateway; a remembered
  // router address must not appear there.
  const host =
    wifiMode === "ap"
      ? "192.168.245.1"
      : wifiMode === "hotspot"
        ? ""
        : hostDraft ?? carNetworkHint ?? CAR_MDNS_HOST;

  // ---- connect-step animation: a pulsing dot + a sliding progress bar ----
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!busy) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 650,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 650,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [busy, pulse]);

  // Phone Hotspot end-to-end:
  //   - no live link: the car is already on this phone's hotspot; just dial.
  //   - Bluetooth linked: send the hotspot name + password to the car (ADD +
  //     USE), close Bluetooth, then find the car on the phone hotspot network.
  const connectHotspot = async () => {
    if (busy) return;
    const ssid = hotspotSsid.trim();
    if (!anyLink) {
      void handleWifiConnect(undefined, "hotspot");
      return;
    }
    if (!ssid) {
      Alert.alert(
        "Hotspot name needed",
        "Type the name of this phone's hotspot first.",
      );
      return;
    }
    setHotspotBusy(true);
    AsyncStorage.setItem("genum.conn.hotspot", ssid).catch(() => {});
    try {
      const entries = normalizeRouters(carNetworks, {
        ownApName: carApName,
        activeSsid: carSsid,
      });
      const plan = planSwitch({
        target: ssid,
        pass: hotspotPass,
        entries,
        ownApName: carApName,
      });
      if (!plan) {
        Alert.alert("Could not use that hotspot", "Pick another hotspot name.");
        return;
      }
      const outcome = await runSwitchPlan(plan);
      if (!outcome.ok) {
        Alert.alert("Could not send the hotspot to the car", outcome.reason);
        return;
      }
      // Close the live link so the car can join the phone hotspot.
      if (btLinked) await handleBtDisconnect();
      else if (wifiConnected) await handleWifiDisconnect();
      // The car needs time to join the hotspot and get a lease. Try to reach
      // it a few times; the first success ends the flow.
      let last: { ok: boolean; reason?: string } = {
        ok: false,
        reason: "The car did not answer.",
      };
      for (let i = 0; i < 3; i++) {
        await new Promise((r) => setTimeout(r, i === 0 ? 6000 : 4000));
        last = await handleWifiConnect(undefined, "hotspot");
        if (last.ok) break;
      }
      if (!last.ok && last.reason) {
        Alert.alert("Could not reach the car on the phone hotspot", last.reason);
      }
    } catch (e) {
      Alert.alert(
        "Could not reach the car on the phone hotspot",
        e instanceof Error ? e.message : "Try again.",
      );
    } finally {
      setHotspotBusy(false);
    }
  };

  const connectWifi = () => {
    if (busy) return;
    // 2026-12-22 (owner): the selected mode is passed to the hub so each mode
    // connects ONLY the way its name says (Direct Car AP = the car's hotspot,
    // Phone Hotspot = this phone's network, Auto-Scan = whatever answers).
    if (wifiMode === "hotspot") {
      // The car joins the phone hotspot (provisioned over Bluetooth when it is
      // linked, else already joined); then find it on this phone's network.
      void connectHotspot();
      return;
    }
    if (anyLink) return;
    if (wifiMode === "ap") {
      // Direct Car AP: the hub dials ONLY the car's own hotspot gateway.
      void handleWifiConnect(undefined, "ap");
      return;
    }
    // Auto-Scan with no typed or saved address: let the hub run its full
    // discovery (genum-car.local, balance-bot.local, last lease, subnet
    // sweep). Sending the placeholder host as an explicit URL skipped that
    // discovery and failed on the Balance Bot (mDNS name balance-bot.local).
    if (wifiMode === "auto" && hostDraft == null && !carNetworkHint) {
      void handleWifiConnect(undefined, "auto");
      return;
    }
    const cleanHost = host.trim();
    if (!cleanHost) return;
    const port = portDraft.trim() || "81";
    void handleWifiConnect(`ws://${cleanHost}:${port}`, "auto");
  };

  const connectBluetooth = () => {
    if (busy || anyLink || !selectedDevice) return;
    void handleConnect(selectedDevice);
  };

  return (
    <View
      className={
        fillHeight
          ? "min-h-0 w-full flex-1 flex-row items-stretch gap-2"
          : "w-full flex-row items-start gap-2"
      }
      testID="conn-tab-root"
    >
      {/* ───────────── LEFT: status + saved profiles ───────────── */}
      <View
        className="min-h-0 min-w-0 rounded-xl border border-line bg-surface p-2"
        style={{ flexGrow: 0.85, flexShrink: 1, flexBasis: 0 }}
        testID="conn-tab-status"
      >
        <ScrollView
          className={fillHeight ? "min-h-0 flex-1" : "min-h-0"}
          contentContainerStyle={{ gap: 6 }}
          showsVerticalScrollIndicator
          nestedScrollEnabled
        >
          <View
            className="rounded-lg border border-line bg-card p-2"
            testID="conn-status-card"
          >
            <View className="flex-row items-center justify-between">
              <Text className="text-[10px] font-black uppercase tracking-widest text-ink">
                Connection status
              </Text>
              <View
                className={`flex-row items-center gap-1 rounded-full px-2 py-0.5 ${
                  status === "CONNECTED"
                    ? "bg-success/15"
                    : status === "CONNECTING"
                      ? "bg-warn/15"
                      : "bg-line"
                }`}
              >
                <View
                  className={`h-1.5 w-1.5 rounded-full ${
                    status === "CONNECTED"
                      ? "bg-success"
                      : status === "CONNECTING"
                        ? "bg-warn"
                        : "bg-muted"
                  }`}
                />
                <Text className="text-[9px] font-black text-ink">{status}</Text>
              </View>
            </View>
            <Text numberOfLines={1} className="mt-1 text-[12px] font-bold text-ink">
              {target}
            </Text>
            <Text numberOfLines={2} className="mt-0.5 text-[10px] leading-4 text-muted">
              {protocolLine}
            </Text>
            {error ? (
              <Text numberOfLines={3} className="mt-1 text-[10px] leading-4 text-danger" testID="conn-error">
                {error}
              </Text>
            ) : null}

            {/* The ONE action area of the tab (owner P-05/P-06):
                - while a connect / reconnect runs: animated step + Cancel;
                - while a link is live: the ONLY Disconnect button of the whole
                  Connectivity tab, here in the top Connection status card.
                The right-hand method bodies never carry a Disconnect. */}
            {busy ? (
              <View className="mt-2 gap-1.5" testID="conn-progress">
                <View className="flex-row items-center gap-1.5">
                  <Animated.View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: accent,
                      opacity: pulse.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.25, 1],
                      }),
                      transform: [
                        {
                          scale: pulse.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0.8, 1.4],
                          }),
                        },
                      ],
                    }}
                  />
                  <Text
                    numberOfLines={2}
                    className="min-w-0 flex-1 text-[10px] font-bold text-ink"
                    testID="conn-progress-stage"
                  >
                    {connectStage ?? "Working…"}
                  </Text>
                </View>
                <View className="h-1 overflow-hidden rounded-full bg-line">
                  <Animated.View
                    style={{
                      width: "40%",
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: accent,
                      opacity: pulse.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.25, 1],
                      }),
                    }}
                  />
                </View>
                <Pressable
                  onPress={() => {
                    feedbackTap();
                    cancelConnect?.();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel connection"
                  className="min-h-9 items-center justify-center rounded-lg border border-danger/60 bg-danger/15 py-1.5"
                  testID="conn-cancel"
                >
                  <Text className="text-[11px] font-bold text-danger">Cancel Connection</Text>
                </Pressable>
              </View>
            ) : anyLink ? (
              <Pressable
                onPress={() => {
                  feedbackTap();
                  if (btLinked) void handleBtDisconnect();
                  else void handleWifiDisconnect();
                }}
                accessibilityRole="button"
                accessibilityLabel={btLinked ? "Disconnect Bluetooth" : "Disconnect Wi-Fi"}
                accessibilityHint="Ends the current link to the car"
                className="mt-2 min-h-9 items-center justify-center rounded-lg border border-danger/60 bg-danger/15 py-1.5"
                testID="conn-status-disconnect"
              >
                <Text className="text-[11px] font-bold text-danger">
                  {btLinked ? "Disconnect Bluetooth" : "Disconnect Wi-Fi"}
                </Text>
              </Pressable>
            ) : (
              <Text className="mt-2 text-[9px] leading-3 text-muted">
                Ready to pair. Pick Bluetooth or Wi-Fi on the right.
              </Text>
            )}
          </View>

          <Text className="text-[10px] font-black uppercase tracking-widest text-ink">
            Saved profiles / recent
          </Text>

          {/* Paired / remembered cars (Bluetooth) */}
          {bondedDevices.length === 0 && knownDevices.length === 0 ? (
            <View className="rounded-lg border border-dashed border-line bg-card px-2 py-2">
              <Text className="text-[10px] text-muted">No saved car yet.</Text>
            </View>
          ): bondedDevices.length > 0 ? (
            bondedDevices.slice(0, 4).map((d) => (
              <View
                key={d.address}
                className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5"
                testID={`conn-saved-bt-${d.address}`}
              >
                <Feather name="bluetooth" size={12} color={accent} />
                <Text numberOfLines={1} className="min-w-0 flex-1 text-[11px] font-semibold text-ink">
                  {d.name || d.address}
                </Text>
                <Text className="text-[9px] text-muted">SPP</Text>
                <Pressable
                  onPress={() => {
                    feedbackTap();
                    Alert.alert(
                      "Forget this car?",
                      `Remove ${d.name || d.address} from saved cars.`,
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Forget",
                          style: "destructive",
                          onPress: () => void forgetBluetoothDevice(d.address),
                        },
                      ],
                    );
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Forget ${d.name || d.address}`}
                  hitSlop={6}
                  testID={`conn-saved-forget-${d.address}`}
                >
                  <Feather name="trash-2" size={12} color="#94a3b8" />
                </Pressable>
              </View>
            ))
          ) : null}

          {bondedDevices.length === 0 &&
            knownDevices.slice(0, 4).map((d) => (
              <View
                key={d.profileKey}
                className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5"
                testID={`conn-saved-known-${d.profileKey}`}
              >
                <Feather name="cpu" size={12} color={accent} />
                <Text numberOfLines={1} className="min-w-0 flex-1 text-[11px] font-semibold text-ink">
                  {d.name || d.uniqueId || d.profileKey}
                </Text>
                <Text className="text-[9px] text-muted">
                  {d.uniqueId ? d.uniqueId.slice(0, 8) : "saved"}
                </Text>
              </View>
            ))}

          {/* The car's own hotspot (the stable Wi-Fi target) — merged left */}
          <View className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5" testID="conn-saved-hotspot">
            <Feather name="wifi" size={12} color={accent} />
            <Text numberOfLines={1} className="min-w-0 flex-1 text-[11px] font-semibold text-ink">
              {carApName || "Car hotspot"}
            </Text>
            <Text className="text-[9px] text-muted">WebSocket :81</Text>
            <Pressable
              onPress={async () => {
                feedbackTap();
                try {
                  const entries = normalizeRouters(carNetworks, { ownApName: carApName, activeSsid: carSsid });
                  const plan = planSwitch({ target: carApName || "BalanceBot_WiFi", entries, ownApName: carApName });
                  const outcome = plan ? await runSwitchPlan(plan) : await requestRouter({ kind: "use", ssid: carApName || "BalanceBot_WiFi" });
                  if (!outcome.ok) Alert.alert("Could not switch", outcome.reason);
                } catch (e) {
                  Alert.alert("Could not switch", e instanceof Error ? e.message : "Try again.");
                }
              }}
              accessibilityRole="button"
              accessibilityLabel="Switch bot to hotspot"
              className="rounded-full border border-line px-2 py-0.5"
            >
              <Text className="text-[9px] font-bold text-navy">Switch</Text>
            </Pressable>

          </View>

          {/* Saved routers (car truth) — merged left, switch + delete.
              The car's own hotspot is shown above, so drop it here to avoid
              a duplicate BalanceBot_WiFi row. */}
          {carNetworks
            .filter((r) => r !== (carApName || ""))
            .slice(0, 3)
            .map((r) => (
            <View
              key={r}
              className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5"
            >
              <Feather name="home" size={12} color="#475569" />
              <Text numberOfLines={1} className="min-w-0 flex-1 text-[11px] text-ink">
                {r}
              </Text>
              <Text className="text-[9px] text-muted">router</Text>
              <Pressable
                onPress={async () => {
                  feedbackTap();
                  try {
                    const entries = normalizeRouters(carNetworks, { ownApName: carApName, activeSsid: carSsid });
                    const plan = planSwitch({ target: r, entries, ownApName: carApName });
                    const outcome = plan ? await runSwitchPlan(plan) : await requestRouter({ kind: "use", ssid: r });
                    if (!outcome.ok) Alert.alert("Could not switch", outcome.reason);
                  } catch (e) {
                    Alert.alert("Could not switch", e instanceof Error ? e.message : "Try again.");
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={`Switch bot to ${r}`}
                className="rounded-full border border-line px-2 py-0.5"
              >
                <Text className="text-[9px] font-bold text-navy">Switch</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  feedbackTap();
                  Alert.alert("Forget this network?", `Remove ${r}.`, [
                    { text: "Cancel", style: "cancel" },
                    { text: "Forget", style: "destructive", onPress: () => void requestRouter({ kind: "del", ssid: r }) },
                  ]);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Forget ${r}`}
                hitSlop={6}
              >
                <Feather name="trash-2" size={12} color="#94a3b8" />
              </Pressable>
            </View>
          ))}

          {/* Recent Wi-Fi networks from this car's saved history (wifiHistory).
              Read-only: the car only switches to networks it has credentials
              for, which are already listed above as saved routers. */}
          {recentNetworks.length > 0 ? (
            <>
              <Text className="mt-1 text-[10px] font-black uppercase tracking-widest text-ink">
                Recent networks
              </Text>
              {recentNetworks.map((h) => (
                <View
                  key={h.ssid}
                  className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5"
                  testID={`conn-recent-${h.ssid}`}
                >
                  <Feather name="clock" size={12} color="#475569" />
                  <Text numberOfLines={1} className="min-w-0 flex-1 text-[11px] text-ink">
                    {h.ssid}
                  </Text>
                  <Text className="text-[9px] text-muted">recent</Text>
                </View>
              ))}
            </>
          ) : null}

          {/* Phone network, so the two sides are visible together */}
          {phoneSsid ? (
            <View className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5">
              <Feather name="smartphone" size={12} color="#475569" />
              <Text className="text-[10px] font-black text-ink">Phone</Text>
              <Text numberOfLines={1} className="ml-auto min-w-0 text-[10px] font-bold text-navy">
                {phoneSsid}
              </Text>
            </View>
          ) : null}
        </ScrollView>
      </View>

      {/* ───────────── RIGHT: method tabs + setup ───────────── */}
      <View
        className="min-h-0 min-w-0 rounded-xl border border-line bg-surface p-2"
        style={{ flexGrow: 1.5, flexShrink: 1, flexBasis: 0 }}
        testID="conn-tab-setup"
      >
        {/* Tab row */}
        <View className="mb-1.5 flex-row gap-1" testID="conn-tab-methods">
          {TABS.map((t) => {
            const selected = t.id === tab;
            return (
              <Pressable
                key={t.id}
                onPress={() => {
                  if (t.soon) return;
                  if (activeMethod !== null && t.id !== activeMethod) return;
                  feedbackTap();
                  setTab(t.id);
                }}
                accessibilityRole="button"
                accessibilityLabel={t.label}
                accessibilityState={{ selected }}
                testID={`conn-tab-${t.id}`}
                disabled={t.soon || (activeMethod !== null && t.id !== activeMethod)}
            className={`min-h-9 flex-1 flex-row items-center justify-center gap-1 rounded-lg border px-1.5 py-1 ${
                  t.soon || (activeMethod !== null && t.id !== activeMethod)
                    ? "border-line bg-card opacity-40"
                    : selected
                      ? "border-select-ink bg-select-bg"
                      : "border-line bg-card"
                }`}
              >
                <Feather name={t.icon} size={12} color={selected ? accent : "#64748b"} />
                <Text
                  numberOfLines={1}
                  className={`text-[10px] font-black ${selected ? "text-select-ink" : "text-ink"}`}
                >
                  {t.label}
                </Text>
                {t.soon ? (
                  <Text className="text-[8px] font-bold text-muted">SOON</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <ScrollView
          className={fillHeight ? "min-h-0 flex-1" : "min-h-0"}
          contentContainerStyle={{ gap: 6 }}
          showsVerticalScrollIndicator
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          {tab === "bluetooth" ? (
            <View className="gap-1.5" testID="conn-bt-body">
              {/* BLE is a stub (firmware speaks classic SPP); say so, honestly. */}
              <View className="flex-row gap-1.5">
                <View className="min-h-8 flex-1 flex-row items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-card px-2">
                  <Text className="text-[10px] font-bold text-muted">BLE (GATT)</Text>
                  <Text className="text-[8px] font-bold text-muted">SOON</Text>
                </View>
                <View className="min-h-8 flex-1 flex-row items-center justify-center gap-1 rounded-lg border border-select-ink bg-select-bg px-2">
                  <Feather name="bluetooth" size={11} color={accent} />
                  <Text className="text-[10px] font-black text-select-ink">BT Classic</Text>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  feedbackTap();
                  void handleScan();
                }}
                disabled={sppSupported === false || (sppStatus as string) === "scanning" || anyLink}
                accessibilityRole="button"
                accessibilityLabel="Scan for car"
                className="min-h-9 flex-row items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3"
                testID="conn-bt-scan"
              >
                <Feather name="search" size={12} color={accent} />
                <Text className="text-[11px] font-bold text-ink">
                  {(sppStatus as string) === "scanning" ? "Scanning…" : "Scan for car"}
                </Text>
              </Pressable>

              {bondedDevices.length === 0 ? (
                <Text className="py-2 text-center text-[10px] text-muted">
                  {(sppStatus as string) === "scanning"
                    ? "Scanning for nearby car…"
                    : "No paired car found yet. Pair the car in phone Bluetooth settings, then tap Scan for car."}
                </Text>
              ) : (
                bondedDevices.map((d) => {
                  const picked = selectedDevice?.address === d.address;
                  return (
                    <Pressable
                      key={d.address}
                      onPress={() => {
                        if (anyLink || busy) return;
                        feedbackTap();
                        setSelectedBt(d.address);
                      }}
                      disabled={anyLink || busy}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${d.name || d.address}`}
                      accessibilityState={{ selected: picked }}
                      className={`flex-row items-center gap-2 rounded-lg border px-2 py-1.5 ${
                        picked ? "border-select-ink bg-select-bg" : "border-line bg-card"
                      } ${anyLink || busy ? "opacity-60" : ""}`}
                      testID={`conn-bt-found-${d.address}`}
                    >
                      <Feather name="bluetooth" size={12} color={picked ? accent : "#64748b"} />
                      <View className="min-w-0 flex-1">
                        <Text numberOfLines={1} className="text-[11px] font-semibold text-ink">
                          {d.name || d.address}
                        </Text>
                        <Text className="text-[9px] text-muted">
                          {(d as { rssi?: number }).rssi != null
                            ? `${(d as { rssi?: number }).rssi} dBm`
                            : d.address}
                        </Text>
                      </View>
                      {picked ? <Feather name="check" size={13} color={accent} /> : null}
                    </Pressable>
                  );
                })
              )}

              {/* The ONE connect button of this method (right half only). */}
              <Pressable
                onPress={() => {
                  feedbackTap();
                  connectBluetooth();
                }}
                disabled={!selectedDevice || busy || anyLink}
                accessibilityRole="button"
                accessibilityLabel="Connect via Bluetooth"
                accessibilityHint="Starts a Bluetooth link to the selected car"
                className={`${CONNECT_BTN} ${
                  !selectedDevice || busy || anyLink ? "opacity-60" : ""
                }`}
                testID="conn-bt-connect"
              >
                <Text className={CONNECT_BTN_TXT}>
                  {busy ? "Connecting…" : anyLink ? "Connected" : "Connect via Bluetooth"}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {tab === "wifi" ? (
            <View className="gap-1.5" testID="conn-wifi-body">
              <Text className="text-[10px] font-black uppercase tracking-widest text-ink">
                Select Wi-Fi mode
              </Text>
              <View className="flex-row gap-1.5">
                {WIFI_MODES.map((m) => {
                  const selected = m.id === wifiMode;
                  // Wi-Fi in use: the live mode stays highlighted, the others dim
                  // and cannot be picked (no residue, no switch mid-link).
                  const dimmed = liveWifiMode !== null && !selected;
                  return (
                    <Pressable
                      key={m.id}
                      onPress={() => setWifiMode(m.id)}
                      disabled={busy || dimmed}
                      accessibilityRole="button"
                      accessibilityLabel={m.label}
                      accessibilityState={{ selected, disabled: busy || dimmed }}
                      testID={`conn-wifi-mode-${m.id}`}
                      className={`min-h-12 flex-1 rounded-lg border px-1.5 py-1.5 ${
                        selected
                          ? "border-select-ink bg-select-bg"
                          : dimmed
                            ? "border-line bg-card opacity-40"
                            : "border-line bg-card"
                      }`}
                    >
                      <View className="flex-row items-center gap-1">
                        <Feather name={m.icon} size={12} color={selected ? accent : "#64748b"} />
                        <Text
                          numberOfLines={1}
                          className={`flex-1 text-[10px] font-black ${selected ? "text-select-ink" : "text-ink"}`}
                        >
                          {m.label}
                        </Text>
                        {selected ? <Feather name="check" size={11} color={accent} /> : null}
                      </View>
                      <Text numberOfLines={2} className="mt-0.5 text-[9px] leading-3 text-muted">
                        {m.hint}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {wifiMode === "hotspot" ? (
                <View className="gap-1.5">
                  <View>
                    <Text className="text-[9px] font-bold text-muted">Hotspot name</Text>
                    <TextInput
                      value={hotspotSsid}
                      onChangeText={setHotspotSsid}
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType="next"
                      placeholder="This phone's hotspot name"
                      placeholderTextColor="#94a3b8"
                      className="mt-0.5 min-h-9 rounded-md border border-line bg-card px-2 py-1.5 text-[11px] text-ink"
                      testID="conn-hotspot-ssid"
                    />
                  </View>
                  <View>
                    <Text className="text-[9px] font-bold text-muted">Hotspot password</Text>
                    <TextInput
                      value={hotspotPass}
                      onChangeText={setHotspotPass}
                      autoCapitalize="none"
                      autoCorrect={false}
                      secureTextEntry
                      placeholder="Leave empty for an open hotspot"
                      placeholderTextColor="#94a3b8"
                      className="mt-0.5 min-h-9 rounded-md border border-line bg-card px-2 py-1.5 text-[11px] text-ink"
                      testID="conn-hotspot-pass"
                    />
                  </View>
                </View>
              ) : (
              <View className="flex-row gap-1.5">
                <View className="min-w-0 flex-1">
                  <Text className="text-[9px] font-bold text-muted">IP Address / Hostname</Text>
                  <TextInput
                    value={host}
                    onChangeText={setHostDraft}
                    onBlur={() => {
                      if (hostDraft != null) {
                        setCarNetworkHint(hostDraft.trim());
                      }
                      setHostDraft(null);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={wifiMode === "auto"}
                    placeholder={
                      wifiMode === "ap" ? "192.168.245.1" : CAR_MDNS_HOST
                    }
                    placeholderTextColor="#94a3b8"
                    className="mt-0.5 min-h-9 rounded-md border border-line bg-card px-2 py-1.5 text-[11px] text-ink"
                    testID="conn-wifi-host"
                  />
                </View>
                <View className="w-20">
                  <Text className="text-[9px] font-bold text-muted">Port</Text>
                  <TextInput
                    value={portDraft}
                    onChangeText={setPortDraft}
                    keyboardType="number-pad"
                    className="mt-0.5 min-h-9 rounded-md border border-line bg-card px-2 py-1.5 text-[11px] text-ink"
                    testID="conn-wifi-port"
                  />
                </View>
              </View>
              )}

              <View className="flex-row items-center gap-1">
                <Text className="text-[9px] font-bold text-muted">Protocol</Text>
                {(["WebSocket", "UDP", "TCP", "HTTP"] as const).map((p, i) => (
                  <View
                    key={p}
                    className={`rounded-md border px-2 py-0.5 ${
                      i === 0 ? "border-select-ink bg-select-bg" : "border-dashed border-line bg-card"
                    }`}
                  >
                    <Text
                      className={`text-[9px] font-bold ${i === 0 ? "text-select-ink" : "text-muted"}`}
                    >
                      {p}
                      {i === 0 ? " (Active)" : ""}
                    </Text>
                  </View>
                ))}
              </View>

              <Text className="text-[9px] leading-3 text-muted">
                {wifiMode === "hotspot"
                  ? "Turn on the phone hotspot (2.4 GHz) first. With Bluetooth linked, Connect sends this hotspot to the car, then joins it."
                  : "Connect via Bluetooth first if you need to configure the car's Wi-Fi router."}
              </Text>

              {/* The ONE connect button of this method (right half only) —
                  the same design as the Bluetooth one above. In Phone Hotspot
                  mode a Bluetooth link is allowed: Connect sends the hotspot to
                  the car, closes Bluetooth, then dials on the phone network. */}
              <Pressable
                onPress={() => {
                  feedbackTap();
                  connectWifi();
                }}
                disabled={
                  busy ||
                  (wifiMode === "hotspot"
                    ? anyLink && (!btLinked || !hotspotSsid.trim())
                    : anyLink)
                }
                accessibilityRole="button"
                accessibilityLabel="Connect via Wi-Fi"
                accessibilityHint="Starts a Wi-Fi link to the car"
                className={`${CONNECT_BTN} ${
                  busy ||
                  (wifiMode === "hotspot"
                    ? anyLink && (!btLinked || !hotspotSsid.trim())
                    : anyLink)
                    ? "opacity-60"
                    : ""
                }`}
                testID="conn-wifi-connect"
              >
                <Text className={CONNECT_BTN_TXT}>
                  {busy
                    ? "Connecting…"
                    : wifiMode === "hotspot" && btLinked
                      ? "Send hotspot & connect"
                      : anyLink
                        ? "Connected"
                        : "Connect via Wi-Fi"}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {tab !== "bluetooth" && tab !== "wifi" ? (
            <View className="gap-1.5" testID="conn-coming-soon">
              <Text className="text-[10px] font-black uppercase tracking-widest text-ink">
                Coming soon in V2.0
              </Text>
              <Text className="text-[9px] text-muted">Future hardware expansion ports</Text>
              <View className="flex-row gap-1.5">
                {SOON_CARDS.map((c) => (
                  <View
                    key={c.title}
                    className="min-w-0 flex-1 rounded-lg border border-dashed border-line bg-card p-2"
                  >
                    <Feather name={c.icon} size={14} color="#64748b" />
                    <Text numberOfLines={1} className="mt-1 text-[10px] font-black text-ink">
                      {c.title}
                    </Text>
                    <Text numberOfLines={3} className="mt-0.5 text-[9px] leading-3 text-muted">
                      {c.note}
                    </Text>
                  </View>
                ))}
              </View>
              <View className="rounded-lg border border-line bg-card px-2 py-1.5">
                <Text className="text-[9px] text-muted">
                  Hardware expansion drivers currently in development.
                </Text>
              </View>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </View>
  );
}
