/**
 * Approved shared recording / FIT / Strava contract.
 *
 * All timestamps are UTC Unix milliseconds; durations are milliseconds.
 * elapsedMs uses an actual monotonic session clock, not timer callback counts
 * or planned progress. activeMs excludes pauses and interruptions. Skipping an
 * interval never adds time to either clock. Both clocks start at zero.
 *
 * Sensor values are finite numbers or null. Zero is a real measurement;
 * unavailable, invalid or stale readings are null, never carried indefinitely
 * or replaced by requested power. The recorder owns freshness thresholds.
 * Samples are approximately one second apart; gaps must not be fabricated.
 */
export interface WorkoutSample {
  /** Unique, increasing within the session; permits idempotent persistence. */
  sequence: number;
  timestamp: number;
  elapsedMs: number;
  activeMs: number;
  powerW: number | null;
  cadenceRpm: number | null;
  heartRateBpm: number | null;
  speedMps: number | null;
  /** Session-relative cumulative measured distance, normalized across resets. */
  distanceM: number | null;
  /** Requested workout target, not measured or confirmed trainer output. */
  targetPowerW: number | null;
  /** Index into the session's immutable interval snapshot. */
  intervalIndex: number | null;
}

interface EventTime {
  /** Unique, increasing within events; orders simultaneous transitions. */
  sequence: number;
  timestamp: number;
  elapsedMs: number;
  activeMs: number;
}

export type WorkoutEvent = EventTime & (
  | { type: "start" }
  | { type: "pause"; reason: "user" | "disconnect" | "control-error" | "interruption" }
  | { type: "resume" }
  | {
      type: "interval-change";
      /** Emit index 0 at session start; every entry is an actual boundary. */
      intervalIndex: number;
      reason: "start" | "advance" | "skip";
    }
  | { type: "end"; reason: "completed" | "manually-ended" | "interrupted" }
);

/**
 * Canonical serializable activity passed to exporters and upload callers.
 * Repositories may store samples/events separately and reassemble this shape.
 * Upload status and OAuth credentials are deliberately outside the activity.
 * For the MVP, interrupted means a finalized partial activity, not a resumable
 * checkpoint: endedAt must be set and a matching end event with reason
 * "interrupted" must be present, just as for other finalized sessions.
 */
export interface WorkoutSession {
  schemaVersion: 1;
  awaitingReview?: boolean;
  /** Stable UUID, also used as the local upload deduplication key. */
  id: string;
  name: string;
  startedAt: number;
  /** Null until ended; ended sessions have a matching end event. */
  endedAt: number | null;
  status: "recording" | "paused" | "completed" | "manually-ended" | "interrupted";
  /** Actual checkpoint/final durations, never inferred from the workout plan. */
  elapsedMs: number;
  activeMs: number;
  ftpW: number | null;
  /** Immutable plan snapshot. Actual boundaries come from events. */
  intervals: Array<{
    label: string;
    plannedDurationMs: number;
    targetPowerW: number | null;
  }>;
  samples: WorkoutSample[];
  events: WorkoutEvent[];
}
