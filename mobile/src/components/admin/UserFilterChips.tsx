import { Pressable, ScrollView, Text } from "react-native";
import React, { useCallback, useEffect, useRef } from "react";

/**
 * Horizontal filter-chip row used in Activity / Profile Entries / Crash Reports
 * admin sections. Highlights the selected user and keeps it visible.
 *
 * Scroll rule (2026-12-30): only scroll when the selected chip is not fully
 * visible, with the minimal scroll. No animation on first layout, so opening
 * the section does not slide the chips left/right before they settle.
 */
const EDGE_PADDING = 12;
const ALL_KEY = "__all__";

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
  const viewportWidth = useRef(0);
  const scrollX = useRef(0);
  const pendingScroll = useRef<{ key: string; animated: boolean } | null>(null);
  const mounted = useRef(false);

  const ensureVisible = useCallback((key: string, animated: boolean) => {
    const layout = itemLayouts.current[key];
    if (!layout || viewportWidth.current <= 0 || !scrollRef.current) {
      pendingScroll.current = { key, animated };
      return;
    }
    pendingScroll.current = null;
    const left = layout.x;
    const right = layout.x + layout.width;
    const min = scrollX.current + EDGE_PADDING;
    const max = scrollX.current + viewportWidth.current - EDGE_PADDING;
    let target: number | null = null;
    if (layout.width + EDGE_PADDING * 2 >= viewportWidth.current) {
      target = Math.max(0, left - EDGE_PADDING);
    } else if (left < min) {
      target = Math.max(0, left - EDGE_PADDING);
    } else if (right > max) {
      target = Math.max(0, right + EDGE_PADDING - viewportWidth.current);
    }
    if (target === null) return;
    if (Math.abs(target - scrollX.current) < 1) return;
    scrollX.current = target;
    scrollRef.current.scrollTo({ x: target, animated });
  }, []);

  const selectedKey = selectedUserId ?? ALL_KEY;

  useEffect(() => {
    const animated = mounted.current;
    mounted.current = true;
    ensureVisible(selectedKey, animated);
  }, [selectedKey, ensureVisible]);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={true}
      className="grow-0 shrink-0"
      contentContainerStyle={{ gap: 6, paddingHorizontal: 12, paddingVertical: 8 }}
      scrollEventThrottle={16}
      onLayout={(e) => {
        viewportWidth.current = e.nativeEvent.layout.width;
        const pending = pendingScroll.current;
        if (pending) ensureVisible(pending.key, pending.animated);
      }}
      onScroll={(e) => {
        scrollX.current = e.nativeEvent.contentOffset.x;
      }}
      onContentSizeChange={() => {
        const pending = pendingScroll.current;
        if (pending) ensureVisible(pending.key, pending.animated);
      }}
    >
      <Pressable
        onPress={() => onSelect(null)}
        onLayout={(e) => {
          itemLayouts.current[ALL_KEY] = {
            x: e.nativeEvent.layout.x,
            width: e.nativeEvent.layout.width,
          };
          const pending = pendingScroll.current;
          if (pending?.key === ALL_KEY) {
            ensureVisible(ALL_KEY, pending.animated);
          } else if (selectedKey === ALL_KEY && mounted.current) {
            ensureVisible(ALL_KEY, false);
          }
        }}
        style={{ flexShrink: 0, alignSelf: "flex-start" }}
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
          style={{ flexShrink: 0 }}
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
            const pending = pendingScroll.current;
            if (pending?.key === u.id) {
              ensureVisible(u.id, pending.animated);
            } else if (selectedKey === u.id && mounted.current) {
              ensureVisible(u.id, false);
            }
          }}
          style={{ flexShrink: 0, alignSelf: "flex-start" }}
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
            style={{ flexShrink: 0 }}
          >
            {u.name || u.email || u.id.slice(0, 8)}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
