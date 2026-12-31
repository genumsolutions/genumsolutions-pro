// =====================================================================
// Shared telemetry compatibility matrix for the Genum ecosystem.
// Mirrors Ecosystem/02_TELEMETRY_AND_PROTOCOL.csv.
// A parameter is supported only where the matrix says true.
// steering, max_steering, and TRIM are 2WD1M ONLY.
// =====================================================================

export type TelemetryDevice = "2WD1M" | "4WD4M" | "BalanceBot" | "ObstacleAvoidance";

export interface TelemetryParam {
  key: string;
  defaultValue: string | number | boolean;
  supported: Record<TelemetryDevice, boolean>;
}

export const TELEMETRY_MATRIX: Record<string, TelemetryParam> = {
  speed: {
    key: "speed",
    defaultValue: 100,
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  max_speed: {
    key: "max_speed",
    defaultValue: 250,
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  steering: {
    key: "steering",
    defaultValue: 35,
    supported: { "2WD1M": true, "4WD4M": false, "BalanceBot": false, "ObstacleAvoidance": false },
  },
  max_steering: {
    key: "max_steering",
    defaultValue: 60,
    supported: { "2WD1M": true, "4WD4M": false, "BalanceBot": false, "ObstacleAvoidance": false },
  },
  remember_last: {
    key: "remember_last",
    defaultValue: false,
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  TRIM: {
    key: "TRIM",
    defaultValue: 0,
    supported: { "2WD1M": true, "4WD4M": false, "BalanceBot": false, "ObstacleAvoidance": false },
  },
  webpage: {
    key: "webpage",
    defaultValue: false,
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  Theme: {
    key: "Theme",
    defaultValue: "A",
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  Ramp: {
    key: "Ramp",
    defaultValue: true,
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  DEFAULT_MODE: {
    key: "DEFAULT_MODE",
    defaultValue: "2WD1M",
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  ramp: {
    key: "ramp",
    defaultValue: true,
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  max_speed_cap: {
    key: "max_speed_cap",
    defaultValue: 250,
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
  direction: {
    key: "direction",
    defaultValue: "Stop",
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": false, "ObstacleAvoidance": true },
  },
  obstacle_left: {
    key: "obstacle_left",
    defaultValue: 200,
    supported: { "2WD1M": false, "4WD4M": false, "BalanceBot": false, "ObstacleAvoidance": true },
  },
  obstacle_center: {
    key: "obstacle_center",
    defaultValue: 200,
    supported: { "2WD1M": false, "4WD4M": false, "BalanceBot": false, "ObstacleAvoidance": true },
  },
  obstacle_right: {
    key: "obstacle_right",
    defaultValue: 200,
    supported: { "2WD1M": false, "4WD4M": false, "BalanceBot": false, "ObstacleAvoidance": true },
  },
  unique_id: {
    key: "unique_id",
    defaultValue: "OBS-XXXXXX",
    supported: { "2WD1M": true, "4WD4M": true, "BalanceBot": true, "ObstacleAvoidance": true },
  },
};

export function isSupported(param: string, device: TelemetryDevice): boolean {
  const entry = TELEMETRY_MATRIX[param];
  if (!entry) return false;
  return entry.supported[device] === true;
}

export function defaultValue(param: string): string | number | boolean | undefined {
  return TELEMETRY_MATRIX[param]?.defaultValue;
}

// Car modes. ESP_SER and ESP_CLI are RETIRED (owner ruling 2026-12-25).
export const ACTIVE_CAR_MODES = [
  "4WD4M",
  "2WD1M",
  "AUTO",
  "OBS_US",
  "OBS_IR",
  "PATH",
  "MAN",
  "GSTR_CNTRL",
] as const;

export const RETIRED_CAR_MODES = ["ESP_SER", "ESP_CLI"] as const;

export type CarMode = (typeof ACTIVE_CAR_MODES)[number] | (typeof RETIRED_CAR_MODES)[number];