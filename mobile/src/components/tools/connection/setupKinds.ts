// =====================================================================
// connection/setupKinds — the DeviceSetup wizard rows.
//
// The wizard used to keep its own stale list (BLE, ESP remote, own AP,
// router AP, ...), which could drift from the canonical connection model.
// Now the rows are DERIVED from CONNECTION_METHODS: the wizard offers
// exactly the two methods ConnectivityTab offers (Bluetooth, Wi-Fi) and
// nothing else. Each row maps to a built DeviceConnectionScreen kind:
//   bluetooth -> "bluetooth-spp"  (Classic SPP scan/connect)
//   wifi      -> "wifi-sta"       (one Wi-Fi panel: car AP + saved routers)
// Pinned by setupKinds.test.ts.
// =====================================================================
import { CONNECTION_METHODS, type ConnectionMethodId } from "./methods";

/** DeviceConnectionScreen `kind` values the setup wizard can open. */
export type SetupKind = "bluetooth-spp" | "wifi-sta";

export type SetupRow = {
  readonly id: SetupKind;
  readonly methodId: ConnectionMethodId;
  readonly label: string;
  readonly blurb: string;
  readonly icon: string;
  readonly status: "built";
};

const ROW_BY_METHOD: Record<
  ConnectionMethodId,
  { id: SetupKind; icon: string }
> = {
  bluetooth: { id: "bluetooth-spp", icon: "bluetooth" },
  wifi: { id: "wifi-sta", icon: "wifi" },
};

export const SETUP_ROWS: readonly SetupRow[] = CONNECTION_METHODS.map((m) => ({
  id: ROW_BY_METHOD[m.id].id,
  methodId: m.id,
  label: m.label,
  blurb: m.blurb,
  icon: ROW_BY_METHOD[m.id].icon,
  status: "built" as const,
}));
