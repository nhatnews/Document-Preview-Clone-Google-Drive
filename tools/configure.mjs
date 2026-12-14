// Generate a local, OAuth-enabled build. The distributable source stays credential-free.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const input = new URL('../extension/',import.meta.url);
const output = new URL('../build/drive/',import.meta.url);
const manifestFile = new URL('manifest.json',output);
const existing = await readFile(manifestFile,'utf8').catch(error=>{
  if (error.code!=='ENOENT') throw error;
});
const id = process.argv[2]?.trim() || (existing && JSON.parse(existing).oauth2?.client_id);
if (id && !/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(id)) {
  throw new Error('Nhập Client ID của ứng dụng Chrome Extension. Không dùng Client Secret.');
}
const path = fileURLToPath(output);
await mkdir(output,{recursive:true});
const manifest = JSON.parse(await readFile(new URL('manifest.json',input),'utf8'));
manifest.name = 'Nét PDF • Google Drive';
await cp(input,output,{recursive:true,filter:src=>src!==fileURLToPath(new URL('manifest.json',input))});
if (id) {
  manifest.permissions.push('identity');
  manifest.host_permissions = ['https://www.googleapis.com/*'];
  manifest.oauth2 = {
    client_id:id,
    scopes:['https://www.googleapis.com/auth/drive.readonly','https://www.googleapis.com/auth/drive.file']
  };
}
await writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n');
console.log(path);
console.log(id ? 'Đã bật Drive. Bấm Reload tại chrome://extensions.' :
  'Dùng Load unpacked để lấy ID extension, rồi chạy lại với Client ID của Google.');
