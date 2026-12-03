import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const manifest=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url)));
const source=readFileSync(new URL('../scripts/sw-template.js',import.meta.url),'utf8').replace('__VERSION__','"test"').replace('__FILES__',JSON.stringify(['index.html','assets/app.js']));
function worker(){
 const events=new Map(),stored=[],deleted=[];
 const cache={addAll:async urls=>stored.push(...urls),match:async key=>`cached:${key}`};
 vm.runInNewContext(source,{URL,self:{location:{href:'https://example.test/coach/sw.js'},addEventListener:(n,fn)=>events.set(n,fn)},caches:{open:async()=>cache,keys:async()=>['kickr-shell-/coach/-old','unrelated-cache'],delete:async key=>deleted.push(key)},fetch:async()=>{throw Error('Unexpected network request');}});
 return {events,stored,deleted};
}
test('manifest includes valid local install icons and standalone scope',()=>{
 assert.equal(manifest.display,'standalone');assert.equal(manifest.scope,'./');
 for(const size of [192,512]){
  const icon=manifest.icons.find(i=>i.sizes===`${size}x${size}`);assert.ok(icon);
  const bytes=readFileSync(new URL('../public/'+icon.src,import.meta.url));assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);
 }
});
test('service worker caches only built shell and cleans only its own old caches',async()=>{
 const w=worker();let pending;w.events.get('install')({waitUntil:p=>pending=p});await pending;
 assert.deepEqual(w.stored,['https://example.test/coach/index.html','https://example.test/coach/assets/app.js']);
 w.events.get('activate')({waitUntil:p=>pending=p});await pending;assert.deepEqual(w.deleted,['kickr-shell-/coach/-old']);
});
test('offline navigation and assets work, API and OAuth requests bypass cache',async()=>{
 const w=worker();
 for(const [url,mode,method,expected] of [
  ['https://example.test/coach/','navigate','GET',true],
  ['https://example.test/coach/assets/app.js','cors','GET',true],
  ['http://localhost:8787/status','cors','GET',false],
  ['https://example.test/callback?code=private','navigate','GET',false],
  ['https://example.test/coach/?code=private','navigate','GET',false],
  ['https://example.test/coach/uploads/id','cors','POST',false]]){
   let response;w.events.get('fetch')({request:{url,mode,method},respondWith:p=>response=p});
   assert.equal(!!response,expected,url);if(response)assert.match(await response,/^cached:/);
  }
});
