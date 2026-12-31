// =====================================================================
// project-registry.ts - ONE canonical list of every GENUM project:
// built packages and "coming soon" stubs.
//
// Source of truth for:
//   - which projects exist, by category (the 7 project_categories slugs),
//   - whether a project is built (status "built") or a stub
//     (status "coming-soon"),
//   - the project material list (BOM lines) for each project.
//
// This file is data-only and byte-identical in the website
// (lib/project-registry.ts) and the apps (src/config/project-registry.ts).
// Edit all copies together. Built entries with a productId MUST keep the
// exact same material lines as the shop product package (materialsRequired).
// Retired items (website client/server ESP_CLI/ESP_SER) are NOT listed.
// =====================================================================

export type ProjectStatus = "built" | "coming-soon";

export type RegistryProject = {
  /** Unique id. Equals the product id when the project is a sold package. */
  id: string;
  name: string;
  /** One of the 7 canonical project_categories slugs. */
  category: string;
  status: ProjectStatus;
  /** Source folder in the workspace root ("" when there is none yet). */
  sourceFolder: string;
  /** Shop product id (built packages only). */
  productId?: string;
  /** robo_car_modes ids this project covers (robocar only). */
  modes: string[];
  summary: string;
  /** Project material list (parts to build it). */
  materials: string[];
};

export const PROJECT_REGISTRY: RegistryProject[] = [
  // ------------------------------------------------------------------
  // Robo Car - built packages
  // ------------------------------------------------------------------
  {
    id: "4wd4m-basic",
    name: "4WD4M Car",
    category: "robocar",
    status: "built",
    sourceFolder: "Genum_4WD4M_CAR",
    productId: "4wd4m-basic",
    modes: ["4wd4m"],
    summary:
      "Four-wheel, four-motor ESP32 car driven over Classic Bluetooth SPP or Wi-Fi in 4WD4M mode.",
    materials: [
      "ESP32 Dev Module",
      "L298N motor driver",
      "4 × BO/brushed motors",
      "1.3 inch SH1106 OLED (I2C)",
      "Li-ion battery pack",
    ],
  },
  {
    id: "2wd1m-basic",
    name: "2WD1M Car",
    category: "robocar",
    status: "built",
    sourceFolder: "Genum_2WD1M_CAR",
    productId: "2wd1m-basic",
    modes: ["2wd1m"],
    summary:
      "One BO drive motor plus a steering servo. Driven by the ESP remote, the app, or the car web page.",
    materials: [
      "2WD chassis",
      "ESP32 Dev Module",
      "L298N motor driver",
      "1 x BO rear drive motor",
      "1 x steering servo",
      "LM2596 buck converter (5.35 V for ESP32 and servo)",
      "1.3 inch monochrome OLED (SH1106, I2C)",
      "Mode toggle push button",
      "2S battery holder",
      "2 x 3.7 V batteries (one 2S pack in one holder feeds L298N and LM2596 buck)",
      "Ball bearings",
      "Jumper cables",
    ],
  },
  {
    id: "balance-bot",
    name: "Balance Bot (Self-Balancing Car)",
    category: "robocar",
    status: "built",
    sourceFolder: "Genum_BALANCE_BOT",
    productId: "self-balancing-basic",
    modes: ["self-balancing"],
    summary:
      "Two-wheel self-balancing robot. MPU6050 plus a PID loop keeps it upright; PID tunes live from the app or remote.",
    materials: [
      "ESP32 Dev Module",
      "L298N H-bridge",
      "2 × DC motors",
      "MPU6050 IMU (I2C)",
      "1.3 inch SH1106 OLED (I2C)",
      "Pushbutton (mode switch)",
    ],
  },

  // ------------------------------------------------------------------
  // Remote Controller - built package
  // ------------------------------------------------------------------
  {
    id: "esp32-remote",
    name: "ESP32 Remote Controller",
    category: "remote-controller",
    status: "built",
    sourceFolder: "Genum_REMOTE_ESP32",
    productId: "esp32-remote",
    modes: ["rf-manual"],
    summary:
      "The hand-held ESP32 remote: two joysticks, channel switches and an OLED, mirrored in the Control Panel.",
    materials: [
      "ESP32 Dev Module",
      "2 × analog joysticks",
      "2 × pushbuttons + joystick click",
      "1.3 inch SH1106 OLED (I2C)",
    ],
  },

  // ------------------------------------------------------------------
  // Smart Dustbin - built package
  // ------------------------------------------------------------------
  {
    id: "smart-dustbin",
    name: "Smart Dustbin",
    category: "smart-dustbin",
    status: "built",
    sourceFolder: "Genum_SMART_DUSTBIN",
    productId: "smart-dustbin",
    modes: [],
    summary:
      "Hands-free lid that opens on approach with an ultrasonic sensor and a continuous servo, with a saved usage count.",
    materials: [
      "ESP32 Dev Module",
      "HC-SR04 ultrasonic sensor",
      "Continuous rotation servo",
      "Battery/power for the servo",
    ],
  },

  // ------------------------------------------------------------------
  // Robo Car - built package: Obstacle Avoidance Car (Arduino Uno)
  // ------------------------------------------------------------------
  {
    id: "obstacle-avoidance-us",
    name: "Obstacle-Avoidance Car — Ultrasonic",
    category: "robocar",
    status: "built",
    sourceFolder: "Genum_OBSTACLE_AVOIDANCE_CAR",
    productId: "obstacle-avoidance-us",
    modes: ["obstacle-us"],
    summary:
      "Arduino Uno car with three HC-SR04 ultrasonic sensors, HC-06 Classic Bluetooth (OBS_US_CAR) and a 4-motor L298P shield drive. Manual 4WD4M or autonomous OBS_US; next planned mode GSTR_CNTRL. No Wi-Fi; OLED optional and not yet tested.",
    materials: [
      "Arduino Uno",
      "HC-06 Bluetooth module",
      "L298P motor driver shield",
      "4 × BO/brushed motors",
      "3 × HC-SR04 ultrasonic sensors",
      "Passive buzzer",
      "Mode switch push button",
      "Battery pack",
    ],
  },

  // ------------------------------------------------------------------
  // Robo Car - coming soon (planned modes / cars, no firmware yet)
  // ------------------------------------------------------------------
  {
    id: "gesture-control-car",
    name: "Gesture Control Car — GSTR_CNTRL",
    category: "robocar",
    status: "coming-soon",
    sourceFolder: "",
    modes: ["gstr-cntrl"],
    summary:
      "Planned gesture-controlled mode for the Obstacle Avoidance Car platform. Gesture sensor hardware and deck are not selected yet.",
    materials: [
      "Arduino Uno",
      "HC-06 Bluetooth module",
      "L298P motor driver shield",
      "4 × BO/brushed motors",
      "Gesture sensor (TBD)",
    ],
  },
  {
    id: "obstacle-avoidance-ir",
    name: "Obstacle-Avoidance Car — IR",
    category: "robocar",
    status: "coming-soon",
    sourceFolder: "",
    modes: ["obstacle-ir"],
    summary: "Autonomous obstacle avoidance with IR sensors. Planned mode OBS_IR.",
    materials: [
      "ESP32 Dev Module",
      "L298N motor driver",
      "2WD chassis",
      "2 × BO/brushed motors",
      "IR obstacle sensor pair",
      "1.3 inch SH1106 OLED (I2C)",
      "Li-ion battery pack",
    ],
  },
  {
    id: "path-following-car",
    name: "Path-Following Car — IR",
    category: "robocar",
    status: "coming-soon",
    sourceFolder: "",
    modes: ["path-follow"],
    summary: "Follows a taped line with an IR sensor array. Planned mode PATH.",
    materials: [
      "ESP32 Dev Module",
      "L298N motor driver",
      "2WD chassis",
      "2 × BO/brushed motors",
      "IR line sensor array",
      "1.3 inch SH1106 OLED (I2C)",
      "Li-ion battery pack",
    ],
  },
  {
    id: "rf-manual-car",
    name: "RF Manual Car",
    category: "robocar",
    status: "coming-soon",
    sourceFolder: "",
    modes: ["rf-manual"],
    summary:
      "Manual control over RF modules from the hand-held remote. Planned mode MAN (car-side RF receiver not built).",
    materials: [
      "ESP32 Dev Module",
      "RF receiver module",
      "RF hand-held remote",
      "L298N motor driver",
      "2WD chassis",
      "2 × BO/brushed motors",
    ],
  },

  // ------------------------------------------------------------------
  // Other categories - coming soon stubs
  // ------------------------------------------------------------------
  {
    id: "smart-home-relay-hub",
    name: "Smart Home Relay & Sensor Hub",
    category: "home-automation",
    status: "coming-soon",
    sourceFolder: "",
    modes: [],
    summary:
      "ESP32 hub that switches relays and lights, and reads temperature, humidity and motion sensors.",
    materials: [
      "ESP32 Dev Module",
      "4-channel relay module",
      "DHT11 temperature/humidity sensor",
      "IR receiver + remote",
      "Jumper cables",
    ],
  },
  {
    id: "smart-farm-irrigation-controller",
    name: "Smart Farm Irrigation Controller",
    category: "smart-farm",
    status: "coming-soon",
    sourceFolder: "",
    modes: [],
    summary: "Automated watering: reads soil moisture and switches a water pump or solenoid valve.",
    materials: [
      "ESP32 Dev Module",
      "Soil moisture sensor",
      "Relay module",
      "5 V water pump",
      "Jumper cables",
    ],
  },
  {
    id: "smart-city-environment-node",
    name: "Smart City Environment Node",
    category: "smart-city",
    status: "coming-soon",
    sourceFolder: "",
    modes: [],
    summary:
      "Street-light, parking and air-quality prototype node with relays, sensors and LED lighting.",
    materials: [
      "ESP32 Dev Module",
      "Ultrasonic sensor",
      "Air-quality sensor",
      "NeoPixel / LED array",
      "Relay module",
    ],
  },
  {
    id: "aerial-drone-build",
    name: "Aerial Drone Build",
    category: "drones",
    status: "coming-soon",
    sourceFolder: "",
    modes: [],
    summary:
      "Flight-controller build with brushless motors, GPS/IMU and a telemetry link to the ground station.",
    materials: [
      "Flight controller (STM32)",
      "ESC + brushless motors",
      "GPS & IMU",
      "Flight camera",
      "LiPo battery",
    ],
  },
  {
    id: "oled-light-controller",
    name: "OLED Light Controller",
    category: "home-automation",
    status: "coming-soon",
    sourceFolder: "",
    modes: [],
    summary:
      "ESP32 lighting controller: channels, brightness steps and light patterns from the Control Panel.",
    materials: [
      "ESP32 Dev Module",
      "OLED display module (I2C)",
      "LED strip / NeoPixel array",
      "Relay module",
      "Jumper cables",
    ],
  },
  {
    id: "ninja-cart-bots",
    name: "Ninja / Cart Bots",
    category: "robocar",
    status: "coming-soon",
    sourceFolder: "",
    modes: [],
    summary:
      "Small wheeled ninja/cart robots with a simple drive deck and mode presets planned for later.",
    materials: [
      "ESP32 Dev Module",
      "L298N motor driver",
      "2WD / 4WD chassis",
      "2-4 × BO/brushed motors",
      "Li-ion battery pack",
    ],
  },
];

/** Built projects only. */
export function builtProjects(): RegistryProject[] {
  return PROJECT_REGISTRY.filter((p) => p.status === "built");
}

/** Coming-soon stub projects only. */
export function comingSoonProjects(): RegistryProject[] {
  return PROJECT_REGISTRY.filter((p) => p.status === "coming-soon");
}

/** All projects in one category slug, in registry order. */
export function getProjectsByCategory(category: string): RegistryProject[] {
  const slug = normalizeProjectCategory(category);
  return PROJECT_REGISTRY.filter((p) => p.category === slug);
}

export function getRegistryProject(id: string): RegistryProject | undefined {
  return PROJECT_REGISTRY.find((p) => p.id === id);
}

/**
 * Map a stored category value (slug, display name or legacy duplicate) to
 * the canonical category slug. Returns null for unknown values.
 */
export function normalizeProjectCategory(value: string | null | undefined): string | null {
  const key = String(value ?? "")
    .trim()
    .toLowerCase();
  const aliases: Record<string, string> = {
    robocar: "robocar",
    "robo car": "robocar",
    "robot cars": "robocar",
    "home-automation": "home-automation",
    "home automation": "home-automation",
    "smart home": "home-automation",
    "smart-home": "home-automation",
    "smart-farm": "smart-farm",
    "smart farm": "smart-farm",
    "smart-city": "smart-city",
    "smart city": "smart-city",
    drones: "drones",
    drone: "drones",
    "aerial drones": "drones",
    "drones & aerial": "drones",
    "smart-dustbin": "smart-dustbin",
    "smart dustbin": "smart-dustbin",
    "remote-controller": "remote-controller",
    "remote controller": "remote-controller",
  };
  return aliases[key] ?? null;
}
