// =====================================================================
// UserRobotProfileScreen — layered page for one robot profile.
// Opened from UserPreferences (tap a robot row) instead of inline
// editing. Shows that robot's settings and allows edit/save/delete.
// =====================================================================
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useApp } from "../context/AppContext";
import {
  fetchRobotSettings,
  saveRobotSetting,
  deleteRobotSetting,
  type RobotSettingRow,
} from "../services/robotSettingsService";

type DraftPair = { key: string; value: string };

function parseValue(raw: string): string | number | boolean {
  const trimmed = raw.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed !== "" && !Number.isNaN(Number(trimmed))) return Number(trimmed);
  return trimmed;
}

export function UserRobotProfileScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const robotId: string = route.params?.robotId ?? "";
  const { isSignedIn, isPro } = useApp();

  const [row, setRow] = useState<RobotSettingRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftPairs, setDraftPairs] = useState<DraftPair[]>([{ key: "", value: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const result = await fetchRobotSettings();
    const found = result.rows.find((r) => r.robotId === robotId) ?? null;
    setRow(found);
    setOffline(result.offline);
    setLoaded(true);
    if (found) {
      setDraftName(found.robotName);
      const pairs = Object.entries(found.settings).map(([k, v]) => ({
        key: k,
        value: Array.isArray(v) ? v.join(", ") : String(v),
      }));
      setDraftPairs(pairs.length ? [...pairs, { key: "", value: "" }] : [{ key: "", value: "" }]);
    } else {
      setDraftName(robotId);
    }
  }, [robotId]);

  useEffect(() => {
    if (isSignedIn) void load();
  }, [isSignedIn, load]);

  async function save() {
    const id = (robotId || draftName).trim().toLowerCase().replace(/\s+/g, "-");
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(id)) {
      setError("Robot id is required.");
      return;
    }
    const settings: Record<string, unknown> = {};
    for (const pair of draftPairs) {
      const key = pair.key.trim();
      if (!key) continue;
      if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(key)) {
        setError(`Setting name "${key}" is invalid.`);
        return;
      }
      settings[key] =
        pair.value.includes(",") && pair.value.trim() !== ""
          ? pair.value
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean)
          : parseValue(pair.value);
    }
    setBusy(true);
    setError("");
    const result = await saveRobotSetting(id, draftName.trim() || id, settings);
    setBusy(false);
    if (result.ok) {
      setSaved(true);
      void load();
    } else {
      setError(result.error || "Could not save.");
    }
  }

  function remove() {
    Alert.alert("Delete robot profile?", "This removes the saved profile.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const ok = await deleteRobotSetting(robotId);
          if (ok) navigation.goBack();
          else Alert.alert("Could not delete", "Try again.");
        },
      },
    ]);
  }

  if (!isSignedIn) {
    return (
      <View className="flex-1 items-center justify-center bg-surface px-8">
        <Text className="text-center text-sm text-muted">
          Sign in required.
        </Text>
      </View>
    );
  }
  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
    >
      <Text className="text-xs font-black uppercase tracking-[0.24em] text-navy">
        User preferences · Robot
      </Text>
      <Text className="mt-2 font-display text-2xl font-bold text-ink">
        {row?.robotName || robotId}
      </Text>
      {offline ? (
        <Text className="mt-1 text-xs text-muted">Offline — showing cached data.</Text>
      ) : null}
      {!isPro ? (
        <Text className="mt-2 text-xs text-amber-700">
          Robot settings are a Pro feature.
        </Text>
      ) : null}

      <View className="mt-4 rounded-xl border border-line bg-card p-4">
        <Text className="text-xs font-bold uppercase tracking-wide text-muted">
          Robot name
        </Text>
        <TextInput
          value={draftName}
          onChangeText={setDraftName}
          className="mt-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
        />
      </View>

      <View className="mt-4 rounded-xl border border-line bg-card p-4">
        <Text className="text-xs font-bold uppercase tracking-wide text-muted">
          Settings
        </Text>
        {draftPairs.map((pair, idx) => (
          <View key={idx} className="mt-2 flex-row gap-2">
            <TextInput
              value={pair.key}
              onChangeText={(t) =>
                setDraftPairs((prev) =>
                  prev.map((p, i) => (i === idx ? { ...p, key: t } : p)),
                )
              }
              placeholder="key"
              className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
            />
            <TextInput
              value={pair.value}
              onChangeText={(t) =>
                setDraftPairs((prev) =>
                  prev.map((p, i) => (i === idx ? { ...p, value: t } : p)),
                )
              }
              placeholder="value"
              className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
            />
          </View>
        ))}
        <Pressable
          onPress={() => setDraftPairs((prev) => [...prev, { key: "", value: "" }])}
          className="mt-2 self-start rounded-full border border-line px-3 py-1"
        >
          <Text className="text-[11px] font-bold text-navy">Add setting</Text>
        </Pressable>
      </View>

      {error ? (
        <Text className="mt-3 text-sm text-red-600">{error}</Text>
      ) : null}
      {saved ? (
        <Text className="mt-3 text-sm font-semibold text-emerald-700">Saved.</Text>
      ) : null}

      <View className="mt-4 flex-row gap-2">
        <Pressable
          onPress={() => void save()}
          disabled={busy}
          className={`flex-1 items-center rounded-full bg-navy py-3 ${busy ? "opacity-60" : ""}`}
        >
          <Text className="text-sm font-black text-white">
            {busy ? "Saving…" : "Save"}
          </Text>
        </Pressable>
        <Pressable
          onPress={remove}
          className="rounded-full border border-red-200 px-4 py-3"
        >
          <Text className="text-sm font-bold text-red-600">Delete</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
