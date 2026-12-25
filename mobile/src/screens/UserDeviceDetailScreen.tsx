// =====================================================================
// UserDeviceDetailScreen — layered page for one car/device.
// Opened from UserPreferences (tap a device row) instead of the inline
// Details toggle. Shows that car's identity, saved drive settings,
// routers, and its firmware crash logs.
// =====================================================================
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRoute } from "@react-navigation/native";
import { useApp } from "../context/AppContext";
import {
  fetchKnownDevices,
  type KnownDevice,
} from "../services/deviceProfileRegistryService";
import {
  fetchUserCrashReports,
  type UserCrashReport,
} from "../services/crashReportService";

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

export function UserDeviceDetailScreen() {
  const route = useRoute<any>();
  const profileKey: string = route.params?.profileKey ?? "";
  const { user } = useApp();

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

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
    >
      <Text className="text-xs font-black uppercase tracking-[0.24em] text-navy">
        Car details
      </Text>
      <Text className="mt-2 font-display text-2xl font-bold text-ink">
        {device.name}
      </Text>

      {/* Identity */}
      <View className="mt-4 rounded-2xl border border-line bg-card p-4">
        <View className="flex-row items-center gap-1">
          <Feather name="hard-drive" size={12} color="#1e3a8a" />
          <Text className="text-[11px] font-black uppercase tracking-wide text-muted">
            Details
          </Text>
        </View>
        <View className="mt-2">
          <Row label="Connection ID" value={device.profileKey} />
          <Row label="Device ID" value={device.uniqueId ?? "—"} />
          <Row label="Source" value={device.source} />
          <Row label="Mirrored" value={device.mirrored ? "yes" : "no"} />
          <Row
            label="Last seen"
            value={
              device.lastSeenAt
                ? new Date(device.lastSeenAt).toLocaleString()
                : "—"
            }
          />
          {device.btIds.length > 0 ? (
            <Row label="Bluetooth IDs" value={device.btIds.join(", ")} />
          ) : null}
        </View>
      </View>

      {/* Settings snapshot */}
      <View className="mt-4 rounded-2xl border border-line bg-card p-4">
        <View className="flex-row items-center gap-1">
          <Feather name="sliders" size={12} color="#1e3a8a" />
          <Text className="text-[11px] font-black uppercase tracking-wide text-muted">
            Saved settings
          </Text>
        </View>
        {s ? (
          <View className="mt-2">
            <Row label="Mode" value={s.modeId ?? "—"} />
            <Row label="Speed" value={s.speed != null ? `${s.speed}/255` : "—"} />
            <Row label="Steer limit" value={s.steerLimit != null ? String(s.steerLimit) : "—"} />
            <Row label="Trim" value={s.trim != null ? String(s.trim) : "—"} />
            <Row label="Joystick" value={s.useJoystick != null ? (s.useJoystick ? "yes" : "no") : "—"} />
            <Row
              label="Auto-join router"
              value={
                s.autoJoinRouter != null ? (s.autoJoinRouter ? "yes" : "no") : "—"
              }
            />
          </View>
        ) : (
          <Text className="mt-2 text-sm text-muted">
            Linked but not configured yet.
          </Text>
        )}
        {device.savedRouters.length > 0 ? (
          <View className="mt-2 flex-row items-center gap-1">
            <Feather name="wifi" size={11} color="#475569" />
            <Text className="text-[11px] text-muted">
              Routers: {device.savedRouters.join(", ")}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Logs */}
      <View className="mt-4 rounded-2xl border border-line bg-card p-4">
        <View className="flex-row items-center gap-1">
          <Feather name="activity" size={12} color="#1e3a8a" />
          <Text className="text-[11px] font-black uppercase tracking-wide text-muted">
            Logs ({reports.length})
          </Text>
        </View>
        {reports.length === 0 ? (
          <Text className="mt-2 text-sm text-muted">
            No crash reports for this car yet.
          </Text>
        ) : (
          <View className="mt-2 space-y-2">
            {reports.map((r) => (
              <View
                key={r.id}
                className="rounded-xl border border-line bg-surface p-2"
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-[11px] font-bold text-ink">
                    {r.fwVersion ? `fw ${r.fwVersion}` : "no fw"}
                  </Text>
                  {r.hasCrash ? (
                    <Text className="text-[10px] font-bold text-red-600">
                      crash
                    </Text>
                  ) : (
                    <Text className="text-[10px] font-bold text-emerald-700">
                      ok
                    </Text>
                  )}
                </View>
                <Text className="mt-0.5 text-[10px] text-muted">
                  {r.connectionMethod}
                  {r.resetReason ? ` · reset: ${r.resetReason}` : ""}
                </Text>
                <Text className="mt-0.5 text-[10px] text-muted">
                  {new Date(r.reportedAt).toLocaleString()}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
