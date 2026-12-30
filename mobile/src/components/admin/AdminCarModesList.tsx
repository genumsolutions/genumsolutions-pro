import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { getCarModes } from "../../services/carModeService";
import type { CarMode } from "../../config/roboCarCatalog";

export default function AdminCarModesList() {
  const [modes, setModes] = useState<CarMode[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await getCarModes();
        if (alive) setModes(data);
      } catch (e) {
        if (alive) setError("Could not load car modes.");
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center py-12">
        <ActivityIndicator />
      </View>
    );
  }
  if (error) {
    return (
      <View className="flex-1 items-center justify-center py-12">
        <Text className="text-sm text-muted">{error}</Text>
      </View>
    );
  }
  return (
    <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <Text className="mb-3 font-display text-2xl font-bold tracking-tight text-ink">
        Car modes ({modes.length})
      </Text>
      <Text className="mb-4 text-xs text-muted">
        Read-only mirror of the shared robo_car_modes table. Edit on the website admin.
      </Text>
      {modes.length === 0 ? (
        <Text className="py-8 text-center text-sm text-muted">No car modes.</Text>
      ) : (
        modes.map((m) => (
          <View key={m.id} className="mb-3 rounded-xl border border-line bg-card p-4">
            <Text className="text-sm font-bold text-ink">
              {m.name}{" "}
              <Text className="font-normal text-muted">· {m.token}</Text>
            </Text>
            <Text className="mt-1 text-xs text-muted">
              {m.car} · index {m.deviceIndex}
              {m.isPlanned ? " · planned" : ""}
            </Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}
