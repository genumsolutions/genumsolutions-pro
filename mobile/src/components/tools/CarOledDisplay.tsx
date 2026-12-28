// =====================================================================
// CarOledDisplay — pixel-exact mirror of the car / bot's own 1.3" OLED
// (SH1106 128x64). The drawing is a line-for-line port of the firmware
// Oled_1_3.cpp redrawNow() (2WD1M / 4WD4M fleet layout + Balance Bot
// AUTO dashboard) in ./oled/oledMirrors.ts, using the same U8g2 bitmap
// fonts; ./oled/OledScreen.tsx renders the 128x64 pixels.
// =====================================================================
import { useEffect, useState } from "react";
import { drawCarOled } from "./oled/oledMirrors";
import {
  buildCarOledModel,
  firmwareModeName,
  resolveCarProjectLabel,
  type CarOledMirrorProps,
} from "./oled/oledModels";
import { OledScreen } from "./oled/OledScreen";

export { firmwareModeName, resolveCarProjectLabel };
export type CarOledDisplayProps = CarOledMirrorProps;

export function CarOledDisplay(props: CarOledMirrorProps) {
  const linked = props.connected || props.wifiConnected;
  // Firmware idle rule: with both transports on (the default), the last two
  // rows alternate the Bluetooth frame and the Wi-Fi frame every 1 s.
  const [rotatePhase, setRotatePhase] = useState(false);
  useEffect(() => {
    if (linked) {
      setRotatePhase(false);
      return;
    }
    const id = setInterval(() => setRotatePhase((p) => !p), 1000);
    return () => clearInterval(id);
  }, [linked]);

  const frame = drawCarOled(buildCarOledModel({ ...props, rotatePhase }));
  return (
    <OledScreen
      frame={frame}
      width={180}
      height={90}
      testID="oled-car"
      accessibilityLabel="Car OLED mirror"
    />
  );
}
