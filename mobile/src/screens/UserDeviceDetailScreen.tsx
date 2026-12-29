// =====================================================================
// UserDeviceDetailScreen — layered page for one car/device (Phase 6C).
// Layer 2: Single Device Hub (summary + navigation cards).
// Layer 3 sub-pages (own screen inside this route, back returns to hub):
//   A Identity & firmware        B Mode telemetries / saved vs defaults
//   C Device logs & health        D Lifecycle actions
// No nested dropdowns or accordions.
// =====================================================================
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useApp } from "../context/AppContext";
import {
  editDevice,
  fetchKnownDevices,
  forgetDevice,
  resetDeviceDefaults,
  type KnownDevice,
} from "../services/deviceProfileRegistryService";
import {
  fetchUserCrashReports,
  type UserCrashReport,
} from "../services/crashReportService";
import { resetControlProfileToDefaults } from "../services/ecosystemSyncService";
import {
  MAX_SPEED_CAP_DEFAULT,
  SERVO_DEFAULT,
  SPEED_DEFAULT,
  STEER_LIMIT_DEFAULT,
} from "../services/carProtocol";
import { sppService } from "../services/sppService";
import { bleService } from "../services/bleService";
import { wifiService } from "../services/wifiService";

type Section = "hub" | "identity" | "telemetry" | "logs" | "lifecycle";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-start justify-between gap-3 border-b border-line py-1.5">
      <Text className="text-[11px] font-bold text-muted">{label}</Text>
      <Text
        numberOfLines={3}
        className="min-w-0 flex-1 text-right text-[11px] text-ink"
      >
        {value}
      </Text>
    </View>
  );
}

function NavCard({
  title,
  subtitle,
  icon,
  onPress,
}: {
  title: string;
  subtitle: string;
  icon: React.ComponentProps<typeof Feather>["name"];
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      className="mb-2 flex-row items-center gap-3 rounded-2xl border border-line bg-card p-4 active:bg-mist"
    >
      <View className="h-10 w-10 items-center justify-center rounded-xl bg-mist">
        <Feather name={icon} size={17} color="#1e3a8a" />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-bold text-ink">{title}</Text>
        <Text className="mt-0.5 text-[11px] leading-4 text-muted">{subtitle}</Text>
      </View>
      <Feather name="chevron-right" size={16} color="#94a3b8" />
    </Pressable>
  );
}

export function UserDeviceDetailScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const profileKey: string = route.params?.profileKey ?? "";
  const { user } = useApp();
  const [section, setSection] = useState<Section>("hub");
  const [device, setDevice] = useState<KnownDevice | null>(null);
  const [reports, setReports] = useState<UserCrashReport[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const [{ devices }, crash] = await Promise.all([
      fetchKnownDevices(),
      user?.id ? fetchUserCrashReports(user.id) : Promise.resolve([]),
    ]);
    const found = devices.find((d) => d.profileKey === profileKey) ?? null;
    setDevice(found);
    const boardId =
      found?.uniqueId ?? (profileKey.startsWith("fw:") ? profileKey.slice(3) : "");
    setReports(boardId ? crash.filter((r) => r.boardId === boardId) : []);
    setLoaded(true);
  }, [profileKey, user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <ActivityIndicator color="#1e3a8a" />
      </View>
    );
  }

  if (!device) {
    return (
      <View className="flex-1 items-center justify-center bg-surface px-8">
        <Text className="text-sm text-muted">
          This device is no longer in your list.
        </Text>
      </View>
    );
  }

  const s = device.settings;
  const latest = reports[0];

  const header = (title: string, showBack: boolean) => (
    <View className="mb-3 flex-row items-center gap-2">
      {showBack ? (
        <Pressable
          onPress={() => setSection("hub")}
          accessibilityRole="button"
          accessibilityLabel="Back to device hub"
          className="mr-1 h-9 w-9 items-center justify-center rounded-full border border-line bg-card"
        >
          <Feather name="arrow-left" size={16} color="#1e3a8a" />
        </Pressable>
      ) : null}
      <View className="min-w-0 flex-1">
        <Text className="text-[10px] font-black uppercase tracking-[0.22em] text-navy">
          {showBack ? "Device details" : "Single device hub"}
        </Text>
        <Text className="font-display text-xl font-bold text-ink" numberOfLines={1}>
          {showBack ? title : device.name}
        </Text>
      </View>
    </View>
  );

  if (section === "identity") {
    return (
      <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {header("Identity & firmware", true)}
        <View className="rounded-2xl border border-line bg-card p-4">
          <Row label="Friendly name" value={device.name} />
          <Row label="Profile key" value={device.profileKey} />
          <Row label="Board / device ID" value={device.uniqueId || "—"} />
          <Row label="Firmware" value={latest?.fwVersion || "—"} />
          <Row label="MCU" value="ESP32" />
          <Row label="Source" value={device.mirrored ? "Cloud + local" : device.source} />
          {device.btIds.length > 0 ? (
            <Row label="Bluetooth IDs" value={device.btIds.join(", ")} />
          ) : null}
          <Row
            label="Saved routers"
            value={device.savedRouters.length > 0 ? device.savedRouters.join(", ") : "—"}
          />
        </View>
      </ScrollView>
    );
  }

  if (section === "telemetry") {
    const savedMode = s?.modeId ?? "—";
    const tel = device.telemetry;
    return (
      <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {header("Mode telemetries & saved settings", true)}
        <View className="rounded-2xl border border-line bg-card p-4">
          <View className="flex-row items-center gap-1">
            <Feather name="sliders" size={12} color="#1e3a8a" />
            <Text className="text-[11px] font-black uppercase tracking-wide text-muted">
              Saved vs factory defaults
            </Text>
          </View>
          <View className="mt-2 flex-row border-b border-line pb-1">
            <Text className="flex-1 text-[10px] font-black uppercase text-muted">Setting</Text>
            <Text className="w-20 text-right text-[10px] font-black uppercase text-muted">Saved</Text>
            <Text className="w-20 text-right text-[10px] font-black uppercase text-muted">Default</Text>
          </View>
          {[
            ["Active mode", savedMode, "—"],
            ["Speed", s?.speed != null ? String(s.speed) : "—", String(SPEED_DEFAULT)],
            [
              "Max speed cap",
              s?.maxSpeedCap != null ? String(s.maxSpeedCap) : "—",
              String(MAX_SPEED_CAP_DEFAULT),
            ],
            [
              "Steer limit",
              s?.steerLimit != null ? String(s.steerLimit) : "—",
              String(STEER_LIMIT_DEFAULT),
            ],
            ["Servo", s?.servo != null ? String(s.servo) : "—", String(SERVO_DEFAULT)],
            ["Trim", s?.trim != null ? String(s.trim) : "—", "0"],
            ["Joystick", s?.useJoystick != null ? (s.useJoystick ? "yes" : "no") : "—", "no"],
            ["Remember router", s?.autoJoinRouter != null ? (s.autoJoinRouter ? "yes" : "no") : "—", "no"],
          ].map(([label, saved, def]) => (
            <View key={label} className="flex-row items-center border-b border-line py-1.5">
              <Text className="flex-1 text-[11px] font-bold text-muted">{label}</Text>
              <Text className="w-20 text-right text-[11px] text-ink">{saved}</Text>
              <Text className="w-20 text-right text-[11px] text-slate-400">{def}</Text>
            </View>
          ))}
          <Text className="mt-2 text-[10px] leading-4 text-muted">
            Mode-specific tuning (2WD1M steering/trim, AUTO PID) lives in the Telemetry tab of the
            control deck. Global network settings live in Settings.
          </Text>
          {tel ? (
            <View className="mt-3 border-t border-line pt-2">
              <Text className="text-[11px] font-black uppercase tracking-wide text-muted">
                Last-known telemetry
              </Text>
              <Row
                label="Trip avg"
                value={tel.tripAvg != null ? String(tel.tripAvg) : "—"}
              />
              <Row
                label="Max steer"
                value={tel.maxSteer != null ? String(tel.maxSteer) : "—"}
              />
              <Row
                label="Uptime"
                value={
                  tel.uptimeMs != null
                    ? `${Math.round(tel.uptimeMs / 1000)}s`
                    : "—"
                }
              />
              <Row
                label="Heap free"
                value={tel.heapFree != null ? `${tel.heapFree} B` : "—"}
              />
              <Row
                label="Signal"
                value={tel.signal != null ? String(tel.signal) : "—"}
              />
              {tel.reportedAt ? (
                <Text className="mt-1 text-[10px] text-muted">
                  Reported {new Date(tel.reportedAt).toLocaleString()}
                </Text>
              ) : null}
            </View>
          ) : (
            <Text className="mt-3 text-[10px] leading-4 text-muted">
              No telemetry snapshot yet — connect the car once to populate.
            </Text>
          )}
        </View>
      </ScrollView>
    );
  }

  if (section === "logs") {
    return (
      <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {header("Device logs & health", true)}
        <View className="rounded-2xl border border-line bg-card p-4">
          <Row label="Reports" value={String(reports.length)} />
          <Row label="Last boot count" value={latest?.bootCount != null ? String(latest.bootCount) : "—"} />
          <Row label="Last reset reason" value={latest?.resetReason || "—"} />
          <Row label="Last crash phase" value={latest?.lastCrashPhase || "—"} />
        </View>
        <View className="mt-3">
          {reports.length === 0 ? (
            <Text className="text-sm text-muted">No crash reports for this car yet.</Text>
          ) : (
            reports.map((r) => (
              <View key={r.id} className="mb-2 rounded-xl border border-line bg-card p-3">
                <View className="flex-row items-center justify-between">
                  <Text className="text-[11px] font-bold text-ink">
                    {r.fwVersion ? `fw ${r.fwVersion}` : "no fw"}
                  </Text>
                  <Text className={`text-[10px] font-bold ${r.hasCrash ? "text-red-600" : "text-emerald-700"}`}>
                    {r.hasCrash ? "crash" : "ok"}
                  </Text>
                </View>
                <Text className="mt-0.5 text-[10px] text-muted">
                  {r.connectionMethod}
                  {r.resetReason ? ` · reset: ${r.resetReason}` : ""}
                </Text>
                <Text className="mt-0.5 text-[10px] text-muted">
                  {new Date(r.reportedAt).toLocaleString()}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    );
  }

  if (section === "lifecycle") {
    return (
      <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {header("Lifecycle actions", true)}
        <View className="rounded-2xl border border-line bg-card p-4">
          <Text className="text-[11px] leading-5 text-muted">
            These actions affect this device only. Reset car and factory reset app are in the
            Settings tab of the control deck.
          </Text>
          <Pressable
            onPress={() => {
              Alert.alert(
                "Reset car data?",
                "Clears this device's saved Wi-Fi networks and resets its saved settings to factory defaults. The name and paired device stay. If a car is connected, FACTORY;RESET is also sent to wipe its flash.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Reset data",
                    style: "destructive",
                    onPress: async () => {
                      const connected =
                        sppService.isConnected ||
                        bleService.isConnected ||
                        wifiService.isConnected;
                      if (connected) {
                        try {
                          if (sppService.isConnected) await sppService.sendLine("FACTORY;RESET");
                          if (bleService.isConnected) await bleService.sendLine("FACTORY;RESET");
                          if (wifiService.isConnected) await wifiService.sendLine("FACTORY;RESET");
                        } catch {
                          /* best effort */
                        }
                      }
                      void resetControlProfileToDefaults(device.profileKey);
                      await resetDeviceDefaults(device.profileKey);
                      await editDevice(device.profileKey, {
                        savedRouters: [],
                        name: device.name,
                      });
                      Alert.alert(
                        connected ? "Factory reset sent" : "Saved data reset",
                        connected
                          ? "FACTORY;RESET was sent to the car and your saved data was reset. Restart the car to finish."
                          : "Your saved data was reset to factory defaults. No car was connected, so its flash was not wiped.",
                      );
                      void load();
                    },
                  },
                ],
              );
            }}
            className="mt-3 rounded-full border border-line px-4 py-2"
          >
            <Text className="text-center text-xs font-bold text-navy">Reset car data</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              Alert.alert(
                "Forget this device?",
                "Removes it from this app and your account. The car itself is not touched.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Forget",
                    style: "destructive",
                    onPress: () => {
                      void forgetDevice(device.profileKey).then(() => navigation.goBack());
                    },
                  },
                ],
              );
            }}
            className="mt-2 rounded-full border border-red-200 px-4 py-2"
          >
            <Text className="text-center text-xs font-bold text-red-600">Forget device</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      {header(device.name, false)}
      <View className="mb-3 rounded-2xl border border-line bg-card p-4">
        <View className="flex-row items-center justify-between">
          <Text className="text-[11px] font-bold text-muted">Live sync</Text>
          <Text className="text-[11px] font-bold text-ink">
            {device.mirrored ? "Synced (cloud + local)" : device.source === "cloud" ? "Cloud" : "Local"}
          </Text>
        </View>
        <Row label="Firmware" value={latest?.fwVersion || "—"} />
        <Row label="Device ID" value={device.uniqueId || device.profileKey} />
        <Row label="Saved mode" value={s?.modeId || "—"} />
        <Row label="Health" value={reports.length > 0 ? `${reports.length} report(s), last: ${latest?.resetReason || "ok"}` : "No reports"} />
      </View>
      <NavCard
        title="A · Identity & firmware"
        subtitle="Friendly name, IDs, firmware, MCU and saved routers"
        icon="cpu"
        onPress={() => setSection("identity")}
      />
      <NavCard
        title="B · Mode telemetries & settings"
        subtitle="Saved settings vs factory defaults, active mode"
        icon="activity"
        onPress={() => setSection("telemetry")}
      />
      <NavCard
        title="C · Device logs & health"
        subtitle={`Boot count, reset history, crash reports (${reports.length})`}
        icon="list"
        onPress={() => setSection("logs")}
      />
      <NavCard
        title="D · Lifecycle actions"
        subtitle="Reset car data, forget device"
        icon="refresh-cw"
        onPress={() => setSection("lifecycle")}
      />
    </ScrollView>
  );
}
