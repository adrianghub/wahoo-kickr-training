import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {create, act} from 'react-test-renderer';
import {useScreenWakeLock} from '../src/utils/useScreenWakeLock.ts';

async function setup(request) {
  const events=new Map();const locks=[];let requests=0;let state;let renderer;
  globalThis.document={visibilityState:'visible',addEventListener:(n,fn)=>events.set(n,fn),removeEventListener:n=>events.delete(n)};
  const createLock=()=>{const listeners=[];const lock={released:false,release:async()=>{lock.released=true;listeners.forEach(fn=>fn());},addEventListener:(_,fn)=>listeners.push(fn)};locks.push(lock);return lock;};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{wakeLock:{request:async type=>{assert.equal(type,'screen');requests++;return request?request(createLock):createLock();}}}});
  function Harness({active}) {state=useScreenWakeLock(active);return null;}
  await act(async()=>{renderer=create(React.createElement(Harness,{active:true}));});
  return {locks,events,get state(){return state;},get requests(){return requests;},
    visible:async value=>act(async()=>{document.visibilityState=value;events.get('visibilitychange')?.();}),
    active:async value=>act(async()=>renderer.update(React.createElement(Harness,{active:value}))),
    close:async()=>act(async()=>renderer.unmount())};
}
test('wake lock is acquired for active workout and released on end and unmount',async()=>{
 const x=await setup();assert.equal(x.state.status,'on');assert.equal(x.requests,1);
 await x.active(false);assert.equal(x.locks[0].released,true);assert.equal(x.state.status,'off');
 await x.active(true);assert.equal(x.requests,2);await x.close();assert.equal(x.locks[1].released,true);assert.equal(x.events.size,0);
});
test('hidden tab releases and visible tab reacquires without duplicate requests',async()=>{
 const x=await setup();await x.visible('hidden');assert.equal(x.locks[0].released,true);
 await x.visible('visible');await x.visible('visible');assert.equal(x.requests,2);assert.equal(x.state.status,'on');await x.close();
});
test('user opt-out releases lock and prevents visibility reacquisition',async()=>{
 const x=await setup();await act(async()=>x.state.setEnabled(false));assert.equal(x.locks[0].released,true);
 await x.visible('hidden');await x.visible('visible');assert.equal(x.requests,1);await x.close();
});
test('denial and system release are reported without a retry loop',async()=>{
 let denied=true;const x=await setup(make=>{if(denied)throw Error('denied');return make();});
 assert.equal(x.state.status,'unavailable');assert.equal(x.requests,1);
 denied=false;await act(async()=>x.state.retry());assert.equal(x.state.status,'on');
 await act(async()=>x.locks[0].release());assert.equal(x.state.status,'released');assert.equal(x.requests,2);await x.close();
});
test('a request resolving after workout ends is immediately released',async()=>{
 let resolve;const x=await setup(make=>new Promise(r=>{resolve=()=>r(make());}));
 assert.equal(x.state.status,'pending');await x.active(false);await act(async()=>resolve());
 assert.equal(x.locks[0].released,true);assert.equal(x.state.status,'off');await x.close();
});
test('unsupported browser reports fallback without throwing',async()=>{
 const x=await setup();await x.active(false);Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
 await x.active(true);assert.equal(x.state.status,'unavailable');await x.close();
});
