import { Pressable, ScrollView, Text } from "react-native";
import React, { useRef, useEffect } from "react";

/**
 * Horizontal filter-chip row used in Activity / Profile Entries / Crash Reports
 * admin sections. Highlights the selected user and scrolls to keep it visible.
 * Preserves scroll position across data reloads.
 */
export function UserFilterChips({
  users,
  selectedUserId,
  onSelect,
}: {
  users: { id: string; name?: string | null; email?: string | null }[];
  selectedUserId: string | null;
  onSelect: (userId: string | null) => void;
}) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const itemLayouts = useRef<Record<string, { x: number; width: number }>>({});

  useEffect(() => {
    const key = selectedUserId ?? "__all__";
    const layout = itemLayouts.current[key];
    if (layout && scrollRef.current) {
      scrollRef.current.scrollTo({
        x: Math.max(0, layout.x - 16),
        animated: true,
      });
    }
  }, [selectedUserId]);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={true}
      contentContainerStyle={{ gap: 6, paddingHorizontal: 12, paddingVertical: 8 }}
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
    >
      <Pressable
        onPress={() => onSelect(null)}
        onLayout={(e) => {
          itemLayouts.current["__all__"] = {
            x: e.nativeEvent.layout.x,
            width: e.nativeEvent.layout.width,
          };
        }}
        style={{ flexShrink: 0 }}
        className={`rounded-full px-3 py-1 ${
          selectedUserId === null ? "bg-navy" : "border border-line bg-card"
        }`}
      >
        <Text
          className={`text-[11px] font-bold ${
            selectedUserId === null ? "text-white" : "text-ink"
          }`}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          All users
        </Text>
      </Pressable>
      {users.slice(0, 20).map((u) => (
        <Pressable
          key={u.id}
          onPress={() => onSelect(u.id)}
          onLayout={(e) => {
            itemLayouts.current[u.id] = {
              x: e.nativeEvent.layout.x,
              width: e.nativeEvent.layout.width,
            };
          }}
          style={{ flexShrink: 0 }}
          className={`rounded-full px-3 py-1 ${
            selectedUserId === u.id ? "bg-navy" : "border border-line bg-card"
          }`}
        >
          <Text
            className={`text-[11px] font-bold ${
              selectedUserId === u.id ? "text-white" : "text-ink"
            }`}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {u.name || u.email || u.id.slice(0, 8)}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
