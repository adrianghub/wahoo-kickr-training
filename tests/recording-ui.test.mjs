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
async function setup(seconds = 10, overrides = {}, suppliedSteps, recording) {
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
    return React.createElement(CurrentTrainingTile, { recording, trainer, mode, setMode, steps, power: null, cadence: null, heartRate: null, heartRateConnected: false });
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

function spy() {
  const events = [];
  const recording = Object.fromEntries(['start', 'pause', 'stopping', 'resume', 'interval', 'target', 'finish', 'interrupt'].map(name => [name, (...args) => events.push([name, ...args])]));
  return { events, recording };
}
test('recorder starts only after acknowledgement and completes only after acknowledged Stop', async () => {
  const s = spy(), start = deferred(), stop = deferred();
  const x = await setup(1, { startOrResume: () => start.promise, stop: () => stop.promise }, undefined, s.recording);
  assert.equal(s.events.length, 0); await act(async () => start.resolve()); assert.equal(s.events[0][0], 'start');
  await x.tick(); assert.equal(s.events.at(-1)[0], 'stopping');
  assert.ok(!s.events.some(e => e[0] === 'finish'));
  await act(async () => stop.resolve()); assert.deepEqual(s.events.at(-1), ['finish', 'completed']); x.close();
});
test('pause, resume, adjustment and skip are recorded at their actual transitions', async () => {
  const s = spy();
  const steps = [100, 200].map((watts, i) => ({ id: String(i), label: String(i), index: i + 1, total: 2, minutes: 0, seconds: 10, watts }));
  const x = await setup(10, {}, steps, s.recording);
  await x.click('Pause'); await act(async () => x.key('ArrowUp')); await x.click('Resume');
  await act(async () => x.key('n')); await x.click('Stop session');
  assert.deepEqual(s.events.slice(1), [['pause'], ['target', 105], ['resume'], ['interval', 1, 200, 'skip'], ['stopping', false], ['finish', 'manually-ended']]); x.close();
});
test('failed completion interrupts recording without declaring completion', async () => {
  const s = spy(); const x = await setup(1, { stop: async () => { throw Error('rejected'); } }, undefined, s.recording);
  await x.tick(); assert.deepEqual(s.events.at(-1), ['interrupt', 'control-error']);
  assert.ok(!s.events.some(e => e[0] === 'finish')); assert.equal(x.mode(), 'unknown'); x.close();
});
test('disconnect interrupts recording and late pause acknowledgement cannot resume it', async () => {
  const s = spy(), pause = deferred(); const x = await setup(10, { pause: () => pause.promise }, undefined, s.recording);
  await x.click('Pause'); await act(async () => x.connections.forEach(fn => fn(false)));
  await act(async () => pause.resolve()); assert.deepEqual(s.events.at(-1), ['interrupt', 'disconnect']);
  assert.equal(x.mode(), 'unknown'); x.close();
});
