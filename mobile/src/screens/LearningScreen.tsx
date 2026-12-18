// =====================================================================
// LearningScreen - the Pro app's Learning screen.
//
// Reuses the bundled programs.ts (training programs, age-banded highlights)
// and learning.ts (26-project yearly catalog) so there is no duplicated
// content between Home and this screen; Home shows the summary, this
// screen is the deep dive.
// =====================================================================
import { ScrollView, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { trainingPrograms, stemProjectHighlights } from "../config/programs";
import { curriculumProjects } from "../config/learning";

export function LearningScreen() {
  const accent = "#1e3a8a";
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ paddingBottom: 32 }}>
      <View className="px-5 pt-6">
        <Text className="text-xs font-black uppercase tracking-[0.24em] text-navy">
          Learning
        </Text>
        <Text className="mt-2 font-display text-3xl font-bold text-ink">
          Build, test, and understand.
        </Text>
        <Text className="mt-3 text-base leading-7 text-muted">
          Training programs, age-banded curriculum and a catalog of hands-on
          projects you can build with GENUM kits.
        </Text>
      </View>

      {/* Training programs */}
      <View className="px-5 pt-6">
        <Text className="text-xs font-black uppercase tracking-widest text-navy">
          Training programs
        </Text>
        <View className="mt-3 gap-3">
          {trainingPrograms.map((p) => (
            <View key={p.title} className="rounded-2xl border border-line bg-card p-4">
              <Text className="text-base font-bold text-ink">{p.title}</Text>
              <Text className="mt-1 text-xs font-semibold text-muted">{p.audience}</Text>
              <Text className="mt-2 text-sm leading-6 text-muted">{p.description}</Text>
              <View className="mt-3 flex-row flex-wrap gap-2">
                <Text className="rounded-full bg-mist px-2.5 py-1 text-[11px] font-bold text-muted">
                  {p.duration}
                </Text>
                <Text className="rounded-full bg-mist px-2.5 py-1 text-[11px] font-bold text-muted">
                  {p.outcome}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Curriculum highlights */}
      <View className="px-5 pt-6">
        <Text className="text-xs font-black uppercase tracking-widest text-navy">
          Curriculum by age
        </Text>
        <View className="mt-3 gap-3">
          {Object.entries(stemProjectHighlights).map(([band, items]) => (
            <View key={band} className="rounded-2xl border border-line bg-card p-4">
              <Text className="text-base font-bold text-ink">{band}</Text>
              <View className="mt-2 flex-row flex-wrap gap-2">
                {items.map((item) => (
                  <Text
                    key={item}
                    className="rounded-full bg-mist px-2.5 py-1 text-[11px] font-bold text-muted"
                  >
                    {item}
                  </Text>
                ))}
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Project catalog */}
      <View className="px-5 pt-6">
        <Text className="text-xs font-black uppercase tracking-widest text-navy">
          Project catalog ({curriculumProjects.length})
        </Text>
        <Text className="mt-1 text-sm text-muted">
          Hands-on projects learners build, from sensors to robots to drones.
        </Text>
        <View className="mt-3 gap-3">
          {curriculumProjects.map((p) => (
            <View key={p.id} className="rounded-2xl border border-line bg-card p-4">
              <View className="flex-row items-center gap-2">
                <Feather name="book-open" size={16} color={accent} />
                <Text className="flex-1 text-base font-bold text-ink">{p.title}</Text>
              </View>
              <Text className="mt-2 text-sm leading-6 text-muted">{p.description}</Text>
              {p.materials ? (
                <Text className="mt-2 text-[11px] leading-4 text-muted">
                  Materials: {p.materials}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}
