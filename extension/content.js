(() => {
  'use strict';
  if (globalThis.threadsCollectorInstalled) return;
  globalThis.threadsCollectorInstalled = true;
  const C = globalThis.ThreadsCore;
  let running = false, starting = false, stop = false, queue = Promise.resolve(), observer, currentPasses = [], storageFailed = false, lastError = null;
  const key = 'threadsArchive';
  const blank = () => ({schemaVersion: 1, posts: {}, reports: [], lastProgress: null});
  function container() {
    const first = C.rows(document)[0];
    for (let el = first?.parentElement; el && el !== document.body; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) return el;
    }
    return document.scrollingElement;
  }
  function snapshot() {
    if (!C.allowed(location.href)) throw new Error('navigation');
    const rows = C.rows(document);
    const results = rows.map(row => C.parseRow(row));
    // Unsupported markup must remain visibly incomplete, even if scrolling stops.
    return {posts: results.map(r => r.post).filter(Boolean), uncertain: results.filter(r => r.uncertain).length + (rows.length ? 0 : 1)};
  }
  function save(posts, passes) {
    const progress = {runId, updatedAt: new Date().toISOString(), running, passes: structuredClone(passes)};
    queue = queue.then(async () => {
      try {
        const data = (await chrome.storage.local.get(key))[key] || blank();
        for (const post of posts) Object.defineProperty(data.posts, post.id, {value: C.merge(Object.hasOwn(data.posts, post.id) ? data.posts[post.id] : null, post), enumerable: true, configurable: true, writable: true});
        data.lastProgress = progress;
        await chrome.storage.local.set({[key]: data});
      } catch { storageFailed = true; stop = true; const error = new Error('storage'); error.code = 'STORAGE'; throw error; }
    });
    return queue;
  }
  let runId;
  // While this authorized saved page remains open, retain newly rendered rows without scrolling.
  // Changes made elsewhere become observable only after Threads renders them on this page.
  setInterval(async () => {
    if (running || starting || !C.allowed(location.href)) return;
    try {
      const settings = (await chrome.storage.local.get('driveSettings')).driveSettings;
      if (!settings?.enabled) return;
      const batch = snapshot();
      queue = queue.catch(()=>{}).then(async()=>{
        if (running || starting) return;
        const data = (await chrome.storage.local.get(key))[key] || blank();
        let changed = false;
        for (const post of batch.posts) {
          const old = Object.hasOwn(data.posts,post.id) ? data.posts[post.id] : null;
          if (old?.rawText === post.rawText && JSON.stringify(old?.mediaHints) === JSON.stringify(post.mediaHints)) continue;
          Object.defineProperty(data.posts,post.id,{value:C.merge(old,post),enumerable:true,configurable:true,writable:true});
          changed = true;
        }
        if(changed) await chrome.storage.local.set({[key]:data});
      });
      await queue;
    } catch { storageFailed = true; }
  },60000);
  async function start(resumeRunId) {
    if (running || starting) return;
    if (!C.allowed(location.href)) throw new Error('請開啟 https://www.threads.com/saved');
    // Exclusive lock across tabs; only the explicitly selected tab may write.
    starting = true;
    try { await navigator.locks.request('threads-collector-scan', {ifAvailable: true}, async lock => {
      if (!lock) throw new Error('另一分頁正在掃描');
      running = true; stop = false; storageFailed = false; lastError = null; queue = Promise.resolve();
      runId = crypto.randomUUID(); currentPasses = [];
      let resuming = false, handingOff = false;
      try {
        const data = (await chrome.storage.local.get(key))[key];
        const pending = (await chrome.storage.local.get('scanContinuation')).scanContinuation;
        if (resumeRunId) {
          if (!pending || pending.runId !== resumeRunId || pending.expiresAt < Date.now() || data?.lastProgress?.runId !== resumeRunId || data.lastProgress.passes.length !== 1 || data.lastProgress.passes[0].reason !== 'presumed-bottom') { running = false; return; }
          runId = resumeRunId; currentPasses = structuredClone(data.lastProgress.passes); resuming = true;
          await chrome.storage.local.remove('scanContinuation');
        }
        if (!resuming && data?.lastProgress?.running) {
          const interrupted = structuredClone(data.lastProgress.passes);
          for (const pass of interrupted) if (pass.reason === 'running') pass.reason = 'interrupted';
          data.reports = [...data.reports, {runId: data.lastProgress.runId, passes: interrupted, ...C.compare(interrupted), recovery: 'previous-page-interrupted'}].slice(-30);
          await chrome.storage.local.set({[key]: data});
        }
      } catch { running = false; storageFailed = true; return; }
      let scroller;
      const adapter = {
        top: async () => { scroller = container(); scroller.scrollTo({top: 0, behavior: 'instant'}); },
        step: async amount => { scroller.scrollTo({top: scroller.scrollTop + amount, behavior: 'instant'}); },
        position: () => ({top: scroller.scrollTop, height: scroller.scrollHeight, viewport: scroller.clientHeight}),
        capture: async () => snapshot(), save: async (posts, passes) => { currentPasses = passes; await save(posts, passes); },
        wait: ms => new Promise(resolve => setTimeout(resolve, ms)), now: () => Date.now(), stopped: () => stop,
        loading: () => !!document.querySelector('[aria-busy="true"], [role="progressbar"]'),
        error: () => {
          if (!C.allowed(location.href)) return 'left-saved-page';
          if (storageFailed) return 'storage-error';
          const notices = [...document.querySelectorAll('[role="alert"], main')].map(n => n.innerText || '').join('\n');
          if (/try again later|too many requests|rate limit|something went wrong|couldn't load|failed to load|稍後再試|操作太頻繁|發生錯誤|出了點問題|無法載入/i.test(notices)) return 'platform-limit-or-error';
          if (document.querySelector('input[type="password"]')) return 'login-required';
          return null;
        },
        finish: async passes => { await save([], passes); }
      };
      // The worker persists the handoff before reloading, and reinjects only into
      // this authorized saved tab. No broad Threads host permission is needed.
      if (chrome.runtime.sendMessage) adapter.restart = async passes => {
        observer.disconnect();
        await save([], passes);
        handingOff = true;
        const result = await chrome.runtime.sendMessage({type:'scan-reload',runId});
        if (!result?.ok) { handingOff = false; throw new Error('reload failed'); }
      };
      observer = new MutationObserver(() => {
        if (stop || !currentPasses.length) return;
        // Snapshot synchronously while recycled rows still exist; serialize storage writes.
        try {
          const pass = currentPasses.at(-1);
          if (pass.reason !== 'running') return;
          const batch = snapshot();
          pass.ids = [...new Set([...pass.ids, ...batch.posts.map(p => p.id)])];
          pass.uncertainRows += batch.uncertain;
          save(batch.posts, currentPasses).catch(() => {});
        }
        catch { stop = true; }
      });
      observer.observe(document.body, {subtree: true, childList: true, characterData: true});
      try {
        currentPasses = await ThreadsScanner.scan(adapter, {initialPasses: currentPasses});
      } catch { /* Last persisted checkpoint remains available on storage failure. */ }
      finally {
        observer.disconnect(); running = false;
        if (handingOff) return;
        try {
          await queue;
          const data = (await chrome.storage.local.get(key))[key] || blank();
          const report = {runId, endedAt: new Date().toISOString(), passes: currentPasses, ...C.compare(currentPasses)};
          data.reports = [...data.reports, report].slice(-30);
          data.lastProgress = {runId, running: false, updatedAt: report.endedAt, passes: currentPasses};
          await chrome.storage.local.set({[key]: data});
        } catch { storageFailed = true; }
      }
    }); } finally { starting = false; }
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg.type === 'status') reply({running, storageFailed, lastError});
    if (msg.type === 'stop') { stop = true; reply({ok: true}); }
    if (msg.type === 'start' || msg.type === 'resume-scan') {
      start(msg.type === 'resume-scan' ? msg.runId : undefined).catch(error => { running = false; lastError = error.message; });
      reply({ok: true});
    }
  });
})();
