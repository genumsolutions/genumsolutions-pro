// =====================================================================
// ToolsScreen — the Control Panel.
//
// Rebuilt: a pill-based project selector (image 7 design) leads the screen.
// Two groups ("Devices that drive" / "Devices that monitor & switch") of
// pills; tapping a pill selects it and expands a details card with the
// category description, capability bullets and an "Open <deck>" button.
// Saved settings / diagnostics / about stay below. Categories are still
// data-driven from the project catalog / Supabase project_categories table.
// =====================================================================
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import {
  useRoute,
  type RouteProp,
  useNavigation,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Feather } from "@expo/vector-icons";
import type { ComponentProps } from "react";
import type { RootStackParamList } from "../navigation/types";
import { useApp } from "../context/AppContext";
import { useControlHub } from "../components/tools/useControlHub";
import { ProjectInfo } from "../components/tools/ProjectInfo";
import { getProjectsByCategory } from "../config/project-registry";
import { CarProfileCard } from "../components/tools/CarProfileCard";
import { TelemetryStrip } from "../components/tools/TelemetryStrip";
import { buildResetField } from "../components/tools/telemetryFormat";
import { carEventRow, type CarLogRow } from "../components/tools/carLogModel";
import { feedbackTap } from "../services/hapticsService";
import {
  KIND_GROUPS,
  PROJECT_CATEGORIES,
  PRODUCT_CATEGORY_TO_SLUG,
  type ProjectCategory,
} from "../config/project-catalog";
import { getProjectCategories } from "../services/projectCategoryService";
import {
  queueDeckOpen,
} from "../components/tools/toolsScreenFlow";
import { useAccentColor } from "../theme/accent";

type Route = RouteProp<RootStackParamList, "Tools">;

type FeatherIcon = ComponentProps<typeof Feather>["name"];


function SectionDisclosure({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <View className="mt-6">
      <Pressable
        onPress={() => {
          feedbackTap();
          setOpen((v) => !v);
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        className="flex-row items-center gap-2 py-1"
      >
        <Text className="min-w-0 flex-1 text-xs font-black uppercase tracking-widest text-navy">
          {title}
        </Text>
        <Feather
          name={open ? "chevron-up" : "chevron-down"}
          size={14}
          color="#64748b"
        />
      </Pressable>
      {open ? <View className="mt-3">{children}</View> : null}
    </View>
  );
}

const CATEGORY_ICONS: Record<string, FeatherIcon> = {
  robocar: "cpu",
  "home-automation": "home",
  "smart-farm": "droplet",
  "smart-city": "zap",
  drones: "send",
  "smart-dustbin": "trash-2",
  "remote-controller": "radio",
};

const CAPABILITY_LABELS: Record<string, string> = {
  directional: "Directional drive",
  servo: "Servo steering",
  pid: "PID tuning",
  "start-stop": "Start/stop control",
  relay: "Relay outputs",
  sensor: "Live sensors",
  weblink: "Web link control",
  slider: "Speed slider",
  gimbal: "Gimbal pan/tilt",
  altitude: "Altitude control",
};

function deckLabel(slug: string): string {
  if (slug === "robocar") return "Drive deck";
  if (slug === "drones") return "Flight deck";
  return "Relay & sensor deck";
}

export function ToolsScreen() {
  const accent = useAccentColor();
  const route = useRoute<Route>();
  const showPageTitle = route.name !== "Tools";
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [categories, setCategories] = useState<ProjectCategory[]>(PROJECT_CATEGORIES);
  const [refreshing, setRefreshing] = useState(false);
  const loadCategories = useCallback(async () => {
    try {
      setCategories(await getProjectCategories());
    } catch {
      // keep the bundled fallback
    }
  }, []);
  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCategories();
    } finally {
      setRefreshing(false);
    }
  }, [loadCategories]);

  const routeCategory = (() => {
    const raw = route.params?.category;
    if (!raw) return undefined;
    if (PRODUCT_CATEGORY_TO_SLUG[raw]) return PRODUCT_CATEGORY_TO_SLUG[raw];
    if (categories.some((c) => c.slug === raw)) return raw;
    return undefined;
  })();

  const { user } = useApp();
  const hub = useControlHub(routeCategory, user?.id);
  const {
    connected,
    sppStatus,
    deviceName,
    wifiConnected,
    activeMode,
    telemetry,
    carApName,
    carSsid,
  } = hub;

  const [selectedSlug, setSelectedSlug] = useState<string>(
    routeCategory && categories.some((c) => c.slug === routeCategory)
      ? routeCategory
      : categories[0]!.slug,
  );
  const [detailsOpen, setDetailsOpen] = useState(true);

  const deckOpenTimerRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      deckOpenTimerRef.current?.();
      deckOpenTimerRef.current = null;
    };
  }, []);

  const openDeck = useCallback(
    (slug: string) => {
      feedbackTap();
      deckOpenTimerRef.current = queueDeckOpen(
        deckOpenTimerRef.current,
        () => {
          navigation.navigate("RemoteControl", { category: slug });
        },
      );
    },
    [navigation],
  );

  const carIdentityId = telemetry.id ?? null;
  const staSsid =
    telemetry.connected === true
      ? telemetry.ssid?.trim() || carSsid || null
      : null;
  const apName = staSsid ? null : carApName?.trim() || "4WD4MCar_WiFi";

  const handleClearCarLogConfirmed = useCallback(() => {
    Alert.alert(
      "Clear the car's event log?",
      "This wipes the bug/reset/freeze history the car keeps on itself. It cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: () => {
            feedbackTap();
            hub.clearCarLog();
          },
        },
      ],
    );
  }, [hub]);

  const resetField = buildResetField({
    connected,
    resetReason: telemetry.resetReason,
    bootCount: telemetry.bootCount,
    crashCount: telemetry.crashCount,
    lastCrashPhase: telemetry.lastCrashPhase,
    lastCrashHeap: telemetry.lastCrashHeap,
  });

  const selectedCategory =
    categories.find((c) => c.slug === selectedSlug) ?? categories[0];
  const isRoboCategory = selectedSlug === "robocar";

  return (
    <View className="flex-1 bg-mist">
      {showPageTitle && (
        <View className="border-b border-line bg-card px-4 pb-3 pt-2">
          <Text className="font-display text-xl font-bold text-ink">
            Control Panel
          </Text>
        </View>
      )}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {!showPageTitle && (
          <Text className="text-[11px] font-bold uppercase tracking-[0.24em] text-navy">
            Projects
          </Text>
        )}

        {KIND_GROUPS.map((group) => {
          const pills = categories.filter((c) =>
            group.slugs.includes(c.slug),
          );
          if (pills.length === 0) return null;
          return (
            <View key={group.label} className="mt-4">
              <Text className="text-[10px] font-black uppercase tracking-[0.2em] text-muted">
                {group.label}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="mt-2"
                contentContainerStyle={{ gap: 8, paddingRight: 8 }}
              >
                {pills.map((c) => {
                  const active = c.slug === selectedSlug;
                  return (
                    <Pressable
                      key={c.slug}
                      onPress={() => {
                        feedbackTap();
                        setSelectedSlug(c.slug);
                        setDetailsOpen(true);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      className={`flex-row items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 min-w-[112px] ${
                        active
                          ? "border-navy bg-navy border-b-2 border-b-white"
                          : "border-line bg-card"
                      }`}
                    >
                      <Feather
                        name={CATEGORY_ICONS[c.slug] ?? "box"}
                        size={12}
                        color={active ? "#fff" : accent}
                      />
                      <Text
                        className={`text-[12px] font-bold ${
                          active ? "text-white" : "text-ink"
                        }`}
                      >
                        {c.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          );
        })}

        {selectedCategory && (
          <View className="mt-4 rounded-2xl border border-line bg-card p-4">
            <View className="flex-row items-start">
              <View className="h-10 w-10 shrink-0 items-center justify-center rounded-full bg-navy-light">
                <Feather
                  name={CATEGORY_ICONS[selectedCategory.slug] ?? "box"}
                  size={18}
                  color={accent}
                />
              </View>
              <View className="ml-3 min-w-0 flex-1">
                <Text className="font-display text-base font-bold text-ink">
                  {selectedCategory.name}
                </Text>
                {selectedCategory.tagline ? (
                  <Text className="mt-0.5 text-xs text-muted">
                    {selectedCategory.tagline}
                  </Text>
                ) : null}
              </View>
              <Pressable
                onPress={() => {
                  feedbackTap();
                  setDetailsOpen((v) => !v);
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  detailsOpen ? "Hide details" : "Show details"
                }
                className="flex-row items-center gap-1"
              >
                <Text className="text-xs font-bold text-muted">
                  {detailsOpen ? "Hide details" : "Show details"}
                </Text>
                <Feather
                  name={detailsOpen ? "chevron-up" : "chevron-down"}
                  size={12}
                  color="#64748b"
                />
              </Pressable>
            </View>

            {detailsOpen && (
              <>
                {selectedCategory.description ? (
                  <Text className="mt-2 text-sm leading-5 text-muted">
                    {selectedCategory.description}
                  </Text>
                ) : null}
                {selectedCategory.capabilities.length > 0 && (
                  <View className="mt-2 flex-row flex-wrap gap-x-3 gap-y-1">
                    {selectedCategory.capabilities.map((cap) => (
                      <View
                        key={cap}
                        className="flex-row items-center gap-1"
                      >
                        <Feather
                          name="check-circle"
                          size={11}
                          color={accent}
                        />
                        <Text className="text-[11px] font-semibold text-ink">
                          {selectedCategory.capabilityLabels?.[cap] ??
                            CAPABILITY_LABELS[cap] ??
                            cap}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
                <Pressable
                  onPress={() => openDeck(selectedCategory.slug)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${selectedCategory.name} remote screen`}
                  className="mt-3 flex-row items-center justify-center gap-2 rounded-full bg-navy py-2.5"
                >
                  <Feather name="target" size={14} color="#fff" />
                  <Text className="text-sm font-black text-white">
                    Open {deckLabel(selectedCategory.slug)} ·{" "}
                    {selectedCategory.name}
                  </Text>
                  <Feather name="arrow-right" size={14} color="#fff" />
                </Pressable>
              </>
            )}
          </View>
        )}

        {!isRoboCategory ? (
          <View className="mt-4 rounded-xl border border-line bg-card p-3">
            <Text className="text-xs font-bold text-ink">
              {selectedCategory?.name ?? "Project"} control panel
            </Text>
            <Text className="mt-1 text-[11px] leading-5 text-muted">
              This project has its own deck and settings. Car profile, car log
              and drive diagnostics are shown only for Robo Cars.
            </Text>
          </View>
        ) : null}

        {isRoboCategory ? (
          <View className="mt-6">
            <ProjectInfo mode={activeMode} categorySlug={selectedSlug} />
          </View>
        ) : null}

        {isRoboCategory && resetField ? (
          <SectionDisclosure title="Diagnostics">
            <View className="rounded-2xl border border-line bg-card p-4">
              <TelemetryStrip fields={[resetField]} />
            </View>
          </SectionDisclosure>
        ) : null}

        {isRoboCategory ? (
        <SectionDisclosure title="Saved settings">
          <CarProfileCard
            profileKey={hub.profileKey}
            savedPrefs={hub.savedPrefs}
            profileSync={hub.profileSync}
            modeName={
              hub.savedPrefs?.modeId
                ? (hub.carModes.find((m) => m.id === hub.savedPrefs?.modeId)
                    ?.name ?? null)
                : null
            }
            carLabel={
              sppStatus === "connected"
                ? deviceName || null
                : wifiConnected
                  ? apName
                  : null
            }
            carId={carIdentityId}
            staSsid={staSsid}
            apName={apName}
            carLog={
              {
                rows: hub.carLogEvents.map((e) => carEventRow(e)),
                total: hub.carLogTotal,
                fetchedAt: hub.carLogFetchedAt,
              } as {
                rows: CarLogRow[];
                total: number;
                fetchedAt: number | null;
              }
            }
            onRefreshCarLog={hub.requestCarLog}
            onClearCarLog={handleClearCarLogConfirmed}
            confirmClearCarLog={true}
          />
        </SectionDisclosure>
        ) : null}

        {(() => {
          // Show only built projects; hide coming-soon stubs from the Control Panel.
          const categoryProjects = getProjectsByCategory(selectedSlug).filter(
            (p) => p.status === "built",
          );
          if (categoryProjects.length === 0) return null;
          return (
            <View className="mt-6">
              <Text className="text-[10px] font-black uppercase tracking-[0.2em] text-muted">
                Projects in this category
              </Text>
              <View className="mt-2 gap-2">
                {categoryProjects.map((p) => (
                  <View
                    key={p.id}
                    className="rounded-xl border border-line bg-card p-3"
                  >
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="min-w-0 flex-1 text-sm font-bold text-ink">
                        {p.name}
                      </Text>
                      <View
                        className={`rounded-full px-2 py-0.5 ${
                          p.status === "built" ? "bg-emerald-50" : "bg-amber-50"
                        }`}
                      >
                        <Text
                          className={`text-[9px] font-black uppercase tracking-wide ${
                            p.status === "built"
                              ? "text-emerald-700"
                              : "text-amber-800"
                          }`}
                        >
                          {p.status === "built" ? "Built" : "Coming soon"}
                        </Text>
                      </View>
                    </View>
                    <Text className="mt-1 text-xs leading-5 text-muted">
                      {p.summary}
                    </Text>
                    <Text className="mt-1.5 text-[10px] leading-4 text-slate-500">
                      Materials: {p.materials.join(" · ")}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          );
        })()}

        {!isRoboCategory ? (
          <View className="mt-6">
            <ProjectInfo mode={activeMode} categorySlug={selectedSlug} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
