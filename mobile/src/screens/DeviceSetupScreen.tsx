// =====================================================================
// DeviceSetupScreen — the first screen of the connection flow.
//
// Unified with the Connectivity methods (connection/methods.ts): the rows
// are derived from CONNECTION_METHODS via SETUP_ROWS, so the wizard offers
// exactly what ConnectivityTab offers and can never drift:
//   • Bluetooth — Classic SPP scan/connect (kind bluetooth-spp).
//   • Wi-Fi     — one panel: the car's AP or a saved router (kind wifi-sta).
// "Continue" goes to DeviceConnectionScreen for the chosen kind.
// =====================================================================
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Feather } from "@expo/vector-icons";
import type { RootStackParamList } from "../navigation/types";
import { feedbackTap } from "../services/hapticsService";
import { SETUP_ROWS, type SetupKind } from "../components/tools/connection/setupKinds";

export function DeviceSetupScreen() {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [deviceName, setDeviceName] = useState("GENUM Car");
  const [connTab, setConnTab] = useState<SetupKind>(SETUP_ROWS[0]!.id);

  const goNext = useCallback(() => {
    feedbackTap();
    navigation.replace("DeviceConnection", {
      kind: connTab,
      deviceName: deviceName.trim() || "GENUM Car",
    });
  }, [connTab, deviceName, navigation]);

  return (
    <ScrollView
      className="flex-1 bg-surface"
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
    >
      {/* Header */}
      <View className="mb-5 flex-row items-center justify-between">
        <View className="min-w-0 flex-1">
          <Text className="text-xs font-black uppercase tracking-[0.24em] text-navy">
            Device Setup
          </Text>
          <Text className="mt-2 font-display text-2xl font-bold text-ink">
            Connect your device
          </Text>
        </View>
      </View>

      {/* Device name */}
      <View className="mt-6 rounded-2xl border border-line bg-card p-4 shadow-card">
        <Text className="text-xs font-black uppercase tracking-[0.2em] text-muted">
          Device name
        </Text>
        <TextInput
          value={deviceName}
          onChangeText={setDeviceName}
          placeholder="GENUM Car"
          placeholderTextColor="#94a3b8"
          autoCapitalize="none"
          className="mt-2 rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-ink"
        />
      </View>

      {/* Choose connection kind */}
      <View className="mt-4 rounded-2xl border border-line bg-card p-4 shadow-card">
        <Text className="text-xs font-black uppercase tracking-[0.2em] text-muted">
          Connection type
        </Text>
        <View className="mt-3 gap-2">
          {SETUP_ROWS.map((k) => {
            const selected = k.id === connTab;
            return (
              <Pressable
                key={k.id}
                onPress={() => setConnTab(k.id)}
                accessibilityRole="button"
                accessibilityLabel={`Select ${k.label}`}
                accessibilityState={{ selected }}
                className={`flex-row items-center gap-3 rounded-xl border px-3 py-3 ${
                  selected
                    ? "border-navy bg-navy/5"
                    : "border-line bg-mist"
                }`}
              >
                <View
                  className={`h-9 w-9 items-center justify-center rounded-lg ${
                    selected ? "bg-navy" : "bg-card"
                  }`}
                >
                  <Feather
                    name={k.icon as any}
                    size={16}
                    color={selected ? "#fff" : "#94a3b8"}
                  />
                </View>
                <View className="min-w-0 flex-1">
                  <Text
                    className={`text-sm font-bold ${
                      selected ? "text-navy" : "text-ink"
                    }`}
                  >
                    {k.label}
                  </Text>
                  <Text className="mt-0.5 text-[11px] leading-4 text-muted">
                    {k.blurb}
                  </Text>
                </View>
                <View className="rounded-full bg-green-100 px-2 py-0.5">
                  <Text className="text-[9px] font-black uppercase tracking-wide text-green-700">
                    {k.status}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Continue */}
      <Pressable
        onPress={goNext}
        accessibilityRole="button"
        accessibilityLabel="Continue to connect this device"
        className="mt-6 flex-row items-center justify-center gap-2 rounded-full bg-navy px-6 py-3.5"
      >
        <Feather name="arrow-right" size={14} color="#fff" />
        <Text className="text-sm font-black text-white">Continue</Text>
      </Pressable>

      <Text className="mt-3 text-center text-[11px] text-muted">
        Bluetooth is the zero-setup path — Wi-Fi needs the car&apos;s AP or your
        router first.
      </Text>
    </ScrollView>
  );
}
