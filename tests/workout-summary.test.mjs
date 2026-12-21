import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {create,act} from 'react-test-renderer';
import {WorkoutSummary} from '../src/tiles/WorkoutSummary.tsx';
import {WorkoutHistoryTile} from '../src/tiles/WorkoutHistoryTile.tsx';
import {fixture} from '../packages/fit-export/test/fixtures.ts';

function button(renderer,label) { return renderer.root.findAllByType('button').find(b=>b.children.includes(label)); }
test('history selects all, confirms deletion and preserves selection on failure',async()=>{
  let confirmed=false,r;
  const calls=[];
  globalThis.window={confirm:()=>confirmed};
  const sessions=[fixture(),{...fixture(),id:'second'}];
  await act(async()=>{r=create(React.createElement(WorkoutHistoryTile,{sessions,error:null,retry(){},onDelete:async ids=>{calls.push(ids);throw Error('Storage unavailable');}}));});
  const boxes=()=>r.root.findAllByType('input');
  assert.equal(button(r,'Delete selected').props.disabled,true);
  await act(async()=>boxes()[0].props.onChange());
  await act(async()=>button(r,'Delete selected').props.onClick());
  assert.equal(calls.length,0);
  confirmed=true;
  await act(async()=>button(r,'Delete selected').props.onClick());
  assert.deepEqual(calls,[[sessions[0].id,'second']]);
  assert.match(JSON.stringify(r.toJSON()),/Storage unavailable/);
  assert.ok(boxes().every(box=>box.props.checked));
  await act(async()=>boxes()[1].props.onChange());
  await act(async()=>button(r,'Delete selected').props.onClick());
  assert.deepEqual(calls[1],['second']);
  await act(async()=>r.root.findAllByProps({className:'history-name'})[0].props.onClick());
  assert.ok(button(r,'Download FIT'));
  await act(async()=>r.unmount());
});

test('bulk ZIP preserves identically named FIT rides',async()=>{
  const {archiveRides}=await import('../src/tiles/WorkoutHistoryTile.tsx');
  const {unzipSync}=await import('fflate');
  const files=unzipSync(await archiveRides([fixture(),{...fixture(),id:'second'}]));
  assert.equal(Object.keys(files).length,2);
  for(const bytes of Object.values(files)) assert.equal(Buffer.from(bytes).toString('ascii',8,12),'.FIT');
});

test('reviewing a ride offers a single-click discard before upload or export', async () => {
  const session = { ...fixture(), awaitingReview: true };
  let discarded = 0, renderer;
  await act(async () => {
    renderer = create(React.createElement(WorkoutSummary, {session, onDismiss() {},
      onKeep: () => assert.fail('Unexpected save'), onDiscard: async () => { discarded++; }}));
  });
  assert.ok(button(renderer, 'Save only'));
  assert.equal(button(renderer, 'Upload to Strava'), undefined);
  await act(async () => button(renderer, 'Discard session').props.onClick());
  assert.equal(discarded, 1);
  await act(async () => renderer.unmount());
});

for (const blocked of [true, false]) {
  test('Save & share keeps the ride before downloading, blocked browser features: ' + blocked, async t => {
    const order = [];
    let renderer, filename, copied, destination;
    const tab = { location: { replace(url) { destination = url; } }, close() {} };
    globalThis.window = { open: () => blocked ? null : tab, setTimeout: fn => fn() };
    globalThis.document = { createElement: () => ({ click() { filename = this.download; order.push('download'); } }) };
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
      async writeText(value) { if (blocked) throw Error('denied'); copied = value; }
    }});
    t.after(() => {
      if (previous) Object.defineProperty(navigator, 'clipboard', previous);
      else delete navigator.clipboard;
      delete globalThis.document;
      delete globalThis.window;
    });
    const session = { ...fixture(), name: 'Test / ride', awaitingReview: true };
    await act(async () => { renderer = create(React.createElement(WorkoutSummary, {
      session, onKeep: async () => { order.push('save'); }, onDismiss() {}
    })); });
    await act(async () => button(renderer, 'Save & share to Strava').props.onClick());
    assert.deepEqual(order, ['save', 'download']);
    assert.match(filename, /_Test-ride_5s_140W\.fit$/);
    if (blocked) {
      assert.equal(renderer.root.findByType('a').props.href, 'https://www.strava.com/upload/select');
      assert.match(JSON.stringify(renderer.toJSON()), /140 W avg/);
    } else {
      assert.equal(destination, 'https://www.strava.com/upload/select');
      assert.match(copied, /140 W avg · 80 rpm avg · 130 bpm avg/);
    }
    await act(async () => renderer.unmount());
  });
}
