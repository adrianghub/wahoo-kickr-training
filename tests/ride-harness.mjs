import assert from 'node:assert/strict';
import React from 'react';
import { create, act } from 'react-test-renderer';
import { CurrentTrainingTile } from '../src/tiles/CurrentTrainingTile.tsx';
export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
export async function setup(seconds = 10, overrides = {}, suppliedSteps, sensors = {}, fullscreen = false) {
  const timers = new Map(); const keys = new Map(); const connections = new Set(); let next = 0;
  globalThis.window = {
    setInterval: fn => { timers.set(++next, fn); return next; }, clearInterval: id => timers.delete(id),
    addEventListener: (name, fn) => keys.set(name, fn), removeEventListener: name => keys.delete(name)
  };
  const documentEvents = new Map();
  const node = { requestFullscreen: async () => { document.fullscreenElement = node; documentEvents.get('fullscreenchange')?.(); } };
  globalThis.document = {
    fullscreenEnabled: fullscreen, fullscreenElement: null,
    addEventListener: (name, fn) => documentEvents.set(name, fn),
    removeEventListener: name => documentEvents.delete(name),
    exitFullscreen: async () => { document.fullscreenElement = null; documentEvents.get('fullscreenchange')?.(); }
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
    return React.createElement(CurrentTrainingTile, { trainer, mode, setMode, steps, power: null, cadence: null, heartRate: null, heartRateConnected: false, ...sensors });
  }
  await act(async () => { renderer = create(React.createElement(Harness), { createNodeMock: element => element.type === "section" ? node : null }); });
  const click = async name => act(async () => {
    const button = renderer.root.findAllByType('button').find(b => b.children.includes(name));
    assert.ok(button, `Missing button ${name}`); button.props.onClick();
  });
  return { node, trainer, calls, timers, connections, renderer, click, mode: () => mode,
    tick: async () => act(async () => { [...timers.values()].forEach(fn => fn()); }),
    key: (key, extra = {}) => keys.get('keydown')({ key, code: key, preventDefault() {}, ...extra }),
    close: () => act(() => renderer.unmount())
  };
}
