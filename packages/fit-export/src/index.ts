import { Encoder, Profile } from '@garmin/fitsdk';
import type { WorkoutSession, WorkoutSample, WorkoutEvent } from '../../../src/utils/workoutSession.js';

type Time = Pick<WorkoutSample, 'timestamp' | 'elapsedMs' | 'activeMs'>;
const epoch = Date.UTC(1989, 11, 31);
function requireValue(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(`Cannot export FIT: ${message}`);
}
function number(value: number, max: number, label: string) {
  requireValue(Number.isFinite(value) && value >= 0 && value <= max, `${label} must be finite and between 0 and ${max}`);
}
function validate(s: WorkoutSession) {
  requireValue(s.schemaVersion === 1, 'unsupported schemaVersion; expected 1');
  requireValue(['completed', 'manually-ended', 'interrupted'].includes(s.status) && s.endedAt !== null,
    'finalize the session with endedAt and a matching end event before exporting');
  number(s.elapsedMs, 4294967294, 'elapsedMs');
  number(s.activeMs, s.elapsedMs, 'activeMs');
  const time = (t: Time, label: string) => {
    number(t.timestamp - epoch, 4294967294000, `${label}.timestamp (FIT epoch range)`);
    requireValue(t.timestamp >= s.startedAt && t.timestamp <= s.endedAt!, `${label}.timestamp is outside session`);
    number(t.elapsedMs, s.elapsedMs, `${label}.elapsedMs`);
    number(t.activeMs, t.elapsedMs, `${label}.activeMs`);
  };
  time({ timestamp: s.startedAt, elapsedMs: 0, activeMs: 0 }, 'start');
  time({ timestamp: s.endedAt!, elapsedMs: s.elapsedMs, activeMs: s.activeMs }, 'end');
  const first = s.events[0], last = s.events.at(-1);
  requireValue(first?.type === 'start' && first.timestamp === s.startedAt && first.elapsedMs === 0 && first.activeMs === 0,
    'events must begin with start at startedAt and zero clocks');
  requireValue(last?.type === 'end' && last.reason === s.status && last.timestamp === s.endedAt &&
    last.elapsedMs === s.elapsedMs && last.activeMs === s.activeMs, 'final end event must match status, endedAt and final clocks');
  let running = false, previous: WorkoutEvent | undefined, interval = -1;
  for (const [i, e] of s.events.entries()) {
    time(e, `events[${i}]`);
    requireValue(Number.isSafeInteger(e.sequence) && e.sequence >= 0 && (!previous || e.sequence > previous.sequence), 'event sequences must increase');
    if (previous) {
      requireValue(e.timestamp >= previous.timestamp && e.elapsedMs >= previous.elapsedMs, 'event timestamps and elapsed clocks must not decrease');
      const expected = previous.activeMs + (running ? e.elapsedMs - previous.elapsedMs : 0);
      requireValue(Math.abs(e.activeMs - expected) <= 1, `events[${i}].activeMs disagrees with timer transitions`);
    }
    if (e.type === 'start') { requireValue(i === 0, 'only one start is allowed'); running = true; }
    else if (e.type === 'pause') { requireValue(running, 'pause requires a running timer'); running = false; }
    else if (e.type === 'resume') { requireValue(!running, 'resume requires a paused timer'); running = true; }
    else if (e.type === 'end') requireValue(i === s.events.length - 1, 'end must be the final event');
    else if (e.type === 'interval-change') {
      requireValue(Number.isInteger(e.intervalIndex) && e.intervalIndex >= 0 && e.intervalIndex < Math.min(s.intervals.length, 65535) && e.intervalIndex > interval, 'interval boundaries must reference increasing valid plan indices');
      requireValue(interval !== -1 || (e.intervalIndex === 0 && e.elapsedMs === 0 && e.reason === 'start'), 'first interval boundary must start interval 0 at zero');
      interval = e.intervalIndex;
    } else requireValue(false, 'unknown event type');
    previous = e;
  }
  requireValue(s.intervals.length === 0 || interval >= 0, 'planned intervals require an initial interval-change event');
  requireValue(s.events.filter(e => e.type === 'interval-change').length < 65535, 'too many laps for FIT');
  let prev: WorkoutSample | undefined, distance = 0, eventIndex = 0, activeInterval: number | null = null;
  for (const [i, p] of s.samples.entries()) {
    time(p, `samples[${i}]`);
    requireValue(Number.isSafeInteger(p.sequence) && p.sequence >= 0 && (!prev || p.sequence > prev.sequence), 'sample sequences must increase');
    requireValue(!prev || (p.timestamp >= prev.timestamp && p.elapsedMs >= prev.elapsedMs && p.activeMs >= prev.activeMs), 'sample clocks must not decrease');
    while (eventIndex + 1 < s.events.length && s.events[eventIndex + 1].elapsedMs <= p.elapsedMs) eventIndex++;
    const anchor = s.events[eventIndex];
    const timer = [...s.events.slice(0, eventIndex + 1)].reverse().find(e => ['start', 'resume', 'pause', 'end'].includes(e.type))!;
    const expected = anchor.activeMs + (timer.type === 'start' || timer.type === 'resume' ? p.elapsedMs - anchor.elapsedMs : 0);
    requireValue(Math.abs(p.activeMs - expected) <= 1, `samples[${i}].activeMs disagrees with timer transitions`);
    activeInterval = s.events.slice(0, eventIndex + 1).reduce<number | null>((idx, e) => e.type === 'interval-change' ? e.intervalIndex : idx, null);
    requireValue(p.intervalIndex === null || p.intervalIndex === activeInterval, `samples[${i}].intervalIndex disagrees with boundaries`);
    for (const [key, max] of Object.entries({ powerW: 65534, cadenceRpm: 254, heartRateBpm: 254, speedMps: 4294967.294, distanceM: 42949672.94 })) {
      const value = p[key as keyof WorkoutSample] as number | null;
      if (value !== null) number(value, max, `samples[${i}].${key}`);
    }
    if (p.distanceM !== null) { requireValue(p.distanceM >= distance, 'distanceM must be normalized and nondecreasing'); distance = p.distanceM; }
    prev = p;
  }
}

const date = (ms: number) => new Date(Math.floor(ms / 1000) * 1000);
/** Export a finalized activity; rejects malformed clocks, transitions and measurements. */
export async function exportWorkoutSession(session: WorkoutSession): Promise<Uint8Array> {
  validate(session);
  const encoder = new Encoder();
  const write = (mesgNum: number, fields: Record<string, unknown>) => encoder.onMesg(mesgNum, fields);
  const n = Profile.MesgNum;
  write(n.FILE_ID, { type: 'activity', manufacturer: 'development', product: 1, timeCreated: date(session.startedAt) });
  const entries = [
    ...session.events.map(e => ({ time: e.elapsedMs, order: e.sequence, event: e, sample: null })),
    ...session.samples.map(p => ({ time: p.elapsedMs, order: Infinity, event: null, sample: p })),
  ].sort((a, b) => a.time - b.time || a.order - b.order);
  for (const entry of entries) {
    const e = entry.event;
    if (e && e.type !== 'interval-change') write(n.EVENT, {
      timestamp: date(e.timestamp), event: 'timer', eventGroup: 0,
      eventType: e.type === 'start' || e.type === 'resume' ? 'start' : e.type === 'end' ? 'stopAll' : 'stop',
    });
    const p = entry.sample;
    if (p) {
      const fields: Record<string, unknown> = { timestamp: date(p.timestamp) };
      for (const [source, target] of Object.entries({ powerW: 'power', cadenceRpm: 'cadence', heartRateBpm: 'heartRate', speedMps: 'enhancedSpeed', distanceM: 'distance' })) {
        const value = p[source as keyof WorkoutSample];
        if (value !== null) fields[target] = value;
      }
      write(n.RECORD, fields);
    }
  }
  const start: Time = { timestamp: session.startedAt, elapsedMs: 0, activeMs: 0 };
  const end: Time = { timestamp: session.endedAt!, elapsedMs: session.elapsedMs, activeMs: session.activeMs };
  const summary = (a: Time, b: Time) => {
    const fields: Record<string, unknown> = {
      timestamp: date(b.timestamp), startTime: date(a.timestamp), sport: 'cycling', subSport: 'indoorCycling',
      totalElapsedTime: (b.elapsedMs - a.elapsedMs) / 1000, totalTimerTime: (b.activeMs - a.activeMs) / 1000,
    };
    // Only exact measured endpoints establish a distance for the entire span.
    const at = (t: Time) => session.samples.find(p => p.elapsedMs === t.elapsedMs && p.distanceM !== null)?.distanceM;
    const d0 = a.elapsedMs === 0 ? 0 : at(a), d1 = at(b);
    if (d0 !== undefined && d1 !== undefined) fields.totalDistance = d1! - d0!;
    // Observed maxima need no interpolation through missing samples or pauses.
    const points = session.samples.filter(p => p.elapsedMs >= a.elapsedMs &&
      (p.elapsedMs < b.elapsedMs || (b === end && p.elapsedMs === b.elapsedMs)));
    for (const [source, target] of Object.entries({ powerW: 'maxPower', cadenceRpm: 'maxCadence', heartRateBpm: 'maxHeartRate', speedMps: 'enhancedMaxSpeed' })) {
      const values = points.map(p => p[source as keyof WorkoutSample] as number | null).filter((v): v is number => v !== null);
      if (values.length) fields[target] = values.reduce((max, value) => Math.max(max, value), 0);
    }
    return fields;
  };
  const boundaries: Time[] = session.events.filter(e => e.type === 'interval-change');
  if (boundaries.length === 0) boundaries.push(start);
  boundaries.forEach((a, i) => write(n.LAP, {
    ...summary(a, boundaries[i + 1] ?? end), ...('intervalIndex' in a ? { wktStepIndex: a.intervalIndex } : {}), messageIndex: i, event: 'lap', eventType: 'stop', lapTrigger: 'manual',
  }));
  write(n.SESSION, { ...summary(start, end), messageIndex: 0, event: 'session', eventType: 'stop', firstLapIndex: 0, numLaps: boundaries.length, trigger: 'activityEnd' });
  write(n.ACTIVITY, { timestamp: date(session.endedAt!), totalTimerTime: session.activeMs / 1000, numSessions: 1, type: 'manual', event: 'activity', eventType: 'stop' });
  return encoder.close();
}
