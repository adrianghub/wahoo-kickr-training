import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Recorder, Telemetry, recoverInterrupted } from '../src/recording/recorder.ts';
import { SessionWriter } from '../src/recording/storage.ts';
function fixture() {
  let ms = 0;
  const clock = { now: () => 1700000000000 + ms, monotonic: () => ms };
  const telemetry = new Telemetry(clock);
  const plan = { id: 'synthetic', name: 'Synthetic workout', ftpW: 200, intervals: [{ label: 'One', plannedDurationMs: 60000, targetPowerW: 150 }, { label: 'Two', plannedDurationMs: 60000, targetPowerW: 200 }] };
  return { clock, telemetry, plan, advance: n => { ms += n; }, recorder: () => new Recorder(plan, telemetry, clock) };
}
test('actual clocks exclude pauses, ignore skipped plan time and tolerate delayed callbacks', () => {
  const f = fixture(), r = f.recorder();
  f.advance(1250); r.sample(); r.interval(1, 200, 'skip');
  f.advance(750); r.pause('user'); f.advance(9000); r.sample(); r.resume();
  f.advance(3500); r.sample(); const session = r.finish('manually-ended');
  assert.equal(session.elapsedMs, 14500); assert.equal(session.activeMs, 5500);
  assert.deepEqual(session.samples.map(s => s.elapsedMs), [1250, 11000, 14500, 14500]);
  assert.deepEqual(session.events.map(e => e.type), ['start', 'interval-change', 'interval-change', 'pause', 'resume', 'end']);
  assert.equal(session.events[2].reason, 'skip');
  assert.equal(session.endedAt, session.startedAt + 14500);
  f.advance(999); assert.deepEqual(r.finish('completed'), session);
});
test('receipt freshness is per field, zeros survive and requested power never substitutes actual power', () => {
  const f = fixture(), r = f.recorder();
  f.telemetry.trainer({ power: 0, cadence: 0, speed: 36 }); f.telemetry.heartRate(120);
  r.sample(); f.advance(3100); f.telemetry.trainer({ cadence: 80 }); r.sample();
  const [first, second] = r.snapshot().samples;
  assert.equal(first.speedMps, 10); assert.equal(first.powerW, 0); assert.equal(first.cadenceRpm, 0);
  assert.equal(second.powerW, null); assert.equal(second.speedMps, null); assert.equal(second.heartRateBpm, null);
  assert.equal(second.cadenceRpm, 80); assert.equal(second.targetPowerW, 150);
  f.telemetry.trainer({ power: NaN, speed: Infinity, cadence: -1 }); r.sample();
  assert.equal(r.snapshot().samples.at(-1).cadenceRpm, null);
});
test('distance is session relative, survives missing packets and normalizes counter resets', () => {
  const f = fixture(); f.telemetry.trainer({ distance: 1000 }); const r = f.recorder(); r.sample();
  f.telemetry.trainer({ distance: 1030 }); r.sample(); f.advance(4000); r.sample();
  f.telemetry.trainer({ distance: 10 }); r.sample(); f.telemetry.trainer({ distance: 20 }); r.sample();
  assert.deepEqual(r.snapshot().samples.map(s => s.distanceM), [0, 30, null, 40, 50]);
  f.telemetry.disconnectTrainer(); r.sample(); assert.equal(r.snapshot().samples.at(-1).distanceM, null);
});
test('plan snapshots and returned sessions are immutable from the caller perspective', () => {
  const f = fixture(), r = f.recorder(); f.plan.intervals[0].targetPowerW = 999;
  r.targetPower(175); r.sample(); const first = r.snapshot(); first.intervals[0].label = 'changed';
  assert.equal(r.snapshot().intervals[0].label, 'One');
  assert.equal(first.samples[0].targetPowerW, 175); assert.equal(first.intervals[0].targetPowerW, 150);
});
test('interruption recovery finalizes at durable checkpoint without offline time or resumption', () => {
  const f = fixture(), r = f.recorder(); f.advance(2500); r.sample();
  const checkpoint = r.snapshot(); f.advance(100000);
  const recovered = recoverInterrupted(checkpoint);
  assert.equal(recovered.status, 'interrupted'); assert.equal(recovered.endedAt, checkpoint.startedAt + 2500);
  assert.equal(recovered.events.at(-1).reason, 'interrupted'); assert.equal(checkpoint.endedAt, null);
  assert.deepEqual(recoverInterrupted(recovered), recovered);
});
test('Stop acknowledgement latency is elapsed but not active time', () => {
  const f = fixture(), r = f.recorder(); f.advance(1000); r.hold(); f.advance(5000);
  const s = r.finish('completed'); assert.equal(s.elapsedMs, 6000); assert.equal(s.activeMs, 1000);
  assert.deepEqual(s.events.map(e => e.type), ['start', 'interval-change', 'pause', 'end']);
  const pause = s.events.find(e => e.type === 'pause');
  assert.equal(pause.activeMs, pause.elapsedMs);
  for (const item of [...s.samples, s.events.at(-1)]) {
    assert.equal(item.activeMs, pause.activeMs);
    assert.ok(item.elapsedMs >= pause.elapsedMs);
  }
});
test('failed persistence retains latest complete snapshot, retries and only then reports saved', async () => {
  const f = fixture(), r = f.recorder(); const saved = [], failures = [], rows = new Map(); let fail = true;
  const writer = new SessionWriter({ put: async s => { if (fail) throw Error('quota'); rows.set(s.id, s); } }, s => saved.push(s), e => failures.push(e));
  await writer.save(r.snapshot()); f.advance(1000); const final = r.finish('interrupted'); await writer.save(final);
  assert.equal(writer.pending.size, 1); assert.equal(saved.length, 0); assert.equal(failures.length, 2);
  fail = false; await writer.flush(); assert.equal(writer.pending.size, 0); assert.deepEqual(rows.get(final.id), final);
  assert.deepEqual(saved, [final]); await writer.flush(); assert.equal(saved.length, 1);
});
test('serialized writes cannot overwrite a finalized snapshot with an earlier checkpoint', async () => {
  const f = fixture(), r = f.recorder(); let release; const writes = [];
  const blocked = new Promise(resolve => { release = resolve; });
  const writer = new SessionWriter({ put: async s => { writes.push(s); if (writes.length === 1) await blocked; } }, () => {}, () => {});
  const first = writer.save(r.snapshot()); await Promise.resolve(); f.advance(1000); const final = r.finish('completed'); const second = writer.save(final);
  release(); await Promise.all([first, second]); assert.equal(writes.at(-1).status, 'completed'); assert.equal(writer.pending.size, 0);
});
test('initial events are exactly anchored even when every clock read advances', () => {
  let time = 0;
  const clock = { now: () => 1700000000000, monotonic: () => (time += 0.123) };
  const f = fixture();
  const r = new Recorder(f.plan, new Telemetry(clock), clock);
  r.sample(); const session = r.snapshot();
  for (const event of session.events) {
    assert.equal(event.timestamp, session.startedAt); assert.equal(event.elapsedMs, 0); assert.equal(event.activeMs, 0);
  }
  assert.ok(session.samples[0].elapsedMs > 0); assert.ok(session.samples[0].elapsedMs < 1);
});
test('interval boundaries precede samples carrying the new interval and events stay ordered', () => {
  const f = fixture(), r = f.recorder(); f.advance(999); r.sample(); f.advance(1);
  r.interval(1, 200, 'advance'); r.sample(); const s = r.snapshot();
  assert.equal(s.samples[0].intervalIndex, 0); assert.equal(s.samples[1].intervalIndex, 1);
  assert.equal(s.events.at(-1).elapsedMs, s.samples[1].elapsedMs);
  assert.deepEqual(s.events.map(e => e.sequence), [0, 1, 2]);
});
