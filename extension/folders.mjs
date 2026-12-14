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

// Executed in the temporary Drive tab. Both layouts use role="grid".
function folderViewport(expectedId,{first,requestedList,retryList,pendingTail}) {
  if (location.origin!=='https://drive.google.com' ||
      location.pathname.split('/folders/')[1]?.split('/')[0]!==expectedId) return {error:'Thư mục nguồn đã thay đổi.'};
  const main=document.querySelector('[role=main]') || document.body;
  const clean=text=>(text||'').replace(/\s+/g,' ').trim();
  const visible=el=>{
    if (!el.getClientRects().length || getComputedStyle(el).visibility==='hidden') return false;
    // Drive's welcome dialog marks the whole application aria-hidden while
    // the table is still rendered. Ignore hidden copies within the table.
    const hidden=el.closest('[aria-hidden=true], [inert]');
    return !hidden || (hidden!==main && hidden.contains(main));
  };
  const entries=[...main.querySelectorAll('[data-id][role=row], [data-id][data-selectable], [role=gridcell][data-id]')]
    .filter(visible);
  const tiles=entries.some(el=>el.matches('[role=gridcell]') && !el.closest('[role=row][data-id]'));
  if (first || tiles) {
    // Match the layout control, never an action on a file with a similar name.
    const list=[...document.querySelectorAll('button, [role=radio], [role=button]')].find(el=>{
      if (el.closest('[role=row], [role=gridcell], [data-selectable], [role=dialog]')) return false;
      const matches=[el.dataset.tooltip,el.getAttribute('aria-label'),el.title].some(value=>{
        const label=clean(value).replace(/\s*\([^)]*\)$/,'').toLowerCase();
        return /^(?:switch to )?list (view|layout)$|^(?:chuyển sang )?(?:bố cục|chế độ xem|xem) (?:dạng )?danh sách$/.test(label) ||
          (el.matches('[role=radio], [aria-pressed]') && /^(list|danh sách|tạo danh sách)$/.test(label));
      });
      return matches && visible(el);
    });
    const selected=list?.getAttribute('aria-checked') ?? list?.getAttribute('aria-pressed');
    const hasRows=entries.some(el=>el.matches('[role=row]') || el.querySelector('[data-column-field]'));
    if (tiles || selected==='false' || (list && selected!=='true' && !hasRows && !requestedList)) {
      // The toolbar may render before Drive binds its click handler. Only
      // retry if the control still explicitly says that List is off.
      const canClick=!requestedList || (retryList && selected==='false');
      const click=Boolean(list && canClick && selected!=='true' && !list.matches(':disabled, [aria-disabled=true]'));
      if (click) list.click();
      // Drive updates the button before replacing the old tiles. Do not
      // put those tiles into the inventory while waiting for the rows.
      return {waitingForList:true,clicked:click};
    }
  }
  const rows=[];
  for (const row of entries) {
    const id=row.dataset.id;
    if (!/^[\w-]{8,}$/.test(id) || id===expectedId) continue;
    const title=row.querySelector('[data-id][data-tooltip]:not([data-file-icon])') ||
      row.querySelector('[data-column-field="6"] [dir=auto], [data-name]');
    const name=clean(title?.dataset.name || title?.innerText || row.dataset.name ||
      (row.querySelector('[data-column-field="6"]') || row).innerText.trim().split('\n')[0]);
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
  const empty=!entries.length && /empty folder|folder is empty|no (?:files|items) in this folder|drop files here|thư mục (?:này )?trống|không có (?:tệp|mục) nào trong thư mục|thả tệp vào đây/i.test(main.innerText);
  const busy=main.matches('[aria-busy=true]') || [...main.querySelectorAll('[aria-busy=true], [role=progressbar]')]
    .some(el=>!el.closest('[role=row], [role=gridcell], [data-selectable]') && visible(el));
  let scroller=entries[0]?.parentElement || main.querySelector('[data-view-root=true]');
  while (scroller && !(scroller.clientHeight>0 && /auto|scroll/.test(getComputedStyle(scroller).overflowY)
      && scroller.scrollHeight>scroller.clientHeight+2)) scroller=scroller.parentElement;
  scroller ||= document.scrollingElement;
  if (first) scroller.scrollTop=0;
  const before=scroller.scrollTop;
  const end=before+scroller.clientHeight>=scroller.scrollHeight-3;
  // Scroll events in a background tab can arrive after several polls. Wait
  // for the new rows if the previous page still ends inside this viewport.
  const tail=entries.at(-1);
  const bottom=scroller===document.scrollingElement ? innerHeight : scroller.getBoundingClientRect().bottom;
  const painting=Boolean(pendingTail && tail?.dataset.id===pendingTail && tail.getBoundingClientRect().bottom<bottom-3);
  if (!first && !busy && !painting && !end && rows.length) {
    scroller.scrollTop+=Math.max(1,Math.floor(scroller.clientHeight*.75));
  }
  return {title,rows,end,busy:busy||painting,empty,scrolled:scroller.scrollTop>before ? tail.dataset.id : null};
}

async function readFolder(tabId,id,signal,label,notify) {
  const items = new Map();
  let stable=0, lastProgress=Date.now(), lastScroll=0, tail=null, attempts=0;
  for(let i=0;i<450;i++){
    signal.throwIfAborted();
    const [value]=await chrome.scripting.executeScript({
      target:{tabId},func:folderViewport,args:[id,{
        first:items.size===0, requestedList:attempts>0,
        retryList:attempts===1 && Date.now()-lastProgress>2000,
        pendingTail:Date.now()-lastScroll<2000 ? tail : null
      }]
    });
    const snapshot=value?.result;
    if (!snapshot || snapshot.error) throw new Error(snapshot?.error || 'Không đọc được danh sách Drive.');
    if (snapshot.waitingForList) {
      if (snapshot.clicked) {
        attempts++;
        lastProgress=Date.now();
        notify(label+' · Đang chuyển sang dạng danh sách…');
      }
      if (Date.now()-lastProgress>10000) {
        throw new Error('Không chuyển được “'+label+'” sang dạng danh sách. Hãy chọn bố cục danh sách trên Drive rồi quét lại.');
      }
      items.clear();
      tail=null;
      stable=0;
      await delay(300,signal);
      continue;
    }
    const before=items.size;
    for (const row of snapshot.rows) items.set(row.id,row);
    if (items.size!==before) notify(label+' · '+items.size+' mục');
    if (snapshot.scrolled) {
      lastScroll=Date.now();
      tail=snapshot.scrolled;
    }
    if (snapshot.scrolled || items.size!==before) lastProgress=Date.now();
    stable=!snapshot.busy && snapshot.end && before===items.size && (snapshot.rows.length || snapshot.empty) ? stable+1 : 0;
    if (stable>=3 && snapshot.title) return {name:snapshot.title,children:[...items.values()]};
    if (Date.now()-lastProgress>20000) break;
    await delay(400,signal);
  }
  throw new Error(items.size
    ? 'Đã đọc '+items.size+' mục trong “'+label+'” nhưng chưa xác nhận được cuối danh sách. Hãy thử quét lại.'
    : 'Không đọc được nội dung “'+label+'”. Kiểm tra tài khoản và quyền xem thư mục rồi quét lại.');
}

export async function scanFolderUI(location,signal,notify) {
  const queue=[{...location,path:[]}], seen=new Set(), files=[];
  while (queue.length) {
    signal.throwIfAborted();
    const node=queue.shift();
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    const label=node.path.join(' / ') || 'Thư mục gốc';
    notify(label);
    const {name,children}=await withTab(driveURL(node,true),signal,tabId=>
      readFolder(tabId,node.id,signal,label,notify));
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
