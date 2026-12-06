const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const manifest = JSON.parse(fs.readFileSync('extension/manifest.json'));
assert.equal(manifest.manifest_version,3);
assert.deepEqual(manifest.permissions,['storage','unlimitedStorage','activeTab','scripting','alarms','identity']);
assert.deepEqual(manifest.optional_host_permissions,['https://www.googleapis.com/*']);
assert(!manifest.host_permissions);
assert(fs.existsSync('extension/'+manifest.action.default_popup));
for (const name of fs.readdirSync('extension').filter(n=>n.endsWith('.js'))) {
  execFileSync(process.execPath,['--check','extension/'+name]);
  const source = fs.readFileSync('extension/'+name,'utf8');
  if(name!=='drive.js') assert(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|eval)\s*\(/.test(source), 'Unexpected network/dynamic execution API');
  assert(!/document\.cookie|chrome\.cookies|storage\.sync/.test(source));
}
console.log('Manifest, packaged resources, JavaScript syntax and privacy API checks passed.');
