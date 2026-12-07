const {test} = require('node:test');
const assert = require('node:assert/strict');
const C = require('../extension/core.js');
const {scan} = require('../extension/scanner.js');
test('canonical links reject media, external hosts, malformed and insecure URLs', () => {
  assert.deepEqual(C.canonical('https://www.threads.net/@synthetic/post/ABC_1?x=2'), {id:'ABC_1',author:'synthetic',url:'https://www.threads.com/@synthetic/post/ABC_1'});
  for (const url of ['https://evil.test/@a/post/X','https://threads.com.evil.test/@a/post/X','http://threads.com/@a/post/X','/@a/post/X/media','/@a/post/X/extra','/not-a-post']) assert.equal(C.canonical(url), null);
});
test('authorization only permits exact HTTPS saved page', () => {
  assert(C.allowed('https://www.threads.com/saved?test=1'));
  for (const u of ['https://threads.com/saved','https://www.threads.com/saved/other','http://www.threads.com/saved','https://evil.test/saved']) assert(!C.allowed(u));
});
test('merge retains longest text, evidence, media and first observation', () => {
  const a = {id:'A',rawText:'long synthetic text',textCandidates:['long synthetic text'],mediaHints:['img'],flags:['possibly-truncated'],firstSeenAt:'first'};
  const b = {...a,rawText:'short',textCandidates:['short'],mediaHints:['video'],flags:[],firstSeenAt:'later',lastSeenAt:'last'};
  const m = C.merge(a,b);
  assert.equal(m.rawText,a.rawText); assert.equal(m.firstSeenAt,'first'); assert.equal(m.lastSeenAt,'last'); assert.equal(m.textCandidates.length,2); assert.equal(m.mediaHints.length,2); assert(m.flags.includes('possibly-truncated'));
});
test('coverage never proves completeness and reports directional missing IDs', () => {
  const p = ids => ({ids,reason:'presumed-bottom'});
  assert.equal(C.compare([p(['A']),p(['A'])]).status,'consistent-observations');
  assert.equal(C.compare([p(['A']),p(['A'])]).coverageProven,false);
  assert.deepEqual(C.compare([p(['A']),p(['B'])]).missingFromSecond,['A']);
  for (const passes of [[],[p([]),p([])],[p(['A'])],[p(['A']),{ids:['A'],reason:'stopped'}],[p(['A']),{ids:['A'],reason:'uncertain-bottom'}]]) assert.equal(C.compare(passes).status,'incomplete');
});
function adapter(overrides = {}) {
  let t = 0, top = 0;
  return {top:async()=>{top=0;},step:async()=>{top=100;},position:()=>({top,height:200,viewport:100}),capture:async()=>({posts:[{id:'A'}],uncertain:0}),save:async()=>{},finish:async()=>{},wait:async ms=>{t+=ms;},now:()=>t,stopped:()=>false,error:()=>null,loading:()=>false,...overrides};
}
test('scanner records bottom evidence for two passes', async () => {
  const passes = await scan(adapter(),{delay:10,bottomWait:20});
  assert.equal(passes.length,2); assert(passes.every(p=>p.bottomEvidence[0].stableMs>=20));
});
test('forward-only feed restarts before second pass and keeps observations independent', async () => {
  let tailOnly=false, checkpoint;
  const a=adapter({capture:async()=>({posts:(tailOnly?['tail']:['head','middle','tail']).map(id=>({id})),uncertain:0}),restart:async passes=>{tailOnly=true;checkpoint=structuredClone(passes);}});
  const first=await scan(a,{delay:10,bottomWait:20});
  assert.equal(first.length,1);assert.equal(checkpoint[0].ids.length,3);
  const second=await scan(adapter({capture:async()=>({posts:['head','middle','tail'].map(id=>({id})),uncertain:0})}),{initialPasses:checkpoint,delay:10,bottomWait:20});
  assert.equal(C.compare(second).status,'consistent-observations');
  const missing=await scan(adapter(),{initialPasses:checkpoint,delay:10,bottomWait:20});
  assert.equal(C.compare(missing).status,'incomplete');assert.deepEqual(missing[1].ids,['A']);
});
test('scroll restoration that prevents reaching top fails closed',async()=>{
  const passes=await scan(adapter({position:()=>({top:100,height:200,viewport:100})}),{delay:10,bottomWait:20});
  assert.equal(passes[0].reason,'top-not-reached');assert.equal(passes[0].ids.length,0);
});
test('stop, platform limit, empty DOM, loading and storage failure remain incomplete', async () => {
  for (const [overrides,reason] of [
    [{stopped:()=>true},'stopped'],[{error:()=> 'platform-limit-or-error'},'platform-limit-or-error'],
    [{capture:async()=>({posts:[],uncertain:1})},'uncertain-bottom'],
    [{loading:()=>true},'step-limit'],
    [{save:async()=>{throw Object.assign(new Error(),{code:'STORAGE'});}},'storage-error']
  ]) {
    const passes = await scan(adapter(overrides),{delay:10,bottomWait:20,maxSteps:10});
    assert.equal(passes[0].reason,reason); assert.equal(C.compare(passes).status,'incomplete');
  }
});
