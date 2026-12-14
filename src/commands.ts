import { createContext, useContext } from 'react';

/**
 * The single user-facing command seam of an active workout.
 *
 * Every input source — the on-screen buttons and the keyboard handler
 * (which a controller bridge like BikeControl can drive) — calls the same
 * TrainerCommands object. This keeps trainer control in one place and makes
 * adding new inputs a matter of binding them to these verbs, never of
 * re-wiring trainer logic.
 */
export interface TrainerCommands {
  /** Toggle the current session into the paused state. No-op when not running. */
  pause(): void;
  /** Resume a paused session. No-op when not paused. */
  resume(): void;
  /** Advance to the next workout step immediately. */
  skip(): void;
  /** Stop the session (best-effort FTMS Stop). */
  stop(): void;
  /** Shift the current target power up/down by delta watts (ERG sessions). */
  target(delta: number): void;
  /** Shift resistance up/down by delta points 0-100 (free ride). */
  resistance(delta: number): void;
}

export const TrainerCommandsContext = createContext<TrainerCommands | null>(null);

/** Read the active workout's command bus. Returns null when no workout is live. */
export function useTrainerCommands(): TrainerCommands | null {
  return useContext(TrainerCommandsContext);
}