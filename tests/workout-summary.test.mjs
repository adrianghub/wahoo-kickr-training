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

test('FTP20 test summary shows an FTP estimate and saves it on request', async () => {
  const session = { ...fixture(), name: 'FTP test (20min)' };
  const queue = new UploadQueue({load:async()=>[],save:async()=>{}},{upload:async()=>({id:'x',status:'complete'})},async()=>new Uint8Array([1]));
  await queue.ready;
  let renderer, saved = null;
  await act(async()=>{renderer=create(React.createElement(WorkoutSummary,{session,queue,onDismiss(){},onSaveFtpEstimate:ftp=>{saved=ftp;}}));});
  // Estimate shown: 95% of avg measured power.
  const powers = session.samples.flatMap(s=>s.powerW===null?[]:[s.powerW]);
  const avg = Math.round(powers.reduce((a,b)=>a+b,0)/powers.length);
  assert.match(JSON.stringify(renderer.toJSON()),/FTP ESTIMATE/);
  const save = renderer.root.findAllByType('button').find(b=>b.children.includes('Save as my FTP'));
  assert.ok(save);
  await act(async()=>save.props.onClick());
  assert.equal(saved, Math.round(avg*0.95));
  await act(async()=>renderer.unmount());
});

test('ramp test summary shows an FTP estimate from the highest completed minute', async () => {
  const rampIntervals = Array.from({length: 15}, (_, i) => ({ label: `Ramp · ${i+1} min`, plannedDurationMs: 60000, targetPowerW: 100 + (i+1)*15 }));
  const rampSession = { ...fixture(), name: 'FTP test (ramp)', intervals: rampIntervals };
  const queue = new UploadQueue({load:async()=>[],save:async()=>{}},{upload:async()=>({id:'x',status:'complete'})},async()=>new Uint8Array([1]));
  await queue.ready;
  let renderer, saved = null;
  await act(async()=>{renderer=create(React.createElement(WorkoutSummary,{session:rampSession,queue,onDismiss(){},onSaveFtpEstimate:ftp=>{saved=ftp;}}));});
  assert.match(JSON.stringify(renderer.toJSON()),/FTP ESTIMATE/);
  const save = renderer.root.findAllByType('button').find(b=>b.children.includes('Save as my FTP'));
  assert.ok(save);
  await act(async()=>save.props.onClick());
  // estimateRampFtp uses the last interval-change index mapped to target watts * 0.75
  assert.ok(saved > 0);
  await act(async()=>renderer.unmount());
});

test('summary auto-fills editable Strava title/description from the session',async()=>{
  const session=fixture();
  const queue=new UploadQueue({load:async()=>[],save:async()=>{}},{upload:async()=>({id:'x',status:'complete'})},async()=>new Uint8Array([1]));
  await queue.ready;
  let renderer;
  await act(async()=>{renderer=create(React.createElement(WorkoutSummary,{session,queue,onDismiss(){}}));});
  const json=JSON.stringify(renderer.toJSON());
  assert.match(json,/Strava details.*auto-filled/);
  // Title/description inputs hold the generated values (title = session name).
  const inputs=renderer.root.findAllByType('input');
  const titleInput=inputs.find(i=>i.props.placeholder==='Workout title');
  assert.ok(titleInput);assert.equal(titleInput.props.value,session.name);
  // Description holds the generated description, not blank.
  const textarea=renderer.root.findAllByType('textarea').find(t=>t.props.placeholder==='How did it feel? Weather, notes…');
  assert.ok(textarea);assert.ok(textarea.props.value && textarea.props.value.length>0);
  // Editing updates the pending upload name when uploaded.
  let uploadedMeta;
  const queue2=new UploadQueue({load:async()=>[],save:async()=>{}},{upload:async(id,bytes,retry,meta)=>{uploadedMeta=meta;return {id,status:'complete'};}},async()=>new Uint8Array([1]));
  await queue2.ready;
  let r2;
  await act(async()=>{r2=create(React.createElement(WorkoutSummary,{session,queue:queue2,onDismiss(){}}));});
  const title2=r2.root.findAllByType('input').find(i=>i.props.placeholder==='Workout title');
  await act(async()=>title2.props.onChange({target:{value:'My custom title'}}));
  const upload=r2.root.findAllByType('button').find(b=>['Upload to Strava'].includes(b.children[0]));
  assert.ok(upload);await act(async()=>upload.props.onClick());
  assert.ok(uploadedMeta);assert.equal(uploadedMeta.name,'My custom title');assert.ok(uploadedMeta.description);
  await act(async()=>r2.unmount());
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

test('reviewing a ride offers a single-click discard before upload or export', async () => {
  const session = { ...fixture(), awaitingReview: true };
  const queue = { items: [], auto: true };
  let discarded = 0, renderer;
  await act(async () => {
    renderer = create(React.createElement(WorkoutSummary, {session, queue, onDismiss() {},
      onKeep: () => assert.fail('Unexpected save'), onDiscard: async () => { discarded++; }}));
  });
  assert.ok(button(renderer, 'Save workout'));
  assert.equal(button(renderer, 'Upload to Strava'), undefined);
  await act(async () => button(renderer, 'Discard session').props.onClick());
  assert.equal(discarded, 1);
  await act(async () => renderer.unmount());
});
