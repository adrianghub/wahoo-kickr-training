import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {create,act} from 'react-test-renderer';
import {WorkoutSummary} from '../src/tiles/WorkoutSummary.tsx';
import {WorkoutHistoryTile} from '../src/tiles/WorkoutHistoryTile.tsx';
import {UploadQueue} from '../src/strava/client.ts';
import {fixture} from '../packages/fit-export/test/fixtures.ts';

function button(renderer,label) { return renderer.root.findAllByType('button').find(b=>b.children.includes(label)); }
test('completion and history share upload status, FIT download and retry; dismiss preserves recording',async t=>{
  const session=fixture();let renderer,dismissed=false,calls=0,downloaded=false;
  const oldDocument=globalThis.document,oldWindow=globalThis.window;
  t.after(()=>{globalThis.document=oldDocument;globalThis.window=oldWindow;});
  globalThis.document={createElement:()=>({click(){downloaded=true;}})};
  globalThis.window={setTimeout:fn=>fn()};
  const queue=new UploadQueue({load:async()=>[],save:async()=>{}},{upload:async id=>{calls++;if(calls===1)throw Error('offline');return {id,status:'complete'};}},async()=>new Uint8Array([1]));
  await queue.ready;
  const render=()=>React.createElement(WorkoutSummary,{session,queue,onDismiss:()=>dismissed=true});
  await act(async()=>{renderer=create(render());});
  assert.ok(button(renderer,'Upload to Strava'));assert.ok(button(renderer,'Download FIT'));
  assert.match(JSON.stringify(renderer.toJSON()),/140 W/); // Missing sample omitted, measured zero retained.
  await act(async()=>button(renderer,'Download FIT').props.onClick());assert.equal(downloaded,true);
  await act(async()=>button(renderer,'Upload to Strava').props.onClick());
  await act(async()=>renderer.update(render()));assert.ok(button(renderer,'Retry Strava upload'));
  await act(async()=>button(renderer,'Retry Strava upload').props.onClick());
  await act(async()=>renderer.update(render()));assert.match(JSON.stringify(renderer.toJSON()),/Uploaded to Strava/);
  assert.equal(button(renderer,'Upload to Strava'),undefined);assert.ok(button(renderer,'Download FIT'));
  await act(async()=>button(renderer,'Done').props.onClick());assert.equal(dismissed,true);assert.equal(session.samples.length,6);
  await act(async()=>renderer.update(React.createElement(WorkoutHistoryTile,{sessions:[session],queue,error:null,retry(){}})));
  assert.match(JSON.stringify(renderer.toJSON()),/Uploaded to Strava/);assert.equal(calls,2);
  await act(async()=>renderer.unmount());
});
test('interrupted history provides manual upload even with automatic preference enabled',async()=>{
  const session=fixture('interrupted');let calls=0,renderer;
  const queue=new UploadQueue({load:async()=>[],save:async()=>{}},{upload:async id=>{calls++;return {id,status:'processing'};}},async()=>new Uint8Array([1]));
  queue.setAuto(true);await queue.finalized(session);assert.equal(calls,0);
  await act(async()=>{renderer=create(React.createElement(WorkoutHistoryTile,{sessions:[session],queue,error:null,retry(){}}));});
  await act(async()=>button(renderer,'Upload to Strava').props.onClick());assert.equal(calls,1);
  await act(async()=>renderer.unmount());
});

test('history deletion requires confirmation and reports failures without hiding the recording',async()=>{
  let confirmed=false,calls=0,r;
  globalThis.window={confirm:()=>confirmed};
  const session=fixture();const queue=new UploadQueue({load:async()=>[],save:async()=>{}},{},async()=>new Uint8Array([1]));await queue.ready;
  await act(async()=>{r=create(React.createElement(WorkoutHistoryTile,{sessions:[session],queue,error:null,retry(){},onDelete:async()=>{calls++;throw Error('Storage unavailable');}}));});
  await act(async()=>button(r,'Delete recording').props.onClick());assert.equal(calls,0);
  const deletion=button(r,'Delete recording');
  assert.equal(deletion.parent.type,'article'); // Available outside the collapsed details.
  confirmed=true;await act(async()=>button(r,'Delete recording').props.onClick());assert.equal(calls,1);
  assert.match(JSON.stringify(r.toJSON()),/Storage unavailable/);assert.ok(button(r,'Download FIT'));assert.ok(button(r,'Delete recording'));
  await act(async()=>r.unmount());
});
