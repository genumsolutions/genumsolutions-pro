// =====================================================================
// connection/ConnectivityTab — the 2026-12-21 redesign.
//
// The owner's design (three reference screens + the connectivity architecture
// PDF, root folder): a LANDSCAPE two-pane surface.
//
//   LEFT (35%)  CONNECTION STATUS card (pill, target, protocol, one action)
//               + SAVED PROFILES / RECENT DEVICES (one tap to reconnect).
//   RIGHT (65%) five method tabs: Bluetooth | Wi-Fi | Wired USB | RF Bridge |
//               Cloud. Only Bluetooth and Wi-Fi are wired; the other three are
//               marked SOON and open one honest "coming in V2.0" panel.
//
// Scope rule from the owner: "focus on completing the bluetooth and the wifi
// method for now and keep other remaining on the coming soon part."
//
// This component does not decide anything about the link. It renders the hub's
// facts and calls the hub's existing actions (handleScan / handleConnect /
// handleWifiConnect / cancelConnect / handleBtDisconnect / handleWifiDisconnect
// / handleWifiProvision / routerAdd). ConnectionSection stays untouched as the
// in-depth manager (Wi-Fi router add/edit/switch) and is still used where it
// already is.
// =====================================================================
import React, { useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Alert,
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

export function ConnectivityTab({ hub, fillHeight = false }: ConnectivityTabProps) {
  const accent = useAccentColor();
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

  const {
    error,
    sppDevices,
    sppStatus,
    sppSupported,
    btLinked,
    wifiConnected,
    connecting,
    connectingAddress,
    carApName,
    carSsid,
    carNetworks,
    carNetworkHint,
    carNetMatch,
    phoneSsid,
    routerSwitchNotice,
    dismissRouterSwitchNotice,
    requestRouter,
    setCarNetworkHint,
    wifiSsid,
    setWifiSsid,
    wifiPassword,
    setWifiPassword,
    wifiProvisioning,
    handleWifiProvision,
    handleScan,
    handleConnect,
    handleWifiConnect,
    cancelConnect,
    handleBtDisconnect,
    handleWifiDisconnect,
    forgetBluetoothDevice,
    runSwitchPlan,
  } = hub;

  const anyLink = btLinked || wifiConnected;
  // One link at a time: once a method is connected, the other method turns
  // off until the car is free again (owner: save complexity/resources).
  const activeMethod: TabId | null = btLinked
    ? "bluetooth"
    : wifiConnected
      ? "wifi"
      : null;
  const status = connecting ? "CONNECTING" : anyLink ? "CONNECTED" : "OFFLINE";
  const liveBt = useMemo(
    () => sppDevices.find((d) => (d as { connected?: boolean }).connected),
    [sppDevices],
  );
  const target = btLinked
    ? liveBt?.name || liveBt?.address || "Bluetooth car"
    : wifiConnected
      ? carApName && isOwnApName(carApName)
        ? `${carApName} (Wi-Fi Direct)`
        : "Wi-Fi link"
      : "No car selected";
  const protocolLine = connecting
    ? connectingAddress
      ? `Connecting via ${connectingAddress}…`
      : "Opening the link…"
    : btLinked
      ? "Bluetooth SPP"
      : wifiConnected
        ? "WebSocket on port 81"
        : "Pick a method on the right";

  const host = hostDraft ?? carNetworkHint ?? (wifiMode === "ap" ? "192.168.245.1" : CAR_MDNS_HOST);

  const connectWifi = () => {
    if (wifiMode === "hotspot") {
      // The car joins the phone hotspot; find it on this phone's network.
      void handleWifiConnect();
      return;
    }
    // Auto-Scan with no typed or saved address: let the hub run its full
    // discovery (genum-car.local, balance-bot.local, last lease, subnet
    // sweep). Sending the placeholder host as an explicit URL skipped that
    // discovery and failed on the Balance Bot (mDNS name balance-bot.local).
    if (wifiMode === "auto" && hostDraft == null && !carNetworkHint) {
      void handleWifiConnect();
      return;
    }
    const cleanHost = host.trim();
    if (!cleanHost) return;
    const port = portDraft.trim() || "81";
    void handleWifiConnect(`ws://${cleanHost}:${port}`);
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

            {connecting ? (
              <Pressable
                onPress={() => {
                  feedbackTap();
                  cancelConnect?.();
                }}
                accessibilityRole="button"
                accessibilityLabel="Cancel connection"
                className="mt-2 min-h-9 items-center justify-center rounded-lg border border-danger/60 bg-danger/15 py-1.5"
                testID="conn-cancel"
              >
                <Text className="text-[11px] font-bold text-danger">Cancel Connection</Text>
              </Pressable>
            ) : anyLink ? (
              <Pressable
                onPress={() => {
                  feedbackTap();
                  if (btLinked) void handleBtDisconnect();
                  else void handleWifiDisconnect();
                }}
                accessibilityRole="button"
                accessibilityLabel="Disconnect"
                className="mt-2 min-h-9 items-center justify-center rounded-lg border border-danger/60 bg-danger/15 py-1.5"
                testID="conn-disconnect"
              >
                <Text className="text-[11px] font-bold text-danger">Disconnect</Text>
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
          {sppDevices.length === 0 ? (
            <View className="rounded-lg border border-dashed border-line bg-card px-2 py-2">
              <Text className="text-[10px] text-muted">No saved car yet.</Text>
            </View>
          ) : (
            sppDevices.filter((d) => d.bonded === true).slice(0, 4).map((d) => (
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
                {!btLinked ? (
                  <Pressable
                    onPress={() => void handleConnect(d)}
                    accessibilityRole="button"
                    accessibilityLabel={`Connect to ${d.name || d.address}`}
                    className="rounded-full border border-line px-2 py-0.5"
                    testID={`conn-saved-connect-${d.address}`}
                  >
                    <Text className="text-[9px] font-bold text-navy">Connect</Text>
                  </Pressable>
                ) : null}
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
          )}

          {/* The car's own hotspot (the stable Wi-Fi target) */}
          <View className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5">
            <Feather name="wifi" size={12} color={accent} />
            <Text numberOfLines={1} className="min-w-0 flex-1 text-[11px] font-semibold text-ink">
              {carApName || "Car hotspot"}
            </Text>
            <Text className="text-[9px] text-muted">WebSocket :81</Text>
          </View>

          {/* Saved routers (car truth) */}
          {carNetworks.slice(0, 3).map((r) => (
            <View
              key={r}
              className="flex-row items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1.5"
            >
              <Feather name="home" size={12} color="#475569" />
              <Text numberOfLines={1} className="min-w-0 flex-1 text-[11px] text-ink">
                {r}
              </Text>
              <Text className="text-[9px] text-muted">router</Text>
            </View>
          ))}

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

              {btLinked ? (
                <View className="rounded-lg border border-success/40 bg-success/10 p-2" testID="conn-bt-connected">
                  <View className="flex-row items-center gap-1.5">
                    <Feather name="link" size={13} color={accent} />
                    <Text className="text-[11px] font-black text-ink">Connected · Classic SPP</Text>
                  </View>
                  <Text numberOfLines={1} className="mt-0.5 text-[10px] text-muted">
                    {target}
                  </Text>
                </View>
              ) : (
                <>
                  <Pressable
                    onPress={() => {
                      feedbackTap();
                      void handleScan();
                    }}
                    disabled={sppSupported === false || (sppStatus as string) === "scanning" || wifiConnected}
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
                  {sppDevices.length === 0 ? (
                    <Text className="py-2 text-center text-[10px] text-muted">
                      {(sppStatus as string) === "scanning"
                        ? "Scanning for nearby car…"
                        : "No car found yet. Tap Scan for car."}
                    </Text>
                  ) : (
                    sppDevices.map((d) => (
                      <View
                        key={d.address}
                        className="flex-row items-center gap-2 rounded-lg border border-line bg-card px-2 py-1.5"
                        testID={`conn-bt-found-${d.address}`}
                      >
                        <Feather name="bluetooth" size={12} color={accent} />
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
                        <Pressable
                          onPress={() => {
                            feedbackTap();
                            if (wifiConnected) return;
                            void handleConnect(d);
                          }}
                          disabled={wifiConnected}
                          accessibilityRole="button"
                          accessibilityLabel={`Connect to ${d.name || d.address}`}
                          className={`rounded-md bg-select-bg px-2.5 py-1 ${wifiConnected ? "opacity-40" : ""}`}
                          testID={`conn-bt-connect-${d.address}`}
                        >
                          <Text className="text-[10px] font-black text-select-ink">CONNECT</Text>
                        </Pressable>
                      </View>
                    ))
                  )}
                </>
              )}

              {/* Provision the car's Wi-Fi over the live Bluetooth link. */}
              {btLinked ? (
                <View className="rounded-lg border border-line bg-card p-2" testID="conn-provision">
                  <Text className="text-[10px] font-black text-ink">Provision car Wi-Fi router</Text>
                  <TextInput
                    value={wifiSsid}
                    onChangeText={setWifiSsid}
                    placeholder="Wi-Fi network (SSID)"
                    placeholderTextColor="#94a3b8"
                    autoCapitalize="none"
                    autoCorrect={false}
                    className="mt-1 rounded-md border border-line bg-surface px-2 py-1.5 text-[11px] text-ink"
                    testID="conn-provision-ssid"
                  />
                  <TextInput
                    value={wifiPassword}
                    onChangeText={setWifiPassword}
                    placeholder="Password"
                    placeholderTextColor="#94a3b8"
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    className="mt-1 rounded-md border border-line bg-surface px-2 py-1.5 text-[11px] text-ink"
                    testID="conn-provision-pass"
                  />
                  <Pressable
                    onPress={() => void handleWifiProvision()}
                    disabled={wifiProvisioning}
                    accessibilityRole="button"
                    accessibilityLabel="Send Wi-Fi to car"
                    className="mt-1.5 min-h-9 items-center justify-center rounded-lg bg-select-bg py-2"
                    testID="conn-provision-send"
                  >
                    <Text className="text-[11px] font-black text-select-ink">
                      {wifiProvisioning ? "Sending…" : "Send Wi-Fi to Car"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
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
                  return (
                    <Pressable
                      key={m.id}
                      onPress={() => setWifiMode(m.id)}
                      accessibilityRole="button"
                      accessibilityLabel={m.label}
                      accessibilityState={{ selected }}
                      testID={`conn-wifi-mode-${m.id}`}
                      className={`min-h-12 flex-1 rounded-lg border px-1.5 py-1.5 ${
                        selected ? "border-select-ink bg-select-bg" : "border-line bg-card"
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

              <View className="flex-row gap-1.5">
                <View className="min-w-0 flex-1">
                  <Text className="text-[9px] font-bold text-muted">IP Address / Hostname</Text>
                  <TextInput
                    value={host}
                    onChangeText={setHostDraft}
                    onBlur={() => {
                      if (hostDraft != null && wifiMode !== "hotspot") {
                        setCarNetworkHint(hostDraft.trim());
                      }
                      setHostDraft(null);
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={wifiMode !== "hotspot"}
                    placeholder={wifiMode === "ap" ? "192.168.245.1" : CAR_MDNS_HOST}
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

              {/* Bot active network + switch targets (P2) */}
              <View className="rounded-lg border border-line bg-card p-2" testID="conn-bot-network">
                <View className="flex-row items-center justify-between">
                  <Text className="text-[10px] font-black uppercase tracking-widest text-ink">
                    Bot active network
                  </Text>
                  <Text className="text-[9px] font-bold text-muted">
                    {carNetMatch ? "Phone on same network" : "Phone network differs"}
                  </Text>
                </View>
                <Text numberOfLines={1} className="mt-0.5 text-[11px] font-bold text-ink">
                  {carSsid || carApName || "unknown"}
                </Text>
                {phoneSsid ? (
                  <Text numberOfLines={1} className="text-[9px] text-muted">
                    Phone: {phoneSsid}
                  </Text>
                ) : null}
                {routerSwitchNotice ? (
                  <Pressable
                    onPress={() => dismissRouterSwitchNotice?.()}
                    className="mt-1 rounded-md border border-warn/40 bg-warn/10 px-2 py-1"
                    testID="conn-router-switch-notice"
                  >
                    <Text className="text-[9px] font-bold text-warn">
                      {`Bot moved to ${routerSwitchNotice}. Join it on this phone.`}
                    </Text>
                  </Pressable>
                ) : null}
                <Text className="mt-1.5 text-[9px] font-black uppercase tracking-widest text-muted">
                  Switch bot to
                </Text>
                <View className="mt-0.5 gap-1">
                  {[
                    carApName || "BalanceBot_WiFi",
                    ...carNetworks.filter((r) => r !== (carApName || "BalanceBot_WiFi")),
                  ].map((ssid) => (
                    <Pressable
                      key={ssid}
                      onPress={async () => {
                        feedbackTap();
                        try {
                          const entries = normalizeRouters(carNetworks, {
                            ownApName: carApName,
                            activeSsid: carSsid,
                          });
                          const plan = planSwitch({
                            target: ssid,
                            entries,
                            ownApName: carApName,
                          });
                          const outcome = plan
                            ? await runSwitchPlan(plan)
                            : await requestRouter({ kind: "use", ssid });
                          if (!outcome.ok) {
                            Alert.alert("Could not switch", outcome.reason);
                          }
                        } catch (e) {
                          Alert.alert(
                            "Could not switch",
                            e instanceof Error ? e.message : "Try again.",
                          );
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Switch bot to ${ssid}`}
                      className="min-h-8 flex-row items-center justify-between rounded-md border border-line bg-surface px-2 py-1"
                      testID={`conn-switch-${ssid}`}
                    >
                      <Text numberOfLines={1} className="min-w-0 flex-1 text-[10px] font-semibold text-ink">
                        {ssid}
                      </Text>
                      <Text className="text-[9px] font-bold text-navy">Switch</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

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
                  ? "Turn on the phone hotspot first; the car joins it and is found on this network."
                  : "Connect via Bluetooth first if you need to configure the car's Wi-Fi router."}
              </Text>

              {wifiConnected && !connecting ? (
                <View
                  className="min-h-10 flex-row items-center gap-2 rounded-lg border border-success/40 bg-success/10 px-2 py-1.5"
                  testID="conn-wifi-connected"
                >
                  <Feather name="wifi" size={13} color={accent} />
                  <Text className="min-w-0 flex-1 text-[11px] font-black text-ink">
                    {`CONNECTED · Wi-Fi · ${host}`}
                  </Text>
                </View>
              ) : (
                <Pressable
                  onPress={() => {
                    feedbackTap();
                    connectWifi();
                  }}
                  disabled={connecting || btLinked}
                  accessibilityRole="button"
                  accessibilityLabel="Connect and switch to car"
                  className="min-h-11 items-center justify-center rounded-lg bg-success py-2.5"
                  testID="conn-wifi-connect"
                >
                  <Text className="text-[11px] font-black uppercase tracking-wide text-white">
                    {connecting ? "Connecting…" : "⚡ Connect & Switch to Car"}
                  </Text>
                </Pressable>
              )}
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
