import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { Decoder, Stream } from '@garmin/fitsdk';
import { createService } from '../service.mjs';
import { createHandler } from '../server.mjs';
const fit = await readFile(new URL('../fixtures/synthetic.fit', import.meta.url));
const response = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers });
async function setup(t, mock) {
  const directory = await mkdtemp(join(tmpdir(), 'strava-test-')); t.after(() => rm(directory, { recursive: true, force: true }));
  let clock = 1700000000000; const calls = [];
  const options = { directory, clientId: 'test', clientSecret: 'secret', redirectUri: 'http://localhost:8787/callback', now: () => clock,
    fetcher: async (url, opts) => { calls.push({ url, opts }); return mock?.(url, opts) ?? response({ access_token: 'access', refresh_token: 'rotated', expires_at: clock / 1000 + 7200, athlete: { id: 1 } }); } };
  const service = await createService(options);
  async function connect() { const url = new URL(await service.authorize()); await service.callback(new URLSearchParams({ state: url.searchParams.get('state'), code: 'code', scope: 'activity:write' })); }
  return { service, connect, options, calls, advance: ms => clock += ms, directory };
}
test('synthetic FIT has valid integrity and activity/session/timestamped records', () => {
  const decoder = new Decoder(Stream.fromBuffer(fit)); assert.equal(decoder.checkIntegrity(), true);
  const { messages, errors } = decoder.read(); assert.deepEqual(errors, []);
  assert.equal(messages.fileIdMesgs[0].type, 'activity'); assert.equal(messages.recordMesgs.length, 3);
  assert.equal(messages.sessionMesgs[0].sport, 'cycling'); assert.equal(messages.activityMesgs.length, 1);
  assert.ok(messages.recordMesgs.every(r => r.timestamp instanceof Date));
});
test('OAuth state, scope, replay and private storage', async t => {
  const x = await setup(t);
  await assert.rejects(x.service.callback(new URLSearchParams('state=bad')), /state/);
  const url = new URL(await x.service.authorize()); const params = new URLSearchParams({ state: url.searchParams.get('state'), code: 'c', scope: 'read' });
  await assert.rejects(x.service.callback(params), /permission/); await assert.rejects(x.service.callback(params), /state/);
  await x.connect(); assert.equal(x.service.status().connected, true);
  assert.equal((await stat(join(x.directory, 'state.json'))).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(x.service.status()).includes('rotated'));
});
test('refresh rotates before upload; async status and duplicates survive restart', async t => {
  let uploads = 0;
  const x = await setup(t, (url, opts) => {
    if (url.endsWith('/uploads')) { uploads++; assert.equal(opts.body.get('data_type'), 'fit'); return response({ id_str: '9007199254740993' }); }
    if (url.includes('/uploads/')) return response({ activity_id: 123 });
  });
  await x.connect(); x.advance(3700000);
  assert.equal((await x.service.upload('session-1', fit)).status, 'processing');
  assert.equal(x.calls.filter(c => c.url.endsWith('/token')).length, 2);
  assert.equal((await x.service.poll('session-1')).status, 'complete');
  const restarted = await createService(x.options);
  assert.equal((await restarted.upload('session-1', fit)).status, 'complete');
  assert.equal((await restarted.upload('different-id', fit)).status, 'complete'); assert.equal(uploads, 1);
  assert.equal(x.calls[1].opts.body.get('refresh_token'), 'rotated');
});

test('upload forwards optional Strava name and description', async t => {
  let uploads = 0;
  const x = await setup(t, (url, opts) => {
    if (url.endsWith('/uploads')) {
      uploads++;
      assert.equal(opts.body.get('name'), 'Over-under intervals');
      assert.equal(opts.body.get('description'), 'Big session — legs felt strong.');
      return response({ id: 99, activity_id: 123 });
    }
  });
  await x.connect();
  const out = await x.service.upload('meta-fixture', fit, true, { name: 'Over-under intervals', description: 'Big session — legs felt strong.' });
  assert.equal(out.status, 'complete');
  assert.equal(uploads, 1);
  // No metadata results in no extra fields being sent.
  const x2 = await setup(t, (url, opts) => { if (url.endsWith('/uploads')) { assert.equal(opts.body.get('name'), null); assert.equal(opts.body.get('description'), null); return response({ id: 1, activity_id: 1 }); } });
  await x2.connect();
  await x2.service.upload('plain-fixture', fit, true, {});
});
test('rate limits retain retry state and prevent repeat requests', async t => {
  const x = await setup(t, url => url.endsWith('/uploads') ? response({}, 429, { 'retry-after': '120' }) : undefined);
  await x.connect(); assert.equal((await x.service.upload('s', fit)).status, 'retryable');
  const count = x.calls.length; await assert.rejects(x.service.upload('s', fit), /rate limit/); assert.equal(x.calls.length, count);
  assert.ok(x.service.status().retryAt);
});
test('ambiguous upload and in-flight crash never silently reupload', async t => {
  const x = await setup(t, url => { if (url.endsWith('/uploads')) throw new Error('lost response'); });
  await x.connect(); assert.equal((await x.service.upload('s', fit)).status, 'uncertain');
  const count = x.calls.length; await x.service.upload('s', fit, true); assert.equal(x.calls.length, count);
  const path = join(x.directory, 'state.json'); const data = JSON.parse(await readFile(path)); data.uploads.s.status = 'submitting'; await writeFile(path, JSON.stringify(data));
  const restarted = await createService(x.options); assert.equal(restarted.status().uploads[0].status, 'uncertain');
});
test('disconnect revokes remotely and retains upload metadata', async t => {
  const x = await setup(t, url => url.endsWith('/uploads') ? response({ id: 1 }) : undefined);
  await x.connect(); await x.service.upload('s', fit); await x.service.disconnect();
  assert.equal(x.service.status().connected, false); assert.equal(x.service.status().uploads.length, 1);
  assert.ok(x.calls.some(c => c.url.endsWith('/revoke')));
});
test('HTTP host, origin and CSRF protections', async t => {
  const x = await setup(t); const server = http.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port; server.on('request', createHandler(x.service, { port })); const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(base + '/status')).status, 403);
  assert.equal((await fetch(base + '/status', { headers: { Origin: 'http://evil.example' } })).status, 403);
  const headers = { Origin: 'http://localhost:5173' };
  assert.equal((await fetch(base + '/authorize', { method: 'POST', headers })).status, 403);
  const status = await (await fetch(base + '/status', { headers })).json();
  assert.equal((await fetch(base + '/authorize', { method: 'POST', headers: { ...headers, 'X-Strava-CSRF': status.csrf } })).status, 200);
  const hostStatus = await new Promise((resolve, reject) => { const req = http.get(base + '/status', { headers: { ...headers, Host: 'evil.example' } }, res => { res.resume(); resolve(res.statusCode); }); req.on('error', reject); });
  assert.equal(hostStatus, 403);
});
test('expired OAuth state is rejected; concurrent submissions refresh once', async t => {
  let uploads = 0;
  const x = await setup(t, url => { if (url.endsWith('/uploads')) { uploads++; return response({ id: 2 }); } });
  const expired = new URL(await x.service.authorize()); x.advance(600001);
  await assert.rejects(x.service.callback(new URLSearchParams({ state: expired.searchParams.get('state'), code: 'c', scope: 'activity:write' })), /expired/);
  await x.connect(); x.advance(3700000);
  await Promise.all([x.service.upload('s', fit), x.service.upload('s', fit)]);
  assert.equal(uploads, 1); assert.equal(x.calls.filter(c => c.url.endsWith('/token')).length, 2);
  const changed = Buffer.from(fit); changed[20] ^= 1;
  await assert.rejects(x.service.upload('s', changed), /different FIT/);
});

test('only explicit retries resubmit definite failures; complete and uncertain stay deduplicated', async t => {
  let uploads=0;
  const x=await setup(t,url=>url.endsWith('/uploads') ? response(++uploads===1 ? {id:10,error:'Processing failed'} : {id:11,activity_id:123}) : undefined);
  await x.connect();assert.equal((await x.service.upload('retry-fixture',fit)).status,'failed');
  await x.service.upload('retry-fixture',fit);assert.equal(uploads,1);
  assert.equal((await x.service.upload('retry-fixture',fit,true)).status,'complete');assert.equal(uploads,2);
  await x.service.upload('retry-fixture',fit,true);await x.service.upload('alias',fit,true);assert.equal(uploads,2);
});

test('explicit HTTP rejection is retryable by the user, unlike an ambiguous server error', async t => {
  let attempts=0;const x=await setup(t,url=>url.endsWith('/uploads') ? response({},++attempts===1?422:500) : undefined);
  await x.connect();assert.equal((await x.service.upload('rejected',fit)).status,'failed');
  assert.equal((await x.service.upload('rejected',fit,true)).status,'uncertain');
  await x.service.upload('rejected',fit,true);assert.equal(attempts,2);
});

test('current revocation uses Basic auth and refresh token, accepts empty 200, then reconnects without losing history', async t => {
  const x=await setup(t,(url,opts)=>{
    if(url.endsWith('/uploads')) return response({id:1,activity_id:123});
    if(url.endsWith('/revoke')) {
      assert.equal(url,'https://www.strava.com/oauth/revoke');assert.equal(opts.method,'POST');
      assert.equal(opts.headers.Authorization,`Basic ${Buffer.from('test:secret').toString('base64')}`);
      assert.equal(opts.body.get('token'),'rotated');assert.equal(opts.body.get('token_type_hint'),'refresh_token');
      return new Response(null,{status:200});
    }
  });
  await x.connect();await x.service.upload('preserved',fit);const history=x.service.status().uploads;
  x.advance(86400000);const before=x.calls.filter(c=>c.url.endsWith('/token')).length;
  await x.service.disconnect();assert.equal(x.service.status().connected,false);
  assert.equal(x.calls.filter(c=>c.url.endsWith('/token')).length,before); // Revocation needs no refreshed access token.
  assert.deepEqual(x.service.status().uploads,history);
  const restarted=await createService(x.options);assert.equal(restarted.status().connected,false);
  await x.connect();assert.equal(x.service.status().connected,true);assert.deepEqual(x.service.status().uploads,history);
  assert.equal((await x.service.upload('preserved',fit)).status,'complete');
  assert.equal(x.calls.filter(c=>c.url.endsWith('/uploads')).length,1);
});
for (const failure of [401,403,429,500,'network']) {
  test(`revocation ${failure} retains credentials across restart for retry`, async t=>{
    let fail=true;
    const x=await setup(t,url=>{
      if(url.endsWith('/revoke')) {if(fail) {if(failure==='network')throw Error('network');return response({},failure);}return new Response(null,{status:200});}
    });
    await x.connect();
    await assert.rejects(x.service.disconnect(),e=>{assert.match(e.message,/Credentials retained; retry Disconnect/);assert.ok(!e.message.includes('rotated'));return true;});
    assert.equal(x.service.status().connected,true);
    const restarted=await createService(x.options);assert.equal(restarted.status().connected,true);
    fail=false;await restarted.disconnect();assert.equal(restarted.status().connected,false);
  });
}
test('authorization 403 supplies actionable guidance without leaking provider body or changing history',async t=>{
  let reject=false;
  const x=await setup(t,url=>reject&&url.endsWith('/token')?response({message:'private provider body'},403):undefined);
  await x.connect();const history=x.service.status().uploads;reject=true;
  await assert.rejects(x.connect(),e=>{assert.match(e.message,/connected-athlete capacity/);assert.ok(!e.message.includes('private provider body'));return true;});
  assert.equal(x.service.status().connected,true);assert.deepEqual(x.service.status().uploads,history);
});

test('OAuth callback confirms success without loading a second workout app',async()=>{
  let completed=false,code,headers,body;
  const handler=createHandler({callback:async()=>{completed=true;}},{origin:'http://localhost:5173',port:8787});
  await handler({headers:{host:'localhost:8787'},url:'/callback?code=test-only&state=test-only',method:'GET'},
    {setHeader(){},writeHead(c,h){code=c;headers=h;},end(value){body=value;}});
  assert.equal(completed,true);assert.equal(code,200);assert.equal(headers.Location,undefined);
  assert.match(body,/Strava connected/);assert.match(body,/original tab/);assert.ok(!body.includes('test-only'));assert.ok(!body.includes('<script'));
});
