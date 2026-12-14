import { Workout, Step, Segment, TestType } from './types';

export const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60).toString().padStart(2, "0")}:${(Math.max(0, s) % 60).toString().padStart(2, "0")}`;
export const makeId = () => Math.random().toString(36).slice(2);
export const setFtpTarget = (ftp: number, pct: number) => Math.round(ftp * pct / 100);
export const segmentDurationSeconds = (segment: Segment) => segment.minutes * 60 + (segment.seconds ?? 0);
export function buildSteps(w: Workout): Step[] {
  const steps: Step[] = [];
  let i = 0;

  const add = (s: Segment) =>
    steps.push({ ...s, index: ++i, total: 0 });

  if (segmentDurationSeconds(w.warmup) > 0) {
    add(w.warmup);
  }

  for (let n = 0; n < Math.max(1, w.reps); n++) {
    add({ ...w.work, label: `Work ${n + 1}` });

    if (
      n < w.reps - 1 &&
      segmentDurationSeconds(w.recovery) > 0
    ) {
      add(w.recovery);
    }
  }

  if (segmentDurationSeconds(w.cooldown) > 0) {
    add(w.cooldown);
  }

  return steps.map((s, idx, arr) => ({
    ...s,
    index: idx + 1,
    total: arr.length
  }));
}

export function intervalSessionData(ftp: number) {
  const warm: Segment = { id: "testwarm", label: "Test warm-up", minutes: 10, watts: setFtpTarget(ftp, 55) };
    const prep: Segment = { id: "prep", label: "Preparation", minutes: 5, watts: setFtpTarget(ftp, 75) };
    const open: Segment = { id: "open", label: "Openers", minutes: 1, watts: setFtpTarget(ftp, 100) };
    const easy: Segment = { id: "easy", label: "Easy spin", minutes: 5, watts: setFtpTarget(ftp, 50) };
    const cooldown: Segment = { id: "cool", label: "Cool-down", minutes: 5, watts: setFtpTarget(ftp, 45) };
    return { warm, prep, open, easy, cooldown };
}

/** Open-ended free ride: a single, never-ending step driven by resistance/gears. */
export function getFreeRideStep(): Step {
  return { id: "free-ride", label: "Free ride", index: 1, total: 1, minutes: 0, seconds: 0, watts: 0 };
}

/** Format a duration in milliseconds as a compact human-friendly string. */
export function fmtDurationHm(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Default Strava title for a saved session, derived from its plan/session name. */
export function defaultActivityTitle(session: { name: string }): string {
  return session.name || "Workout";
}

/** Default Strava description, auto-generated from the finished session's plan.
 *  The user can edit this before uploading. */
export function defaultActivityDescription(session: { intervals: { label: string; plannedDurationMs: number; targetPowerW: number | null }[]; ftpW: number | null; name: string }): string {
  const parts: string[] = [];
  if (session.intervals.length > 1 && session.intervals.every(i => i.targetPowerW !== null)) {
    parts.push(`${session.intervals.length} intervals (ERG)`);
  }
  const effort = session.intervals.length && session.intervals[0].label?.toLowerCase().includes('test')
    ? 'Test effort'
    : session.intervals.length ? 'Structured interval session' : 'Free ride';
  parts.unshift(effort);
  const ftp = session.ftpW;
  if (ftp) parts.push(`FTP ${ftp} W`);
  return parts.join(' · ');
}

/** Human label for a session status, distinguishing completed from partial. */
export function statusLabel(status: string): string {
  switch (status) {
    case 'completed': return 'Completed';
    case 'manually-ended': return 'Stopped early';
    case 'interrupted': return 'Interrupted';
    case 'paused': return 'Paused';
    case 'recording': return 'Recording';
    default: return status;
  }
}

/** Whether a finalized session completed its full plan. */
export function isCompleteSession(status: string): boolean {
  return status === 'completed';
}

/**
 * Ramp-test FTP estimate: 75% of the highest fully completed one-minute ramp
 * stage. The last `interval-change` event marks the step being worked at stop
 * time; the highest *completed* stage is the previous one (or itself if the
 * session finished that step). Maps it back to that step's target watts.
 */
export function estimateRampFtp(session: { intervals: { targetPowerW: number | null }[]; events: { type: string; intervalIndex?: number }[] }): number | null {
  const changes = session.events.filter(e => e.type === 'interval-change' && typeof e.intervalIndex === 'number');
  if (!changes.length) return null;
  const lastIndex = changes[changes.length - 1].intervalIndex!;
  // The stage being worked may not have completed. Use the last fully entered
  // stage's index as the completed one for the estimate.
  const completedIndex = Math.max(0, lastIndex);
  const watts = session.intervals[completedIndex]?.targetPowerW;
  if (watts == null || watts <= 0) return null;
  return Math.round(watts * 0.75);
}

export function getTestSteps(testKind: TestType, ftp: number) {
  let { warm, prep, open, easy, cooldown } = intervalSessionData(ftp);
  let protocol: Segment[];
  if (testKind === TestType.MIN_20) {
    protocol = [warm, prep, open, easy,
      { id: "test20", label: "20-minute maximal effort", minutes: 20, watts: setFtpTarget(ftp, 100) }, cooldown];
  } else {
    const ramp: Segment[] = Array.from({ length: 15 }, (_, i) => ({
      id: `ramp${i}`, label: `Ramp · ${i + 1} min`, minutes: 1,
      watts: Math.round(setFtpTarget(ftp, 50) + (i + 1) * 15)
    }));
    protocol = [warm, ...ramp, cooldown];
  }
  return protocol.map((segment, index) => ({ ...segment, index: index + 1, total: protocol.length }));
}