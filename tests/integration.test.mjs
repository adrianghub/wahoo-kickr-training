import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UploadQueue } from '../src/strava/client.ts';
import { SessionWriter } from '../src/recording/storage.ts';
import { createService } from '../packages/strava-local/service.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Recorder, Telemetry, recoverInterrupted } from '../src/recording/recorder.ts';
import { exportWorkoutSession } from '../packages/fit-export/src/index.ts';
import { Decoder, Stream } from '../packages/fit-export/node_modules/@garmin/fitsdk/src/index.js';

for (const reason of ['completed', 'manually-ended', 'interrupted']) {
  test(`real recorder -> FIT with pauses, skip, stale data, delayed Stop: ${reason}`, async () => {
    let now = 0; const clock = { now: () => 1800000000000, monotonic: () => now += 0.125 };
    const telemetry = new Telemetry(clock);
    telemetry.trainer({power: 100, cadence: 90, speed: 18, distance: 1000});
    const recorder = new Recorder({id: 'integration-fixture', name: 'Integration fixture', ftpW: 200,
      intervals: [100,200].map(targetPowerW => ({label:'Step',plannedDurationMs:60000,targetPowerW}))}, telemetry, clock);
    now += 1000; recorder.sample();
    recorder.hold(); now += 5000; recorder.sample(); recorder.pause('user'); recorder.resume();
    now += 1000; recorder.interval(1,200,'skip');
    telemetry.trainer({power:0,cadence:0,speed:0,distance:1005}); recorder.sample();
    now += 4000; recorder.sample(); recorder.hold(); now += 3000;
    const session = reason === 'interrupted' ? recoverInterrupted(recorder.snapshot()) : recorder.finish(reason);
    const bytes = await exportWorkoutSession(session);
    const decoder = new Decoder(Stream.fromByteArray(bytes));
    assert.equal(decoder.checkIntegrity(),true);
    const decoded=decoder.read(); assert.deepEqual(decoded.errors,[]);
    assert.equal(decoded.messages.sessionMesgs[0].sport,'cycling');
    assert.ok(Math.abs(decoded.messages.sessionMesgs[0].totalTimerTime - session.activeMs/1000) < .002);
    assert.ok(session.activeMs < session.elapsedMs);
    assert.ok(session.samples.some(s=>s.powerW===null));
  });
}

test('durable recording -> FIT -> opted-in Strava queue, polling and restart deduplication', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'workout-flow-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  let uploads = 0;
  const service = await createService({directory, clientId:'fixture', clientSecret:'fixture', redirectUri:'http://localhost:8787/callback',
    fetcher: async (url, options) => {
      let data;
      if (url.endsWith('/uploads')) {
        uploads++;
        const bytes = new Uint8Array(await options.body.get('file').arrayBuffer());
        const decoder = new Decoder(Stream.fromByteArray(bytes));
        assert.equal(decoder.checkIntegrity(), true);
        assert.deepEqual(decoder.read().errors, []);
        data = {id:123};
      } else if (url.includes('/uploads/')) data = {activity_id:456};
      else data = {access_token:'fixture',refresh_token:'fixture',expires_at:Date.now()/1000+7200,athlete:{id:1}};
      return new Response(JSON.stringify(data),{status:200});
    }});
  const authorization = new URL(await service.authorize());
  await service.callback(new URLSearchParams({state:authorization.searchParams.get('state'), code:'fixture',scope:'activity:write'}));
  let savedQueue = [];
  const storage = {load:async()=>structuredClone(savedQueue), save:async items=>{savedQueue=structuredClone(items);}};
  const client = {upload:(id,bytes)=>service.upload(id,Buffer.from(bytes)),poll:id=>service.poll(id)};
  const queue = new UploadQueue(storage,client,exportWorkoutSession);
  let now=0; const clock={now:()=>1800000000000,monotonic:()=>now};
  const telemetry=new Telemetry(clock); telemetry.trainer({power:100,cadence:85,speed:18,distance:0});
  const recorder=new Recorder({id:'flow-fixture',name:'Synthetic flow',ftpW:200,intervals:[]},telemetry,clock);
  now=1000; recorder.sample(); now=2000;
  const session=recorder.finish('completed');
  let durable; let fail=true; let delivery=Promise.resolve();
  const writer=new SessionWriter({put:async value=>{if(fail) throw Error('disk unavailable');durable=structuredClone(value);},list:async()=>[]},
    value=>{assert.deepEqual(durable,value);delivery=queue.finalized(value);},()=>{});
  await writer.save(session); assert.equal(uploads,0); assert.equal(queue.items.length,0);
  fail=false; await writer.flush(); await delivery;
  assert.equal(uploads,0); assert.equal(queue.items[0].status,'pending');
  queue.setAuto(true); await queue.uploadSession(session);
  assert.equal(queue.items[0].status,'processing'); assert.equal(uploads,1);
  await queue.retry(session.id); assert.equal(queue.items[0].status,'complete');
  assert.equal(queue.items[0].session,undefined); assert.deepEqual(durable,session);
  const restored=new UploadQueue(storage,client,exportWorkoutSession); restored.setAuto(true);
  await restored.finalized(session); assert.equal(uploads,1);
});
