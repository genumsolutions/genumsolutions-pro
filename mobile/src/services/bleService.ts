// =====================================================================
// bleService - native BLE communication for GENUM ESP32 devices.
// Uses react-native-ble-plx to scan, connect, and send GENUM command
// lines over the ESP32 UART (HM-10 / Nordic UART) BLE service.
//
// The wire protocol itself lives in ./carProtocol (shared with the SPP
// and WiFi transports) — this file only knows how to move bytes over
// BLE. Command builders + telemetry parsing import from there.
// =====================================================================
// @ts-ignore
import { BleManager } from "@sfourdrinier/react-native-ble-plx";
import { PermissionsAndroid, Platform } from "react-native";
import {
  parseTelemetryLine as parseLine,
  buildCalibration,
  REQ_STATE_LINE,
  type CarTelemetry as CarTelemetryShared,
} from "./carProtocol";

// Web-preview safety: react-native-ble-plx constructs a native BleManager
// that is not available on web and throws on first use. Guard the singleton
// so its public API is a safe no-op on web (every caller already treats BLE
// as unavailable there) while native builds still use the real BLE stack via
// lazy BleManager construction below.
function isWebPlatform(): boolean {
  return Platform.OS === "web";
}


// CarTelemetry stays exported from this module so existing callers
// (`import { bleService, type CarTelemetry } from '../services/bleService'`)
// keep working after the protocol moved to carProtocol.
export type CarTelemetry = CarTelemetryShared;

// ESP32 UART (HM-10 / Nordic UART) service & characteristic UUIDs
// Alternative UUID variants some ESP32 firmwares use
const ALT_SERVICE_UUIDS = [
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
];
const ALT_TX_UUIDS = [
  "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ffe1-0000-1000-8000-00805f9b34fb",
];
const ALT_RX_UUIDS = [
  "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
  "0000ffe2-0000-1000-8000-00805f9b34fb",
];

// Default timeout for BLE connection attempts (slow devices can exceed it;
// override per-call by passing timeoutMs to connect()).
export const BLE_CONNECT_TIMEOUT_MS = 10000;

export type BleDevice = {
  id: string;
  name: string;
  rssi: number;
  adData?: { rssi: number };
};

type TelemetryCallback = (t: CarTelemetry) => void;
type StatusCallback = (
  kind: "connecting" | "connected" | "disconnected" | "error",
  message?: string,
) => void;

class BleService {
  private manager: BleManager | null = null;
  private connectedDeviceId: string | null = null;
  private connectedDeviceName: string | null = null;
  private txCharacteristic: string | null = null;
  private telemetryCallbacks: Set<TelemetryCallback> = new Set();
  private statusCallbacks: Set<StatusCallback> = new Set();
  private lineBuffer: string = "";

  /** Lazily initialize BleManager on first use (prevents crash on import).
   *  On web this is never reached because every public method bails early. */
  private getManager(): BleManager {
    if (isWebPlatform()) {
      throw new Error("BleManager should not be constructed on web");
    }
    if (!this.manager) {
      this.manager = new BleManager();
    }
    return this.manager;
  }

  /** Reject `promise` with a descriptive error if it doesn't settle in `ms`. */
  private withTimeout<T>(
    promise: Promise<T>,
    ms: number,
    label: string,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`));
      }, ms);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  get isConnected(): boolean {
    if (isWebPlatform()) return false;
    return this.connectedDeviceId !== null;
  }

  get deviceId(): string | null {
    if (isWebPlatform()) return null;
    return this.connectedDeviceId;
  }

  get deviceName(): string | null {
    if (isWebPlatform()) return null;
    return this.connectedDeviceName;
  }

  onTelemetry(cb: TelemetryCallback): () => void {
    if (isWebPlatform()) return () => {};
    this.telemetryCallbacks.add(cb);
    return () => {
      this.telemetryCallbacks.delete(cb);
    };
  }

  onStatus(cb: StatusCallback): () => void {
    if (isWebPlatform()) return () => {};
    this.statusCallbacks.add(cb);
    return () => {
      this.statusCallbacks.delete(cb);
    };
  }

  private emitStatus(
    kind: "connecting" | "connected" | "disconnected" | "error",
    message?: string,
  ) {
    if (isWebPlatform()) return;
    this.statusCallbacks.forEach((cb) => cb(kind, message));
  }

  private emitTelemetry(t: CarTelemetry) {
    if (isWebPlatform()) return;
    this.telemetryCallbacks.forEach((cb) => cb(t));
  }

  /** Scan for BLE devices for `seconds` duration. Returns discovered devices. */
  async scan(seconds: number = 10): Promise<BleDevice[]> {
    if (isWebPlatform()) return [];
    const granted = await this.requestScanPermissions();
    if (!granted) {
      throw new Error(
        "Bluetooth permission needed. Allow Bluetooth access and try again.",
      );
    }

    const mgr = this.getManager();
    const devices: BleDevice[] = [];

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        mgr.stopDeviceScan().catch(() => {});
        if (err) reject(err);
        else resolve(devices);
      };

      // ble-plx calls the scan listener once PER discovered device with
      // (error, device). Accumulate for the full `seconds` window.
      mgr
        .startDeviceScan(
          null,
          { allowDuplicates: false },
          (error: Error | null, device: any) => {
            if (error || !device) {
              done(error ?? undefined);
              return;
            }
            const name = device.name || device.localName;
            if (name && !devices.find((d) => d.id === device.id)) {
              devices.push({ id: device.id, name, rssi: device.rssi ?? -127 });
            }
          },
        )
        .catch((e: Error) => done(e));

      timer = setTimeout(() => done(), seconds * 1000);
    });
  }

  /** Android 12+ needs BLUETOOTH_SCAN/CONNECT granted at runtime before any
   *  scan/connect call; older Android needs location for discovery. */
  private async requestScanPermissions(): Promise<boolean> {
    if (isWebPlatform()) return false;
    if (Platform.OS !== "android") return true;
    try {
      const list =
        Platform.Version >= 31
          ? [
              PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
              PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
            ]
          : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
      const results = await PermissionsAndroid.requestMultiple(list);
      return list.every(
        (p) => results[p] === PermissionsAndroid.RESULTS.GRANTED,
      );
    } catch {
      return false;
    }
  }

  /** Connect to a device by ID and discover the UART service/characteristics. */
  async connect(
    deviceId: string,
    timeoutMs: number = BLE_CONNECT_TIMEOUT_MS,
  ): Promise<void> {
    if (isWebPlatform()) return;
    try {
      this.emitStatus("connecting", deviceId);
      const mgr = this.getManager();
      // Explicit <any>: the @ts-ignore'd package types resolve to `any`, and
      // passing `any` into the generic helper would infer `{}` otherwise.
      const device = await this.withTimeout<any>(
        mgr.connectToDevice(deviceId, { autoConnect: false }),
        timeoutMs,
        "BLE connection",
      );
      if (!device) throw new Error("Device not found");

      const services = await device.services();
      const service = services.find((s: any) =>
        ALT_SERVICE_UUIDS.includes(s.id.toLowerCase()),
      );
      if (!service) throw new Error("UART service not found on this device");

      const chars = await service.characteristics();
      const txChar = chars.find((c: any) =>
        ALT_TX_UUIDS.includes(c.id.toLowerCase()),
      );
      const rxChar = chars.find((c: any) =>
        ALT_RX_UUIDS.includes(c.id.toLowerCase()),
      );

      if (!txChar) throw new Error("TX characteristic not found");
      if (!rxChar) throw new Error("RX characteristic not found");

      this.txCharacteristic = txChar.id;
      this.connectedDeviceId = deviceId;
      this.connectedDeviceName = device.name ?? "Device";

      // Subscribe to RX for telemetry
      await mgr.monitorCharacteristicForDevice(
        deviceId,
        service.id,
        rxChar.id,
        (error: Error, characteristic: { value?: string | null }) => {
          if (error) {
            this.emitStatus("error", error.message);
            return;
          }
          if (characteristic?.value) {
            this.lineBuffer += characteristic.value;
            const parts = this.lineBuffer.split("\n");
            this.lineBuffer = parts.pop() ?? "";
            for (const line of parts) {
              const trimmed = line.replace(/\r/g, "").trim();
              if (!trimmed) continue;
              const telemetry = this.parseTelemetryLine(trimmed);
              if (Object.keys(telemetry).length > 0) {
                this.emitTelemetry(telemetry);
              }
            }
          }
        },
      );

      this.emitStatus("connected");
    } catch (e) {
      this.emitStatus(
        "error",
        e instanceof Error ? e.message : "Connection failed",
      );
      throw e;
    }
  }

  /** Disconnect from the current device. */
  async disconnect(): Promise<void> {
    if (isWebPlatform()) return;
    if (this.connectedDeviceId && this.manager) {
      try {
        await this.manager.cancelDeviceConnection(this.connectedDeviceId);
      } catch {
        /* ignore */
      }
    }
    this.connectedDeviceId = null;
    this.connectedDeviceName = null;
    this.txCharacteristic = null;
    this.lineBuffer = "";
    this.emitStatus("disconnected");
  }

  /** Send a single GENUM command line to the device. */
  async sendLine(line: string): Promise<void> {
    if (isWebPlatform()) return;
    if (!this.connectedDeviceId || !this.txCharacteristic) {
      throw new Error("Not connected");
    }
    const message = new TextEncoder().encode(line + "\n");
    const mgr = this.getManager();
    await mgr.writeCharacteristicWithoutResponseForDevice(
      this.connectedDeviceId,
      this.txCharacteristic,
      message,
    );
  }

  /** Send direction command (F|B|L|R|S). */
  async sendDirection(d: "F" | "B" | "L" | "R" | "S"): Promise<void> {
    if (isWebPlatform()) return;
    await this.sendLine(d);
  }

  /** Set speed (±255 signed for 2WD1M, or absolute 0-255). */
  async setSpeed(value: number): Promise<void> {
    if (isWebPlatform()) return;
    await this.sendLine(`SPD${Math.round(value)}`);
  }

  /** Set servo angle (0-180). */
  async setServo(value: number): Promise<void> {
    if (isWebPlatform()) return;
    await this.sendLine(`SERVO${Math.round(value)}`);
  }

  /** Calibrate PID. */
  async calibratePid(p: {
    kp: number;
    ki: number;
    kd: number;
    out: number;
    off: number;
  }): Promise<void> {
    if (isWebPlatform()) return;
    await this.sendLine(buildCalibration(p));
  }

  /** Ask the car to re-broadcast STATE (mode/speed/trim/status). */
  async requestState(): Promise<void> {
    if (isWebPlatform()) return;
    await this.sendLine(REQ_STATE_LINE);
  }

  /** Parse a telemetry line into CarTelemetry (shared carProtocol parser). */
  private parseTelemetryLine(line: string): CarTelemetry {
    return parseLine(line);
  }
}

// Singleton instance used throughout the app
export const bleService = new BleService();
