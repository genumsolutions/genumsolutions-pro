import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { getProjectCategories } from "../../services/projectCategoryService";
import type { ProjectCategory } from "../../config/project-catalog";

export default function AdminProjectCategoriesList() {
  const [categories, setCategories] = useState<ProjectCategory[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await getProjectCategories();
        if (alive) setCategories(data);
      } catch (e) {
        if (alive) setError("Could not load project categories.");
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
        Project categories ({categories.length})
      </Text>
      <Text className="mb-4 text-xs text-muted">
        Read-only mirror of the shared project_categories table. Edit on the website admin.
      </Text>
      {categories.length === 0 ? (
        <Text className="py-8 text-center text-sm text-muted">No project categories.</Text>
      ) : (
        categories.map((c) => (
          <View key={c.slug} className="mb-3 rounded-xl border border-line bg-card p-4">
            <Text className="text-sm font-bold text-ink">
              {c.name}{" "}
              <Text className="font-normal text-muted">· {c.slug}</Text>
            </Text>
            {c.tagline ? <Text className="mt-1 text-xs text-muted">{c.tagline}</Text> : null}
            <Text className="mt-1 text-xs text-muted">
              {c.hardware.join(", ")}
            </Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}
