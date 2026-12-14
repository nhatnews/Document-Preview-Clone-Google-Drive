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
  });
  // The test-only copy can read the in-memory fixture without clicking a toolbar icon.
  // Abort every external request. No account or network access is used.
  const fixture = await fs.mkdtemp(path.resolve('tmp/test-extension-'));
  await fs.cp(root,fixture,{recursive:true});
  const manifestPath=path.join(fixture,'manifest.json');
  const manifest=JSON.parse(await fs.readFile(manifestPath,'utf8'));
  manifest.host_permissions=['https://drive.google.com/*'];
  delete manifest.optional_host_permissions;
  manifest.permissions.push('identity');
  manifest.oauth2={client_id:'000000000000-fixture.apps.googleusercontent.com',scopes:['https://www.googleapis.com/auth/drive.file']};
  await fs.writeFile(manifestPath,JSON.stringify(manifest));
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
  manifest.permissions=manifest.permissions.filter(permission=>permission!=='identity');
  await fs.writeFile(manifestPath,JSON.stringify(manifest));
  await launch(fixture, async (ctx,panel)=>{
    await ctx.route('**/*',route=>{
      const url=new URL(route.request().url());
      const file=images[Number(url.pathname.match(/^\/(\d+)\.png$/)?.[1])-1];
      return file ? route.fulfill({path:file,contentType:'image/png'}) : route.abort();
    });
    await testBatch(ctx,panel);
  });
})().catch(e=>{console.error(e);process.exitCode=1});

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
  const seen=[];
  await ctx.route('https://drive.google.com/drive/folders/**',route=>{
    const top=route.request().url().endsWith('folder_01');
    const title=top?'Course':'Chapter 1';
    return route.fulfill({contentType:'text/html; charset=utf-8',body:`<title>${title} - Google Drive</title>
    <main role="main"><div role="grid">${top?root():list('file00003',names[2])}</div></main>`});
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
  await panel.evaluate(()=>{
    // Let Playwright attach its offline routes before an extension-created tab navigates.
    const create=chrome.tabs.create.bind(chrome.tabs);
    chrome.tabs.create=async options=>{
      const tab=await create({...options,url:'about:blank'});
      await new Promise(resolve=>setTimeout(resolve,250));
      return chrome.tabs.update(tab.id,{url:options.url});
    };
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
  await click('#copy');
  assert.equal(peak,3);
  assert.equal(ctx.pages().length,before);
  assert.deepEqual(seen.sort(),[1,2,3]);
  await click('#scan');
  assert.equal(await panel.locator('#items input:checked').count(),0);
  rev=2;remove=true;
  await click('#scan');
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
