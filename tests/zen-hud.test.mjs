import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react-test-renderer';
import { setup } from './ride-harness.mjs';
import { FreeRideKind } from '../src/utils/types.ts';
test('natural completion leaves Zen and fullscreen so the existing summary is not hidden', async()=>{
  const x=await setup(1,{},undefined,{},true); await x.tick();
  assert.equal(x.mode(),'finished'); assert.equal(document.fullscreenElement,null);
  assert.equal(x.renderer.root.findByProps({'aria-pressed':true}).children[0],'Standard');
  assert.deepEqual(x.calls,['start',100,'stop']); x.close();
});
test('Just ride controls the trainer without calling the recorder on stop, disconnect or unmount', async () => {
  for (const end of ['stop', 'disconnect', 'unmount']) {
    const clickEvents = new EventTarget();
    const recording = new Proxy({}, {get: (_, method) => () => assert.fail('Unexpected recording action: ' + method)});
    const resistance = [];
    const x = await setup(10, {setTargetResistance: async level => resistance.push(level)}, undefined,
      {freeRide: true, freeRideKind: FreeRideKind.JUST_RIDE, clickEvents, recording});
    assert.match(JSON.stringify(x.renderer.toJSON()), /Just ride · Unrecorded/);
    await act(async () => clickEvents.dispatchEvent(new CustomEvent('action', {detail: 1})));
    assert.deepEqual(resistance, [40, 45]);
    if (end === 'stop') {
      await x.click('Pause');
      await x.click('Resume');
      await x.click('Stop session');
      assert.equal(x.mode(), 'idle');
    } else if (end === 'disconnect') {
      await act(async () => { for (const listener of x.connections) listener(false); });
      assert.equal(x.mode(), 'unknown');
    }
    x.close();
  }
});
test('background controls toggle fullscreen, pause and resume with consistent free ride steps', async () => {
  const clickEvents = new EventTarget();
  const levels = [];
  const x = await setup(10, {setTargetResistance: async level => levels.push(level)}, undefined,
    {freeRide: true, freeRideKind: FreeRideKind.JUST_RIDE, clickEvents}, true);
  const press = id => act(async () => clickEvents.dispatchEvent(new CustomEvent('action', {detail: id})));
  assert.equal(document.fullscreenElement, x.node);
  await press(0x44);
  assert.equal(document.fullscreenElement, null);
  assert.doesNotMatch(JSON.stringify(x.renderer.toJSON()), /WORKOUT REMAINING|Skip interval|progress-track/);
  await x.click('+1 gear');
  await press(0x14);
  assert.equal(x.mode(), 'paused');
  await x.click('−1 gear');
  await press(0x14);
  assert.equal(x.mode(), 'running');
  assert.deepEqual(levels, [40, 45, 40]);
  await x.click('Zen');
  assert.equal(document.fullscreenElement, x.node);
  await x.click('Standard');
  assert.equal(document.fullscreenElement, null);
  x.close();
});

test('background skip advances one running interval and respects pause', async () => {
  const clickEvents = new EventTarget();
  const steps = [100, 150, 200].map((watts, i) => ({
    id: String(i), label: 'Interval ' + (i + 1), index: i + 1, total: 3, minutes: 0, seconds: 30, watts,
  }));
  const x = await setup(30, {}, steps, {clickEvents});
  const press = id => act(async () => clickEvents.dispatchEvent(new CustomEvent('action', {detail: id})));
  await press(0x32);
  assert.deepEqual(x.calls, ['start', 100, 150]);
  await press(0x14);
  await press(0x32);
  assert.deepEqual(x.calls, ['start', 100, 150, 'pause']);
  x.close();
});
test('held shifts stop on release and manual Stop celebrates', async () => {
  const clickEvents = new EventTarget();
  let bursts = 0;
  const x = await setup(30, {}, undefined, {clickEvents, onCelebrate: () => bursts++});
  const hold = (direction, pressed) => act(async () => {
    clickEvents.dispatchEvent(new CustomEvent('hold', {detail: {direction, pressed}}));
  });
  await hold(1, true);
  assert.match(JSON.stringify(x.renderer.toJSON()), /Sweat up/);
  assert.equal(x.renderer.root.findAllByProps({className:'ride-shift', 'aria-hidden':false}).length, 1);
  await x.tick();
  await hold(1, false);
  await hold(-1, true);
  assert.match(JSON.stringify(x.renderer.toJSON()), /Cooling down/);
  await x.tick();
  await hold(-1, false);
  assert.equal(x.renderer.root.findAllByProps({className:'ride-shift', 'aria-hidden':true}).length, 1);
  await x.tick();
  assert.deepEqual(x.calls, ['start', 100, 101, 102, 101, 100]);
  assert.equal(x.timers.size, 1);
  await x.click('Stop session');
  assert.equal(bursts, 1);
  x.close();
});

test('free ride holds span all 20 gears, clamp both ends and stop on release', async () => {
  const clickEvents = new EventTarget();
  const levels = [];
  const x = await setup(60, {setTargetResistance: async level => levels.push(level)}, undefined,
    {freeRide:true, clickEvents});
  const hold = (direction, pressed) => act(async () => {
    clickEvents.dispatchEvent(new CustomEvent('hold', {detail:{direction, pressed}}));
  });
  await hold(1, true);
  await x.tick();
  await hold(1, false);
  await x.tick();
  assert.deepEqual(levels, [40,41,42]);
  await x.click('Pause');
  await x.click('Resume');
  assert.equal(levels.at(-1),42);
  await x.click('+1 gear');
  assert.equal(levels.at(-1),47);
  await hold(1, true);
  for (let n = 0; n < 55; n++) await x.tick();
  assert.equal(levels.at(-1),100);
  await hold(1, false);
  const top = levels.length;
  await hold(-1, true);
  for (let n = 0; n < 102; n++) await x.tick();
  await hold(-1, false);
  assert.deepEqual(levels.slice(top), Array.from({length:100}, (_, i) => 99-i));
  await hold(1, true);
  await hold(1, false);
  await x.tick();
  assert.equal(levels.at(-1), 1);
  x.close();
});
