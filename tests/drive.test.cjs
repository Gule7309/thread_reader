const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const {webcrypto} = require('node:crypto');
function fixture({enabled=true,failUpload=false,status=200}={}) {
  const data={driveSettings:{enabled},threadsArchive:{schemaVersion:1,posts:{S:{id:'S',rawText:'synthetic'}},reports:[]}};
  const calls=[],alarms=new Map();let exists=false,fail=failUpload,removed=0,onChanged,onAlarm;
  const context=vm.createContext({TextEncoder,Uint8Array,crypto:webcrypto,AbortSignal,fetch:async(url,options={})=>{
    calls.push({url,options});
    if(url.includes('generateIds'))return {ok:true,json:async()=>({ids:['synthetic-id']})};
    if(options.method==='POST'){exists=true;return {ok:true,json:async()=>({id:'synthetic-id'})};}
    if(options.method==='PATCH') {if(fail){fail=false;throw new Error('network failure with secret-ish details');}return {ok:true,json:async()=>({id:'synthetic-id'})};}
    return {ok:exists&&status===200,status:exists?status:404,json:async()=>({id:'synthetic-id',ownedByMe:true,trashed:false})};
  },chrome:{storage:{local:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,structuredClone(data[k])])),set:async change=>Object.assign(data,structuredClone(change))},onChanged:{addListener:f=>onChanged=f}},
    runtime:{getManifest:()=>({oauth2:{client_id:'synthetic.apps.googleusercontent.com'}}),getURL:()=> 'chrome-extension://synthetic/',onStartup:{addListener:()=>{}},onInstalled:{addListener:()=>{}},onMessage:{addListener:()=>{}}},
    alarms:{onAlarm:{addListener:f=>onAlarm=f},create:(name,options)=>alarms.set(name,options),get:async name=>alarms.get(name)},identity:{getAuthToken:async()=>({token:'synthetic-token'}),removeCachedAuthToken:async()=>{removed++;}}}});
  vm.runInContext(fs.readFileSync('extension/drive.js','utf8'),context);
  return {context,data,calls,alarms,onChanged:(...args)=>onChanged(...args),onAlarm:(...args)=>onAlarm(...args),setExists:()=>{exists=true;data.driveSettings.fileId='synthetic-id';data.driveSettings.created=true;},removed:()=>removed,run:()=>vm.runInContext('sync(false)',context)};
}
test('new local posts schedule automatic upload and retain the local copy',async()=>{
  const f=fixture();await f.run();const id=f.data.driveSettings.fileId;
  f.data.threadsArchive.posts.NEW={id:'NEW',rawText:'new synthetic save'};
  f.onChanged({threadsArchive:{newValue:f.data.threadsArchive}},'local');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.alarms.get('drive-pending').delayInMinutes,1);
  f.onAlarm({name:'drive-pending'});
  for(let i=0;i<100&&f.calls.filter(c=>c.options.method==='PATCH').length<2;i++)await new Promise(resolve=>setImmediate(resolve));
  const patches=f.calls.filter(c=>c.options.method==='PATCH');assert.equal(patches.length,2);
  assert.equal(JSON.parse(patches[1].options.body).posts.length,2);
  assert.equal(f.data.driveSettings.fileId,id);assert.equal(f.data.threadsArchive.posts.NEW.rawText,'new synthetic save');
});
test('Drive disabled never authorizes or sends data',async()=>{
  const f=fixture({enabled:false});await f.run();assert.equal(f.calls.length,0);
});
test('Drive uploads JSON to fixed endpoint, keeps local data and skips unchanged archives',async()=>{
  const f=fixture();await f.run();assert(f.data.driveSettings.lastSuccessAt);assert.equal(f.data.threadsArchive.posts.S.rawText,'synthetic');
  const patch=f.calls.find(c=>c.options.method==='PATCH');const body=JSON.parse(patch.options.body);
  assert.equal(body.posts.length,1);assert.equal(body.coverageProven,false);assert(!patch.options.body.includes('synthetic-token'));
  assert(f.calls.every(c=>c.url.startsWith('https://www.googleapis.com/')));
  const count=f.calls.length;await f.run();assert.equal(f.calls.length,count);
});
test('Drive upload retry reuses persisted ID without creating duplicate files',async()=>{
  const f=fixture({failUpload:true});await f.run();assert(f.data.driveSettings.error);assert(!f.data.driveSettings.digest);assert.equal(f.data.driveSettings.fileId,'synthetic-id');
  assert(!f.data.driveSettings.error.includes('secret-ish'));await f.run();assert(f.data.driveSettings.lastSuccessAt);
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
});
test('Drive authorization failure clears cached token and retains unsynced local archive',async()=>{
  const f=fixture({status:401});f.setExists();await f.run();assert.equal(f.removed(),1);assert.equal(f.data.driveSettings.error,'Drive HTTP 401');assert(!f.calls.some(c=>c.options.method==='PATCH'));
});
test('Drive large archives fail closed without network requests',async()=>{
  const f=fixture();f.data.threadsArchive.posts.S.rawText='x'.repeat(6*1024*1024);await f.run();assert.equal(f.calls.length,0);assert(f.data.driveSettings.error.includes('5 MB'));
});
