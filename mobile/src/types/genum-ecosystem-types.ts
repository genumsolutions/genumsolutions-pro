// =====================================================================
// Shared ecosystem types for the Genum ecosystem.
// Mirrors Ecosystem/03_UNIFIED_SUPABASE_SCHEMA.csv and 05_AI_WORKSPACE_RULES.md.
// =====================================================================

export type Role = "customer" | "staff" | "admin" | "owner";
export type Tier = "free" | "pro";

export type ProjectStatus = "active" | "upcoming" | "retired";

export const RETIRED_MODES = ["ESP_SER", "ESP_CLI"] as const;

export type ProjectCategory =
  | "Robo Car"
  | "Remote Controller"
  | "Smart Dustbin"
  | "Smart Home"
  | "Smart Farm"
  | "Smart City"
  | "Aerial Drones";

export interface EcosystemProject {
  id: string;
  name: string;
  projectCategory: ProjectCategory;
  status: ProjectStatus;
  carModeId?: string | null;
  sourceFolder?: string;
}

export type DeviceKey = "2WD1M" | "4WD4M" | "BalanceBot" | "ObstacleAvoidance";

export interface DeviceModel {
  id: string;
  displayName: string;
  repo: string;
  fwName: string;
  fwVersion: string;
  btName?: string | null;
  apSsid?: string | null;
  apIp?: string | null;
  transports: string[];
}

export interface UserDevice {
  userId: string;
  deviceId: string;
  displayName: string;
  isFavourite: boolean;
  notes: string;
}

export interface CarProfile {
  userId: string;
  profileKey: string;
  carName: string;
  uniqueId: string;
  settings: Record<string, unknown>;
  wifiHistory: string[];
}

export interface RobotUserSettings {
  userId: string;
  robotId: string;
  robotName: string;
  settings: Record<string, unknown>;
}

export const RbacLevels = ["customer", "staff", "admin", "owner"] as const;