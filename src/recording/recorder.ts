import { BikeData } from '../connections/ftms/shared';
import { WorkoutEvent, WorkoutSession } from '../utils/workoutSession';

type Event = WorkoutEvent extends infer E ? E extends WorkoutEvent ? Omit<E, 'sequence' | 'timestamp' | 'elapsedMs' | 'activeMs'> : never : never;
export interface Clock { now(): number; monotonic(): number }
export const browserClock: Clock = { now: () => Date.now(), monotonic: () => performance.now() };
const valid = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
/** Per-field receipt clocks: partial FTMS packets must not refresh omitted fields. */
export class Telemetry {
  private values = new Map<string, { value: number | null; received: number }>();
  constructor(private clock: Clock = browserClock, readonly staleMs = 3000) {}
  trainer(data: BikeData) {
    for (const key of ['power', 'cadence', 'speed', 'distance'] as const) {
      if (key in data) this.values.set(key, { value: valid(data[key]), received: this.clock.monotonic() });
    }
  }
  heartRate(value?: number) { this.values.set('heartRate', { value: valid(value), received: this.clock.monotonic() }); }
  disconnectTrainer() { for (const key of ['power', 'cadence', 'speed', 'distance']) this.values.delete(key); }
  read(key: string) {
    const item = this.values.get(key);
    return item && this.clock.monotonic() - item.received <= this.staleMs ? item.value : null;
  }
}
export class Recorder {
  private origin: number;
  private last: number;
  private active = 0;
  private counting = true;
  private index = 0;
  private target: number | null;
  private previousDistance: number | null = null;
  private distance = 0;
  private session: WorkoutSession;
  constructor(plan: Pick<WorkoutSession, 'id' | 'name' | 'ftpW' | 'intervals'>, private telemetry: Telemetry, private clock: Clock = browserClock) {
    this.origin = this.last = clock.monotonic();
    this.target = plan.intervals[0]?.targetPowerW ?? null;
    this.previousDistance = telemetry.read('distance');
    this.session = { ...structuredClone(plan), schemaVersion: 1, startedAt: clock.now(), endedAt: null, status: 'recording', elapsedMs: 0, activeMs: 0, samples: [], events: [] };
    const initialTime = { timestamp: this.session.startedAt, elapsedMs: 0, activeMs: 0 };
    this.session.events.push({ type: 'start', sequence: 0, ...initialTime });
    if (plan.intervals.length) this.session.events.push({ type: 'interval-change', intervalIndex: 0, reason: 'start', sequence: 1, ...initialTime });
  }
  private time() {
    const now = this.clock.monotonic();
    if (this.session.endedAt === null) {
      if (this.counting) this.active += Math.max(0, now - this.last);
      this.session.elapsedMs = Math.max(this.session.elapsedMs, now - this.origin);
      this.session.activeMs = this.active;
    }
    this.last = now;
    return { timestamp: this.session.startedAt + this.session.elapsedMs, elapsedMs: this.session.elapsedMs, activeMs: this.session.activeMs };
  }
  private event(event: Event) { this.session.events.push({ ...event, ...this.time(), sequence: this.session.events.length } as WorkoutEvent); }
  sample() {
    if (this.session.endedAt !== null) return;
    const distance = this.telemetry.read('distance');
    if (distance !== null) {
      if (this.previousDistance !== null) this.distance += distance >= this.previousDistance ? distance - this.previousDistance : distance;
      this.previousDistance = distance;
    }
    const speed = this.telemetry.read('speed');
    this.session.samples.push({ ...this.time(), sequence: this.session.samples.length,
      powerW: this.telemetry.read('power'), cadenceRpm: this.telemetry.read('cadence'), heartRateBpm: this.telemetry.read('heartRate'),
      speedMps: speed === null ? null : speed / 3.6, distanceM: distance === null ? null : this.distance,
      targetPowerW: this.target, intervalIndex: this.session.intervals.length ? this.index : null });
  }
  pause(reason: Extract<WorkoutEvent, { type: 'pause' }>['reason']) {
    if (this.session.status !== 'recording') return;
    this.event({ type: 'pause', reason }); this.session.status = 'paused'; this.counting = false;
  }
  hold(reason: 'user' | 'interruption' = 'user') { this.pause(reason); }
  resume() {
    if (this.session.status !== 'paused') return;
    this.event({ type: 'resume' }); this.session.status = 'recording'; this.counting = true;
  }
  interval(index: number, target: number, reason: 'advance' | 'skip') {
    if (this.session.endedAt !== null) return;
    this.index = index; this.target = valid(target); this.event({ type: 'interval-change', intervalIndex: index, reason });
  }
  targetPower(value: number) { this.target = valid(value); }
  finish(reason: 'completed' | 'manually-ended' | 'interrupted') {
    if (this.session.endedAt === null) {
      this.sample(); this.event({ type: 'end', reason });
      this.session.endedAt = this.session.startedAt + this.session.elapsedMs; this.session.status = reason;
    }
    return this.snapshot();
  }
  snapshot() { this.time(); return structuredClone(this.session); }
}
/** Recover at the last durable checkpoint, never count time while the app was gone. */
export function recoverInterrupted(session: WorkoutSession): WorkoutSession {
  if (session.endedAt !== null) return session;
  const copy = structuredClone(session);
  copy.endedAt = copy.startedAt + copy.elapsedMs; copy.status = 'interrupted';
  copy.events.push({ type: 'end', reason: 'interrupted', sequence: copy.events.length, timestamp: copy.endedAt, elapsedMs: copy.elapsedMs, activeMs: copy.activeMs });
  return copy;
}
