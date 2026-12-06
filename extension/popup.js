'use strict';
const $ = id => document.getElementById(id);
let activeTab;
const manifest = chrome.runtime.getManifest();
$('configStatus').textContent = `版本 ${manifest.version} · OAuth ${manifest.oauth2?.client_id ? '已設定' : '未設定'} · 擴充功能 ${chrome.runtime.id}`;
async function connect() {
  [activeTab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!ThreadsCore.allowed(activeTab?.url)) throw new Error('請先開啟已登入的 https://www.threads.com/saved');
  await chrome.scripting.executeScript({target: {tabId: activeTab.id}, files: ['core.js', 'scanner.js', 'content.js']});
}
async function refresh() {
  const settings = (await chrome.storage.local.get('driveSettings')).driveSettings;
  $('driveStatus').textContent = settings?.enabled ? `已啟用。最後成功：${settings.lastSuccessAt || '尚未同步'}。${settings.error || ''}` : '未啟用；資料僅留本機。';
  const data = (await chrome.storage.local.get('threadsArchive')).threadsArchive;
  let live = null;
  try { if (activeTab) live = await chrome.tabs.sendMessage(activeTab.id, {type: 'status'}); } catch {}
  const p = data?.lastProgress;
  $('status').textContent = `本機歷史貼文 ${Object.keys(data?.posts || {}).length} 篇。` +
    (live?.lastError || (live?.storageFailed ? '儲存失敗，請停止並檢查磁碟空間。' : live?.running ? '掃描中…' : p?.running ? '上次掃描中斷，請從頭重掃。' : '待命／已停止。'));
  $('report').textContent = JSON.stringify({currentPasses: p?.passes?.map(({ids, ...rest}) => ({...rest, count: ids.length})), latestReport: data?.reports?.at(-1)}, null, 2);
}
for (const type of ['start', 'stop']) $(type).onclick = async () => {
  try { await chrome.runtime.sendMessage({type:'scan-cancel'}); await connect(); await chrome.tabs.sendMessage(activeTab.id, {type}); await refresh(); }
  catch (error) { $('status').textContent = error.message; }
};
$('export').onclick = async () => {
  try {
    const data = (await chrome.storage.local.get('threadsArchive')).threadsArchive;
    if (!data) throw new Error('尚無本機資料');
    const blob = new Blob([JSON.stringify({...data, posts: Object.values(data.posts), exportedAt: new Date().toISOString(), coverageProven: false}, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'threads-archive.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (error) { $('status').textContent = error.message; }
};
connect().then(refresh).catch(error => { $('status').textContent = error.message; });
setInterval(() => refresh().catch(() => {}), 1500);
async function driveSync(interactive) {
  await chrome.runtime.sendMessage({type:'drive-sync',interactive}); await refresh();
}
$('driveEnable').onclick = async () => {
  try {
    if (!chrome.runtime.getManifest().oauth2?.client_id) throw new Error('請先依 DRIVE_SETUP.md 設定 Google OAuth 用戶端 ID。');
    const granted = await chrome.permissions.request({permissions:['identity'],origins:['https://www.googleapis.com/*']});
    if (!granted) return;
    const settings = (await chrome.storage.local.get('driveSettings')).driveSettings || {};
    await chrome.storage.local.set({driveSettings:{...settings,enabled:true}});
    await driveSync(true);
  } catch(error) { $('driveStatus').textContent = error.message; }
};
$('driveSync').onclick = () => driveSync(true).catch(()=>{$('driveStatus').textContent='同步無法啟動，請重新載入擴充功能。';});
$('driveDisable').onclick = async () => {
  const settings = (await chrome.storage.local.get('driveSettings')).driveSettings || {};
  await chrome.storage.local.set({driveSettings:{...settings,enabled:false}});
  await refresh();
};
