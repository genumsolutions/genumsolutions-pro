// =====================================================================
// OledScreen.tsx — renders a 128x64 1-bit OledFrame as a real pixel
// display (react-native-svg), keeping the physical 2:1 shape and
// centering the 128x64 viewBox on both axes inside its box.
// =====================================================================
import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import type { OledFrame } from "./oledFrame";

export type OledScreenProps = {
  frame: OledFrame;
  /** Box size in dp; defaults to the 180x90 (exact 2:1) deck mirror box. */
  width?: number;
  height?: number;
  /** Lit-pixel colour. */
  litColor?: string;
  /** Panel background colour. */
  bgColor?: string;
  testID?: string;
  accessibilityLabel?: string;
};

export function OledScreen({
  frame,
  width = 180,
  height = 90,
  litColor = "#34d399",
  bgColor = "#0B1220",
  testID,
  accessibilityLabel,
}: OledScreenProps) {
  const d = useMemo(() => frame.svgPath(), [frame]);
  return (
    <View
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      style={{
        width,
        height,
        backgroundColor: bgColor,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 128 64"
        preserveAspectRatio="xMidYMid meet"
      >
        <Rect x={0} y={0} width={128} height={64} fill={bgColor} />
        <Path d={d} fill={litColor} />
      </Svg>
    </View>
  );
}
