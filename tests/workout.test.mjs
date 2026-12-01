import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { create, act } from 'react-test-renderer';
import { CurrentTrainingTile } from '../src/tiles/CurrentTrainingTile.tsx';
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function setup(seconds = 10, overrides = {}, suppliedSteps) {
  const timers = new Map(); const keys = new Set(); const connections = new Set(); let next = 0;
  globalThis.window = {
    setInterval: fn => { timers.set(++next, fn); return next; }, clearInterval: id => timers.delete(id),
    addEventListener: (_, fn) => keys.add(fn), removeEventListener: (_, fn) => keys.delete(fn)
  };
  const calls = [];
  const trainer = {
    startOrResume: async () => { calls.push('start'); },
    setTargetPower: async w => { calls.push(w); },
    pause: async () => { calls.push('pause'); }, stop: async () => { calls.push('stop'); },
    onConnectionChange: fn => { connections.add(fn); return () => connections.delete(fn); }, ...overrides
  };
  let mode; let renderer;
  const steps = suppliedSteps ?? [{ id: 'one', label: 'One', index: 1, total: 1, minutes: 0, seconds, watts: 100 }];
  function Harness() {
    const [state, setMode] = React.useState('running'); mode = state;
    return React.createElement(CurrentTrainingTile, { trainer, mode, setMode, steps, power: null, cadence: null, heartRate: null, heartRateConnected: false });
  }
  await act(async () => { renderer = create(React.createElement(Harness)); });
  const click = async name => act(async () => {
    const button = renderer.root.findAllByType('button').find(b => b.children.includes(name));
    assert.ok(button, `Missing button ${name}`); button.props.onClick();
  });
  return { trainer, calls, timers, connections, renderer, click, mode: () => mode,
    tick: async () => act(async () => { [...timers.values()].forEach(fn => fn()); }),
    key: key => keys.forEach(fn => fn({ key, code: key, preventDefault() {} })),
    close: () => act(() => renderer.unmount())
  };
}
test('normal completion waits for acknowledged Stop', async () => {
  const stop = deferred(); const x = await setup(1, { stop: () => stop.promise });
  await x.tick(); assert.equal(x.mode(), 'running'); assert.equal(x.timers.size, 0);
  assert.match(JSON.stringify(x.renderer.toJSON()), /Stopping/);
  await act(async () => stop.resolve()); assert.equal(x.mode(), 'finished'); x.close();
});
test('failed completion Stop reports unknown, never complete', async () => {
  const x = await setup(1, { stop: async () => { throw new Error('rejected'); } });
  await x.tick(); assert.equal(x.mode(), 'unknown'); assert.equal(x.timers.size, 0); x.close();
});
test('failed Pause does not restart timer or claim paused', async () => {
  const x = await setup(10, { pause: async () => { throw new Error('rejected'); } });
  await x.click('Pause'); assert.equal(x.mode(), 'unknown'); assert.equal(x.timers.size, 0); x.close();
});
test('pause and resume change state only on acknowledgements', async () => {
  const x = await setup(); const pause = deferred(); x.trainer.pause = () => pause.promise;
  await x.click('Pause'); assert.equal(x.mode(), 'running'); assert.equal(x.timers.size, 0);
  await act(async () => pause.resolve()); assert.equal(x.mode(), 'paused');
  const target = deferred(); x.trainer.setTargetPower = () => target.promise;
  await x.click('Resume'); assert.equal(x.mode(), 'paused'); assert.equal(x.timers.size, 0);
  await act(async () => target.resolve()); assert.equal(x.mode(), 'running'); assert.equal(x.timers.size, 1); x.close();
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
test('Stop supersedes a pending pause rejection', async () => {
  const x = await setup(); const pause = deferred(); x.trainer.pause = () => pause.promise;
  await x.click('Pause'); await x.click('Stop session');
  await act(async () => pause.reject(new Error('cancelled')));
  assert.equal(x.mode(), 'idle'); assert.equal(x.timers.size, 0); x.close();
});
test('disconnect during pause invalidates late success', async () => {
  const x = await setup(); const pause = deferred(); x.trainer.pause = () => pause.promise;
  await x.click('Pause'); await act(async () => x.connections.forEach(fn => fn(false)));
  await act(async () => pause.resolve()); assert.equal(x.mode(), 'unknown'); assert.equal(x.timers.size, 0); x.close();
});
test('rapid adjustments accumulate from current target, including while paused', async () => {
  const x = await setup();
  await act(async () => { x.key('ArrowUp'); x.key('ArrowUp'); x.key('ArrowUp'); });
  assert.deepEqual(x.calls, ['start', 100, 105, 110, 115]);
  await x.click('Pause'); await act(async () => { x.key('ArrowUp'); x.key('ArrowUp'); });
  await x.click('Resume'); assert.equal(x.calls.at(-1), 125); x.close();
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
