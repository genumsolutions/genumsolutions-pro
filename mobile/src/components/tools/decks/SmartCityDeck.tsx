// =====================================================================
// SmartCityDeck — per-category deck step ②.
// =====================================================================
import { DECK_TILES } from "./deckkit";
import { DeckCard, DeckGrid } from "./shared";
import type { SensorData } from "../types";

export function SmartCityDeck({
  sensorData,
  relays,
  canControl,
  onToggleRelay,
}: {
  sensorData: SensorData;
  relays: Record<number, boolean>;
  canControl: boolean;
  onToggleRelay: (i: number) => void;
}) {
  const tiles = DECK_TILES["smart-city"];
  if (!tiles || tiles.length === 0) return null;
  return (
    <DeckCard>
      <DeckGrid
        tiles={tiles}
        sensorData={sensorData}
        relays={relays}
        canControl={canControl}
        onToggleRelay={onToggleRelay}
      />
    </DeckCard>
  );
}
