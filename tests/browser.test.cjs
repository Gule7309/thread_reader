const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('@playwright/test');
const extension = path.resolve('extension');
async function launch() {
  return chromium.launchPersistentContext('', {channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
}
async function extensionId(context) {
  const page = await context.newPage();
  await page.goto('chrome://extensions');
  const infos = await page.evaluate(() => new Promise(resolve => chrome.developerPrivate.getExtensionsInfo({includeDisabled:true,includeTerminated:true},resolve)));
  await page.close();
  const info = infos.find(i=>i.name==='Threads 收藏本機封存');
  assert(info, 'production extension is registered');
  assert.equal(info.state,'ENABLED');
  assert.equal(info.manifestErrors.length,0);
  return info.id;
}
test('production MV3 loads, popup renders, local JSON exports and survives reopening', {timeout:30000}, async () => {
  const context = await launch();
  try {
    const id = await extensionId(context);
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/popup.html`);
    const sourceManifest=JSON.parse(require('node:fs').readFileSync(path.join(extension,'manifest.json'),'utf8'));
    assert.equal(await page.evaluate(()=>Boolean(chrome.runtime.getManifest().oauth2?.client_id)),Boolean(sourceManifest.oauth2?.client_id),'Loaded OAuth configuration must match source manifest');
    assert((await page.locator('#configStatus').textContent()).includes(`版本 ${sourceManifest.version}`));
    assert.equal(await page.locator('h1').textContent(),'Threads 收藏封存');
    await page.evaluate(()=> chrome.storage.local.set({threadsArchive:{schemaVersion:1,posts:{SYNTH:{id:'SYNTH',rawText:'synthetic only'}},reports:[],lastProgress:{running:true,passes:[]}}}));
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('中斷'));
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#export').click();
    const download = await downloadPromise;
    const stream = await download.createReadStream();
    const chunks=[]; for await (const chunk of stream) chunks.push(chunk);
    const data = JSON.parse(Buffer.concat(chunks).toString());
    assert.equal(data.schemaVersion,1); assert.equal(data.posts[0].id,'SYNTH'); assert.equal(data.coverageProven,false);
  } finally { await context.close(); }
});
const row = (id, extra='') => `<article><a href="https://www.threads.com/@synthetic/post/${id}"><time datetime="2026-01-01">1天</time></a><p>Synthetic ${id} 顯示更多</p><a href="/@synthetic/post/${id}?duplicate=1">duplicate</a><a href="/@synthetic/post/${id}/media">media</a>${extra}</article>`;
test('enabled saved-page timer retains newly rendered posts locally and stops after opt-out',async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main id="feed"></main>'}));
    await page.goto('https://www.threads.com/saved');
    await page.evaluate(()=>{
      window.store={driveSettings:{enabled:true}};window.writes=0;
      window.chrome={runtime:{onMessage:{addListener:()=>{}}},storage:{local:{get:async k=>structuredClone({[k]:store[k]}),set:async d=>{Object.assign(store,structuredClone(d));writes++;}}}};
      window.setInterval=(fn,ms)=>{if(ms===60000)window.passiveCapture=fn;return 1;};
    });
    for(const name of ['core.js','scanner.js','content.js'])await page.addScriptTag({path:path.join(extension,name)});
    await page.locator('#feed').evaluate((el,html)=>{el.innerHTML=html;},row('OLD'));
    await page.evaluate(()=>passiveCapture());
    await page.locator('#feed').evaluate((el,html)=>{el.innerHTML=html;},row('NEW'));
    await page.evaluate(()=>passiveCapture());
    assert.deepEqual(await page.evaluate(()=>Object.keys(store.threadsArchive.posts).sort()),['NEW','OLD']);
    const writes=await page.evaluate(()=>window.writes);
    await page.evaluate(()=>{store.driveSettings.enabled=false;});
    await page.locator('#feed').evaluate((el,html)=>{el.innerHTML=html;},row('DISABLED'));
    await page.evaluate(()=>passiveCapture());
    assert.equal(await page.evaluate(()=>window.writes),writes);
    assert.equal(await page.evaluate(()=>Boolean(store.threadsArchive.posts.DISABLED)),false);
  } finally {await browser.close();}
});
test('production adapter resumes a fresh document after forward-only feed eviction', {timeout:30000}, async()=>{
  const browser=await chromium.launch({headless:true});
  const store={};let reloadRequested=false;
  try {
    const page=await browser.newPage();
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main><div id="s" style="height:300px;overflow:auto"><div id="f" style="height:2100px;position:relative"></div></div></main>'}));
    await page.exposeFunction('readStore',key=>structuredClone(store[key]));
    await page.exposeFunction('writeStore',data=>Object.assign(store,structuredClone(data)));
    await page.exposeFunction('removeStore',key=>{delete store[key];});
    await page.exposeFunction('requestReload',runId=>{store.scanContinuation={runId,expiresAt:Date.now()+60000};reloadRequested=true;return {ok:true};});
    const install=async()=>{
      await page.evaluate(()=>{
        window.handlers=[];window.chrome={runtime:{id:'synthetic',onMessage:{addListener:f=>handlers.push(f)},sendMessage:m=>requestReload(m.runId)},storage:{local:{get:async k=>({[k]:await readStore(k)}),set:writeStore,remove:removeStore}}};
        window.command=(type,runId)=>new Promise(r=>handlers[0]({type,runId},{id:'synthetic'},r));
        const s=document.querySelector('#s'),f=document.querySelector('#f');let furthest=0;
        const render=()=>{furthest=Math.max(furthest,Math.min(18,Math.floor(s.scrollTop/100)));f.innerHTML=Array.from({length:3},(_,i)=>`<article style="position:absolute;top:${(furthest+i)*100}px"><a href="/@synthetic/post/P${furthest+i}"><time>today</time></a><p>synthetic</p></article>`).join('');};
        render();s.addEventListener('scroll',render);
      });
      for(const name of ['core.js','scanner.js'])await page.addScriptTag({path:path.join(extension,name)});
      await page.evaluate(()=>{const original=ThreadsScanner.scan;ThreadsScanner.scan=(a,o)=>original(a,{...o,delay:30,bottomWait:120,maxSteps:100});});
      await page.addScriptTag({path:path.join(extension,'content.js')});
    };
    await page.goto('https://www.threads.com/saved');await install();await page.evaluate(()=>command('start'));
    for(let i=0;i<150 && !reloadRequested;i++)await new Promise(r=>setTimeout(r,30));
    assert(reloadRequested);assert.equal(store.threadsArchive.lastProgress.passes[0].ids.length,21);
    await page.waitForFunction(async()=>!(await command('status')).running);
    const runId=store.scanContinuation.runId;
    await page.reload();await install();await page.evaluate(id=>command('resume-scan',id),runId);
    for(let i=0;i<150 && !store.threadsArchive?.reports?.length;i++)await new Promise(r=>setTimeout(r,30));
    const report=store.threadsArchive.reports[0];assert.equal(report.status,'consistent-observations');
    assert.deepEqual(report.passes.map(p=>p.ids.length),[21,21]);assert.equal(report.runId,runId);assert(!store.scanContinuation);
  } finally {await browser.close();}
});
test('real DOM parser excludes quote/media links, rejects ambiguous ownership, retains media hints', {timeout:30000}, async()=>{
  const browser = await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    await page.setContent(row('A','<blockquote><a href="/@quote/post/Q"><time>2天</time></a>quote secret</blockquote><img alt="synthetic picture"><video></video>'));
    await page.addScriptTag({path:path.join(extension,'core.js')});
    const result=await page.evaluate(()=>ThreadsCore.parseRow(document.querySelector('article')));
    assert.equal(result.post.id,'A'); assert(!result.post.rawText.includes('quote secret')); assert(result.post.flags.includes('possibly-truncated')); assert.equal(result.post.mediaHints.length,2);
    await page.setContent('<article><a href="/@a/post/A"><time>today</time></a><a href="/@q/post/Q"><time>yesterday</time></a></article>');
    assert.equal((await page.evaluate(()=>ThreadsCore.parseRow(document.querySelector('article')))).uncertain,true);
  } finally {await browser.close();}
});
test('browser virtualization recycles rows, asynchronously loads, captures transient mutations, and compares passes', {timeout:30000}, async()=>{
  const browser = await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    await page.setContent('<main><div id="feed"></div></main>');
    await page.addScriptTag({path:path.join(extension,'core.js')});
    await page.addScriptTag({path:path.join(extension,'scanner.js')});
    const result=await page.evaluate(async rowSource=>{
      const renderRow = id => rowSource.replaceAll('SYNTH_ID',id);
      let position=0, time=0, loading=false, persisted={}, passes=[], stopped=false, observed=0;
      const feed=document.querySelector('#feed');
      const capture=()=>({posts:[...feed.querySelectorAll('article')].map(r=>ThreadsCore.parseRow(r).post).filter(Boolean),uncertain:0});
      const mutation = new MutationObserver(()=>{for(const p of capture().posts){persisted[p.id]=p; observed++;}});
      mutation.observe(feed,{childList:true,subtree:true});
      const render=()=>{feed.innerHTML=Array.from({length:3},(_,i)=>renderRow('S'+(position+i))).join('');};
      const adapter={
        top:async()=>{position=0;render();},
        step:async()=>{if(position<18){loading=true;await new Promise(r=>setTimeout(r,5));position++;render();loading=false;}},
        position:()=>({top:position*100,height:2100,viewport:300}),
        capture:async()=>capture(),
        save:async(posts,p)=>{passes=p;for(const item of posts)persisted[item.id]=ThreadsCore.merge(persisted[item.id],item);},
        finish:async()=>{},wait:async ms=>{time+=ms;await new Promise(r=>setTimeout(r,1));},now:()=>time,stopped:()=>stopped,error:()=>null,loading:()=>loading
      };
      const reports=await ThreadsScanner.scan(adapter,{delay:10,bottomWait:40});
      mutation.disconnect();
      stopped=true;
      const interrupted=await ThreadsScanner.scan(adapter,{delay:10,bottomWait:40});
      return {ids:Object.keys(persisted),reports,comparison:ThreadsCore.compare(reports),interrupted,rendered:feed.querySelectorAll('article').length,observed};
    }, '<article><a href="https://www.threads.com/@synthetic/post/SYNTH_ID"><time>today</time></a><p>Synthetic SYNTH_ID</p><blockquote><a href="/@quote/post/Q">quoted</a></blockquote></article>');
    assert.equal(result.rendered,3); assert.equal(result.ids.length,21); assert(result.observed>21);
    assert.equal(result.reports.length,2); assert(result.reports.every(p=>p.ids.length===21));
    assert.equal(result.comparison.status,'consistent-observations'); assert.equal(result.interrupted[0].reason,'stopped');
  } finally {await browser.close();}
});
test('production content adapter discovers scroll container, persists mutations, stops and recovers safely', {timeout:30000}, async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const page=await browser.newPage();
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><main><div id="scroller" style="height:300px;overflow:auto"><div id="feed" style="height:2100px;position:relative"></div></div></main>'}));
    await page.goto('https://www.threads.com/saved');
    await page.evaluate(()=>{
      window.testStore={};window.messageHandlers=[];
      window.chrome={runtime:{id:'synthetic-extension',onMessage:{addListener:fn=>messageHandlers.push(fn)}},storage:{local:{
        get:async key=>structuredClone({[key]:testStore[key]}),
        set:async data=>{if(window.failStorage)throw new Error('synthetic storage error');Object.assign(testStore,structuredClone(data));}
      }}};
      window.command=type=>new Promise(resolve=>messageHandlers[0]({type},{id:'synthetic-extension'},resolve));
      const s=document.querySelector('#scroller'),feed=document.querySelector('#feed');
      const render=()=>{const first=Math.min(18,Math.floor(s.scrollTop/100));feed.innerHTML=Array.from({length:3},(_,i)=>`<div data-pressable-container="true" style="position:absolute;top:${(first+i)*100}px;height:100px"><a href="/@synthetic/post/P${first+i}"><time>today</time></a><p>Synthetic P${first+i}</p><blockquote><a href="/@quote/post/Q"><time>old</time></a>quoted</blockquote></div>`).join('');};
      render();s.addEventListener('scroll',()=>{s.setAttribute('aria-busy','true');setTimeout(()=>{
        render();s.removeAttribute('aria-busy');
        // This row disappears before the next timed snapshot. Only the production observer sees it.
        const transient=document.createElement('article');
        transient.innerHTML='<a href="/@synthetic/post/__proto__"><time>today</time></a><p>synthetic transient</p>';
        feed.append(transient);setTimeout(()=>transient.remove(),1);
      },5);});
    });
    for(const name of ['core.js','scanner.js'])await page.addScriptTag({path:path.join(extension,name)});
    await page.evaluate(()=>{const original=ThreadsScanner.scan;ThreadsScanner.scan=a=>original(a,{delay:50,bottomWait:500,maxSteps:100});});
    await page.addScriptTag({path:path.join(extension,'content.js')});
    await page.evaluate(()=>Promise.all([command('start'),command('start')]));
    await page.waitForFunction(()=>testStore.threadsArchive?.reports.length===1);
    const first=JSON.parse(await page.evaluate(()=>JSON.stringify(testStore.threadsArchive)));
    assert.equal(Object.keys(first.posts).length,22);assert(!first.posts.Q);
    assert(Object.hasOwn(first.posts,'__proto__'));assert.equal(first.posts.__proto__.rawText.includes('synthetic transient'),true);
    assert.equal(first.reports[0].status,'consistent-observations',JSON.stringify(first.reports[0]));
    assert(first.reports[0].passes.every(p=>p.ids.length===22));
    await page.evaluate(()=>command('start'));
    await page.waitForFunction(()=>testStore.threadsArchive.lastProgress.running);
    await page.evaluate(()=>command('stop'));
    await page.waitForFunction(()=>testStore.threadsArchive.reports.length===2);
    assert.equal((await page.evaluate(()=>testStore.threadsArchive.reports.at(-1))).status,'incomplete');
    assert.equal(await page.evaluate(()=>Object.keys(testStore.threadsArchive.posts).length),22);
    // Simulate a prior refresh checkpoint and verify it becomes an interrupted report.
    await page.evaluate(()=>{testStore.threadsArchive.lastProgress.running=true;testStore.threadsArchive.lastProgress.passes=[{ids:['P0'],reason:'running'}];return command('start');});
    await page.waitForFunction(()=>testStore.threadsArchive.reports.some(r=>r.recovery));
    const recovery=await page.evaluate(()=>testStore.threadsArchive.reports.find(r=>r.recovery));
    assert.equal(recovery.passes[0].reason,'interrupted');assert.equal(recovery.status,'incomplete');
    await page.evaluate(()=>{window.failStorage=true;});
    await page.waitForFunction(async()=> (await command('status')).storageFailed);
    await page.waitForFunction(async()=> !(await command('status')).running);
  } finally {await browser.close();}
});
