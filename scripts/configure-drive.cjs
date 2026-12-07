const fs = require('node:fs');
const id = process.argv[2];
if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id || '')) throw new Error('Provide your Chrome Extension OAuth client ID, never a client secret.');
const path = 'extension/manifest.json';
const manifest = JSON.parse(fs.readFileSync(path,'utf8'));
manifest.oauth2 = {client_id:id, scopes:['https://www.googleapis.com/auth/drive.file']};
fs.writeFileSync(path,JSON.stringify(manifest,null,2)+'\n');
console.log('Local OAuth configuration written. Reload extension. Do not commit your local configuration.');
