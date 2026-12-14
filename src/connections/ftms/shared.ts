export interface BikeData { power?: number; cadence?: number; speed?: number; distance?: number }
export type Listener = (data: BikeData) => void;

export interface Trainer {
  readonly connected: boolean;

  connect(): void;
  restoreConnection?(): Promise<void>;

  onData(listener: Listener): () => void;

  onConnectionChange(listener: (connected: boolean) => void): () => void;

  setTargetPower(watts: number): Promise<void>;

  /** Set a trainer resistance level (0-100) instead of an ERG power target. */
  setTargetResistance(level: number): Promise<void>;

  startOrResume(): Promise<void>;

  pause(): Promise<void>;

  stop(): Promise<void>;

  disconnect(): void;
}

export interface HeartRateData {
  heartRate?: number;
}

export type HeartRateListener = (data: HeartRateData) => void;

export interface HeartRateMonitor {
  readonly connected: boolean;
  readonly isMock: boolean;

  connect(): Promise<void>;

  onData(listener: HeartRateListener): () => void;

  onConnectionChange(listener: (connected: boolean) => void): () => void;

  disconnect(): void;

  dispose(): void;
}
