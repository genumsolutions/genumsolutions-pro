import { Pressable, ScrollView, Text } from "react-native";
import React, { useCallback, useEffect, useRef } from "react";

/**
 * One consistent sub-tab strip for every admin section.
 *
 * The website uses the same one-row, horizontally scrolling chip pattern
 * (`components/admin/AdminSubTabs.tsx`): only the active chip is navy, labels
 * never wrap, and the strip never pushes the panel into a second row. Keep the
 * two implementations visually identical.
 *
 * Scroll rule (2026-12-30): the strip scrolls ONLY when the selected chip is
 * not fully visible. The first layout never animates, so opening a tab does
 * not make the chips slide left/right before they settle. Tapping a chip that
 * is already on screen does not move the strip at all.
 */
const EDGE_PADDING = 16;

export function AdminSubTabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly T[];
  value: T;
  onChange: (next: T) => void;
  label: string;
}) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const itemLayouts = useRef<Record<string, { x: number; width: number }>>({});
  const viewportWidth = useRef(0);
  const scrollX = useRef(0);
  const pendingScroll = useRef<{ key: T; animated: boolean } | null>(null);
  const mounted = useRef(false);

  const ensureVisible = useCallback((key: T, animated: boolean) => {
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
      // Chip is wider than the viewport: align its left edge.
      target = Math.max(0, left - EDGE_PADDING);
    } else if (left < min) {
      target = Math.max(0, left - EDGE_PADDING);
    } else if (right > max) {
      target = Math.max(0, right + EDGE_PADDING - viewportWidth.current);
    }
    // Chip already fits on screen: no scroll, no jump.
    if (target === null) return;
    if (Math.abs(target - scrollX.current) < 1) return;
    scrollX.current = target;
    scrollRef.current.scrollTo({ x: target, animated });
  }, []);

  useEffect(() => {
    const animated = mounted.current;
    mounted.current = true;
    ensureVisible(value, animated);
  }, [value, ensureVisible]);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={true}
      className="grow-0 shrink-0 border-b border-line bg-card"
      contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingVertical: 8 }}
      accessibilityLabel={label}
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
      {items.map((item) => {
        const active = item === value;
        return (
          <Pressable
            key={item}
            onPress={() => onChange(item)}
            onLayout={(e) => {
              itemLayouts.current[item] = {
                x: e.nativeEvent.layout.x,
                width: e.nativeEvent.layout.width,
              };
              const pending = pendingScroll.current;
              if (pending?.key === item) {
                ensureVisible(item, pending.animated);
              } else if (active && mounted.current) {
                // Data reload changed the layout: keep the active chip visible
                // without animating.
                ensureVisible(item, false);
              }
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item}
            style={{ minHeight: 36, flexShrink: 0, alignSelf: "flex-start" }}
            className={`justify-center rounded-full border px-4 ${
              active ? "border-navy bg-navy" : "border-line bg-card"
            }`}
          >
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{ flexShrink: 0 }}
              className={`text-[11px] font-black uppercase tracking-[0.04em] ${
                active ? "text-white" : "text-navy"
              }`}
            >
              {item}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
