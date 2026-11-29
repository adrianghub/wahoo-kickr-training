import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Decoder, Stream } from '@garmin/fitsdk';
import { exportWorkoutSession } from '../src/index.ts';
import { fixture } from './fixtures.ts';
async function decode(s = fixture()) {
  const bytes = await exportWorkoutSession(s);
  assert.ok(bytes instanceof Uint8Array);
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  assert.equal(decoder.isFIT(), true);
  assert.equal(decoder.checkIntegrity(), true);
  const result = decoder.read();
  assert.deepEqual(result.errors, []);
  return { bytes, messages: result.messages };
}
for (const status of ['completed', 'manually-ended', 'interrupted'] as const) {
  test(`${status}: valid indoor activity with actual clocks and skipped lap`, async () => {
    const { messages: m } = await decode(fixture(status));
    assert.equal(m.fileIdMesgs?.[0].type, 'activity');
    const s = m.sessionMesgs![0];
    assert.equal(s.sport, 'cycling'); assert.equal(s.subSport, 'indoorCycling');
    assert.equal(s.totalTimerTime, 5); assert.equal(s.totalElapsedTime, 8);
    assert.equal(s.totalDistance, 50); assert.equal(s.numLaps, 2);
    assert.equal(s.maxPower, 250); assert.equal(s.maxHeartRate, 130);
    assert.deepEqual(m.lapMesgs!.map(l => l.wktStepIndex), [0, 2]);
    assert.deepEqual(m.lapMesgs!.map(l => [l.totalElapsedTime, l.totalTimerTime]), [[6, 3], [2, 2]]);
    assert.deepEqual(m.eventMesgs!.map(e => e.eventType), ['start', 'stop', 'start', 'stopAll']);
    assert.equal(m.activityMesgs![0].numSessions, 1);
    assert.equal(m.activityMesgs![0].totalTimerTime, 5);
    assert.equal(m.recordMesgs!.length, 6);
    assert.equal((m.recordMesgs![0].timestamp as Date).getTime(), fixture().startedAt);
  });
}
test('sensor units, zero and missing fields round trip without targets or GPS', async () => {
  const { messages: m } = await decode();
  const r = m.recordMesgs!;
  assert.equal(r[0].power, 0); assert.equal(r[0].distance, 0);
  assert.equal(r[0].cadence, 80); assert.equal(r[0].heartRate, 130);
  assert.equal(r[0].enhancedSpeed, 8.125);
  for (const field of ['power', 'cadence', 'heartRate', 'enhancedSpeed', 'distance'] as const) assert.equal(r[1][field], undefined);
  for (const row of r) { assert.equal(row.positionLat, undefined); assert.equal(row.positionLong, undefined); assert.notEqual(row.power, 999); }
});
test('no sensors, empty activity and end while paused remain valid', async () => {
  const s = fixture('interrupted');
  s.samples = [];
  s.events = s.events.slice(0, 3);
  s.activeMs = 2000;
  s.events.push({ sequence: 3, type: 'end', reason: 'interrupted', timestamp: s.endedAt!, elapsedMs: 8000, activeMs: 2000 });
  const { messages: m } = await decode(s);
  assert.equal(m.sessionMesgs![0].totalDistance, undefined);
  assert.equal(m.sessionMesgs![0].totalTimerTime, 2);
  assert.equal(m.recordMesgs, undefined);
  s.events = [s.events[0], { ...s.events.at(-1)!, timestamp: s.startedAt, elapsedMs: 0, activeMs: 0 }];
  s.intervals = []; s.endedAt = s.startedAt; s.elapsedMs = 0; s.activeMs = 0;
  assert.equal((await decode(s)).messages.sessionMesgs![0].totalTimerTime, 0);
});
test('incomplete distance endpoint is not advertised as a full span', async () => {
  const s = fixture(); s.samples.at(-1)!.distanceM = null;
  assert.equal((await decode(s)).messages.sessionMesgs![0].totalDistance, undefined);
});
test('corrupted data fails SDK integrity check', async () => {
  const { bytes } = await decode(); bytes[bytes.length - 3] ^= 1;
  assert.equal(new Decoder(Stream.fromByteArray(bytes)).checkIntegrity(), false);
});
test('reject inconsistent/unfinalized inputs with actionable errors', async () => {
  const changes: Array<[(s: ReturnType<typeof fixture>) => void, RegExp]> = [
    [s => { s.endedAt = null; }, /finalize/],
    [s => { s.status = 'paused'; }, /finalize/],
    [s => { s.status = 'interrupted'; }, /end event/],
    [s => { s.events.pop(); }, /end event/],
    [s => { s.samples[1].powerW = NaN; }, /powerW/],
    [s => { s.samples[1].heartRateBpm = 255; }, /heartRateBpm/],
    [s => { s.samples[1].sequence = 0; }, /sequences/],
    [s => { s.samples[3].activeMs = 5000; }, /activeMs/],
    [s => { s.samples[4].distanceM = 1; }, /distanceM/],
    [s => { s.events[3].type = 'pause'; }, /running timer/],
    [s => { s.samples[4].intervalIndex = 1; }, /intervalIndex/],
  ];
  for (const [change, error] of changes) { const s = fixture(); change(s); await assert.rejects(exportWorkoutSession(s), error); }
});

test('millisecond durations survive; FIT UTC timestamps have whole-second precision', async () => {
  const s = fixture();
  s.endedAt! += 123; s.elapsedMs += 123; s.activeMs += 123;
  Object.assign(s.events.at(-1)!, { timestamp: s.endedAt, elapsedMs: s.elapsedMs, activeMs: s.activeMs });
  const { messages: m } = await decode(s);
  assert.equal(m.sessionMesgs![0].totalTimerTime, 5.123);
  assert.equal(m.sessionMesgs![0].totalElapsedTime, 8.123);
  assert.equal((m.activityMesgs![0].timestamp as Date).getTime(), s.endedAt! - 123);
});
