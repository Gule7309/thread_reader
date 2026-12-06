'use strict';
// OAuth is configured locally; tokens stay in Chrome's identity cache, never in archives.
const scope = 'https://www.googleapis.com/auth/drive.file';
let uploading = false;
async function request(url, token, options = {}) {
  const response = await fetch(url, {...options, headers: {...options.headers, Authorization: `Bearer ${token}`}, signal: AbortSignal.timeout(60000)});
  if (response.status === 401) await chrome.identity.removeCachedAuthToken({token});
  if (!response.ok) throw new Error(`Drive HTTP ${response.status}`);
  return response.json();
}
async function sync(interactive = false) {
  if (uploading) return;
  uploading = true;
  try {
    const {driveSettings: settings, threadsArchive: archive} = await chrome.storage.local.get(['driveSettings','threadsArchive']);
    if (!settings?.enabled || !archive) return;
    if (!chrome.runtime.getManifest().oauth2?.client_id) throw new Error('請先依 DRIVE_SETUP.md 設定 OAuth 用戶端 ID');
    const {token} = await chrome.identity.getAuthToken({interactive, scopes:[scope]});
    if (!token) throw new Error('Google 授權尚未完成');
    const body = JSON.stringify({...archive, posts:Object.values(archive.posts), coverageProven:false});
    if (new TextEncoder().encode(body).length > 5 * 1024 * 1024) throw new Error('雲端簡易同步上限為 5 MB；請保留本機匯出，暫不自動上傳');
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body)))].map(b=>b.toString(16).padStart(2,'0')).join('');
    if (settings.digest === digest) return;
    // Preallocate and persist an ID before uploading: retries cannot create duplicate files.
    let fileId = settings.fileId;
    if (!fileId) {
      const generated = await request('https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive',token);
      fileId = generated.ids[0];
      await chrome.storage.local.set({driveSettings:{...settings,fileId}});
    }
    const root = 'https://www.googleapis.com/drive/v3/files/';
    const check = await fetch(root+encodeURIComponent(fileId)+'?fields=id,ownedByMe,trashed', {headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(60000)});
    if(check.status===401) await chrome.identity.removeCachedAuthToken({token});
    if (check.status === 404) {
      if (settings.created) throw new Error('雲端封存無法存取；請確認原授權帳號，不會自動建立替代檔');
      await request(root.slice(0,-1)+'?fields=id',token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:fileId,name:'Threads 收藏封存.json',mimeType:'application/json'})});
      const current = (await chrome.storage.local.get('driveSettings')).driveSettings;
      await chrome.storage.local.set({driveSettings:{...current,fileId,created:true}});
    } else {
      if (!check.ok) throw new Error(`Drive HTTP ${check.status}`);
      const meta = await check.json();
      if (!meta.ownedByMe || meta.trashed) throw new Error('雲端封存已移至垃圾桶或非目前帳號擁有；請先處理，不會自動建立替代檔');
    }
    // Disabling sync prevents further upload even if OAuth/metadata lookup was in flight.
    if (!(await chrome.storage.local.get('driveSettings')).driveSettings?.enabled) return;
    await request(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id`,token,{method:'PATCH',headers:{'Content-Type':'application/json'},body});
    const latest = (await chrome.storage.local.get('driveSettings')).driveSettings;
    await chrome.storage.local.set({driveSettings:{...latest,fileId,digest,lastSuccessAt:new Date().toISOString(),error:null}});
  } catch (error) {
    const current = (await chrome.storage.local.get('driveSettings')).driveSettings;
    if (current) await chrome.storage.local.set({driveSettings:{...current,error: error.message.startsWith('Drive HTTP') || error.message.startsWith('請先') || error.message.startsWith('雲端') ? error.message : '同步失敗；請檢查網路或重新授權。將保留本機資料並於下次重試。'}});
  } finally { uploading = false; }
}
// Coalesce storage batches and retry with durable alarms even after worker suspension.
chrome.storage.onChanged.addListener((changes, area)=>{
  if(area==='local' && changes.threadsArchive) chrome.alarms.get('drive-pending').then(alarm=>{if(!alarm)chrome.alarms.create('drive-pending',{delayInMinutes:1});});
});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name.startsWith('drive-'))sync(false);});
const schedule = () => chrome.alarms.create('drive-retry',{periodInMinutes:5});
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(()=>{schedule();sync(false);});
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if (sender.id !== chrome.runtime.id || sender.tab || !sender.url?.startsWith(chrome.runtime.getURL(''))) return;
  if(message.type==='drive-sync') {sync(message.interactive===true).then(()=>reply({ok:true}));return true;}
});
