// Bluetooth Fitness Machine Service (FTMS) client.

import { BikeData, Listener, Trainer } from './shared';

// KICKR CORE 2 support must be verified on the actual unit/firmware.
const FTMS_SERVICE = 0x1826;
const INDOOR_BIKE_DATA = 0x2ad2;
const FITNESS_MACHINE_FEATURE = 0x2acc;
const CONTROL_POINT = 0x2ad9;

type Command = {
  bytes: Uint8Array;
  resolve: () => void;
  reject: (error: Error) => void;
  written?: boolean;
  result?: number;
  timeout?: number;
};

export class FtmsTrainer implements Trainer {
  private ready = false;
  private connecting?: Promise<void>;
  private bikeData?: BluetoothRemoteGATTCharacteristic;
  private device?: BluetoothDevice;
  private server?: BluetoothRemoteGATTServer;
  private controlPoint?: BluetoothRemoteGATTCharacteristic;
  private listeners = new Set<Listener>();
  private connectionListeners = new Set<(connected: boolean) => void>();
  private queue: Command[] = [];
  private pending?: Command;
  private stopping = false;
  private handleDisconnected = () => {
    this.ready = false;
    this.bikeData?.removeEventListener("characteristicvaluechanged", this.handleBikeData);
    this.bikeData = undefined;
    this.controlPoint?.removeEventListener("characteristicvaluechanged", this.handleControlResponse);
    this.server = undefined;
    this.controlPoint = undefined;
    const error = new Error("Trainer disconnected. Reconnect before sending more commands.");
    if (this.pending) {
      window.clearTimeout(this.pending.timeout);
      this.pending.reject(error);
      this.pending = undefined;
    }
    this.queue.splice(0).forEach(command => command.reject(error));
    this.notifyConnection(false);
  };

  get connected() { return this.ready && !!this.server?.connected; }

  onConnectionChange(listener: (connected: boolean) => void) {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  private notifyConnection(connected: boolean) {
    for (const listener of this.connectionListeners) listener(connected);
  }

  onData(listener: Listener) {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };  
  }

  async restoreConnection() {
    let savedId: string | null;
    try { savedId = localStorage.getItem('kickr.trainerId'); } catch { return; }
    if (!savedId || !navigator.bluetooth?.getDevices) return;
    const devices = await navigator.bluetooth.getDevices();
    const remembered = devices.find(device => device.id === savedId);
    if (!remembered || this.connecting || this.connected) return;
    this.device = remembered;
    await this.connect();
  }

  connect(): Promise<void> {
    if (this.connected) return Promise.resolve();
    if (!this.connecting) {
      this.connecting = this.attach().catch(error => {
        this.disconnect();
        this.device = undefined;
        throw error;
      }).finally(() => { this.connecting = undefined; });
    }
    return this.connecting;
  }

  private async attach() {
    if (!navigator.bluetooth) throw new Error("Web Bluetooth is unavailable. Use Chrome or Edge.");
    const device = this.device ?? await navigator.bluetooth.requestDevice({
      filters: [{ services: [FTMS_SERVICE] }],
    });
    this.device = device;
    if (!device.gatt) throw new Error("The selected trainer does not expose a Bluetooth connection.");
    const server = await device.gatt.connect();
    this.server = server;
    device.removeEventListener("gattserverdisconnected", this.handleDisconnected);
    device.addEventListener("gattserverdisconnected", this.handleDisconnected);
    const service = await server.getPrimaryService(FTMS_SERVICE);

    const bikeData = await service.getCharacteristic(INDOOR_BIKE_DATA);
    this.bikeData = bikeData;
    await bikeData.startNotifications();
    bikeData.addEventListener("characteristicvaluechanged", this.handleBikeData);

    this.controlPoint = await service.getCharacteristic(CONTROL_POINT);
    await this.controlPoint.startNotifications();
    this.controlPoint.addEventListener("characteristicvaluechanged", this.handleControlResponse);

    // FTMS Target Setting Features is the second uint32 in this characteristic.
    const feature = await service.getCharacteristic(FITNESS_MACHINE_FEATURE);
    const featureValue = await feature.readValue();
    if (featureValue.byteLength < 8) {
      throw new Error("Trainer returned an incomplete FTMS feature descriptor.");
    }
    const targetSettingFeatures = featureValue.getUint32(4, true);
    const supportsPowerTarget = (targetSettingFeatures & (1 << 3)) !== 0;
    if (!supportsPowerTarget) {
      throw new Error("This trainer does not advertise FTMS target power control.");
    }

    await this.command(new Uint8Array([0x00])); // Request Control
    this.ready = true;
    try { localStorage.setItem("kickr.trainerId", device.id); } catch { /* Storage is optional. */ }
    this.notifyConnection(true);
  }

  private handleBikeData = (event: Event) => {
    const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
    if (!value || value.byteLength < 4) return;
    const flags = value.getUint16(0, true);
    let offset = 2;
    const data: BikeData = {};

    // FTMS Indoor Bike Data: speed is mandatory unless More Data flag is set.
    if ((flags & 0x0001) === 0) {
      if (value.byteLength >= offset + 2) {
        data.speed = value.getUint16(offset, true) / 100;
        offset += 2;
      }
    }
    // Average speed present
    if (flags & 0x0002) offset += 2;
    // Instantaneous cadence, 0.5 rpm units
    if (flags & 0x0004) {
      if (value.byteLength >= offset + 2) data.cadence = value.getUint16(offset, true) / 2;
      offset += 2;
    }
    // Average cadence
    if (flags & 0x0008) offset += 2;
    // Total distance (uint24, meters)
    if (flags & 0x0010) {
      if (value.byteLength >= offset + 3) {
        data.distance = value.getUint8(offset)
          | (value.getUint8(offset + 1) << 8)
          | (value.getUint8(offset + 2) << 16);
      }
      offset += 3;
    }
    // Resistance level
    if (flags & 0x0020) offset += 2;
    // Instantaneous power (sint16 watts)
    if (flags & 0x0040) {
      if (value.byteLength >= offset + 2) data.power = value.getInt16(offset, true);
      offset += 2;
    }
    for (const listener of this.listeners) listener(data);
  };

  private handleControlResponse = (event: Event) => {
    // Ignore notifications from a previous GATT connection.
    if (event.target !== this.controlPoint) return;
    const value = this.controlPoint?.value;
    const command = this.pending;
    if (!command || !value || value.byteLength < 3 || value.getUint8(0) !== 0x80
      || value.getUint8(1) !== command.bytes[0] || command.result !== undefined) return;
    command.result = value.getUint8(2);
    this.finishCommand(command);
  };

  private finishCommand(command: Command) {
    // Both the write and its matching indication must complete before another write.
    if (this.pending !== command || !command.written || command.result === undefined) return;
    window.clearTimeout(command.timeout);
    this.pending = undefined;
    if (command.result === 0x01) command.resolve();
    else {
      command.reject(new Error(`Trainer rejected FTMS command (result ${command.result}).`));
      // A rejected procedure must not be followed by stale queued targets.
      // Keep control procedures, particularly Stop, available for recovery.
      this.queue = this.queue.filter(queued => {
        if (queued.bytes[0] !== 0x05 && queued.bytes[0] !== 0x04) return true;
        queued.reject(new Error("Target change cancelled after trainer rejection."));
        return false;
      });
    }
    this.drainCommands();
  }

  private drainCommands() {
    if (this.pending || !this.controlPoint) return;
    const command = this.queue.shift();
    if (!command) return;
    const characteristic = this.controlPoint;
    this.pending = command;
    const fail = (error: Error) => {
      if (this.pending !== command) return;
      // FTMS has no transaction ID. A late reply (including the same opcode)
      // cannot safely be assigned to a new command: abandon this connection.
      command.reject(error);
      this.disconnect();
    };
    command.timeout = window.setTimeout(() => fail(new Error(
      "Timed out waiting for trainer response. Trainer state is unknown; reconnect before continuing."
    )), 4000);
    void (async () => {
      try {
        await characteristic.writeValue(new Uint8Array(command.bytes).buffer);
        if (this.pending !== command) return;
        command.written = true;
        this.finishCommand(command);
      } catch (error) {
        fail(error instanceof Error ? error : new Error("Trainer write failed."));
      }
    })();
  }

  private command(bytes: Uint8Array): Promise<void> {
    if (!this.controlPoint) return Promise.reject(new Error("Trainer is not connected."));
    if (this.stopping) return Promise.reject(new Error("Trainer is stopping."));
    return new Promise<void>((resolve, reject) => {
      this.queue.push({ bytes, resolve, reject });
      this.drainCommands();
    });
  }

  async setTargetPower(watts: number) {
    if (!Number.isFinite(watts)) throw new Error("Invalid power target.");
    const safeWatts = Math.max(0, Math.min(1800, Math.round(watts)));
    const payload = new Uint8Array(3);
    payload[0] = 0x05; // Set Target Power
    new DataView(payload.buffer).setInt16(1, safeWatts, true);
    await this.command(payload);
  }

  async setTargetResistance(level: number) {
    // FTMS Set Target Resistance Level: opcode 0x04 + one uint8 (0-100).
    if (!Number.isFinite(level)) throw new Error("Invalid resistance level.");
    const safeLevel = Math.max(0, Math.min(100, Math.round(level)));
    const payload = new Uint8Array(2);
    payload[0] = 0x04;
    payload[1] = safeLevel;
    await this.command(payload);
  }

  async startOrResume() { await this.command(new Uint8Array([0x07])); }
  async pause() { await this.command(new Uint8Array([0x08, 0x02])); }
  async stop() {
    if (this.stopping) throw new Error("Trainer is already stopping.");
    // Do not interrupt an in-flight FTMS procedure. Stop is next, and queued
    // commands must never execute after it (especially old power targets).
    this.queue.splice(0).forEach(command => command.reject(new Error("Command cancelled by Stop.")));
    const stopped = this.command(new Uint8Array([0x08, 0x01]));
    this.stopping = true;
    try { await stopped; } finally { this.stopping = false; }
  }

  disconnect() {
    const device = this.device;
    device?.removeEventListener("gattserverdisconnected", this.handleDisconnected);
    this.handleDisconnected();
    if (device?.gatt?.connected) device.gatt.disconnect();
  }
}
