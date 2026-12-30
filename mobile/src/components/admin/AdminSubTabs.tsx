import { Pressable, ScrollView, Text } from "react-native";
import React, { useCallback, useEffect, useRef } from "react";

/**
 * One consistent sub-tab strip for every admin section.
 *
 * The website uses the same one-row, horizontally scrolling chip pattern
 * (`components/admin/AdminSubTabs.tsx`): only the active chip is navy, labels
 * never wrap, and the strip never pushes the panel into a second row. Keep the
 * two implementations visually identical.
 */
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
  const pendingScroll = useRef<T | null>(null);

  const scrollToValue = useCallback((val: T) => {
    const layout = itemLayouts.current[val];
    if (layout && scrollRef.current) {
      scrollRef.current.scrollTo({
        x: Math.max(0, layout.x - 16),
        animated: true,
      });
      pendingScroll.current = null;
    } else {
      pendingScroll.current = val;
    }
  }, []);

  useEffect(() => {
    scrollToValue(value);
  }, [value, scrollToValue]);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={true}
      className="grow-0 shrink-0 border-b border-line bg-card"
      contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingVertical: 8 }}
      accessibilityLabel={label}
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      onContentSizeChange={() => {
        if (pendingScroll.current) scrollToValue(pendingScroll.current);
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
              if (pendingScroll.current === item) scrollToValue(item);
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
