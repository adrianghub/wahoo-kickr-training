export type Segment = {
  id: string;
  label: string;
  minutes: number;
  seconds?: number;
  watts: number;
};
export type Workout = { name: string; warmup: Segment; work: Segment; recovery: Segment; reps: number; cooldown: Segment };
export enum WorkoutType {
  INTERVAL = "interval",
  TEST = "test",
  TEMPLATE = "template",
  FREE_RIDE = "free-ride"
};
export type Step = Segment & { index: number; total: number };
export type Mode = "idle" | "running" | "paused" | "finished" | "unknown";
export enum FreeRideKind {
  /** Casual open-ended session launched from the home tile or a completion summary. */
  FREE = "free",
  JUST_RIDE = "just-ride",
  /** The 20-minute maximal-effort FTP test, paced by resistance/gear control. */
  FTP20 = "ftp20"
};
export enum TestType {
  MIN_20 = "20min",
  RAMP = "ramp"
};