// =====================================================================
// deviceProfileRegistryService — the USER hub's device registry (R4-7).
//
// One place that answers "every car/device this user has EVER connected
// through ANY transport (BLE / SPP / WiFi-AP / WiFi-STA / future ones)".
//
// Data model (owner: extend the existing stores, never a new table):
//   • CLOUD  — the U-52 `car_profiles` rows via carProfileService (the
//              per-car synced profile; profile_key = fw:<id> | BT MAC |
//              wifi:<identity>). One read gives name + last-saved drive
//              settings + router mirror, so the hub has real data to act
//              on with no new plumbing.
//   • LOCAL  — every DevicePrefs record in deviceMemory (the per-device
//              store the Control Hub writes on every save) + the
//              "last touched device" spill. This is what makes a device
//              appear even when it was never mirrored while signed out.
//
// OFFLINE-FIRST SYNC RULE (owner ③): the local records are the
// always-available truth — the hub renders instantly from the phone;
// the cloud read merges in when the network allows. A locally-known
// device that is missing from the cloud is PUSHED on the next sync
// (set-once semantics, last-saved-wins is already the engine's merge
// rule), so local-first data lands in the database automatically the
// moment the app has internet. No schema change is needed (F-45 probe
// rule not triggered — car_profiles already stores everything).
//
// Actions per device: RENAME (set) · EDIT (update the locally-stored
// display state; cloud mirrors through the normal saveCarProfile
// path) · FORGET (delete the local record, and the cloud row too when
// signed in). Nothing secret ever lives here: no passwords, no keys.
// =====================================================================
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../config/supabase";
import {
  deviceMemory,
  devicePrefsKey,
  type DevicePrefs,
} from "../components/tools/types";
import {
  fetchCarProfiles,
  saveCarProfile,
  deleteCarProfile,
  queuePendingCarProfileDelete,
  toCloudRecord,
  type CarProfileCloudRecord,
} from "./carProfileService";
import {
  MAX_SPEED_CAP_DEFAULT,
  SERVO_DEFAULT,
  SPEED_DEFAULT,
  STEER_LIMIT_DEFAULT,
} from "./carProtocol";

/** AsyncStorage key prefix used by deviceMemory (see types.ts). */
const DEVICE_PREFIX = "genum.device.";
/** The "last touched device" spill written by the Control Hub. */
const LAST_DEVICE_KEY = "genum.lastDevice";

export type KnownDevice = {
  /** The stable profile key (fw:<id> | BT MAC | wifi:<identity>). */
  profileKey: string;
  /** Where this entry was first seen in THIS read. */
  source: "cloud" | "local";
  /** True when both the cloud row and a local record exist. */
  mirrored: boolean;
  /** Display name (car name; falls back to the key). */
  name: string;
  /** Firmware board id when the key is fw:<id> (v2 cars). */
  uniqueId: string | null;
  /** Every BT MAC this device has presented (from the local record). */
  btIds: string[];
  /** Router names mirrored from the car (names only). */
  savedRouters: string[];
  /** Last synced/stamped time — cloud updated_at or local savedAt (ms). */
  lastSeenAt: number | null;
  /** Last-known telemetry snapshot (trip, max steer, uptime, heap, signal). */
  telemetry: {
    tripAvg: number | null;
    maxSteer: number | null;
    uptimeMs: number | null;
    heapFree: number | null;
    signal: number | null;
    reportedAt: number | null;
  } | null;
  /** Drive snapshot for the hub's readout (already sanitized by origin). */
  settings: {
    modeId: string | null;
    speed: number | null;
    servo: number | null;
    maxSpeedCap: number | null;
    steerLimit: number | null;
    trim: number | null;
    useJoystick: boolean | null;
    /** Smart-link auto-join preference — editable from the hub (R4-7). */
    autoJoinRouter: boolean | null;
  } | null;
};

// ---------- local enumeration ----------

/** Enumerate every locally-stored DevicePrefs record. AsyncStorage has no
 *  list API in all runtimes, so we track the keys we wrote via a spill
 *  index, fall back to the last-device spill, and never throw. */
export async function readLocalDeviceIndex(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_INDEX_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (k): k is string =>
          typeof k === "string" && k.startsWith(DEVICE_PREFIX),
      );
    }
  } catch {
    /* fall through */
  }
  return [];
}

const LOCAL_INDEX_KEY = "genum.device.index";

/** Add one key to the local index (idempotent, capped, never throws). */
export async function rememberDeviceKey(address: string): Promise<void> {
  try {
    const keys = await readLocalDeviceIndex();
    if (keys.includes(devicePrefsKey(address))) return;
    // Newest at the end; cap at 50 remembered devices.
    const next = [...keys, devicePrefsKey(address)].slice(-50);
    await AsyncStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(next));
  } catch {
    /* index is best-effort; deviceMemory itself remains authoritative */
  }
}

/** Read the last-device spill (address/name/savedRouters) if present. */
async function readLastDeviceSpill(): Promise<{
  address?: string;
  name?: string;
} | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_DEVICE_KEY);
    return raw
      ? (JSON.parse(raw) as { address?: string; name?: string })
      : null;
  } catch {
    return null;
  }
}

function prefsToKnownDevice(
  profileKey: string,
  prefs: DevicePrefs | null,
  source: "cloud" | "local",
): KnownDevice {
  const fw = profileKey.startsWith("fw:") ? profileKey.slice(3) : null;
  return {
    profileKey,
    source,
    mirrored: false,
    name:
      (() => {
        const raw = prefs?.name?.trim();
        const isMac = !!raw && /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/.test(raw);
        if (raw && !isMac) return raw;
        return null;
      })() ||
      (fw
        ? `Car ${fw}`
        : prefs?.uniqueId
          ? `Car ${prefs.uniqueId}`
          : profileKey.startsWith("wifi:")
            ? `Car ${profileKey.slice(5, 13)}`
            : profileKey.startsWith("fw:")
              ? `Car ${profileKey.slice(3, 11)}`
              : /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/.test(profileKey)
                ? `Car ${profileKey.replace(/:/g, "").slice(-6).toUpperCase()}`
                : profileKey.length > 12
                  ? `Device ${profileKey.slice(0, 8)}`
                  : profileKey === profileKey.toUpperCase() && profileKey.length >= 6
                    ? `Car ${profileKey.slice(-6)}`
                    : profileKey),
    uniqueId: prefs?.uniqueId ?? fw,
    btIds: prefs?.btIds ?? [],
    savedRouters: prefs?.savedRouters ?? [],
    lastSeenAt: prefs?.savedAt ?? null,
    telemetry: prefs?.lastTelemetry
      ? {
          tripAvg: prefs.lastTelemetry.tripAvg ?? null,
          maxSteer: prefs.lastTelemetry.maxSteer ?? null,
          uptimeMs: prefs.lastTelemetry.uptimeMs ?? null,
          heapFree: prefs.lastTelemetry.heapFree ?? null,
          signal: prefs.lastTelemetry.signal ?? null,
          reportedAt: prefs.lastTelemetry.reportedAt ?? null,
        }
      : null,
    settings: prefs
      ? {
          modeId: prefs.modeId ?? null,
          speed: prefs.speed ?? null,
          servo: prefs.servo ?? null,
          maxSpeedCap: prefs.maxSpeedCap ?? null,
          steerLimit: prefs.steerLimit ?? null,
          trim: prefs.trim ?? null,
          useJoystick: prefs.useJoystick ?? null,
          autoJoinRouter: prefs.autoJoinRouter ?? null,
        }
      : null,
  };
}

function cloudToKnownDevice(row: CarProfileCloudRecord): KnownDevice {
  const s = row.settings as Record<string, unknown>;
  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const device = prefsToKnownDevice(row.profile_key, null, "cloud");
  const carName = row.car_name?.trim();
  const carNameIsMac =
    !!carName && /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/.test(carName);
  if (carName && !carNameIsMac) device.name = carName;
  // Persist friendly flag into device? KnownDevice has no flag field; name fallback handles it.
  device.uniqueId = row.unique_id ?? device.uniqueId;
  device.savedRouters = Array.isArray(s.saved_routers)
    ? (s.saved_routers as string[])
    : [];
  device.lastSeenAt = Date.parse(row.updated_at || "") || null;
  const tel = (s.telemetry as Record<string, unknown> | undefined) ?? null;
  device.telemetry = tel
    ? {
        tripAvg: typeof tel.tripAvg === "number" ? tel.tripAvg : null,
        maxSteer: typeof tel.maxSteer === "number" ? tel.maxSteer : null,
        uptimeMs: typeof tel.uptimeMs === "number" ? tel.uptimeMs : null,
        heapFree: typeof tel.heapFree === "number" ? tel.heapFree : null,
        signal: typeof tel.signal === "number" ? tel.signal : null,
        reportedAt:
          typeof tel.reportedAt === "number" ? tel.reportedAt : null,
      }
    : null;
  device.settings = {
    modeId: typeof s.mode_id === "string" ? s.mode_id : null,
    speed: num(s.speed),
    servo: num(s.servo),
    maxSpeedCap: num(s.max_speed_cap),
    steerLimit: num(s.steer_limit),
    trim: num(s.trim),
    useJoystick: typeof s.use_joystick === "boolean" ? s.use_joystick : null,
    autoJoinRouter:
      typeof s.auto_join_router === "boolean" ? s.auto_join_router : null,
  };
  return device;
}

/**
 * The hub read: union of cloud car_profiles + local deviceMemory records
 * (+ the last-device spill so a single fresh link is never invisible).
 * Pure read — never writes. Offline-safe: a cloud failure just yields a
 * local-only list.
 */
export async function fetchKnownDevices(): Promise<{
  devices: KnownDevice[];
  offline: boolean;
}> {
  const [{ rows: cloudRows, offline }, localKeys, spill] = await Promise.all([
    fetchCarProfiles(),
    readLocalDeviceIndex(),
    readLastDeviceSpill(),
  ]);

  const byKey = new Map<string, KnownDevice>();
  for (const row of cloudRows) {
    byKey.set(row.profile_key, cloudToKnownDevice(row));
  }
  for (const storageKey of localKeys) {
    const profileKey = storageKey.slice(DEVICE_PREFIX.length);
    const prefs = await deviceMemory.read(profileKey);
    if (!prefs && !byKey.has(profileKey)) continue;
    const existing = byKey.get(profileKey);
    const localEntry = prefsToKnownDevice(profileKey, prefs, "local");
    if (!existing) {
      byKey.set(profileKey, localEntry);
      continue;
    }
    // Both sides know this device — merge the display fields, cloud name
    // wins (the user renamed it from any device), local identity richer.
    byKey.set(profileKey, {
      ...existing,
      mirrored: true,
      btIds: existing.btIds.length > 0 ? existing.btIds : localEntry.btIds,
      savedRouters:
        existing.savedRouters.length > 0
          ? existing.savedRouters
          : localEntry.savedRouters,
      uniqueId: existing.uniqueId ?? localEntry.uniqueId,
      lastSeenAt:
        Math.max(existing.lastSeenAt ?? 0, localEntry.lastSeenAt ?? 0) || null,
      telemetry:
        existing.telemetry?.reportedAt != null &&
        (localEntry.telemetry?.reportedAt ?? 0) <=
          (existing.telemetry?.reportedAt ?? 0)
          ? existing.telemetry
          : (localEntry.telemetry ?? existing.telemetry),
    });
  }
  // The last-device spill makes a first-ever link visible even before its
  // first prefs save produced a deviceMemory record.
  if (spill?.address && !byKey.has(spill.address)) {
    const prefs = await deviceMemory.read(spill.address);
    byKey.set(spill.address, prefsToKnownDevice(spill.address, prefs, "local"));
  }

  // Newest first, then name — stable, useful ordering.
  // One identity per car: when the same firmware board id appears under more
  // than one transport key (fw:/BT MAC/wifi:), collapse those rows into the
  // highest-priority key so a car is never listed twice.
  const deduped = dedupeDevicesByIdentity([...byKey.values()]);
  const devices = deduped.sort(
    (a, b) =>
      (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0) || a.name.localeCompare(b.name),
  );
  return { devices, offline };
}

// ---------- actions (set · edit · delete) ----------

/**
 * SET — rename a device (the hub's "set" action). Updates the local record
 * and mirrors to the cloud row through the SAME saveCarProfile path the
 * Control Hub uses (push-on-save; offline-safe, last-saved-wins).
 */
export async function renameDevice(
  profileKey: string,
  name: string,
): Promise<{ ok: boolean; error?: string }> {
  const clean = name.trim().slice(0, 120);
  if (!clean) return { ok: false, error: "Name is required." };
  const prefs = await deviceMemory.read(profileKey);
  if (prefs) {
    await deviceMemory.write(profileKey, {
      ...prefs,
      name: clean,
      friendlyNameSetByUser: true,
    });
  }
  if (supabase) {
    // No local record (cloud-only device): build a minimal row from the
    // cloud shape we already know, or a stub the next real save replaces.
    const { rows } = await fetchCarProfiles();
    const row = rows.find((r) => r.profile_key === profileKey);
    if (row) {
      return saveCarProfile(
        {
          ...(prefs ?? cloudRowToPrefs(row)),
          name: clean,
          friendlyNameSetByUser: true,
        } as DevicePrefs,
        profileKey,
      );
    }
    if (!prefs) {
      // Device known only by its key (fresh spill) and not in the cloud:
      // persist the rename as a stub row so it survives the phone.
      return saveCarProfile(stubPrefs(profileKey, clean), profileKey);
    }
  }
  return { ok: true };
}

/** Minimal DevicePrefs from a cloud row (for cloud-only devices). */
function cloudRowToPrefs(row: CarProfileCloudRecord): DevicePrefs {
  const s = row.settings as Record<string, unknown>;
  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  return {
    address: row.profile_key,
    name: row.car_name || null,
    modeId: typeof s.mode_id === "string" ? s.mode_id : null,
    speed: num(s.speed) ?? SPEED_DEFAULT,
    servo: num(s.servo) ?? SERVO_DEFAULT,
    maxSpeedCap: num(s.max_speed_cap) ?? MAX_SPEED_CAP_DEFAULT,
    steerLimit: num(s.steer_limit) ?? STEER_LIMIT_DEFAULT,
    trim: num(s.trim) ?? 0,
    useJoystick: typeof s.use_joystick === "boolean" ? s.use_joystick : false,
    fullscreen: false,
    joystickLayout: "dual",
    lastWifiSsid: null,
    lastRouterIp: null,
    savedRouters: Array.isArray(s.saved_routers)
      ? (s.saved_routers as string[])
      : [],
    btIds: Array.isArray(s.bt_ids) ? (s.bt_ids as string[]) : [],
    wifiHistory: Array.isArray(row.wifi_history) ? row.wifi_history : [],
    uniqueId: row.unique_id ?? null,
    savedAt: Date.parse(row.updated_at || "") || Date.now(),
  } as DevicePrefs;
}

/** Smallest valid DevicePrefs for a device we only know by key. */
function stubPrefs(profileKey: string, name: string): DevicePrefs {
  return {
    address: profileKey,
    name,
    friendlyNameSetByUser: true,
    modeId: null,
    speed: SPEED_DEFAULT,
    servo: SERVO_DEFAULT,
    steerLimit: STEER_LIMIT_DEFAULT,
    trim: 0,
    useJoystick: false,
    fullscreen: false,
    joystickLayout: "dual",
    lastWifiSsid: null,
    lastRouterIp: null,
    savedRouters: [],
    btIds: [],
    wifiHistory: [],
    uniqueId: profileKey.startsWith("fw:") ? profileKey.slice(3) : null,
    savedAt: Date.now(),
  } as DevicePrefs;
}

/**
 * EDIT — replace the local record for a device from the hub (the owner's
 * "edit" action for device data without a live link). Writes deviceMemory
 * first (offline-first), then mirrors the full record to the cloud.
 */
export async function editDevice(
  profileKey: string,
  patch: Partial<Pick<DevicePrefs, "name" | "savedRouters" | "autoJoinRouter">>,
): Promise<{ ok: boolean; error?: string }> {
  const current =
    (await deviceMemory.read(profileKey)) ?? stubPrefs(profileKey, "");
  const next: DevicePrefs = {
    ...current,
    ...patch,
    name: patch.name?.trim().slice(0, 120) ?? current.name,
    savedAt: Date.now(),
  } as DevicePrefs;
  await deviceMemory.write(profileKey, next);
  return saveCarProfile(next, profileKey);
}

/**
 * DELETE — "forget this device". Removes the local record + index entry,
 * then the cloud row (signed in). The car itself is untouched: forgetting
 * is an APP memory action, never a command to the car.
 */
export async function forgetDevice(
  profileKey: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await AsyncStorage.removeItem(devicePrefsKey(profileKey));
    const keys = (await readLocalDeviceIndex()).filter(
      (k) => k !== devicePrefsKey(profileKey),
    );
    await AsyncStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(keys));
    // Forget-then-reappears: fetchKnownDevices re-adds `spill.address` when
    // the union does not contain it, and the Control Hub rewrites this spill
    // on every save — so a spill still pointing at the forgotten key brings
    // the device straight back on the next load. Clear it WITH the device,
    // and only when it is this device's spill (the cold-start router recall
    // for the car currently in use must survive an unrelated forget).
    const spill = await readLastDeviceSpill();
    if (spill?.address === profileKey) {
      await AsyncStorage.removeItem(LAST_DEVICE_KEY);
    }
  } catch {
    /* local cleanup is best-effort; the cloud delete still runs */
  }
  // Offline-first: a failed delete (offline, signed out, transient error)
  // must be retried by the same pending queue the reset path uses, or the
  // cloud row outlives the local record until some unrelated action runs.
  const deletion = await deleteCarProfile(profileKey);
  if (!deletion.ok) {
    await queuePendingCarProfileDelete(profileKey);
  }
  return deletion;
}

/**
 * Reset one device's drive settings to factory defaults (speed 170, servo 90,
 * steer limit 30, max speed cap 250, trim 0, joystick off, dual layout, no
 * mode). Values come from the canonical carProtocol constants. Keeps the
 * device record (name, routers, telemetry) intact — only the drive snapshot
 * resets. Writes locally and mirrors to the cloud when signed in.
 */
export async function resetDeviceDefaults(
  profileKey: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const existing = await deviceMemory.read(profileKey);
    const base: DevicePrefs = existing ?? {
      address: null,
      name: null,
      modeId: null,
      speed: SPEED_DEFAULT,
      servo: SERVO_DEFAULT,
      steerLimit: STEER_LIMIT_DEFAULT,
      trim: 0,
      useJoystick: false,
      fullscreen: false,
      joystickLayout: "dual",
      savedRouters: [],
      uniqueId: null,
      btIds: [],
      btDevices: [],
      scannedRouters: [],
      wifiHistory: [],
      lastWifiUrl: null,
      lastWifiSsid: null,
      lastRouterIp: null,
      autoJoinRouter: false,
      wifiEnabled: undefined,
      btEnabled: undefined,
      bootAutojoin: undefined,
      diagnostics: null,
    };
    const reset: DevicePrefs = {
      ...base,
      modeId: null,
      speed: SPEED_DEFAULT,
      servo: SERVO_DEFAULT,
      steerLimit: STEER_LIMIT_DEFAULT,
      maxSpeedCap: MAX_SPEED_CAP_DEFAULT,
      trim: 0,
      useJoystick: false,
      joystickLayout: "dual",
    };
    await deviceMemory.write(profileKey, reset);
    const save = await saveCarProfile(reset, profileKey);
    if (!save.ok && !save.offline) {
      return { ok: false, error: save.error };
    }
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Could not reset.",
    };
  }
}

// ---------- offline-first push (spill → DB) ----------

/**
 * SYNC — push every locally-known device that the cloud has never heard of
 * (or whose local save is newer) so the phone's offline-first records land
 * in the database once the app has internet. Fire-and-forget safe: never
 * throws, reports how many rows it pushed. Called on the hub screen focus.
 */
export async function pushLocalDevicesToCloud(): Promise<{
  pushed: number;
  offline: boolean;
}> {
  const [{ devices, offline }, userId] = await Promise.all([
    fetchKnownDevices(),
    (async () => {
      try {
        const { data } = await supabase.auth.getUser();
        return data.user?.id ?? "";
      } catch {
        return "";
      }
    })(),
  ]);
  if (offline || !userId) return { pushed: 0, offline: true };
  let pushed = 0;
  for (const device of devices) {
    if (device.source !== "local") continue;
    const prefs = await deviceMemory.read(device.profileKey);
    // Factory-fresh or absent local records have nothing to say yet.
    if (!prefs || !prefs.savedAt) continue;
    const fresh =
      (prefs.savedRouters?.length ?? 0) === 0 &&
      (prefs.wifiHistory?.length ?? 0) === 0 &&
      (prefs.btIds?.length ?? 0) === 0 &&
      prefs.speed === 170 &&
      prefs.trim === 0;
    if (fresh) continue;
    const result = await saveCarProfile(prefs, device.profileKey);
    if (result.ok) pushed += 1;
  }
  return { pushed, offline: false };
}

function profileKeyScore(key: string): number {
  if (key.startsWith("fw:")) return 3;
  if (key.startsWith("wifi:")) return 1;
  return 2; // Bluetooth MAC / board id
}

function dedupeDevicesByIdentity(devices: KnownDevice[]): KnownDevice[] {
  const ungrouped: KnownDevice[] = [];
  const groups = new Map<string, KnownDevice[]>();
  for (const device of devices) {
    if (device.uniqueId) {
      const list = groups.get(device.uniqueId) ?? [];
      list.push(device);
      groups.set(device.uniqueId, list);
    } else {
      ungrouped.push(device);
    }
  }
  const result: KnownDevice[] = [...ungrouped];
  for (const [, list] of groups) {
    if (list.length === 1) {
      result.push(list[0]);
      continue;
    }
    const canonical = list.reduce((best, current) =>
      profileKeyScore(current.profileKey) > profileKeyScore(best.profileKey)
        ? current
        : best,
    );
    const merged: KnownDevice = { ...canonical };
    for (const device of list) {
      if (device === canonical) continue;
      // A group is mirrored if ANY of its rows came from the cloud.
      merged.mirrored =
        merged.mirrored || device.mirrored || device.source === "cloud";
      merged.btIds = Array.from(
        new Set([...(merged.btIds ?? []), ...(device.btIds ?? [])]),
      );
      merged.savedRouters = Array.from(
        new Set([
          ...(merged.savedRouters ?? []),
          ...(device.savedRouters ?? []),
        ]),
      );
      if (!merged.uniqueId && device.uniqueId)
        merged.uniqueId = device.uniqueId;
      if (device.lastSeenAt) {
        merged.lastSeenAt = Math.max(merged.lastSeenAt ?? 0, device.lastSeenAt);
      }
      // Cloud rows win on display fields, mirroring the same-key merge rule.
      if (device.source === "cloud") {
        if (device.name) merged.name = device.name;
        if (device.settings) merged.settings = device.settings;
      } else if (!merged.settings && device.settings) {
        merged.settings = device.settings;
      }
    }
    result.push(merged);
  }
  return result;
}

/** Re-export so the screen imports from ONE module. */
export { toCloudRecord };
