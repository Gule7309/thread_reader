const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const {webcrypto} = require('node:crypto');
function fixture({enabled=true,failUpload=false,status=200}={}) {
  const data={driveSettings:{enabled},threadsArchive:{schemaVersion:1,posts:{S:{id:'S',rawText:'synthetic'}},reports:[]}};
  const calls=[];let exists=false,fail=failUpload,removed=0;
  const context=vm.createContext({TextEncoder,Uint8Array,crypto:webcrypto,AbortSignal,fetch:async(url,options={})=>{
    calls.push({url,options});
    if(url.includes('generateIds'))return {ok:true,json:async()=>({ids:['synthetic-id']})};
    if(options.method==='POST'){exists=true;return {ok:true,json:async()=>({id:'synthetic-id'})};}
    if(options.method==='PATCH') {if(fail){fail=false;throw new Error('network failure with secret-ish details');}return {ok:true,json:async()=>({id:'synthetic-id'})};}
    return {ok:exists&&status===200,status:exists?status:404,json:async()=>({id:'synthetic-id',ownedByMe:true,trashed:false})};
  },chrome:{storage:{local:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,structuredClone(data[k])])),set:async change=>Object.assign(data,structuredClone(change))},onChanged:{addListener:()=>{}}},
    runtime:{getManifest:()=>({oauth2:{client_id:'synthetic.apps.googleusercontent.com'}}),getURL:()=> 'chrome-extension://synthetic/',onStartup:{addListener:()=>{}},onInstalled:{addListener:()=>{}},onMessage:{addListener:()=>{}}},
    alarms:{onAlarm:{addListener:()=>{}},create:()=>{},get:async()=>null},identity:{getAuthToken:async()=>({token:'synthetic-token'}),removeCachedAuthToken:async()=>{removed++;}}}});
  vm.runInContext(fs.readFileSync('extension/drive.js','utf8'),context);
  return {context,data,calls,setExists:()=>{exists=true;data.driveSettings.fileId='synthetic-id';data.driveSettings.created=true;},removed:()=>removed,run:()=>vm.runInContext('sync(false)',context)};
}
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
