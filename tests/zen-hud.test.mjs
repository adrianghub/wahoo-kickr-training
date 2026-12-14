import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { create, act } from 'react-test-renderer';
import { CurrentTrainingTile } from '../src/tiles/CurrentTrainingTile.tsx';
import { FreeRideKind } from '../src/utils/types.ts';
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function setup(seconds = 10, overrides = {}, suppliedSteps, sensors = {}, fullscreen = false) {
  const timers = new Map(); const keys = new Set(); const connections = new Set(); let next = 0;
  globalThis.window = {
    setInterval: fn => { timers.set(++next, fn); return next; }, clearInterval: id => timers.delete(id),
    addEventListener: (_, fn) => keys.add(fn), removeEventListener: (_, fn) => keys.delete(fn)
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
    key: key => keys.forEach(fn => fn({ key, code: key, preventDefault() {} })),
    close: () => act(() => renderer.unmount())
  };
}

test('switching Standard / Zen preserves the single timer and sends no extra commands', async () => {
  const x = await setup();
  assert.equal(x.renderer.root.findByProps({'aria-pressed': true}).children[0], 'Zen');
  await x.tick(); await x.click('Standard'); await x.tick(); await x.click('Zen');
  assert.deepEqual(x.calls, ['start', 100]); assert.equal(x.timers.size, 1);
  assert.match(JSON.stringify(x.renderer.toJSON()), /00:08/); x.close();
});
test('Zen shows measured zeros and missing readings without substituting target', async () => {
  const x = await setup(10, {}, undefined, {power: 0, cadence: null, heartRate: 140, heartRateConnected: false});
  await x.click('Zen');
  const metrics = x.renderer.root.findByProps({className: 'zen-metrics'});
  assert.deepEqual(metrics.findByProps({className: 'zen-power'}).findByType('strong').children.slice(0,1), ['0']);
  assert.equal(metrics.findAllByType('strong')[3].children[0], '—');
  assert.equal(metrics.findAllByType('strong')[4].children[0], '—'); x.close();
});
test('Zen controls and existing keyboard shortcuts share acknowledged trainer actions', async () => {
  const x = await setup(); await x.click('Zen'); await x.click('+5 W');
  await act(async () => x.key('ArrowUp')); assert.equal(x.calls.at(-1),110);
  await x.click('Pause'); assert.equal(x.mode(),'paused'); await x.click('−5 W');
  assert.equal(x.calls.at(-1),'pause');
  await act(async () => x.key('Space')); assert.equal(x.mode(),'running'); assert.equal(x.calls.at(-1),105);
  await x.click('Stop session'); assert.equal(x.calls.at(-1),'stop'); assert.equal(x.timers.size,0); x.close();
});
test('Zen interval countdown advances with the existing timer and skip shortcut', async () => {
  const steps=[100,150,200].map((watts,i)=>({id:String(i),label:`Interval ${i+1}`,index:i+1,total:3,minutes:0,seconds:2,watts}));
  const x=await setup(2,{},steps); await x.click('Zen'); await x.tick(); await x.tick();
  assert.match(JSON.stringify(x.renderer.root.findByProps({className:'zen-intervals'}).children.map(c=>c.findAllByType('strong').map(s=>s.children))), /Interval 2.*Interval 3/);
  await act(async()=>x.key('n')); assert.deepEqual(x.calls,['start',100,150,200]); x.close();
});
test('Escape stops the session', async () => {
  const x = await setup();
  await act(async () => x.key('Escape'));
  assert.equal(x.calls.at(-1), 'stop');
  assert.equal(x.mode(), 'idle');
  assert.equal(x.timers.size, 0);
  x.close();
});

test('Zen leaves Stop available and reports failed pause and unknown trainer state', async () => {
  const x=await setup(10,{pause:async()=>{throw Error('Rejected pause');}}); await x.click('Zen'); await x.click('Pause');
  assert.equal(x.mode(),'unknown'); assert.match(JSON.stringify(x.renderer.toJSON()),/Rejected pause/);
  assert.match(JSON.stringify(x.renderer.toJSON()),/Trainer state unknown/);
  assert.equal(x.renderer.root.findAllByType('button').find(b=>b.children.includes('Stop session')).props.disabled,false);
  await x.click('Stop session'); assert.equal(x.calls.at(-1),'stop'); x.close();
});
test('fullscreen changes and denial affect presentation only', async () => {
  // Zen is default and auto-enters fullscreen when fullscreen is available.
  const x=await setup(10,{},undefined,{},true);
  assert.equal(document.fullscreenElement,x.node);
  await x.click('Exit fullscreen'); assert.equal(document.fullscreenElement,null);
  await x.click('Fullscreen'); assert.equal(document.fullscreenElement,x.node);
  await x.click('Exit fullscreen');
  x.node.requestFullscreen=async()=>{throw Error('Denied');};
  await x.click('Fullscreen');
  assert.match(JSON.stringify(x.renderer.toJSON()),/Fullscreen unavailable/);
  assert.deepEqual(x.calls,['start',100]);
  await x.click('Pause'); assert.equal(x.mode(),'paused'); x.close();
});
test('unsupported fullscreen is omitted while workout controls remain available', async()=>{
  const x=await setup(); assert.equal(x.renderer.root.findAllByType('button').some(b=>b.children.includes('Fullscreen')),false); await x.click('Stop session'); x.close();
});



test('natural completion leaves Zen and fullscreen so the existing summary is not hidden', async()=>{
  const x=await setup(1,{},undefined,{},true); await x.tick();
  assert.equal(x.mode(),'finished'); assert.equal(document.fullscreenElement,null);
  assert.equal(x.renderer.root.findByProps({'aria-pressed':true}).children[0],'Standard');
  assert.deepEqual(x.calls,['start',100,'stop']); x.close();
});

test('FTP20 free ride variant labels resistance session and records', async()=>{
  const resistanceCalls=[];
  const connections=new Set();
  const trainer={...{
    startOrResume:async()=>{}, setTargetPower:async()=>{}, pause:async()=>{}, stop:async()=>{},
    onConnectionChange:fn=>{connections.add(fn);return()=>connections.delete(fn);}
  },setTargetResistance:async l=>resistanceCalls.push(l)};
  const timers=new Map();const keys=new Set();let next=0;
  globalThis.window={setInterval:fn=>{timers.set(++next,fn);return next;},clearInterval:id=>timers.delete(id),addEventListener:(_,fn)=>keys.add(fn),removeEventListener:(_,fn)=>keys.delete(fn)};
  const events=[];const recording=Object.fromEntries(['start','pause','stopping','resume','interval','target','finish','interrupt'].map(n=>[n,(...a)=>events.push([n,...a])]));
  let renderer;let modeState=null;
  function Harness(){
    const [state,setMode]=React.useState('running');modeState=state;
    return React.createElement(CurrentTrainingTile,{recording,trainer,mode:state,setMode,steps:undefined,power:null,cadence:null,heartRate:null,heartRateConnected:false,freeRide:true,freeRideKind:FreeRideKind.FTP20,initialResistance:40});
  }
  await act(async()=>{renderer=create(React.createElement(Harness));});
  assert.deepEqual(resistanceCalls,[40]);
  assert.match(JSON.stringify(renderer.toJSON()),/FTP test \(20min\)/);
  const stopBtn=renderer.root.findAllByType('button').find(b=>b.children.includes('Stop session'));
  assert.ok(stopBtn); await act(async()=>stopBtn.props.onClick());
  assert.equal(events.at(-1)[0],'finish');
  await act(()=>renderer.unmount());
});

test('free ride starts open-ended with resistance control and records on stop', async()=>{
  const resistanceCalls=[];
  const trainer={...{
    startOrResume:async()=>{}, setTargetPower:async()=>{}, pause:async()=>{}, stop:async()=>{},
    onConnectionChange:fn=>{connections.add(fn);return()=>connections.delete(fn);}
  },setTargetResistance:async l=>resistanceCalls.push(l)};
  const timers=new Map();const keys=new Set();const connections=new Set();let next=0;let modeState;
  globalThis.window={setInterval:fn=>{timers.set(++next,fn);return next;},clearInterval:id=>timers.delete(id),addEventListener:(_,fn)=>keys.add(fn),removeEventListener:(_,fn)=>keys.delete(fn)};
  const events=[];const recording=Object.fromEntries(['start','pause','stopping','resume','interval','target','finish','interrupt'].map(n=>[n,(...a)=>events.push([n,...a])]));
  function Harness(){
    const [state,setMode]=React.useState('running');modeState=state;setModeRef.current=setMode;
    return React.createElement(CurrentTrainingTile,{recording,trainer,mode:state,setMode,steps:undefined,power:null,cadence:null,heartRate:null,heartRateConnected:false,freeRide:true,initialResistance:40});
  }
  const setModeRef={current:null};
  let renderer;
  await act(async()=>{renderer=create(React.createElement(Harness));});
  assert.deepEqual(resistanceCalls,[40]); // initial resistance sent at start
  assert.equal(events[0][0],'start');
  // Click "Raise ＞" to increase resistance (zen default shows +/-; use zen + button).
  const plus=renderer.root.findAllByType('button').find(b=>b.children.includes('+'));
  assert.ok(plus); await act(async()=>plus.props.onClick());
  assert.equal(resistanceCalls.at(-1),45);
  // Stop records as an open-ended session.
  const stopBtn=renderer.root.findAllByType('button').find(b=>b.children.includes('Stop session'));
  assert.ok(stopBtn); await act(async()=>stopBtn.props.onClick());
  assert.equal(events.at(-1)[0],'finish');
  await act(()=>renderer.unmount());
});

test('Click HUD Toggle and keyboard Z switch the view without changing workout state', async () => {
  const clickEvents = new EventTarget();
  const x = await setup(10, {}, undefined, {clickEvents});
  const view = () => x.renderer.root.findByProps({'aria-pressed': true}).children[0];
  await act(async () => clickEvents.dispatchEvent(new CustomEvent('action', {detail: 0x44})));
  assert.equal(view(), 'Standard');
  await act(async () => x.key('z'));
  assert.equal(view(), 'Zen');
  assert.deepEqual(x.calls, ['start', 100]);
  x.close();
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
    assert.deepEqual(resistance, [50, 55]);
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

test('Just ride displays only the latest Click action, even when an older shift finishes later', async () => {
  const clickEvents = new EventTarget();
  const shift = deferred();
  const trainer = {setTargetResistance: level => level === 50 ? Promise.resolve() : shift.promise};
  const x = await setup(10, trainer, undefined, {freeRide: true, freeRideKind: FreeRideKind.JUST_RIDE, clickEvents});
  const press = id => act(async () => clickEvents.dispatchEvent(new CustomEvent('action', {detail: id})));
  const line = () => x.renderer.root.findByProps({className: 'ride-input-feedback'}).children.join('');
  await press(1); assert.match(line(), /Shift Up · Adjusting/);
  await press(0x32); await act(async () => shift.resolve());
  assert.equal(line(), 'Skip Interval · No intervals in Just ride');
  await press(1); assert.equal(line(), 'Shift Up · Resistance 60%');
  await press(0x33); assert.equal(line(), 'Pause · Ride paused');
  await press(2); assert.equal(line(), 'Shift Down · 55% on resume');
  await press(0x44); assert.equal(line(), 'HUD Toggle · View toggled');
  await press(0x34); assert.equal(line(), 'Resume · Ride resumed');
  x.close();
});
