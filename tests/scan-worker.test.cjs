const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function fixture(){
  const data={threadsArchive:{lastProgress:{running:true,runId:'synthetic-run',passes:[{ids:['A'],reason:'presumed-bottom'}]}}};
  const calls=[];let message,updated,removed;
  const context=vm.createContext({URL,Date,Set,chrome:{runtime:{id:'synthetic',getURL:()=> 'chrome-extension://synthetic/',onMessage:{addListener:f=>message=f}},
    storage:{local:{get:async keys=>Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,structuredClone(data[k])])),set:async d=>Object.assign(data,structuredClone(d)),remove:async k=>{delete data[k];}}},
    scripting:{executeScript:async d=>calls.push(['inject',d])},tabs:{reload:async id=>calls.push(['reload',id]),sendMessage:async(id,m)=>calls.push(['resume',id,m]),onUpdated:{addListener:f=>updated=f},onRemoved:{addListener:f=>removed=f}}}});
  vm.runInContext(fs.readFileSync('extension/scan-worker.js','utf8'),context);
  const send=(m,s)=>new Promise(resolve=>{if(message(m,s,resolve)!==true)resolve(null);});
  return {data,calls,send,updated,removed,context};
}
const sender={id:'synthetic',tab:{id:7},url:'https://www.threads.com/saved'};
test('reload checkpoint is durable and resumes only the authorized saved tab',async()=>{
  const f=fixture();assert.equal((await f.send({type:'scan-reload',runId:'synthetic-run'},sender)).ok,true);
  assert.equal(f.data.scanContinuation.tabId,7);assert.equal(f.calls[0][0],'reload');
  await vm.runInContext('resumeScan(8,{url:"https://www.threads.com/saved"})',f.context);assert.equal(f.calls.length,1);
  await vm.runInContext('resumeScan(7,{url:"https://www.threads.com/saved"})',f.context);
  assert.deepEqual(f.calls.map(x=>x[0]),['reload','inject','resume']);assert.equal(f.calls[2][2].runId,'synthetic-run');
});
test('wrong origin, forged run, expired checkpoint and cancellation cannot resume',async()=>{
  const f=fixture();assert.equal(await f.send({type:'scan-reload',runId:'synthetic-run'},{...sender,url:'https://evil.test/saved'}),null);
  assert.equal((await f.send({type:'scan-reload',runId:'wrong'},sender)).ok,false);assert.equal(f.calls.length,0);
  await f.send({type:'scan-reload',runId:'synthetic-run'},sender);f.data.scanContinuation.expiresAt=0;
  await vm.runInContext('resumeScan(7,{url:"https://www.threads.com/saved"})',f.context);assert(!f.data.scanContinuation);assert.equal(f.calls.length,1);
  await f.send({type:'scan-reload',runId:'synthetic-run'},sender);
  await f.send({type:'scan-cancel'},{id:'synthetic',url:'chrome-extension://synthetic/popup.html'});
  await vm.runInContext('resumeScan(7,{url:"https://www.threads.com/saved"})',f.context);assert.equal(f.calls.length,2);
});
