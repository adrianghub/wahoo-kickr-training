import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { UploadQueue } from '../src/strava/client.ts';
const fit = new Uint8Array(await readFile(new URL('../packages/strava-local/fixtures/synthetic.fit', import.meta.url)));
const interrupted = { schemaVersion: 1, id: 'test-id', name: 'Synthetic', startedAt: 1, endedAt: 2001, status: 'interrupted', elapsedMs: 2000, activeMs: 2000, ftpW: null, intervals: [], samples: [], events: [{ type: 'end', reason: 'interrupted', timestamp: 2001, elapsedMs: 2000, activeMs: 2000, sequence: 0 }] };
const session = { ...interrupted, status: 'completed', events: interrupted.events.map(event => ({...event, reason:'completed'})) };
function storage() { let items = []; return { load: async () => structuredClone(items), save: async value => { items = structuredClone(value); } }; }
test('auto defaults off; missing encoder preserves finalized partial activity across reload', async () => {
  const store = storage(); const client = { upload: () => assert.fail('must not upload fixture as user data') };
  const queue = new UploadQueue(store, client); assert.equal(queue.auto, false);
  await queue.finalized(session); assert.equal(queue.items[0].status, 'pending');
  await queue.retry(session.id); assert.equal(queue.items[0].status, 'encoder-unavailable');
  const restored = new UploadQueue(store, client); await restored.ready; assert.deepEqual(restored.items[0].session, session);
});
test('injected encoder supports automatic upload and status; duplicate events are idempotent', async () => {
  let calls = 0; const client = { upload: async (id, bytes) => { calls++; assert.equal(id, session.id); assert.deepEqual(bytes, fit); return { id, status: 'processing' }; }, poll: async id => ({ id, status: 'complete' }) };
  const queue = new UploadQueue(storage(), client, async s => { assert.equal(s.status, 'completed'); return fit; });
  queue.setAuto(true); await queue.finalized(session); assert.equal(queue.items[0].status, 'processing');
  await queue.retry(session.id); await queue.finalized(session); assert.equal(calls, 1); assert.equal(queue.items[0].status, 'complete');
});
test('encoding and HTTP failures preserve sessions; unfinished sessions are ignored', async () => {
  const queue = new UploadQueue(storage(), { upload: async () => { throw new Error('offline'); } }, async () => fit);
  await queue.finalized({ ...session, endedAt: null }); assert.equal(queue.items.length, 0);
  await queue.finalized(session); await queue.retry(session.id); assert.equal(queue.items[0].message, 'offline'); assert.deepEqual(queue.items[0].session, session);
});

test('completed payloads are released; corrupt and quota failures pause safely', async () => {
  const client = { upload: async id => ({ id, status: 'complete' }) };
  const queue = new UploadQueue(storage(), client, async () => fit);
  await queue.finalized(session); await queue.retry(session.id); assert.equal(queue.items[0].session, undefined);
  const corrupt = new UploadQueue({ load: async () => ({ broken: true }), save: async () => assert.fail('do not overwrite corrupt storage') }, client);
  await corrupt.ready; await corrupt.finalized(session); assert.match(corrupt.storageError, /corrupt/);
  let uploads = 0;
  const full = new UploadQueue({ load: async () => [], save: async () => { throw new Error('quota'); } }, { upload: async () => { uploads++; } }, async () => fit);
  full.setAuto(true); await full.finalized(session); await full.retry(session.id);
  assert.equal(uploads, 0); assert.equal(full.auto, false); assert.equal(full.items[0].session.id, session.id); assert.match(full.storageError, /persist/);
});
test('content duplicate polls canonical backend upload ID', async () => {
  const queue = new UploadQueue(storage(), { upload: async () => ({ id: 'original-id', status: 'processing' }), poll: async id => { assert.equal(id, 'original-id'); return { id, status: 'complete' }; } }, async () => fit);
  await queue.finalized(session); await queue.retry(session.id); await queue.retry(session.id);
  assert.equal(queue.items[0].status, 'complete');
});

test('auto-upload only applies to completed sessions, not stopped-early or free rides', async () => {
  let calls = 0;
  const client = { upload: async id => { calls++; return { id, status: 'complete' }; } };
  const queue = new UploadQueue(storage(), client, async () => fit);
  queue.setAuto(true);
  // Manually-ended (e.g. stopped-early workout or free ride) is queued but NOT auto-uploaded.
  await queue.finalized({ ...session, status: 'manually-ended', events: session.events.map(e => ({...e, reason: 'manually-ended'})) });
  assert.equal(queue.items[0].status, 'pending');
  assert.equal(calls, 0);
  // Explicit upload still works.
  await queue.uploadSession(session); assert.equal(calls, 1);
  // Completed auto-uploads.
  const q2 = new UploadQueue(storage(), client, async () => fit);
  q2.setAuto(true);
  await q2.finalized(session); assert.equal(q2.items[0].status, 'complete'); assert.equal(calls, 2);
});

test('automatic preference survives reload; interrupted sessions require explicit upload', async () => {
  const preferences = new Map(); const preference = {getItem:key=>preferences.get(key) ?? null,setItem:(key,value)=>preferences.set(key,value)};
  let calls=0; const client={upload:async id=>{calls++;return {id,status:'complete'};}};
  const store=storage(); const first=new UploadQueue(store,client,async()=>fit,()=>{},preference);
  assert.equal(first.auto,false); first.setAuto(true);
  const restored=new UploadQueue(store,client,async()=>fit,()=>{},preference);
  assert.equal(restored.auto,true); await restored.finalized(interrupted); assert.equal(calls,0);
  await restored.uploadSession(interrupted); assert.equal(calls,1);
  await restored.uploadSession(interrupted); assert.equal(calls,1);
  restored.setAuto(false); const off=new UploadQueue(store,client,async()=>fit,()=>{},preference); assert.equal(off.auto,false);
});
test('concurrent summary/history actions deduplicate; definite failures can be retried', async () => {
  let calls=0,release; const client={upload:async(id,bytes,retry)=>{assert.equal(retry,true);calls++;if(calls===1)await new Promise(resolve=>release=resolve);return {id,status:calls===1?'failed':'complete',message:calls===1?'Processing failed':undefined};}};
  const queue=new UploadQueue(storage(),client,async()=>fit);
  const first=queue.uploadSession(session); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(queue.isBusy(session.id),true); await queue.uploadSession(session); assert.equal(calls,1);
  release(); await first; assert.equal(queue.items[0].status,'failed');
  await queue.uploadSession(session); assert.equal(calls,2); assert.equal(queue.items[0].status,'complete');
  await queue.uploadSession(session); assert.equal(calls,2);
});
test('pause is ignored and uncertain submissions are never blindly retried', async () => {
  let calls=0;const queue=new UploadQueue(storage(),{upload:async id=>{calls++;return {id,status:'uncertain'};}},async()=>fit);
  queue.setAuto(true);await queue.finalized({...session,status:'paused',endedAt:null});assert.equal(calls,0);assert.equal(queue.items.length,0);
  await queue.finalized(session);await queue.uploadSession(session);assert.equal(calls,1);
});

test('deleting a recording removes pending payload but retains a deduplication tombstone across reload', async()=>{
  let calls=0; const store=storage();const client={upload:async id=>{calls++;return {id,status:'complete'};}};
  const queue=new UploadQueue(store,client,async()=>fit);await queue.finalized(session);await queue.discard(session.id);
  assert.equal(queue.items[0].status,'deleted');assert.equal(queue.items[0].session,undefined);
  const restored=new UploadQueue(store,client,async()=>fit);await restored.ready;restored.setAuto(true);
  await restored.finalized(session);await restored.uploadSession(session);assert.equal(calls,0);
});
test('failed deletion preserves pending payload and rejects while an upload is in flight', async()=>{
  let fail=false,release;
  const queue=new UploadQueue({load:async()=>[],save:async()=>{if(fail)throw Error('disk');}},{upload:async id=>{await new Promise(r=>release=r);return {id,status:'complete'};}},async()=>fit);
  await queue.finalized(session);fail=true;await assert.rejects(queue.discard(session.id),/Recording kept/);assert.deepEqual(queue.items[0].session,session);
  fail=false;const request=queue.retry(session.id);await new Promise(r=>setImmediate(r));
  await assert.rejects(queue.discard(session.id),/in progress/);release();await request;
});
