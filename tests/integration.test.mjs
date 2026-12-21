import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Recorder, Telemetry, recoverInterrupted } from '../src/recording/recorder.ts';
import { exportWorkoutSession } from '../packages/fit-export/src/index.ts';
import { Decoder, Stream } from '../packages/fit-export/node_modules/@garmin/fitsdk/src/index.js';

for (const reason of ['completed', 'manually-ended', 'interrupted']) {
  test(`real recorder -> FIT with pauses, skip, stale data, delayed Stop: ${reason}`, async () => {
    let now = 0; const clock = { now: () => 1800000000000, monotonic: () => now += 0.125 };
    const telemetry = new Telemetry(clock);
    telemetry.trainer({power: 100, cadence: 90, speed: 18, distance: 1000});
    const recorder = new Recorder({id: 'integration-fixture', name: 'Integration fixture', ftpW: 200,
      intervals: [100,200].map(targetPowerW => ({label:'Step',plannedDurationMs:60000,targetPowerW}))}, telemetry, clock);
    now += 1000; recorder.sample();
    recorder.hold(); now += 5000; recorder.sample(); recorder.pause('user'); recorder.resume();
    now += 1000; recorder.interval(1,200,'skip');
    telemetry.trainer({power:0,cadence:0,speed:0,distance:1005}); recorder.sample();
    now += 4000; recorder.sample(); recorder.hold(); now += 3000;
    const session = reason === 'interrupted' ? recoverInterrupted(recorder.snapshot()) : recorder.finish(reason);
    const bytes = await exportWorkoutSession(session);
    const decoder = new Decoder(Stream.fromByteArray(bytes));
    assert.equal(decoder.checkIntegrity(),true);
    const decoded=decoder.read(); assert.deepEqual(decoded.errors,[]);
    assert.equal(decoded.messages.sessionMesgs[0].sport,'cycling');
    assert.ok(Math.abs(decoded.messages.sessionMesgs[0].totalTimerTime - session.activeMs/1000) < .002);
    assert.ok(session.activeMs < session.elapsedMs);
    assert.ok(session.samples.some(s=>s.powerW===null));
  });
}
