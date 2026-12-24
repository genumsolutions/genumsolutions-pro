// =====================================================================
// sppService - Classic Bluetooth SPP transport for GENUM ESP32 cars.
//
// The hand-held ESP remote (Genum_ESP32_Remote) and the MIT App Inventor
// car apps pair over CLASSIC Bluetooth SPP (BluetoothSerial on the ESP32),
// not BLE. react-native-ble-plx can only reach BLE UART cars, so this
// service adds the classic-BT path so the native app can pair with the
// same cars as the physical remote.
//
// Implementation notes:
// - Wraps `react-native-bluetooth-classic` (Android classic Bluetooth /
//   iOS MFi). Classic SPP scanning + RFCOMM sockets are Android-only, so
//   every method rejects with a clear message on other platforms.
// - The module is lazy-loaded inside getModule() and never imported
//   statically: its index.js constructs the native wrapper at import time,
//   which would crash web / unsupported builds (same pattern as
//   bleService's lazy BleManager).
// - Uses the default 'delimited' connection (delimiter "\n") so the native
//   side emits one event per GENUM command line; the shared carProtocol
//   parser then turns lines into telemetry.
// =====================================================================
import { NativeModules, PermissionsAndroid, Platform } from "react-native";
import {
  parseTelemetryLine,
  REQ_STATE_LINE,
  type CarTelemetry,
} from "./carProtocol";
import { logger } from "./logger";

export type SppDevice = {
  id: string;
  name: string;
  address: string;
  bonded: boolean;
  /** Last known mode from STATE telemetry */
  lastMode?: string;
  /** Last known speed from STATE telemetry */
  lastSpeed?: number;
  /** Last known trim from STATE telemetry */
  lastTrim?: number;
};

type TelemetryCallback = (t: CarTelemetry) => void;
type StatusCallback = (
  kind: "connecting" | "connected" | "disconnected" | "error",
  message?: string,
) => void;

/** One queued write: a command line and the callers waiting for it. */
type OutboxItem = {
  line: string;
  lane: "steer" | "drive" | "speed" | "system";
  resolve: () => void;
  reject: (e: unknown) => void;
};

/** Which lane a line belongs to: only motion lines are coalesced. */
function SpServiceLane(
  upper: string,
): "steer" | "drive" | "speed" | "system" {
  if (/^SERVO-?\d+$/.test(upper)) return "steer";
  if (/^SPD-?\d+$/.test(upper)) return "drive";
  if (/^[FBLR]$/.test(upper)) return "drive";
  if (/^#\d+$/.test(upper)) return "speed";
  return "system";
}

/** Bluetooth MAC addresses look like 12:34:56:78:9A:BC. */
const MAC_ADDRESS_RE = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/;

/**
 * Upper bound for an RFCOMM connect. The ESP32 car answers in well under a
 * second, so a stuck connect past this limit is treated as a failure instead
 * of leaving the UI in an endless "Connecting…" state.
 */
const CONNECT_TIMEOUT_MS = 10000;

/** Android runtime permissions needed for classic discovery + connect. */
const SPP_PERMISSIONS =
  Platform.OS === "android"
    ? Platform.Version >= 31
      ? [
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        ]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION]
    : [];

export class SppService {
  private module: any = null;
  private connectedAddress: string | null = null;
  private connectedName: string | null = null;
  private connectingAddress: string | null = null;
  /** Last device address we tried to connect to, kept across failures for Retry. */
  private lastAddress: string | null = null;
  private readSubscription: { remove: () => void } | null = null;
  /** Native DEVICE_DISCONNECTED subscription (car power-off / walk-away). */
  private disconnectSubscription: { remove: () => void } | null = null;
  /**
   * Outbox (2026-12-18): writes are serialised AND coalesced. A Bluetooth SPP
   * write can take longer than the steering cadence, so a plain promise chain
   * grew without bound: the car kept executing old steering angles after the
   * stick was released (laggy steer, horn stuck at full lock). Each lane
   * (steer, drive, speed) keeps only its newest unsent line, and a stop or
   * centre line drops the pending lines it supersedes before it is queued.
   * Wire order == call order for every line that is actually sent.
   */
  private outbox: OutboxItem[] = [];
  private pumping = false;
  private telemetryCallbacks: Set<TelemetryCallback> = new Set();
  private statusCallbacks: Set<StatusCallback> = new Set();
  /**
   * TRUE after an EXPLICIT disconnect() from any screen, FALSE again on the
   * next connect(). Shared reconnect gate: every useControlHub instance
   * refuses to silently auto-re-dial while this is set, so a disconnect taken
   * in the Drive Deck is not undone by the still-mounted Control Panel.
   */
  manualClose = false;

  /**
   * Second-connect fix: the native layer (and the ESP32) need a short moment
   * after a disconnect before a new RFCOMM socket can be opened. Dialling
   * inside this window produced the "java.io.IOException: socket might be
   * closed" failure on the second Bluetooth connect.
   */
  private static readonly DISCONNECT_SETTLE_MS = 800;
  /** Time of the last explicit disconnect (ms since epoch). */
  private lastDisconnectAt = 0;
  /** Address that was disconnected at `lastDisconnectAt` (null = unknown / any).
   *  The RFCOMM settle wait only applies to the SAME device being re-dialled;
   *  a fresh device has no stale socket to release, so dialling it need not wait. */
  private lastDisconnectedAddress: string | null = null;
  /** One in-flight connect per address; a second caller joins it. */
  private connectPromise: { address: string; promise: Promise<void> } | null =
    null;
  /** Native disconnect events newer than this instant are ignored. */
  private nativeDisconnectGuardUntil = 0;

  /** True on Android when the classic-BT native module is present. */
  get supported(): boolean {
    return (
      Platform.OS === "android" && Boolean(NativeModules?.RNBluetoothClassic)
    );
  }

  get isConnected(): boolean {
    return this.connectedAddress !== null;
  }

  get isConnecting(): boolean {
    return this.connectingAddress !== null;
  }

  get deviceName(): string | null {
    return this.connectedName;
  }

  get currentAddress(): string | null {
    return this.connectedAddress || this.connectingAddress;
  }

  onTelemetry(cb: TelemetryCallback): () => void {
    this.telemetryCallbacks.add(cb);
    return () => {
      this.telemetryCallbacks.delete(cb);
    };
  }

  onStatus(cb: StatusCallback): () => void {
    this.statusCallbacks.add(cb);
    return () => {
      this.statusCallbacks.delete(cb);
    };
  }

  private emitStatus(
    kind: "connecting" | "connected" | "disconnected" | "error",
    message?: string,
  ) {
    // Guarded: a throwing listener must never crash the app (the callback runs
    // outside any try/catch in the caller's async flow).
    this.statusCallbacks.forEach((cb) => {
      try {
        cb(kind, message);
      } catch {
        /* drop bad listener */
      }
    });
  }

  private emitTelemetry(t: CarTelemetry) {
    // Guarded for the same reason as emitStatus.
    this.telemetryCallbacks.forEach((cb) => {
      try {
        cb(t);
      } catch {
        /* drop bad listener */
      }
    });
  }

  /** Race a promise against a timeout so a hung native call cannot stall the UI. */
  private async withTimeout<T>(
    promise: Promise<T>,
    ms: number,
    message: string,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(message)), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Lazy-load the classic module (Android only). Never static-import it. */
  private async getModule(): Promise<any> {
    if (!this.supported) {
      throw new Error(
        "Classic Bluetooth (SPP) is available on Android only. Use BLE or WiFi on this device.",
      );
    }
    if (!this.module) {
      try {
        // Dynamic import keeps the wrapper constructor off the import graph
        // for web / unsupported platforms.
        const loaded = await import("react-native-bluetooth-classic");
        this.module = loaded.default ?? loaded;
      } catch {
        this.module = null;
        throw new Error(
          "Classic Bluetooth module failed to load. Rebuild the APK with the SPP native module linked.",
        );
      }
    }
    return this.module;
  }

  /** Request Android runtime permissions for classic scanning/connecting. */
  private async requestPermissions(): Promise<boolean> {
    if (Platform.OS !== "android") return false;
    try {
      const results = await PermissionsAndroid.requestMultiple(SPP_PERMISSIONS);
      return SPP_PERMISSIONS.every(
        (p) => results[p] === PermissionsAndroid.RESULTS.GRANTED,
      );
    } catch {
      return false;
    }
  }

  /** Map a native device object to the app's SppDevice shape. */
  private toDevice(d: any): SppDevice {
    return {
      id: d.address ?? d.id ?? "",
      name: d.name || d.address || "Unknown",
      address: d.address ?? "",
      bonded: d.bonded === true || d.bonded === "true",
    };
  }

  /**
   * List classic-BT devices already paired with the phone (bonded only).
   * Pairing is done in the phone's system settings, outside the app.
   * Android-only; rejects elsewhere.
   */
  async scan(): Promise<SppDevice[]> {
    const mod = await this.getModule();
    const granted = await this.requestPermissions();
    if (!granted) {
      throw new Error(
        "Bluetooth permission needed. Allow Bluetooth access and try again.",
      );
    }

    const devices = new Map<string, SppDevice>();

    // Bonded (already paired) devices — the common case for an ESP32 car
    // the phone has paired with before (PIN 1234).
    try {
      const bonded = await mod.getBondedDevices();
      for (const d of bonded ?? []) {
        const dev = this.toDevice(d);
        if (dev.address) devices.set(dev.address, { ...dev, bonded: true });
      }
    } catch {
      /* bonded list is best-effort */
    }

    // Pairing is done in the phone's system settings, outside the app: only
    // already-paired (bonded) devices are listed here. Unpaired nearby
    // devices are NOT offered, so a fresh car must be paired in the OS first.

    return [...devices.values()].filter((d) => d.bonded === true);
  }

  /**
   * Connect to a classic SPP device by MAC address. The ESP32 car's
   * BluetoothSerial server accepts an unauthenticated RFCOMM socket, so no
   * pairing is required when the phone already bonded (OS pairing dialog
   * appears automatically for a fresh device, PIN 1234 on the cars).
   */
  async connect(address: string): Promise<void> {
    if (!address) throw new Error("Choose a car from the list first.");

    // Validate the MAC before calling the native module: an invalid address
    // makes Android's getRemoteDevice() throw IllegalArgumentException OUTSIDE
    // the library's try/catch, which crashes the app. Fail with a readable
    // message instead.
    if (!MAC_ADDRESS_RE.test(address)) {
      throw new Error(
        `Invalid Bluetooth address "${address}". Rescan and pick the car again.`,
      );
    }

    // Re-entry guards: treat an already-connected car as success, and never
    // start a second native connect while one is in flight. A second caller
    // for the SAME address joins the in-flight promise instead of returning
    // early (the old early-return made the caller believe it had connected).
    if (this.connectedAddress === address) {
      this.emitStatus("connected", address);
      return;
    }
    if (this.connectPromise && this.connectPromise.address === address) {
      return this.connectPromise.promise;
    }

    const promise = this.openConnection(address);
    this.connectPromise = { address, promise };
    try {
      await promise;
    } finally {
      if (this.connectPromise?.promise === promise) this.connectPromise = null;
    }
  }

  private async openConnection(address: string): Promise<void> {
    const mod = await this.getModule();

    // Bugfix (connect-button dead until restart): a previous failed attempt
    // could leave connectingAddress pointing at this same device, which made
    // the guard above silently swallow every future connect() call. Clear the
    // stale marker before dialing.
    if (this.connectingAddress && this.connectingAddress !== address) {
      // A different connect is somehow in flight — neutralise it the same way
      // the timeout path would, instead of queuing behind a zombie.
      this.connectingAddress = null;
    }
    if (this.connectedAddress && this.connectedAddress !== address) {
      try {
        await mod.disconnectFromDevice(this.connectedAddress);
      } catch {
        /* ignore */
      }
      this.connectedAddress = null;
      this.connectedName = null;
    }

    // Clear any stale native connection for THIS address (a socket the native
    // layer still holds after an earlier drop). Ignore the "not connected"
    // rejection when there is nothing to clear. Guard the native disconnect
    // event this call can raise: if it lands after the new connect succeeds,
    // it must NOT tear down the fresh link as "Connection lost".
    this.nativeDisconnectGuardUntil = Date.now() + 2500;
    try {
      await mod.disconnectFromDevice(address);
    } catch {
      /* not connected natively — normal */
    }
    // Let the closed RFCOMM socket release on the phone AND on the car before
    // dialling again. Without this pause the second connect failed with
    // "java.io.IOException: socket might be closed". The settle only matters
    // for the SAME device that was just disconnected: a fresh device has no
    // stale socket to release, so dialling it must not pay the wait (which
    // only delayed a switch to a different car).
    const sameDevice =
      this.lastDisconnectedAddress === null ||
      this.lastDisconnectedAddress === address;
    const sinceDisconnect = Date.now() - this.lastDisconnectAt;
    if (
      sameDevice &&
      sinceDisconnect >= 0 &&
      sinceDisconnect < SppService.DISCONNECT_SETTLE_MS
    ) {
      await new Promise((r) =>
        setTimeout(r, SppService.DISCONNECT_SETTLE_MS - sinceDisconnect),
      );
    }

    // A new dial is the opposite of a manual close: unexpected losses from
    // here on must be able to trigger the hub's reconnect dialog again.
    this.manualClose = false;

    // Immediate: show connecting status
    this.connectingAddress = address;
    this.lastAddress = address;
    this.emitStatus("connecting", address);

    const dial = () =>
      this.withTimeout(
        mod.connectToDevice(address, { delimiter: "\n", charset: "utf-8" }),
        CONNECT_TIMEOUT_MS,
        "Bluetooth connect timed out. Is the car powered on and in range?",
      );

    // 2026-12-22 (owner: "already attempting connection to the device" after a
    // disconnect from the other method): the native module keeps its in-flight
    // connect in its own map until THAT attempt finishes. A cancelled / timed
    // out / superseded attempt therefore makes the next connectToDevice reject
    // with ALREADY_CONNECTING ("Already attempting connection to device X") —
    // and there is no native API to cancel it. Wait for the stale attempt to
    // settle and dial again instead of failing the connect.
    const isAlreadyConnecting = (e: unknown): boolean => {
      const anyErr = e as { code?: unknown; message?: unknown } | null;
      const text = `${typeof anyErr?.code === "string" ? anyErr.code : ""} ${
        typeof anyErr?.message === "string"
          ? anyErr.message
          : e instanceof Error
            ? e.message
            : String(e)
      }`;
      return /already attempting|ALREADY_CONNECTING|already connecting/i.test(text);
    };
    const dialWaitingForNative = async () => {
      let lastErr: unknown = null;
      for (let wait = 0; wait < 15; wait++) {
        try {
          return await dial();
        } catch (e) {
          lastErr = e;
          if (!isAlreadyConnecting(e)) throw e;
          // Emit a status so the UI shows progress instead of a blank "Connecting"
          this.emitStatus("connecting", `Retrying connect… (${wait + 1}/15)`);
          // Wait longer for the native module to settle after a stale attempt
          await new Promise((r) => setTimeout(r, 800));
        }
      }
      throw lastErr;
    };

    try {
      try {
        await dialWaitingForNative();
      } catch (first) {
        // One clean retry for a socket/IO failure left over from the previous
        // connection ("socket might be closed" / "read failed" / "Broken pipe").
        const msg = first instanceof Error ? first.message : String(first);
        if (!/socket|closed|IOException|read failed|broken pipe/i.test(msg)) {
          throw first;
        }
        this.nativeDisconnectGuardUntil = Date.now() + 2500;
        try {
          await mod.disconnectFromDevice(address);
        } catch {
          /* ignore */
        }
        await new Promise((r) => setTimeout(r, 500));
        await dialWaitingForNative();
      }

      // Immediate: show connected status
      this.connectedAddress = address;
      this.connectedName = address;
      this.connectingAddress = null;
      // Keep the guard until its short window ends: a late event from the
      // pre-dial cleanup must not kill this brand-new link.

      // Start listening for the newline-delimited telemetry stream. The
      // read event is emitted per message by the native 'delimited'
      // connection, so one event == one GENUM line (no manual buffering).
      this.readSubscription?.remove();
      this.readSubscription = mod.onDeviceRead(
        address,
        (event: { data?: string }) => {
          // The whole handler runs outside the connect() try/catch, so any error
          // here would surface as an unhandled JS exception and close the app in
          // a release build. Never let a bad line or a throwing listener do that.
          try {
            if (!event?.data) return;
            const telemetry = parseTelemetryLine(event.data);
            if (Object.keys(telemetry).length > 0) {
              this.emitTelemetry(telemetry);
              // Track last known mode for reconnect sync.
              if (telemetry.mode) {
              }
            }
          } catch (e) {
            if (__DEV__) logger.warn("spp", "read handler error:", e);
          }
        },
      );

      // Native disconnect events keep the "Connection lost" banner truthful
      // (car power-off fires this instantly instead of on next write).
      this.watchNativeDisconnects();

      this.emitStatus("connected", address);
    } catch (e) {
      this.connectingAddress = null;
      if (this.connectedAddress === address) {
        this.connectedAddress = null;
        this.connectedName = null;
      }
      // The socket may have half-opened natively even though the promise
      // rejected — drop it so the next attempt starts clean. Guard the event
      // it raises so a quick retry's fresh link is not torn down by it.
      this.nativeDisconnectGuardUntil = Date.now() + 2500;
      try {
        await mod.disconnectFromDevice(address);
      } catch {
        /* ignore */
      }
      this.lastDisconnectedAddress = address;
      this.lastDisconnectAt = Date.now();
      this.emitStatus(
        "error",
        e instanceof Error ? e.message : "Classic BT connection failed",
      );
      throw e;
    }
  }

  /** Retry connection to the last connecting/connected device.
   * Uses the last known address from a previous connect attempt.
   * If no device was being connected, throws an error.
   */
  async retryConnect(): Promise<void> {
    const addr =
      this.lastAddress || this.connectingAddress || this.connectedAddress;
    if (!addr)
      throw new Error("No device to retry. Scan and pick a car again.");
    // Preserve the address for future retry tracking.
    this.lastAddress = addr;
    // Let disconnect() handle the cleanup properly - it sets lastDisconnectedAddress
    // and lastDisconnectAt before clearing the connection state. This ensures
    // the settle window (800ms) is correctly applied for same-device reconnects.
    // Without this, lastDisconnectedAddress would be null and the settle wait
    // would always apply (or never apply correctly), causing the "socket might be
    // closed" error on second connect.
    await this.disconnect();
    // After disconnect, connectedAddress is null, so connect() proceeds normally.
    // The 800ms settle window protects against stale RFCOMM sockets from the
    // previous session, as documented in openConnection().
    await this.connect(addr);
  }

  /** Get info about the device currently being connected or connected. */
  getConnectionInfo(): {
    address: string | null;
    name: string | null;
    status: "idle" | "connecting" | "connected" | "error";
  } {
    if (this.connectingAddress) {
      return {
        address: this.connectingAddress,
        name: this.connectedName,
        status: "connecting",
      };
    }
    if (this.connectedAddress) {
      return {
        address: this.connectedAddress,
        name: this.connectedName,
        status: "connected",
      };
    }
    return { address: null, name: null, status: "idle" };
  }

  /** Force disconnect and reset state. */ /** Disconnect and tear down the read subscription.
   *
   * The disconnect is EXPLICIT (by the user, from any screen). `manualClose`
   * is the module-level signal for that: every useControlHub instance guards
   * its SPP auto-reconnect on it, so a disconnect taken in the Drive Deck
   * cannot be silently undone 1 s later by the still-mounted Control Panel,
   * whose OWN manualCloseRef is false (it never disconnected). This was the
   * "it takes two times to disconnect" bug: first disconnect, then
   * "unexpected lost link" -> silent re-dial.
   */
  async disconnect(): Promise<void> {
    this.manualClose = true;
    this.lastDisconnectedAddress = this.connectedAddress;
    this.lastDisconnectAt = Date.now();
    // Ignore the late native DEVICE_DISCONNECTED event from this close so it
    // cannot tear down the NEXT connection.
    this.nativeDisconnectGuardUntil = Date.now() + 2500;
    if (this.connectedAddress) {
      try {
        const mod = await this.getModule();
        await mod.disconnectFromDevice(this.connectedAddress);
      } catch {
        /* ignore */
      }
    }
    this.readSubscription?.remove();
    this.readSubscription = null;
    this.connectedAddress = null;
    this.connectedName = null;
    this.connectingAddress = null;
    this.emitStatus("disconnected");
  }

  /**
   * Subscribe to the native DEVICE_DISCONNECTED event so the UI learns
   * immediately when the car powers off / walks out of range — previously the
   * socket state was only discovered on the next failed write, so the app
   * kept claiming "Connected" with a dead link.
   * Must be called after the module has loaded (i.e. from a successful connect).
   */
  private watchNativeDisconnects(): void {
    if (this.disconnectSubscription) return;
    this.getModule()
      .then((mod) => {
        this.disconnectSubscription = mod.onDeviceDisconnected(
          (event: { deviceAddress?: string }) => {
            const addr = event?.deviceAddress;
            // A late event from our own disconnect (manual close or the
            // pre-dial cleanup) must not kill a fresh link.
            if (Date.now() < this.nativeDisconnectGuardUntil) return;
            if (addr && this.connectedAddress && addr !== this.connectedAddress)
              return;
            if (this.connectPromise?.address === addr) return;
            if (!this.connectedAddress && !this.connectingAddress) return;
            this.connectedAddress = null;
            this.connectedName = null;
            this.connectingAddress = null;
            this.readSubscription?.remove();
            this.readSubscription = null;
            this.emitStatus("disconnected");
          },
        );
      })
      .catch(() => {
        /* module unavailable — polling path still applies */
      });
  }

  /** Forget (unpair) a bonded device. If it is the live link, disconnect first. */
  async unpairDevice(address: string): Promise<boolean> {
    if (!MAC_ADDRESS_RE.test(address)) {
      throw new Error(`Invalid Bluetooth address "${address}". Rescan and pick the car again.`);
    }
    if (this.connectedAddress === address) {
      await this.disconnect();
    }
    const mod = await this.getModule();
    if (typeof mod.unpairDevice !== "function") {
      throw new Error("This Bluetooth module cannot forget a paired car.");
    }
    const ok = await this.withTimeout(
      mod.unpairDevice(address),
      10000,
      "Forgetting the paired car timed out. Try again.",
    );
    if (this.lastAddress === address) this.lastAddress = null;
    return ok === true;
  }

  /** Low-level write to the connected device. */
  private async writeToDevice(
    address: string,
    data: string,
    charset: string,
  ): Promise<void> {
    const mod = await this.getModule();
    await mod.writeToDevice(address, data, charset);
  }

  /** Send one GENUM command line to the car (newline terminated). */
  sendLine(line: string): Promise<void> {
    const upper = line.trim().toUpperCase();
    const lane = SpServiceLane(upper);
    // A stop or centre line supersedes the pending motion lines it cancels:
    // nothing older may be written after it, or the wheel/motor would move
    // again after the user let go.
    if (upper === "SERVO90") {
      this.dropPending((it) => it.lane === "steer");
    } else if (upper === "SPD0") {
      this.dropPending((it) => it.lane === "drive");
    } else if (upper === "S" || upper === "ESTOP") {
      this.dropPending((it) => it.lane === "steer" || it.lane === "drive");
    }
    if (lane !== "system") {
      // Latest wins per lane: the unsent older line of this lane is dropped.
      this.dropPending((it) => it.lane === lane);
    }
    return new Promise<void>((resolve, reject) => {
      this.outbox.push({ line, lane, resolve, reject });
      void this.pump();
    });
  }

  /** Resolve (drop) every pending item that matches; the rest keep order. */
  private dropPending(match: (item: OutboxItem) => boolean): void {
    const kept: OutboxItem[] = [];
    for (const item of this.outbox) {
      if (match(item)) item.resolve();
      else kept.push(item);
    }
    this.outbox = kept;
  }

  /** Reject everything still pending after the link died. */
  private failPending(e: unknown): void {
    const items = this.outbox;
    this.outbox = [];
    for (const item of items) item.reject(e);
  }

  /** One writer at a time, always taking the newest line of each lane. */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.outbox.length > 0) {
        const item = this.outbox.shift()!;
        try {
          await this.writeLine(item.line);
          item.resolve();
        } catch (e) {
          item.reject(e);
          // writeLine already marked the link dead: fail the rest instead of
          // writing to a dead socket.
          this.failPending(e);
          break;
        }
      }
    } finally {
      this.pumping = false;
      if (this.outbox.length > 0) void this.pump();
    }
  }

  private async writeLine(line: string): Promise<void> {
    if (!this.connectedAddress) throw new Error("Not connected");
    try {
      await this.writeToDevice(this.connectedAddress, `${line}\n`, "utf-8");
    } catch (e) {
      // A failed write IS the disconnect signal when the native event did not
      // fire (BT stack variance): mark the link dead so the UI shows
      // "Connection lost" instead of silently dropping commands.
      this.connectedAddress = null;
      this.connectedName = null;
      this.readSubscription?.remove();
      this.readSubscription = null;
      this.emitStatus("disconnected");
      throw e;
    }
  }

  /** Ask the car to re-broadcast STATE (mode/speed/trim/status). */
  async requestState(): Promise<void> {
    await this.sendLine(REQ_STATE_LINE);
  }
}

// Singleton instance used throughout the app (mirrors bleService).
export const sppService = new SppService();
