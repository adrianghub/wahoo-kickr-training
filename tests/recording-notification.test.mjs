import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { create, act } from 'react-test-renderer';
import { useWorkoutRecording } from '../src/recording/useWorkoutRecording.ts';
import { IndexedSessionStore } from '../src/recording/storage.ts';

test('finalized notification waits for persistence, survives retry and is not repeated', async t => {
  const oldPut = IndexedSessionStore.prototype.put, oldList = IndexedSessionStore.prototype.list;
  t.after(() => { IndexedSessionStore.prototype.put = oldPut; IndexedSessionStore.prototype.list = oldList; });
  const notifications = [], rows = new Map(); let fail = false;
  IndexedSessionStore.prototype.list = async () => [...rows.values()];
  IndexedSessionStore.prototype.put = async session => { if (fail) throw Error('quota'); rows.set(session.id, session); };
  globalThis.window = { setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: event => { notifications.push(event); } };
  const source = { onData: () => () => {}, onConnectionChange: () => () => {} };
  let hook, renderer;
  function Harness() { hook = useWorkoutRecording(source, source, 'Synthetic', 200); return null; }
  await act(async () => { renderer = create(React.createElement(Harness)); });
  await act(async () => hook.actions.start([{ label: 'One', watts: 100, minutes: 1 }]));
  assert.equal(notifications.length, 0); fail = true;
  await act(async () => hook.actions.finish('manually-ended'));
  assert.equal(hook.summary, null); assert.match(hook.error, /storage failed/); assert.equal(notifications.length, 0);
  await act(async () => hook.retry()); // Another failed retry must not replace the final snapshot with stale recovery.
  assert.equal(notifications.length, 0);
  fail = false; await act(async () => hook.retry());
  assert.equal(hook.error, null); assert.equal(notifications.length, 0);
  assert.equal(hook.sessions.length, 0); assert.equal(hook.summary.awaitingReview, true);
  await act(async () => renderer.unmount());
  await act(async () => { renderer = create(React.createElement(Harness)); });
  assert.equal(hook.summary.awaitingReview, true);
  await act(async () => hook.keep(hook.summary));
  assert.equal(notifications.length, 1);
  const event = notifications[0]; assert.equal(event.type, 'workout-session-finalized');
  assert.equal(event.detail.status, 'manually-ended'); assert.notEqual(event.detail.endedAt, null);
  assert.deepEqual(hook.summary, event.detail);
  await act(async () => hook.dismissSummary()); assert.equal(hook.summary, null);
  assert.deepEqual(rows.get(event.detail.id), event.detail); assert.equal(hook.sessions.length, 1);
  await act(async () => hook.retry()); assert.equal(notifications.length, 1);
  await act(async () => renderer.unmount());
});

for (const reason of ['completed','manually-ended','interrupted']) {
  test(`summary is durable and pause never finalizes: ${reason}`, async t => {
    const oldPut=IndexedSessionStore.prototype.put,oldList=IndexedSessionStore.prototype.list;
    t.after(()=>{IndexedSessionStore.prototype.put=oldPut;IndexedSessionStore.prototype.list=oldList;});
    const rows=new Map(),events=[];
    IndexedSessionStore.prototype.list=async()=>[];
    IndexedSessionStore.prototype.put=async session=>{rows.set(session.id,structuredClone(session));};
    globalThis.window={setInterval:()=>1,clearInterval(){},addEventListener(){},removeEventListener(){},dispatchEvent:event=>events.push(event)};
    const source={onData:()=>()=>{},onConnectionChange:()=>()=>{}};let hook,renderer;
    function Harness(){hook=useWorkoutRecording(source,source,'Fixture',200);return null;}
    await act(async()=>{renderer=create(React.createElement(Harness));});
    await act(async()=>hook.actions.start([{label:'One',watts:100,minutes:1}]));
    await act(async()=>hook.actions.pause());assert.equal(events.length,0);assert.equal(hook.summary,null);
    assert.equal([...rows.values()][0].endedAt,null);
    await act(async()=>reason==='interrupted'?hook.actions.interrupt('disconnect'):hook.actions.finish(reason));
    assert.equal(events.length,0);assert.equal(hook.sessions.length,0);
    assert.equal(hook.summary.status,reason);
    await act(async()=>hook.keep(hook.summary));
    assert.equal(events.length,1);assert.equal(hook.sessions[0].status,reason);
    assert.equal(hook.summary?.status ?? null,reason);
    assert.deepEqual(rows.get(events[0].detail.id),events[0].detail);
    await act(async()=>renderer.unmount());
  });
}

test('recording deletion waits for durable storage and preserves UI on failure',async t=>{
  const old={put:IndexedSessionStore.prototype.put,list:IndexedSessionStore.prototype.list,delete:IndexedSessionStore.prototype.delete};
  t.after(()=>Object.assign(IndexedSessionStore.prototype,old));
  const rows=new Map();let fail=true;
  IndexedSessionStore.prototype.put=async session=>rows.set(session.id,session);
  IndexedSessionStore.prototype.list=async()=>[];
  IndexedSessionStore.prototype.delete=async id=>{if(fail)throw Error('delete failed');rows.delete(id);};
  globalThis.window={setInterval:()=>1,clearInterval(){},addEventListener(){},removeEventListener(){},dispatchEvent(){}};
  const source={onData:()=>()=>{},onConnectionChange:()=>()=>{}};let hook,renderer;
  function Harness(){hook=useWorkoutRecording(source,source,'Synthetic',200);return null;}
  await act(async()=>{renderer=create(React.createElement(Harness));});
  await act(async()=>hook.actions.start([{label:'One',watts:100,minutes:1}]));
  const id=[...rows.keys()][0];await assert.rejects(hook.remove(id),/active workout/);
  await act(async()=>hook.actions.finish('completed'));
  await act(async()=>assert.rejects(hook.remove(id),/delete failed/));assert.equal(hook.sessions.length,0);assert.ok(hook.summary);
  fail=false;await act(async()=>hook.remove(id));assert.equal(rows.size,0);assert.equal(hook.sessions.length,0);assert.equal(hook.summary,null);
  await act(async()=>renderer.unmount());
});
