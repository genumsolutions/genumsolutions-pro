// =====================================================================
// ecosystemSyncService — shared, offline-first access to the Phase 2
// additive tables: user_preferences, robot_user_settings, device_logs,
// admin_overrides. Follows the carProfileService pattern: local
// AsyncStorage cache first, Supabase when online, never blocks the UI.
// =====================================================================
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase, supabaseConfigured } from "../config/supabase";

const PREFS_KEY = "genum-user-preferences-v1";
const CONTROL_KEY = "genum-control-profiles-v1";
const LOGS_KEY = "genum-device-logs-v1";
const OVERRIDES_KEY = "genum-admin-overrides-v1";

async function currentUserId(): Promise<string> {
  if (!supabaseConfigured) return "";
  try {
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? "";
  } catch {
    return "";
  }
}

// ---------- user_preferences ----------
export type UserPreferences = { preferences: Record<string, unknown>; updatedAt: number };

export async function fetchUserPreferences(): Promise<{ data: UserPreferences | null; offline: boolean }> {
  try {
    const cacheRaw = await AsyncStorage.getItem(PREFS_KEY);
    const cached = cacheRaw ? (JSON.parse(cacheRaw) as UserPreferences) : null;
    const userId = await currentUserId();
    if (!userId) return { data: cached, offline: true };
    const { data, error } = await supabase
      .from("user_preferences")
      .select("preferences, updated_at")
      .eq("user_id", userId)
      .maybeSingle();
    // Server is authoritative on connect: if the row was deleted by an admin
    // Danger Zone action, clear the local cache so the app reflects it
    // instead of keeping stale preferences.
    if (!error && !data) {
      await AsyncStorage.removeItem(PREFS_KEY).catch(() => undefined);
      return { data: null, offline: false };
    }
    if (error) return { data: cached, offline: true };
    const row = data!;
    const next: UserPreferences = {
      preferences: (row.preferences as Record<string, unknown>) || {},
      updatedAt: Date.parse(row.updated_at as string) || Date.now(),
    };
    await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => undefined);
    return { data: next, offline: false };
  } catch {
    const cacheRaw = await AsyncStorage.getItem(PREFS_KEY);
    return { data: cacheRaw ? (JSON.parse(cacheRaw) as UserPreferences) : null, offline: true };
  }
}

export async function saveUserPreferences(preferences: Record<string, unknown>): Promise<{ ok: boolean; offline?: boolean }> {
  const next: UserPreferences = { preferences, updatedAt: Date.now() };
  await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => undefined);
  try {
    const userId = await currentUserId();
    if (!userId) return { ok: false, offline: true };
    const { error } = await supabase.from("user_preferences").upsert(
      { user_id: userId, preferences, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
    if (error) return { ok: false };
    return { ok: true };
  } catch {
    return { ok: false, offline: true };
  }
}

// ---------- robot_user_settings (consolidated from control_profiles) ----------
export type ControlProfile = {
  profileKey: string;
  settings: Record<string, unknown>;
  updatedAt: number;
};

export async function fetchControlProfile(profileKey: string): Promise<{ data: ControlProfile | null; offline: boolean }> {
  try {
    const cacheRaw = await AsyncStorage.getItem(CONTROL_KEY);
    const cached: ControlProfile[] = cacheRaw ? JSON.parse(cacheRaw) : [];
    const found = cached.find((p) => p.profileKey === profileKey) || null;
    const userId = await currentUserId();
    if (!userId) return { data: found, offline: true };
    const { data, error } = await supabase
      .from("robot_user_settings")
      .select("robot_id, settings, updated_at")
      .eq("user_id", userId)
      .eq("robot_id", profileKey)
      .maybeSingle();
    // Server authoritative: if the row was deleted, drop it from the local
    // cache so the app reflects the admin Danger Zone action on next connect.
    if (!error && !data) {
      const filtered = cached.filter((p) => p.profileKey !== profileKey);
      if (filtered.length === 0) {
        await AsyncStorage.removeItem(CONTROL_KEY).catch(() => undefined);
      } else {
        await AsyncStorage.setItem(CONTROL_KEY, JSON.stringify(filtered)).catch(
          () => undefined,
        );
      }
      return { data: null, offline: false };
    }
    if (error) return { data: found, offline: true };
    const row = data!;
    const next: ControlProfile = {
      profileKey: row.robot_id as string,
      settings: (row.settings as Record<string, unknown>) || {},
      updatedAt: Date.parse(row.updated_at as string) || Date.now(),
    };
    const updated = cached.filter((p) => p.profileKey !== profileKey);
    updated.push(next);
    await AsyncStorage.setItem(CONTROL_KEY, JSON.stringify(updated)).catch(() => undefined);
    return { data: next, offline: false };
  } catch {
    const cacheRaw = await AsyncStorage.getItem(CONTROL_KEY);
    const cached: ControlProfile[] = cacheRaw ? JSON.parse(cacheRaw) : [];
    return { data: cached.find((p) => p.profileKey === profileKey) || null, offline: true };
  }
}

export async function saveControlProfile(profileKey: string, settings: Record<string, unknown>): Promise<{ ok: boolean; offline?: boolean }> {
  const cacheRaw = await AsyncStorage.getItem(CONTROL_KEY);
  const cached: ControlProfile[] = cacheRaw ? JSON.parse(cacheRaw) : [];
  const updated = cached.filter((p) => p.profileKey !== profileKey);
  updated.push({ profileKey, settings, updatedAt: Date.now() });
  await AsyncStorage.setItem(CONTROL_KEY, JSON.stringify(updated)).catch(() => undefined);
  try {
    const userId = await currentUserId();
    if (!userId) return { ok: false, offline: true };
    const { error } = await supabase.from("robot_user_settings").upsert(
      { user_id: userId, robot_id: profileKey, robot_name: profileKey, settings, updated_at: new Date().toISOString() },
      { onConflict: "user_id,robot_id" },
    );
    if (error) return { ok: false };
    return { ok: true };
  } catch {
    return { ok: false, offline: true };
  }
}

// ---------- device_logs ----------
export type DeviceLogEntry = {
  deviceId?: string | null;
  level: "info" | "warn" | "error";
  message: string;
  detail?: Record<string, unknown>;
  createdAt: number;
};

export async function logDeviceEvent(entry: DeviceLogEntry): Promise<{ ok: boolean; offline?: boolean }> {
  const cacheRaw = await AsyncStorage.getItem(LOGS_KEY);
  const cached: DeviceLogEntry[] = cacheRaw ? JSON.parse(cacheRaw) : [];
  cached.unshift(entry);
  await AsyncStorage.setItem(LOGS_KEY, JSON.stringify(cached.slice(0, 200))).catch(() => undefined);
  try {
    const userId = await currentUserId();
    const { error } = await supabase.from("device_logs").insert({
      device_id: entry.deviceId ?? null,
      user_id: userId || null,
      level: entry.level,
      message: entry.message,
      detail: entry.detail || {},
    });
    if (error) return { ok: false };
    return { ok: true };
  } catch {
    return { ok: false, offline: true };
  }
}

export async function fetchDeviceLogs(deviceId?: string): Promise<{ rows: DeviceLogEntry[]; offline: boolean }> {
  try {
    const userId = await currentUserId();
    if (!userId) {
      const cacheRaw = await AsyncStorage.getItem(LOGS_KEY);
      return { rows: cacheRaw ? JSON.parse(cacheRaw) : [], offline: true };
    }
    let q = supabase.from("device_logs").select("device_id, level, message, detail, created_at").order("created_at", { ascending: false }).limit(100);
    if (deviceId) q = q.eq("device_id", deviceId);
    const { data, error } = await q;
    if (error) {
      const cacheRaw = await AsyncStorage.getItem(LOGS_KEY);
      return { rows: cacheRaw ? JSON.parse(cacheRaw) : [], offline: true };
    }
    const rows: DeviceLogEntry[] = (data || []).map((r) => ({
      deviceId: (r.device_id as string) ?? null,
      level: (r.level as "info" | "warn" | "error") || "info",
      message: (r.message as string) || "",
      detail: (r.detail as Record<string, unknown>) || {},
      createdAt: Date.parse(r.created_at as string) || Date.now(),
    }));
    await AsyncStorage.setItem(LOGS_KEY, JSON.stringify(rows)).catch(() => undefined);
    return { rows, offline: false };
  } catch {
    const cacheRaw = await AsyncStorage.getItem(LOGS_KEY);
    return { rows: cacheRaw ? JSON.parse(cacheRaw) : [], offline: true };
  }
}

// ---------- REQ_STATE merge (admin_overrides > control_profiles > defaults) ----------
export function mergeReqState(
  defaults: Record<string, unknown>,
  profile: ControlProfile | null,
  overrides: AdminOverride[],
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...defaults };
  if (profile?.settings) {
    Object.assign(merged, profile.settings);
  }
  for (const o of overrides || []) {
    const json = o.overrideJson || {};
    if (json.active === false) continue;
    Object.assign(merged, json);
  }
  return merged;
}

// ---------- admin_overrides ----------
export type AdminOverride = {
  id?: string;
  targetTable: string;
  targetId: string;
  overrideJson: Record<string, unknown>;
  reason: string;
  createdAt: number;
};

export async function fetchAdminOverrides(targetTable?: string, targetId?: string): Promise<{ rows: AdminOverride[]; offline: boolean }> {
  try {
    const userId = await currentUserId();
    if (!userId) {
      const cacheRaw = await AsyncStorage.getItem(OVERRIDES_KEY);
      return { rows: cacheRaw ? JSON.parse(cacheRaw) : [], offline: true };
    }
    let q = supabase.from("admin_overrides").select("id, target_table, target_id, override_json, reason, created_at").order("created_at", { ascending: false });
    if (targetTable) q = q.eq("target_table", targetTable);
    if (targetId) q = q.eq("target_id", targetId);
    const { data, error } = await q;
    if (error) {
      const cacheRaw = await AsyncStorage.getItem(OVERRIDES_KEY);
      return { rows: cacheRaw ? JSON.parse(cacheRaw) : [], offline: true };
    }
    const rows: AdminOverride[] = (data || []).map((r) => ({
      id: r.id as string,
      targetTable: (r.target_table as string) || "",
      targetId: (r.target_id as string) || "",
      overrideJson: (r.override_json as Record<string, unknown>) || {},
      reason: (r.reason as string) || "",
      createdAt: Date.parse(r.created_at as string) || Date.now(),
    }));
    await AsyncStorage.setItem(OVERRIDES_KEY, JSON.stringify(rows)).catch(() => undefined);
    return { rows, offline: false };
  } catch {
    const cacheRaw = await AsyncStorage.getItem(OVERRIDES_KEY);
    return { rows: cacheRaw ? JSON.parse(cacheRaw) : [], offline: true };
  }
}

export async function saveAdminOverride(override: Omit<AdminOverride, "id" | "createdAt">): Promise<{ ok: boolean; offline?: boolean }> {
  try {
    const userId = await currentUserId();
    if (!userId) return { ok: false, offline: true };
    const { error } = await supabase.from("admin_overrides").insert({
      admin_user_id: userId,
      target_table: override.targetTable,
      target_id: override.targetId,
      override_json: override.overrideJson,
      reason: override.reason,
    });
    if (error) return { ok: false };
    return { ok: true };
  } catch {
    return { ok: false, offline: true };
  }
}
// ---------- factory reset relay helpers ----------

export const FACTORY_DEFAULT_SETTINGS: Record<string, unknown> = {
  speed: 100,
  max_speed: 250,
  steering: 35,
  max_steering: 60,
  remember_last: false,
  trim: 0,
  webpage: false,
  theme: "A",
  ramp: true,
  default_mode: "2WD1M",
};

export async function resetControlProfileToDefaults(profileKey: string): Promise<{ ok: boolean; offline?: boolean }> {
  return saveControlProfile(profileKey, { ...FACTORY_DEFAULT_SETTINGS });
}

export async function queueFactoryReset(targetTable: string, targetId: string, reason: string = "admin queued"): Promise<{ ok: boolean; offline?: boolean }> {
  return saveAdminOverride({
    targetTable,
    targetId,
    overrideJson: { pending_factory_reset: true },
    reason,
  });
}

export async function clearPendingFactoryReset(targetTable: string, targetId: string): Promise<{ ok: boolean; offline?: boolean }> {
  try {
    const userId = await currentUserId();
    if (!userId) return { ok: false, offline: true };
    const { error } = await supabase
      .from("admin_overrides")
      .delete()
      .eq("target_table", targetTable)
      .eq("target_id", targetId)
      .contains("override_json", { pending_factory_reset: true });
    if (error) return { ok: false };
    return { ok: true };
  } catch {
    return { ok: false, offline: true };
  }
}
