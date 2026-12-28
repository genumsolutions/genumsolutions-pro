// =====================================================================
// AdminUserDetailScreen — layered admin page for a single user.
// Opened from the Users tab (tap a user row) instead of inline expand
// or dropdowns. Shows identity, role/tier, car profiles, robot settings,
// and admin actions (role, tier, queue factory reset, delete).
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
import { useNavigation, useRoute } from "@react-navigation/native";
import { useApp } from "../context/AppContext";
import {
  type AdminUser,
  type AdminCarProfile,
  type AdminRobotSetting,
  type AdminUserLog,
  listAdminUsers,
  toggleAdminRole,
  setUserTier,
  deleteAdminUser,
  listUserCarProfiles,
  listUserRobotSettings,
  listUserActivityLogs,
} from "../services/adminService";
import { queueFactoryReset } from "../services/ecosystemSyncService";
import {
  fetchUserCrashReports,
  type UserCrashReport,
} from "../services/crashReportService";


export function AdminUserDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const userId: string = route.params?.userId ?? "";
  const { isAdmin, isOwner, user: currentUser } = useApp();

  const [user, setUser] = useState<AdminUser | null>(null);
  const [carProfiles, setCarProfiles] = useState<AdminCarProfile[]>([]);
  const [robotSettings, setRobotSettings] = useState<AdminRobotSetting[]>([]);
  const [crashReports, setCrashReports] = useState<UserCrashReport[]>([]);
  const [userLogs, setUserLogs] = useState<AdminUserLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listAdminUsers(1, 200);
      const found = result.users.find((u) => u.id === userId) ?? null;
      setUser(found);
      if (found) {
        const [cars, robots, crashes, logs] = await Promise.all([
          listUserCarProfiles(userId).catch(() => []),
          listUserRobotSettings(userId).catch(() => []),
          fetchUserCrashReports(userId).catch(() => []),
          listUserActivityLogs(1, 10, userId).catch(() => ({ entries: [] })).then((r) => r.entries),
        ]);
        setCarProfiles(cars);
        setRobotSettings(robots);
        setCrashReports(crashes);
        setUserLogs(logs);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load user.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function changeRole(role: "customer" | "staff" | "admin") {
    if (!user) return;
    try {
      await toggleAdminRole(user.id, role);
      void load();
    } catch (e) {
      Alert.alert(
        "Could not change role",
        e instanceof Error ? e.message : "Please try again.",
      );
    }
  }

  async function toggleTier() {
    if (!user) return;
    const next = user.tier === "pro" ? "free" : "pro";
    try {
      await setUserTier(user.id, next);
      void load();
    } catch (e) {
      Alert.alert(
        "Could not change tier",
        e instanceof Error ? e.message : "Please try again.",
      );
    }
  }

  function queueReset() {
    if (!user) return;
    Alert.alert(
      "Queue factory reset",
      `Queue a factory reset for ${user.email}? Runs on next device connect.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Queue",
          style: "destructive",
          onPress: async () => {
            const r = await queueFactoryReset(
              "user_devices",
              user.id,
              "admin queued factory reset",
            );
            if (r.ok) {
              Alert.alert("Queued", "Factory reset will run on next device connect.");
            } else {
              Alert.alert("Failed", r.offline ? "Offline" : "Error");
            }
          },
        },
      ],
    );
  }

  function deleteUser() {
    if (!user || !isOwner) return;
    Alert.alert(
      "Delete user",
      `Permanently delete ${user.email}? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete user",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteAdminUser(user.id);
              navigation.goBack();
            } catch (e) {
              Alert.alert(
                "Could not delete user",
                e instanceof Error ? e.message : "Please try again.",
              );
            }
          },
        },
      ],
    );
  }

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <ActivityIndicator />
      </View>
    );
  }
  if (error || !user) {
    return (
      <View className="flex-1 items-center justify-center bg-surface px-8">
        <Text className="text-center text-sm text-muted">
          {error || "User not found."}
        </Text>
        <Pressable
          onPress={() => navigation.goBack()}
          className="mt-4 rounded-full bg-navy px-4 py-2"
        >
          <Text className="text-xs font-black text-white">Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
    >
      <Text className="text-xs font-black uppercase tracking-[0.24em] text-navy">
        Admin · User
      </Text>
      <Text className="mt-2 font-display text-2xl font-bold text-ink">
        {user.name || "—"}
      </Text>
      {user.email ? (
        <Text className="mt-1 text-sm text-muted">· {user.email}</Text>
      ) : null}
      {user.phone ? (
        <Text className="mt-0.5 text-xs text-muted">{user.phone}</Text>
      ) : null}
      {user.address ? (
        <Text className="mt-0.5 text-xs text-muted" numberOfLines={2}>
          {user.address}
        </Text>
      ) : null}
      {user.createdAt ? (
        <Text className="mt-0.5 text-xs text-muted">
          Joined {new Date(user.createdAt).toLocaleDateString()}
          {user.lastSeenAt
            ? " · Last seen " + new Date(user.lastSeenAt).toLocaleDateString()
            : ""}
        </Text>
      ) : null}

      <View className="mt-3 flex-row gap-2">
        <Text
          className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
            user.role === "owner"
              ? "bg-navy-dark text-white"
              : user.role === "admin"
                ? "bg-amber-100 text-amber-700"
                : user.role === "staff"
                  ? "bg-navy text-white"
                  : "bg-sky text-navy"
          }`}
        >
          {user.role}
        </Text>
        <Text
          className={`rounded px-2 py-0.5 text-[10px] font-black uppercase ${
            user.tier === "pro"
              ? "bg-emerald-100 text-emerald-700"
              : "bg-mist text-muted"
          }`}
        >
          {user.tier}
        </Text>
      </View>

      {/* Admin actions */}
      <View className="mt-4 rounded-xl border border-line bg-card p-4">
        <Text className="text-xs font-bold uppercase tracking-wide text-muted">
          Admin actions
        </Text>
        <View className="mt-2 flex-row flex-wrap gap-2">
          {isAdmin && user.role !== "owner" ? (
            <>
              {(["customer", "staff", "admin"] as const)
                .filter((r) => r !== user.role)
                .map((r) => (
                  <Pressable
                    key={r}
                    onPress={() => void changeRole(r)}
                    className="rounded-full border border-line px-3 py-1"
                  >
                    <Text className="text-[11px] font-bold text-navy">
                      Make {r}
                    </Text>
                  </Pressable>
                ))}
            </>
          ) : null}
          <Pressable
            onPress={() => void toggleTier()}
            className="rounded-full border border-line px-3 py-1"
          >
            <Text className="text-[11px] font-bold text-navy">
              {user.tier === "pro" ? "Make free" : "Make pro"}
            </Text>
          </Pressable>
          {isAdmin ? (
            <Pressable
              onPress={queueReset}
              className="rounded-full border border-amber-200 px-3 py-1"
            >
              <Text className="text-[11px] font-bold text-amber-700">
                Queue factory reset
              </Text>
            </Pressable>
          ) : null}
          {isOwner && user.role !== "owner" && user.id !== currentUser?.id ? (
            <Pressable
              onPress={deleteUser}
              className="rounded-full border border-red-200 px-3 py-1"
            >
              <Text className="text-[11px] font-bold text-red-600">
                Delete account
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Car profiles */}
      <View className="mt-4 rounded-xl border border-line bg-card p-4">
        <Text className="text-xs font-bold uppercase tracking-wide text-muted">
          Car profiles ({carProfiles.length})
        </Text>
        {carProfiles.length === 0 ? (
          <Text className="mt-2 text-xs text-muted">None.</Text>
        ) : (
          carProfiles.map((cp) => (
            <View
              key={cp.id || cp.profileKey}
              className="mt-2 rounded-lg border border-line bg-surface p-3"
            >
              <Text className="text-sm font-bold text-ink">
                {cp.carName || cp.profileKey}
              </Text>
              <Text className="text-xs text-muted">
                {cp.uniqueId ? `ID ${cp.uniqueId}` : cp.profileKey}
              </Text>
            </View>
          ))
        )}
      </View>

      {/* Robot settings */}
      <View className="mt-4 rounded-xl border border-line bg-card p-4">
        <Text className="text-xs font-bold uppercase tracking-wide text-muted">
          Robot settings ({robotSettings.length})
        </Text>
        {robotSettings.length === 0 ? (
          <Text className="mt-2 text-xs text-muted">None.</Text>
        ) : (
          robotSettings.map((rs) => (
            <View
              key={rs.robotId}
              className="mt-2 rounded-lg border border-line bg-surface p-3"
            >
              <Text className="text-sm font-bold text-ink">
                {rs.robotName || rs.robotId}
              </Text>
              <Text className="text-xs text-muted">
                {Object.keys(rs.settings).length} setting(s)
              </Text>
            </View>
          ))
        )}
      </View>

      {/* User activity logs */}
      <View className="mt-4 rounded-xl border border-line bg-card p-4">
        <Text className="text-xs font-bold uppercase tracking-wide text-muted">
          User activity ({userLogs.length})
        </Text>
        {userLogs.length === 0 ? (
          <Text className="mt-2 text-xs text-muted">None.</Text>
        ) : (
          userLogs.map((l) => (
            <View
              key={l.id}
              className="mt-2 rounded-lg border border-line bg-surface p-3"
            >
              <Text className="text-sm font-bold text-ink">{l.action}</Text>
              <Text className="mt-0.5 text-xs text-muted">
                {l.entityType}
                {l.entityId ? ` · ${l.entityId}` : ""}
              </Text>
              <Text className="mt-0.5 text-[10px] text-muted">
                {new Date(l.createdAt).toLocaleString()}
              </Text>
            </View>
          ))
        )}
      </View>

      {/* Crash / health reports (user preferences → logs) */}
      <View className="mt-4 rounded-xl border border-line bg-card p-4">
        <Text className="text-xs font-bold uppercase tracking-wide text-muted">
          Crash & health reports ({crashReports.length})
        </Text>
        {crashReports.length === 0 ? (
          <Text className="mt-2 text-xs text-muted">None.</Text>
        ) : (
          crashReports.slice(0, 10).map((r) => (
            <View
              key={r.id}
              className="mt-2 rounded-lg border border-line bg-surface p-3"
            >
              <View className="flex-row items-center justify-between">
                <Text className="text-sm font-bold text-ink">
                  {r.boardId || "Unknown board"}
                </Text>
                <Text
                  className={`text-[10px] font-bold ${
                    r.hasCrash ? "text-red-600" : "text-emerald-700"
                  }`}
                >
                  {r.hasCrash ? "crash" : "ok"}
                </Text>
              </View>
              <Text className="mt-0.5 text-xs text-muted">
                {r.fwVersion ? `fw ${r.fwVersion}` : "no fw"}
                {r.connectionMethod ? ` · ${r.connectionMethod}` : ""}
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

