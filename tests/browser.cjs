// Run from the project root with Playwright and Chrome for Testing installed.
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve('extension');
const out = path.resolve('tmp/results');
const input = process.argv[2];
const errors = [];

async function launch(dir, run) {
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, acceptDownloads: true,
    args: ['--disable-extensions-except='+dir,'--load-extension='+dir]
  });
  try {
    const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker',{timeout:8000});
    const page = ctx.pages()[0];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize({width:360,height:840});
    await page.goto(worker.url().replace('background.js','panel.html'));
    await run(ctx,page);
    assert.deepEqual(errors,[]);
  } finally {await ctx.close();}
}
async function save(page, selector, filename) {
  const [download] = await Promise.all([
    page.waitForEvent('download',{timeout:90000}),
    page.locator(selector).evaluate(el=>el.click())
  ]);
  await download.saveAs(path.join(out,filename));
  await page.waitForSelector('output.good');
  console.log(download.suggestedFilename(), await page.locator('output').innerText());
}
async function files(page) {
  if (input) return (await fs.readdir(input)).filter(n=>/^\d+\.png$/i.test(n))
    .sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(n=>path.resolve(input,n));
  const data = await page.evaluate(()=>{
    const canvas = document.createElement('canvas');
    return ['#0f723f','#ad5432','#4d8df1'].map((color,i)=>{
      canvas.width=i===1?900:640;
      canvas.height=i===1?640:900;
      const c = canvas.getContext('2d');
      c.fillStyle=color; c.fillRect(0,0,canvas.width,canvas.height);
      c.fillStyle='white'; c.font='48px sans-serif'; c.fillText('Page '+(i+1),60,100);
      return canvas.toDataURL().split(',')[1];
    });
  });
  return Promise.all(data.map(async (base64,i)=>{
    const filename=path.join(out,(i+1)+'.png');
    await fs.writeFile(filename, Buffer.from(base64,'base64'));
    return filename;
  }));
}
(async()=>{
  await fs.mkdir(out,{recursive:true});
  let images;
  // Load the exact installable build first, without adding permissions.
  await launch(root, async (_,page)=>{
    images=await files(page);
    assert.ok(images.length>=2);
    await page.locator('#images').setInputFiles(images.slice().reverse());
    await page.waitForSelector('#export:enabled');
    assert.equal(await page.locator('#pages').inputValue(),String(images.length));
    await page.fill('#name','Kiểm tra');
    await page.screenshot({path:path.join(out,'local.png'),fullPage:true});
    await save(page,'#export','local.pdf');
    await save(page,'#trial','one.pdf');
    await page.selectOption('#format','zip');
    await save(page,'#export','pages.zip');
    await page.selectOption('#format','png');
    await save(page,'#trial','one.png');
    assert.deepEqual(await fs.readFile(path.join(out,'one.png')),await fs.readFile(images[0]));
    await page.click('#batch');
    assert.ok(await page.locator('#setup').isVisible());
    await page.selectOption('#target','cloud');
    assert.ok(await page.locator('#driveSetup').isVisible());
    assert.ok(await page.locator('#scan').isHidden());
    await page.selectOption('#target','local');
    assert.ok(await page.locator('#scan').isVisible());
  });
  // The test-only copy can read the in-memory fixture without clicking a toolbar icon.
  // Abort every external request. No account or network access is used.
  const fixture = await fs.mkdtemp(path.resolve('tmp/test-extension-'));
  await fs.cp(root,fixture,{recursive:true});
  const manifestPath=path.join(fixture,'manifest.json');
  const manifest=JSON.parse(await fs.readFile(manifestPath,'utf8'));
  manifest.host_permissions=['https://drive.google.com/*','https://www.googleapis.com/*'];
  delete manifest.optional_host_permissions;
  manifest.permissions.push('identity');
  manifest.oauth2={client_id:'000000000000-fixture.apps.googleusercontent.com',
    scopes:['https://www.googleapis.com/auth/drive.file','https://www.googleapis.com/auth/drive.readonly']};
  await fs.writeFile(manifestPath,JSON.stringify(manifest));
  await launch(fixture,testDriveSync);
  await launch(fixture, async (ctx,panel)=>{
    const tab = await ctx.newPage();
    await tab.setViewportSize({width:850,height:600});
    const html = `<!doctype html><title>Ví dụ.pdf - Google Drive</title>
      <style>#pages{overflow:auto;height:480px}img{display:block;width:560px;margin:20px auto}</style>
      <div role="dialog"><div id="pages">${images.map((_,i)=>
        `<img aria-label="Trang ${i+1} / ${images.length}" src="/${i+1}.png">`).join('')}</div></div>`;
    await ctx.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if (url.origin!=='https://drive.google.com') return route.abort();
      if (url.pathname==='/fixture') return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
      const file=images[Number(url.pathname.match(/^\/(\d+)\.png$/)?.[1])-1];
      return file ? route.fulfill({path:file,contentType:'image/png'}) : route.abort();
    });
    await tab.goto('https://drive.google.com/fixture');
    await tab.bringToFront();
    await tab.evaluate(()=>document.querySelector('#pages').scrollTop=140);
    await panel.evaluate(()=>document.querySelector('#measure').click());
    await panel.waitForSelector('#export:enabled',{timeout:5000});
    assert.equal(await panel.locator('#pages').inputValue(),String(images.length));
    await panel.screenshot({path:path.join(out,'preview.png'),fullPage:true});
    await save(panel,'#export','preview.pdf');
    assert.equal(await tab.evaluate(()=>document.querySelector('#pages').scrollTop),140);
    await tab.evaluate(()=>document.querySelectorAll('img')[1].setAttribute('aria-label','Trang 4 / 5'));
    await panel.evaluate(()=>document.querySelector('#export').click());
    await panel.waitForSelector('output.bad',{timeout:20000});
    assert.match(await panel.locator('#status').innerText(),/Cần trang 2/);
    await panel.evaluate(()=>document.querySelector('#export').click());
    await panel.waitForSelector('#stop:visible');
    await panel.evaluate(()=>document.querySelector('#stop').click());
    await panel.waitForSelector('output.bad');
    assert.match(await panel.locator('#status').innerText(),/Đã dừng/);
    console.log('Page order check and cancel passed.');
    await panel.bringToFront();
    await panel.evaluate(async ()=>{
      const {Drive}=await import('./drive.mjs');
      const base=await navigator.storage.getDirectory();
      window.showDirectoryPicker=async()=>base;
      window.rev=1;
      window.seen=[];
      const source=()=>({id:'source',name:'Demo.pdf',path:['Folder','Demo'],version:String(window.rev),md5Checksum:'s'+window.rev});
      Object.assign(Drive.prototype,{
        async connect(){this.account='test';},
        async scan(){return window.rev ? [source(),{...source(),id:'blocked',blocked:'Không có quyền tải'}]:[];},
        async download(file){window.seen.push(file.id);return new Blob(['%PDF-1.7 test '+window.rev]);},
        async info(){return source();}
      });
    });
    await panel.click('#batch');
    await panel.selectOption('#method','native');
    await panel.click('#pick');
    await panel.fill('#folder','folder_test');
    const scan=async ()=>{
      await panel.click('#scan');
      await panel.waitForSelector('#report:visible',{timeout:5000});
      await panel.waitForSelector('#activity',{state:'hidden'});
    };
    await scan();
    const checked = panel.locator('#items input:checked');
    assert.equal(await checked.count(),1);
    await panel.click('#copy');
    await panel.waitForSelector('output.good');
    await scan();
    assert.equal(await checked.count(),0);
    await panel.evaluate(()=>window.rev++);
    await scan();
    assert.equal(await checked.count(),1);
    assert.match(await panel.locator('#items').innerText(),/Có bản mới/);
    await panel.click('#copy');
    await panel.waitForSelector('output.good');
    await panel.evaluate(()=>window.rev=0);
    await scan();
    assert.match(await panel.locator('#items').innerText(),/Giữ bản đã lưu/);
    const result=await panel.evaluate(async()=>{
      const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('Folder');
      const names=[];
      for await (const name of dir.keys()) names.push(name);
      return [window.seen,names.sort()];
    });
    assert.deepEqual(result,[['source','source'],['Demo (2).pdf','Demo.pdf']]);
    console.log('Incremental sync and non-destructive update checks passed.');
  });
  delete manifest.oauth2;
  manifest.host_permissions=['https://drive.google.com/*'];
  manifest.permissions=manifest.permissions.filter(permission=>permission!=='identity');
  await fs.writeFile(manifestPath,JSON.stringify(manifest));
  await launch(fixture, async (ctx,panel)=>{
    await ctx.route('**/*',route=>{
      const url=new URL(route.request().url());
      if (url.protocol==='chrome-extension:') return route.continue();
      const file=images[Number(url.pathname.match(/^\/(\d+)\.png$/)?.[1])-1];
      return file ? route.fulfill({path:file,contentType:'image/png'}) : route.abort();
    });
    await testLocalPicker(ctx,panel);
    await testBatch(ctx,panel);
    await testFolderList(ctx,panel);
    await testDriveWindows(ctx,panel);
  });
})().catch(e=>{console.error(e);process.exitCode=1});

// Exercise real list, download and upload requests against an offline Drive.
async function testDriveSync(ctx,panel) {
  const dir='application/vnd.google-apps.folder';
  const folder=(id,name,write=true)=>({id,name,mimeType:dir,capabilities:{canAddChildren:write,canListChildren:true}});
  const file=(id,name)=>({id,name,mimeType:'application/pdf',version:'1',capabilities:{canDownload:true}});
  const root=folder('my_root_1','My Drive'), source=folder('source_1','Học kỳ 1');
  const dest=folder('target_1','Ôn thi'), other=folder('target_2','Tài liệu');
  const sub=folder('source_2','Đề thi');
  const tree={
    [root.id]:[dest,other,folder('readonly','Chỉ xem',false),source],
    [source.id]:[file('doc_1','Bài 1.pdf'),file('doc_2','Bài 2.pdf'),sub],
    [sub.id]:[file('doc_3','Bài 1.pdf')],
    [dest.id]:[file('old_doc','BÀI 1.PDF')],
    [other.id]:[],readonly:[]
  };
  const downloads=[],writes=[],unexpected=[];
  let pending;
  await panel.evaluate(()=>{
    chrome.identity.getAuthToken=async({scopes})=>({token:'test-only',grantedScopes:scopes});
  });
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    const path=url.pathname, method=req.method();
    if (url.hostname!=='www.googleapis.com' || req.headers().authorization!=='Bearer test-only') {
      unexpected.push(req.url());
      return route.abort();
    }
    if (path==='/drive/v3/about') return route.fulfill({json:{user:{permissionId:'account',emailAddress:'test@example.com'}}});
    if (method==='GET' && path==='/drive/v3/files') {
      const q=url.searchParams.get('q');
      const id=q.split("'")[1];
      let files=tree[id];
      if (q.includes('mimeType=')) files=files.filter(f=>f.mimeType===dir);
      return route.fulfill({json:{files}});
    }
    if (method==='GET' && path.startsWith('/drive/v3/files/')) {
      const id=path.split('/').at(-1);
      if (url.searchParams.has('alt')) {
        downloads.push(id);
        return route.fulfill({body:'%PDF-1.7 fixture',contentType:'application/pdf'});
      }
      const info=id==='root' ? root : Object.values(tree).flat().find(f=>f.id===id);
      if (info) return route.fulfill({json:info});
    }
    if (method==='POST' && path==='/drive/v3/files') {
      const {parents,name}=req.postDataJSON();
      const child=folder('created_1',name);
      tree[parents[0]].push(child);
      tree[child.id]=[];
      writes.push(['folder',parents[0],name]);
      return route.fulfill({json:child});
    }
    if (method==='POST' && path==='/upload/drive/v3/files') {
      pending=req.postDataJSON();
      return route.fulfill({headers:{location:'https://www.googleapis.com/upload/mock'}});
    }
    if (method==='PUT' && path==='/upload/mock') {
      const {parents,name}=pending;
      const result=file('uploaded',name);
      tree[parents[0]].push(result);
      writes.push(['file',parents[0],name,req.postData()]);
      return route.fulfill({json:result});
    }
    unexpected.push(method+' '+path);
    return route.abort();
  });
  const click=async selector=>{
    await panel.click(selector);
    await panel.waitForSelector('#activity',{state:'hidden',timeout:6000});
    assert.deepEqual(unexpected,[]);
    assert.equal(await panel.locator('output.bad').count(),0,await panel.locator('#status').textContent());
  };
  await panel.click('#batch');
  await panel.selectOption('#method','native');
  await panel.selectOption('#target','cloud');
  await panel.fill('#folder',source.id);
  await click('#browse');
  await click('#folderList button:has-text("Chỉ xem")');
  assert.ok(await panel.locator('#chooseFolder').isDisabled());
  await click('#up');
  await click('#folderList button:has-text("Ôn thi")');
  await click('#chooseFolder');
  assert.match(await panel.inputValue('#driveFolder'),/folders\/target_1$/);
  await click('#scan');
  assert.match(await panel.innerText('#targetName'),/Ôn thi.*test@example.com/);
  assert.deepEqual(writes,[]);
  assert.equal(await panel.locator('#items input:disabled').count(),1);
  await click('#clear');
  assert.ok(await panel.locator('#copy').isDisabled());
  await click('#selectAll');
  assert.equal(await panel.locator('#items input:checked').count(),2);
  await panel.screenshot({path:path.join(out,'drive.png'),fullPage:true});
  tree[dest.id].push(file('added_after_scan','Bài 2.pdf'));
  await click('#copy');
  assert.match(await panel.innerText('#status'),/Bỏ qua 1 tệp trùng/);
  assert.deepEqual(downloads,['doc_2','doc_3']);
  assert.deepEqual(writes,[['folder',dest.id,sub.name],['file','created_1','Bài 1.pdf','%PDF-1.7 fixture']]);
  await click('#selectAll');
  assert.equal(await panel.locator('#items input:checked').count(),0);
  tree[sub.id][0].version='2';
  await click('#scan');
  assert.equal(await panel.locator('#items input:disabled').count(),3);
  assert.equal(await panel.locator('#items select').count(),0);
  await panel.fill('#driveFolder',other.id);
  assert.ok(await panel.locator('#report').isHidden());
  await click('#scan');
  assert.equal(await panel.locator('#items input:checked').count(),3);
  assert.doesNotMatch(await panel.innerText('#items'),/Thiếu bản/);
  await panel.fill('#driveFolder',source.id);
  await panel.click('#scan');
  await panel.waitForSelector('output.bad');
  assert.match(await panel.innerText('#status'),/trùng với nguồn/);
  console.log('Drive picker, destination isolation, duplicate checks and create-only uploads passed.');
}

// Let Playwright attach its offline routes before navigating. Keep Chrome's
// real window and tab behavior, including the original window's active tab.
function prepareDriveWindows(inSidePanel) {
  const {windows,tabs}=inSidePanel ? side().chrome : chrome;
  const create=windows.create.bind(windows);
  windows.create=async options=>{
    const win=await create({...options,url:'about:blank'});
    await new Promise(resolve=>setTimeout(resolve,250));
    const tab=await tabs.update(win.tabs[0].id,{url:options.url});
    if (!tab.active || win.type!=='popup' || options.focused!==false) throw Error('Unexpected Drive window');
    return {...win,tabs:[tab]};
  };
}

// Exercise Chrome's actual side panel with an in-browser directory.
async function testLocalPicker(ctx,page) {
  await ctx.route('https://drive.google.com/drive/folders/local_test',route=>route.fulfill({
    contentType:'text/html',body:'<title>Local - Google Drive</title><main role="main"><div data-id="sample_id" role="row"><div data-id="sample_id" data-tooltip="Test.pdf PDF">Test.pdf</div></div></main>'
  }));
  await page.evaluate(async()=>{
    const {windowId}=await chrome.tabs.getCurrent();
    await chrome.sidePanel.open({windowId});
    window.side=()=>chrome.extension.getViews().find(v=>v!==window && v.location.pathname==='/panel.html');
    window.field=id=>side()?.document.getElementById(id);
  });
  await page.waitForFunction(()=>field('batch')?.onclick);
  await page.evaluate(()=>{
    field('batch').click();
    field('folder').value='local_test';
    // A click dispatched from another view has no user gesture. The fixture
    // already grants Drive access, so check that grant without prompting.
    const permissions=side().chrome.permissions;
    permissions.request=access=>permissions.contains(access);
    const tabs=side().chrome.tabs, get=tabs.get.bind(tabs);
    // Chrome can omit the URL of the helper tab from the side panel's view.
    tabs.get=async id=>{
      const tab=await get(id);
      if (tab.url?.startsWith(chrome.runtime.getURL('picker.html'))) return {id};
      return tab;
    };
  });
  await page.evaluate(prepareDriveWindows,true);
  const openPicker=async id=>{
    const [picker]=await Promise.all([
      ctx.waitForEvent('page',{timeout:5000}),
      page.evaluate(id=>field(id).click(),id)
    ]);
    await picker.waitForURL('**/picker.html#*',{timeout:5000});
    return picker;
  };
  const picker=await openPicker('pick');
  await picker.evaluate(()=>{window.showDirectoryPicker=async()=>{throw new DOMException('cancel','AbortError');};});
  await picker.click('#choose');
  assert.match(await picker.locator('#status').textContent(),/Chưa chọn/);
  await picker.evaluate(()=>{window.showDirectoryPicker=async()=>({requestPermission:async()=>'denied'});});
  await picker.click('#choose');
  assert.match(await picker.locator('#status').textContent(),/Chưa có quyền đọc và ghi/);
  await picker.close();
  await page.waitForFunction(()=>field('scan').matches(':enabled'));
  const stopped=await openPicker('pick');
  await Promise.all([stopped.waitForEvent('close',{timeout:5000}),page.evaluate(()=>field('stop').click())]);
  await page.waitForFunction(()=>field('scan').matches(':enabled'));
  const navigated=await openPicker('pick');
  await navigated.goto('about:blank');
  await page.waitForFunction(()=>field('scan').matches(':enabled'),null,{timeout:5000});
  assert.equal(navigated.isClosed(),false,'leave a navigated tab alone');
  await navigated.close();
  const direct=await openPicker('pick');
  await direct.evaluate(()=>{
    window.showDirectoryPicker=async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('Direct',{create:true});
  });
  await direct.click('#choose');
  await direct.waitForSelector('#choose',{state:'hidden',timeout:5000});
  await page.waitForFunction(async()=>(await chrome.tabs.getCurrent()).active,null,{timeout:5000});
  await page.waitForFunction(()=>field('scan').matches(':enabled'));
  assert.match(await page.evaluate(()=>field('pick').textContent),/Direct/);
  assert.equal(await page.evaluate(()=>field('localHint').hidden),false);
  assert.equal(direct.isClosed(),false,'keep a normal extension tab for the session grant');
  const released=direct.waitForEvent('close',{timeout:5000});
  await page.evaluate(()=>{
    const proto=side().FileSystemDirectoryHandle.prototype;
    const query=proto.queryPermission;
    proto.queryPermission=function(options) {
      return this.name==='Direct' ? Promise.resolve('denied') : query.call(this,options);
    };
    field('scan').click();
  });
  await page.waitForFunction(()=>field('scan').matches(':enabled'));
  await released;
  assert.match(await page.evaluate(()=>field('status').textContent),/không còn quyền/);
  assert.equal(await page.evaluate(()=>field('localHint').hidden),true);
  const retry=await openPicker('scan');
  await retry.evaluate(()=>{
    window.showDirectoryPicker=async({mode})=>{
      if(mode!=='readwrite') throw Error('Expected write access');
      return (await navigator.storage.getDirectory()).getDirectoryHandle('Selected',{create:true});
    };
  });
  await retry.click('#choose');
  await retry.waitForSelector('#choose',{state:'hidden',timeout:5000});
  await page.waitForFunction(()=>field('scan').matches(':enabled'));
  assert.match(await page.evaluate(()=>field('pick').textContent),/Selected/);
  assert.match(await page.evaluate(()=>field('status').textContent),/Đã quét 1 tệp/);
  const change=await openPicker('pick');
  await Promise.all([change.waitForEvent('close',{timeout:5000}),change.click('#cancel')]);
  await page.waitForFunction(()=>field('scan').matches(':enabled'));
  assert.match(await page.evaluate(()=>field('pick').textContent),/Selected/);
  assert.equal(await page.evaluate(()=>field('report').hidden),false);
  assert.equal(retry.isClosed(),false,'cancelling a change must preserve the current folder');
  const replacement=await openPicker('pick');
  await replacement.evaluate(()=>{
    window.showDirectoryPicker=async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('Replacement',{create:true});
  });
  await Promise.all([retry.waitForEvent('close',{timeout:5000}),replacement.click('#choose')]);
  await page.waitForFunction(()=>field('pick').textContent.includes('Replacement') && field('scan').matches(':enabled'));
  await Promise.all([replacement.waitForEvent('close',{timeout:5000}),page.evaluate(()=>side().location.reload())]);
  await page.waitForFunction(()=>field('batch')?.onclick && field('many').hidden);
  await page.evaluate(()=>{
    field('folder').value='local_test';
    field('folder').dispatchEvent(new Event('input'));
  });
  await page.waitForFunction(()=>field('pick').textContent.includes('Replacement'));
  await page.evaluate(()=>{
    field('folder').value='other_source';
    field('folder').dispatchEvent(new Event('input'));
  });
  assert.doesNotMatch(await page.evaluate(()=>field('pick').textContent),/Replacement/);
  console.log('Side panel picker, cancellation, scan and folder restore passed.');
}

// Model a folder that has no Download buttons. The only input is rendered page images.
async function testBatch(ctx,panel) {
  await panel.bringToFront();
  let rev=1, remove=false, peak=0;
  const before=ctx.pages().length;
  ctx.on('page',()=>{peak=Math.max(peak,ctx.pages().length-before);});
  const names=['First.pdf','Second.pdf','Third.pdf'];
  const list=(id,name,isFolder=false,date=1)=>`<div data-id="${id}" role="row">
    <div data-tooltip="${name} ${isFolder?'Thư mục':'PDF'}" data-id="${id}">${name}</div>
    <div data-column-field="5">2026-01-0${date}</div>
    <div data-column-field="3">41 KB</div></div>`;
  const root=()=>list('folder_02','Chapter 1',true)+list('file00001',names[0],false,rev)+
    (remove?'':list('file00002',names[1]));
  const seen=[], switches=[];
  let grid=true;
  ctx.on('console',message=>{
    if (message.text().startsWith('switch-list:')) switches.push(message.text().slice(12));
  });
  await ctx.route('https://drive.google.com/drive/folders/**',route=>{
    const top=route.request().url().endsWith('folder_01');
    const title=top?'Course':'Chapter 1';
    const rows=top?root():list('file00003',names[2]);
    const tooltip=top?'Bố cục dạng danh sách (Alt+V sau đó là L)':'List layout (Alt+V then L)';
    const tile='<div role="gridcell" data-selectable data-id="stale_001">Stale.pdf<button aria-label="List view"></button></div>';
    return route.fulfill({contentType:'text/html; charset=utf-8',body:`<title>${title} - Google Drive</title>
    <div role="radiogroup">
      <button disabled aria-label="List view">Unavailable</button>
      <button id="list" role="radio" aria-label="${top?'Tạo danh sách':'List'}" data-tooltip="${tooltip}" aria-checked="${!grid}">List</button>
      <button role="radio" aria-label="Grid" aria-checked="${grid}">Grid</button>
    </div>
    <main role="main"><div role="grid" id="files">${grid?tile:rows}</div></main>
    <template>${rows}</template>
    <script>
      const list=document.querySelector('#list');
      if (${grid && top}) {
        list.hidden=true;
        setTimeout(()=>list.hidden=false,500);
      }
      let ready=${top || !grid};
      list.onclick=()=>{
        if (!ready) { ready=true; return; }
        console.log('switch-list:${title}');
        list.setAttribute('aria-checked','true');
        // The old grid remains visible for a while after the button changes.
        setTimeout(()=>document.querySelector('#files').replaceChildren(document.querySelector('template').content),750);
      };
    </script>`});
  });
  await ctx.route('https://drive.google.com/file/d/**',route=>{
    const index=Number(route.request().url().split('/').at(-2).slice(-1));
    seen.push(index);
    // The second page only appears after the viewer scrolls down.
    const body=`<!doctype html><title>${names[index-1]} - Google Drive</title>
      <style>main{height:400px;overflow:auto}img{width:650px;display:block;margin:16px}</style>
      <main role="document"><img src="/1.png" aria-label="Page 1 of 2">
      <div style="height:900px"></div></main>
      <script>
      const root=document.querySelector('main');
      root.onscroll=()=>{if(root.scrollTop>50){
        root.onscroll=null;
        const img=document.createElement('img');img.src='/2.png';
        img.setAttribute('aria-label','Page 2 of 2');root.lastElementChild.replaceWith(img);
      }};
      </script>`;
    return route.fulfill({contentType:'text/html; charset=utf-8',body});
  });
  await panel.evaluate(prepareDriveWindows,false);
  await panel.evaluate(()=>{
    window.showDirectoryPicker=async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('output',{create:true});
  });
  await panel.click('#batch');
  await panel.click('#pick');
  await panel.fill('#folder','https://drive.google.com/drive/folders/folder_01');
  if (!input) await panel.uncheck('#strict');
  const click=async button=>{
    await panel.click(button);
    await panel.waitForSelector('#activity',{state:'hidden',timeout:110000});
    const state=await panel.locator('#status').textContent();
    if(await panel.locator('output.bad').count()) throw Error(state+' '+await panel.locator('#items').innerText());
  };
  await click('#scan');
  assert.equal(await panel.locator('#items input:checked').count(),3);
  assert.deepEqual(switches,['Course','Chapter 1']);
  assert.doesNotMatch(await panel.innerText('#items'),/Stale/);
  grid=false;
  await click('#copy');
  assert.equal(peak,3);
  assert.equal(ctx.pages().length,before);
  assert.deepEqual(seen.sort(),[1,2,3]);
  await click('#scan');
  assert.equal(await panel.locator('#items input:checked').count(),0);
  rev=2;remove=true;
  await click('#scan');
  assert.deepEqual(switches,['Course','Chapter 1'],'do not click when already in list view');
  assert.equal(await panel.locator('#items input:checked').count(),1);
  assert.match(await panel.locator('#items').innerText(),/Giữ bản đã lưu/);
  await click('#copy');
  assert.deepEqual(seen,[1,2,3,1]);
  const saved=await panel.evaluate(async()=>{
    const files=[];
    async function walk(dir,prefix) {
      for await(const item of dir.values()){
        if(item.kind==='directory') await walk(item,prefix+item.name+'/');
        else {
          const file=await item.getFile();
          const header=await file.slice(0,120).text();
          if(!header.startsWith('%PDF-1.7')) throw Error('invalid PDF');
          files.push(prefix+item.name);
        }
      }
    }
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('output'),'');
    return files.sort();
  });
  assert.deepEqual(saved,['Course/Chapter 1/Third.pdf','Course/First (2).pdf','Course/First.pdf','Course/Second.pdf']);
  console.log('Parallel preview, lazy scroll, nested paths, incremental rescan and old versions OK');
}

async function testFolderList(ctx,panel) {
  // Drive can show an intro dialog over a rendered table. The table recycles
  // its rows while scrolling and retains a hidden copy and loading indicator.
  await ctx.route('https://drive.google.com/drive/folders/scroll_test',route=>route.fulfill({
    contentType:'text/html; charset=utf-8',body:`<title>Sample - Google Drive</title>
    <div aria-hidden="true"><main role="main">
      <div hidden aria-busy="true"><div role="row" data-id="hidden_001">Hidden.pdf</div></div>
      <div role="grid" id="scroll" style="height:160px; overflow:auto">
        <div style="position:relative;height:640px"><div id="visible" style="position:absolute"></div></div>
      </div>
    </main></div><div role="dialog">Giới thiệu về Google Drive</div>
    <script>
      const scroller=document.querySelector('#scroll');
      const rows=document.querySelector('#visible');
      function paint(){
        const first=Math.floor(scroller.scrollTop/40);
        rows.style.top=(first*40)+'px';
        rows.innerHTML=Array.from({length:4},(_,i)=>{
          const n=first+i;
          return '<div data-selectable data-id="test_doc_'+n+'" role="row" style="height:40px">'+
            '<div data-column-field="6"><span dir="auto">Page '+n+'.pdf</span></div>'+
            '<div data-column-field="5">2026-05-12</div></div>';
        }).join('');
      }
      let timer;
      scroller.onscroll=()=>{
        clearTimeout(timer);
        timer=setTimeout(paint,scroller.scrollTop===120?2450:50);
      };
      paint();
    </script>`
  }));
  await ctx.route('https://drive.google.com/drive/folders/empty_test',route=>route.fulfill({
    contentType:'text/html; charset=utf-8',body:'<title>Empty - Google Drive</title><main role="main">Thả tệp vào đây</main>'
  }));
  const scan=id=>panel.evaluate(async id=>{
    const {scanFolderUI}=await import('./folders.mjs');
    return scanFolderUI({id},AbortSignal.timeout(15000),()=>{});
  },id);
  const files=await scan('scroll_test');
  assert.deepEqual(files.map(f=>f.name),Array.from({length:16},(_,i)=>'Page '+i+'.pdf'));
  assert.ok(files.every(f=>f.modifiedTime==='2026-05-12'));
  assert.deepEqual(await scan('empty_test'),[]);
  console.log('Drive welcome dialog, hidden placeholders, virtual scrolling and empty folder passed.');
}

async function testDriveWindows(ctx,panel) {
  // Playwright emulates focus in every document, and headless Chrome can
  // report several windows as focused. Require a successful focus request
  // for this specific window as well as Chrome's active tab and focus flags.
  await panel.bringToFront();
  const original=await panel.evaluate(async()=>{
    const update=chrome.windows.update.bind(chrome.windows);
    chrome.windows.update=async (id,options)=>{
      const win=await update(id,options);
      if (options.focused && win.focused) window.frontId=win.id;
      return win;
    };
    return chrome.tabs.getCurrent();
  });
  const inFront=()=>panel.evaluate(async()=> (await chrome.windows.getLastFocused()).id);
  await ctx.exposeBinding('driveInFront',({page})=>panel.evaluate(async url=>{
    const [tab]=await chrome.tabs.query({url});
    return !!tab?.active && window.frontId===tab.windowId && (await chrome.windows.get(tab.windowId)).focused;
  },page.url()));
  await ctx.route('https://drive.google.com/drive/folders/focus_test',route=>route.fulfill({
    contentType:'text/html',body:`<title>Delayed - Google Drive</title><main role="main"></main>
      <script>
        const timer=setInterval(async()=>{
          if (!await driveInFront()) return;
          clearInterval(timer);
          document.querySelector('main').innerHTML='<div role="row" data-id="test_001">Test.pdf</div>';
        },150);
      </script>`
  }));
  await ctx.route('https://drive.google.com/file/d/focus_*/view',route=>{
    const id=route.request().url().split('/').at(-2);
    return route.fulfill({contentType:'text/html',body:`<!doctype html><title>${id}.pdf - Google Drive</title>
      <style>main{height:370px;overflow:auto}canvas{display:block;width:540px;height:540px}</style>
      <button aria-label="Zoom in">+</button><main role="document"></main>
      <script>
      const root=document.querySelector('main'), button=document.querySelector('button');
      function page(n,side) {
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=side;
        canvas.ariaLabel='Page '+n+' of 2';
        root.append(canvas);
        return canvas;
      }
      if ('${id}'==='focus_moved') {
        setTimeout(()=>{
          history.pushState({},'','/file/d/different/view');
          document.title='Other.pdf - Google Drive';
          page(1,640); page(2,640);
        },900);
      } else {
        const goal=${id==='focus_sharp'?3200:640};
        const first=page(1,goal/2);
        button.onclick=async()=>{
          if (!await driveInFront()) return;
          first.width=first.height=goal;
          button.disabled=true;
        };
        const second=page(2,goal/2);
        let scrolled=0;
        const timer=setInterval(async()=>{
          if (root.scrollTop<400) return;
          scrolled ||= Date.now();
          if (Date.now()-scrolled<4300 || !await driveInFront()) return;
          clearInterval(timer);
          second.width=second.height=goal;
        },120);
      }
      </script>`});
  });
  const files=await panel.evaluate(async()=>{
    const {scanFolderUI}=await import('./folders.mjs');
    return scanFolderUI({id:'focus_test'},AbortSignal.timeout(15000),()=>{});
  });
  assert.deepEqual(files.map(f=>f.name),['Test.pdf']);
  assert.equal(await inFront(),original.windowId);
  const results=await panel.evaluate(async()=>{
    const {exportDocument,limit}=await import('./folders.mjs');
    const encode=limit(2);
    return Promise.all([3200,640,640,640,640].map(async(target,i)=>{
      const id=i?'focus_'+i:'focus_sharp';
      const steps=[];
      const {file,min,total}=await exportDocument({id},{target,strict:true,encode,
        signal:AbortSignal.timeout(60000),notify:message=>steps.push(message)});
      return [min,total,await file.slice(0,8).text(),steps.some(s=>s.startsWith('Trang 2/2 ·'))];
    }));
  });
  assert.deepEqual(results,[3200,640,640,640,640].map(n=>[n,2,'%PDF-1.7',true]));
  assert.equal(await inFront(),original.windowId);
  const moved=await panel.evaluate(async()=>{
    const {exportDocument}=await import('./folders.mjs');
    try {
      await exportDocument({id:'focus_moved'},{target:640,strict:true,signal:AbortSignal.timeout(10000),notify:()=>{}});
    } catch(e) {return e.message;}
  });
  assert.match(moved,/chuyển sang trang khác/);
  const other=ctx.pages().find(p=>p.url().endsWith('/different/view'));
  assert.ok(other,'leave a navigated window alone');
  await other.close();
  const stopped=await panel.evaluate(async()=>{
    const {exportDocument}=await import('./folders.mjs');
    const job=new AbortController();
    const result=await Promise.allSettled([1,2].map(i=>exportDocument({id:'focus_stop'+i},{
      target:640,strict:true,signal:job.signal,notify:message=>{
        if (message.includes('chờ lượt')) setTimeout(()=>job.abort(),550);
      }
    })));
    return result.map(r=>r.reason?.name);
  });
  assert.deepEqual(stopped,['AbortError','AbortError']);
  assert.deepEqual(await panel.evaluate(async()=> (await chrome.tabs.query({})).map(t=>t.id)),[original.id]);
  console.log('Foreground-only folder, five simultaneous zooms, second-page retries, navigation and abort passed.');
}
