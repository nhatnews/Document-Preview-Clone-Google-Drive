import { folderId, classifyPreview, childPaths, sortByPath } from './drive.mjs';
import { baseName } from './format.mjs';
import { callPreview } from './preview.mjs';
import { collectPages, delay, zoomPreview } from './export.mjs';

const origin='https://drive.google.com';
export const access = {origins:[origin+'/*']};

export function locationFor(value) {
  const id=folderId(value);
  const url=new URL(value.trim(),origin);
  const account=url.pathname.match(/\/u\/(\d+)\//)?.[1] || url.searchParams.get('authuser');
  const resourceKey=url.searchParams.get('resourcekey');
  return {id,account:/^\d+$/.test(account)?account:'',resourceKey};
}

export function driveURL({id,account,resourceKey}, folder=false) {
  if (!/^[\w-]+$/.test(id)) throw new Error('ID tệp không hợp lệ.');
  const url=new URL(folder ? '/drive/folders/'+id : '/file/d/'+id+'/view',origin);
  if (account) url.searchParams.set('authuser',account);
  if (resourceKey) url.searchParams.set('resourcekey',resourceKey);
  return url.href;
}

// A task owns exactly the tab it created. Leave a tab alone if the user navigates elsewhere.
async function withTab(url,signal,task) {
  signal.throwIfAborted();
  const tab=await chrome.tabs.create({url,active:false});
  const belongs=info=>{
    const address=info.pendingUrl || info.url;
    if (!address) return false;
    const target=new URL(url);
    const location=new URL(address);
    const path=p=>p.replace(/\/u\/\d+\//,'/').replace(/\/$/,'');
    return location.origin===origin && path(location.pathname)===path(target.pathname);
  };
  const close=async()=>{
    try {
      if (belongs(await chrome.tabs.get(tab.id))) await chrome.tabs.remove(tab.id);
    } catch { /* Already closed. */ }
  };
  signal.addEventListener('abort',close,{once:true});
  try {
    const deadline=Date.now()+45000;
    while (Date.now()<deadline) {
      signal.throwIfAborted();
      const info=await chrome.tabs.get(tab.id);
      if (!belongs(info) && info.status==='complete') throw new Error('Drive đã chuyển sang trang khác. Kiểm tra tài khoản và quyền xem.');
      if (info.status==='complete' && belongs(info) && !info.pendingUrl) return await task(tab.id);
      await delay(230,signal);
    }
    throw new Error('Drive tải quá lâu. Hãy thử lại.');
  } finally {
    signal.removeEventListener('abort',close);
    await close();
  }
}

// Read only Drive's rendered file list. Collect each viewport before scrolling a virtual list.
function folderViewport(expectedId,first) {
  if (location.origin!=='https://drive.google.com' ||
      location.pathname.split('/folders/')[1]?.split('/')[0]!==expectedId) return {error:'Thư mục nguồn đã thay đổi.'};
  const main=document.querySelector('[role=main]') || document.body;
  const entries=main.querySelectorAll('[data-id][role=row], [data-id][data-selectable], [role=gridcell][data-id]');
  const rows=[];
  const clean=text=>(text||'').replace(/\s+/g,' ').trim();
  for (const row of entries) {
    if (!row.getClientRects().length || row.closest('[aria-hidden=true]')) continue;
    const id=row.dataset.id;
    if (!/^[\w-]{8,}$/.test(id) || id===expectedId) continue;
    const title=row.querySelector('[data-id][data-tooltip]:not([data-file-icon])') ||
      row.querySelector('[data-column-field="6"] [dir=auto], [data-name]');
    const name=clean(title?.dataset.name || title?.innerText || row.innerText.split('\n')[0]);
    if (!name) continue;
    const tooltip=clean(title?.dataset.tooltip || title?.parentElement?.ariaLabel || row.ariaLabel);
    const kind=tooltip.startsWith(name)?tooltip.slice(name.length).trim():tooltip;
    const folder=/^(?:thư mục|folder|shared folder)(?:\s|$)/i.test(kind) ||
      row.dataset.mimeType==='application/vnd.google-apps.folder' ||
      Boolean(row.querySelector('a[href*="/folders/"],[data-mime-type="application/vnd.google-apps.folder"]'));
    const shortcut=/shortcut|lối tắt|phím tắt/i.test(kind) || !!row.querySelector('[aria-label*="Shortcut"],[aria-label*="Lối tắt"]');
    const date=row.querySelector('[data-column-field="5"], [data-column-id="2"], time');
    const modifiedTime=clean(date?.getAttribute('datetime') || date?.querySelector('[data-tooltip]')?.dataset.tooltip || date?.innerText);
    const size=clean(row.querySelector('[data-column-field="3"],[data-column-id="1"]')?.innerText);
    const link=row.querySelector('a[href*="resourcekey="]');
    const resourceKey=link && new URL(link.href).searchParams.get('resourcekey');
    rows.push({id,name,folder:folder&&!shortcut,shortcut,modifiedTime,version:size,resourceKey,
      mimeType:row.dataset.mimeType || (/^pdf\b/i.test(kind) ? 'application/pdf' : '')});
  }
  const title=clean(document.title.replace(/\s*[-–]\s*Google Drive.*$/i,''));
  const empty=/empty folder|folder is empty|no files in this folder|thư mục (?:này )?trống|không có tệp nào trong thư mục/i.test(main.innerText);
  const busy=Boolean(main.querySelector('[aria-busy=true]')) ||
    (!rows.length && !empty && Boolean(main.querySelector('[role=progressbar]')));
  let scroller=entries[0]?.parentElement || main.querySelector('[data-view-root=true]');
  while (scroller && !(scroller.clientHeight>0 && /auto|scroll/.test(getComputedStyle(scroller).overflowY)
      && scroller.scrollHeight>scroller.clientHeight+2)) scroller=scroller.parentElement;
  scroller ||= document.scrollingElement;
  if (first) scroller.scrollTop=0;
  const before=scroller.scrollTop;
  const end=before+scroller.clientHeight>=scroller.scrollHeight-3;
  if (!first && !busy && !end && rows.length) scroller.scrollTop+=Math.max(100,scroller.clientHeight*.75);
  return {title,rows,end,busy,empty};
}

async function readFolder(tabId,id,signal) {
  const items = new Map();
  let stable=0, lastProgress=Date.now();
  for(let i=0;i<450;i++){
    signal.throwIfAborted();
    const [value]=await chrome.scripting.executeScript({
      target:{tabId},func:folderViewport,args:[id,i===0]
    });
    const snapshot=value?.result;
    if (!snapshot || snapshot.error) throw new Error(snapshot?.error || 'Không đọc được danh sách Drive.');
    const before=items.size;
    for (const row of snapshot.rows) items.set(row.id,row);
    if (items.size!==before) lastProgress=Date.now();
    stable=!snapshot.busy && snapshot.end && before===items.size && (snapshot.rows.length || snapshot.empty) ? stable+1 : 0;
    if (stable>=3 && snapshot.title) return {name:snapshot.title,children:[...items.values()]};
    if (Date.now()-lastProgress>20000) break;
    await delay(400,signal);
  }
  throw new Error('Chưa đọc đủ danh sách. Chuyển Drive sang dạng danh sách và kiểm tra quyền xem trước khi quét lại.');
}

export async function scanFolderUI(location,signal,notify) {
  const queue=[{...location,path:[]}], seen=new Set(), files=[];
  while (queue.length) {
    signal.throwIfAborted();
    const node=queue.shift();
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    notify(node.path.join(' / ') || 'Thư mục gốc');
    const {name,children}=await withTab(driveURL(node,true),signal,tabId=>readFolder(tabId,node.id,signal));
    const parent=node.path.length?node.path:[baseName(name)];
    for (const child of childPaths(parent,children)) {
      child.account=location.account;
      if (child.folder) queue.push(child);
      else files.push({...child,blocked:classifyPreview(child),fromList:true});
    }
  }
  return files.sort(sortByPath);
}

async function ready(tabId,signal,target,strict) {
  const until=Date.now()+30000;
  let firstImage=0;
  let message='Không xác định được số trang.';
  while (Date.now()<until) {
    signal.throwIfAborted();
    try {
      const data=await callPreview(tabId,'probe');
      if (data.count>0) {
        firstImage ||= Date.now();
        // Drive can paint a low resolution page before its toolbar is ready.
        if (data.canZoom || Math.min(data.width,data.height)>=target ||
            Date.now()-firstImage>(strict?8000:1000)) return {...data,tabId};
      }
    } catch(e) {
      if (/No tab|tab was closed/i.test(e.message)) throw e;
      message=e.message;
    }
    await delay(400,signal);
  }
  throw new Error(message);
}

export async function exportDocument(item,{signal,notify,encode,target,strict}) {
  return withTab(driveURL(item),signal,async tabId=>{
    notify('Đang mở bản xem trước',0);
    const initial=await ready(tabId,signal,target,strict);
    const source=await zoomPreview(initial,signal,(text,ratio)=>notify(text,.15*ratio),target);
    if (source.count!==initial.count) throw new Error('Tổng số trang đã thay đổi. Hãy thử lại.');
    const minimum=strict?target:Math.floor(.9*Math.min(source.width,source.height));
    const result=await collectPages({source,total:initial.count,signal,minimum,encode,
      notify:(text,ratio)=>notify(text,.15+ratio*.84)});
    return {file:result.pdf,min:result.min,total:initial.count};
  });
}

// Keep at most one queued page per tab and bound CPU-intensive encoding separately.
export function limit(max) {
  let running=0;
  const queue=[];
  function next() {
    if (running>=max || !queue.length) return;
    const {fn,resolve,reject}=queue.shift();
    running++;
    Promise.resolve().then(fn).then(resolve,reject).finally(()=>{running--;next();});
  }
  return fn=>new Promise((resolve,reject)=>{queue.push({fn,resolve,reject});next();});
}

export async function pool(rows,max,signal,task) {
  let index=0;
  async function worker() {
    while (!signal.aborted && index<rows.length) {
      const current=index++;
      await task(rows[current],current);
    }
  }
  const results=await Promise.allSettled(Array.from({length:Math.min(max,rows.length)},worker));
  signal.throwIfAborted();
  const failed=results.find(result=>result.status==='rejected');
  if (failed) throw failed.reason;
}
