import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react-test-renderer';
import { setup, deferred } from './ride-harness.mjs';
function spy() {
  const events = [];
  const recording = Object.fromEntries(['start', 'pause', 'stopping', 'resume', 'interval', 'target', 'finish', 'interrupt'].map(name => [name, (...args) => events.push([name, ...args])]));
  return { events, recording };
}
test('recorder starts only after acknowledgement and completes only after acknowledged Stop', async () => {
  const s = spy(), start = deferred(), stop = deferred();
  const x = await setup(1, { startOrResume: () => start.promise, stop: () => stop.promise }, undefined, { recording: s.recording });
  assert.equal(s.events.length, 0); await act(async () => start.resolve()); assert.equal(s.events[0][0], 'start');
  await x.tick();
  assert.equal(x.mode(), 'running');
  assert.equal(x.timers.size, 0);
  assert.match(JSON.stringify(x.renderer.toJSON()), /Stopping/);
  assert.equal(s.events.at(-1)[0], 'stopping');
  assert.ok(!s.events.some(e => e[0] === 'finish'));
  await act(async () => stop.resolve());
  assert.equal(x.mode(), 'finished');
  assert.deepEqual(s.events.at(-1), ['finish', 'completed']); x.close();
});
test('pause, resume, adjustment and skip are recorded at their actual transitions', async () => {
  const s = spy();
  const steps = [100, 200].map((watts, i) => ({ id: String(i), label: String(i), index: i + 1, total: 2, minutes: 0, seconds: 10, watts }));
  const x = await setup(10, {}, steps, { recording: s.recording });
  await x.click('Pause'); await act(async () => x.key('ArrowUp')); await x.click('Resume');
  await act(async () => x.key('n')); await x.click('Stop session');
  assert.deepEqual(s.events.slice(1), [['pause'], ['target', 105], ['resume'], ['interval', 1, 200, 'skip'], ['stopping', false], ['finish', 'manually-ended']]); x.close();
});
test('failed completion interrupts recording without declaring completion', async () => {
  const s = spy(); const x = await setup(1, { stop: async () => { throw Error('rejected'); } }, undefined, { recording: s.recording });
  await x.tick(); assert.deepEqual(s.events.at(-1), ['interrupt', 'control-error']);
  assert.ok(!s.events.some(e => e[0] === 'finish')); assert.equal(x.mode(), 'unknown');
  assert.equal(x.timers.size, 0);
  x.close();
});
test('disconnect interrupts recording and late pause acknowledgement cannot resume it', async () => {
  const s = spy(), pause = deferred(); const x = await setup(10, { pause: () => pause.promise }, undefined, { recording: s.recording });
  await x.click('Pause'); await act(async () => x.connections.forEach(fn => fn(false)));
  await act(async () => pause.resolve()); assert.deepEqual(s.events.at(-1), ['interrupt', 'disconnect']);
  assert.equal(x.mode(), 'unknown');
  assert.equal(x.timers.size, 0);
  x.close();
});
test('failed resume start or target reports unknown', async () => {
  for (const method of ['startOrResume', 'setTargetPower']) {
    const x = await setup(); await x.click('Pause');
    x.trainer[method] = async () => { throw new Error('rejected'); };
    await x.click('Resume'); assert.equal(x.mode(), 'unknown'); assert.equal(x.timers.size, 0); x.close();
  }
});
test('Stop during startup prevents late target and timer restart', async () => {
  const start = deferred(); const x = await setup(10, { startOrResume: () => start.promise });
  await x.click('Stop session'); assert.equal(x.mode(), 'idle');
  await act(async () => start.resolve());
  assert.deepEqual(x.calls, ['stop']); assert.equal(x.timers.size, 0); assert.equal(x.mode(), 'idle'); x.close();
});
test('failed startup and target adjustment never claim paused', async () => {
  const first = await setup(10, { startOrResume: async () => { throw new Error('rejected'); } });
  assert.equal(first.mode(), 'unknown'); assert.equal(first.timers.size, 0); first.close();
  const x = await setup(); x.trainer.setTargetPower = async () => { throw new Error('rejected'); };
  await act(async () => x.key('ArrowUp'));
  assert.equal(x.mode(), 'unknown'); assert.equal(x.timers.size, 0); x.close();
});
test('failed manual Stop preserves unknown state and allows retry', async () => {
  const x = await setup(); x.trainer.stop = async () => { throw new Error('rejected'); };
  await x.click('Stop session'); assert.equal(x.mode(), 'unknown');
  x.trainer.stop = async () => {};
  await x.click('Stop session'); assert.equal(x.mode(), 'idle'); x.close();
});
test('interval transition failure stops timing and reports unknown', async () => {
  const steps = [100, 200].map((watts, i) => ({ id: String(i), label: String(i), index: i + 1, total: 2, minutes: 0, seconds: 1, watts }));
  const x = await setup(1, {}, steps);
  x.trainer.setTargetPower = async w => { assert.equal(w, 200); throw new Error('rejected'); };
  await x.tick(); assert.equal(x.mode(), 'unknown'); assert.equal(x.timers.size, 0); x.close();
});
