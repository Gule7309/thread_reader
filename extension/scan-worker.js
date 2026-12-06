'use strict';
const savedPage = url => { try { const u = new URL(url); return u.origin === 'https://www.threads.com' && /^\/saved\/?$/.test(u.pathname); } catch { return false; } };
const resumingTabs = new Set();
async function resumeScan(tabId, tab) {
  if (resumingTabs.has(tabId)) return;
  resumingTabs.add(tabId);
  try {
    const {scanContinuation: pending, threadsArchive: archive} = await chrome.storage.local.get(['scanContinuation','threadsArchive']);
    if (!pending || pending.tabId !== tabId) return;
    if (pending.expiresAt < Date.now() || !savedPage(tab.url) || archive?.lastProgress?.runId !== pending.runId) {
      await chrome.storage.local.remove('scanContinuation'); return;
    }
    await chrome.scripting.executeScript({target:{tabId},files:['core.js','scanner.js','content.js']});
    await chrome.tabs.sendMessage(tabId,{type:'resume-scan',runId:pending.runId});
  } catch { /* Keep checkpoint; the popup exposes an interrupted scan for retry. */ }
  finally { resumingTabs.delete(tabId); }
}
chrome.tabs.onUpdated.addListener((id,change,tab)=>{if(change.status==='complete')resumeScan(id,tab);});
chrome.tabs.onRemoved.addListener(async id=>{
  const {scanContinuation:p}=await chrome.storage.local.get('scanContinuation');
  if(p?.tabId===id)await chrome.storage.local.remove('scanContinuation');
});
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(msg.type==='scan-cancel' && !sender.tab && sender.url?.startsWith(chrome.runtime.getURL(''))) {
    chrome.storage.local.remove('scanContinuation').then(()=>reply({ok:true}));return true;
  }
  if(msg.type!=='scan-reload' || !sender.tab || !savedPage(sender.url))return;
  (async()=>{
    const {threadsArchive:a}=await chrome.storage.local.get('threadsArchive');
    const p=a?.lastProgress;
    if(!p?.running || p.runId!==msg.runId || p.passes.length!==1 || p.passes[0].reason!=='presumed-bottom')return reply({ok:false});
    await chrome.storage.local.set({scanContinuation:{tabId:sender.tab.id,runId:p.runId,expiresAt:Date.now()+15*60*1000}});
    reply({ok:true});
    try { await chrome.tabs.reload(sender.tab.id); } catch { await chrome.storage.local.remove('scanContinuation'); }
  })().catch(()=>reply({ok:false}));return true;
});
