// =====================================================================
// OledDisplay — pixel-exact mirror of the ESP32 remote's 1.3" OLED
// (SH1106 128x64). The drawing is a line-for-line port of the firmware
// (Genum_REMOTE_ESP32 ui_core.cpp / ui_misc.cpp / ui_bluetooth.cpp /
// ui_autonomous.cpp) in ./oled/oledMirrors.ts, using the same U8g2
// bitmap fonts; ./oled/OledScreen.tsx renders the 128x64 pixels.
// =====================================================================
import type { OledDisplayProps } from "./types";
import { drawRemoteOled } from "./oled/oledMirrors";
import { buildRemoteOledModel } from "./oled/oledModels";
import { OledScreen } from "./oled/OledScreen";

export function OledDisplay(props: OledDisplayProps) {
  const frame = drawRemoteOled(buildRemoteOledModel(props));
  return (
    <OledScreen
      frame={frame}
      width={180}
      height={90}
      testID="oled-remote"
      accessibilityLabel="ESP remote OLED mirror"
    />
  );
}
