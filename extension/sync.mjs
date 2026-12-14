import {access, driveURL, exportDocument, limit, locationFor, pool, scanFolderUI} from './folders.mjs';
import {diff, classifyPreview, observation} from './drive.mjs';
export {Drive} from './drive.mjs';

// Keep the source inventory separate for every account, folder and destination.
function storage(key,value) {
  return new Promise((resolve,reject) => {
    const opening = indexedDB.open('net-pdf',1);
    opening.onupgradeneeded = ()=>opening.result.createObjectStore('folders');
    opening.onerror = ()=>reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction('folders',value?'readwrite':'readonly');
      const store = tx.objectStore('folders');
      const req = value ? store.put(value,key) : store.get(key);
      tx.oncomplete = ()=>{db.close();resolve(req.result);};
      tx.onabort = ()=>{db.close();reject(tx.error);};
    };
  });
}
async function directory(root,path,create=false) {
  let handle = root;
  for (const name of path) handle = await handle.getDirectoryHandle(name,{create});
  return handle;
}
async function localFile(folder,name) {
  try {return await (await folder.getFileHandle(name)).getFile();}
  catch (e) {if(e.name!=='NotFoundError') throw e;}
}
const localStamp = file => file ? file.size+'-'+file.lastModified : null;
async function status(drive,local,prev,signal) {
  if (!prev) return null;
  try {
    if (local) {
      const parent = await directory(local,prev.parent);
      return localStamp(await localFile(parent,prev.name));
    }
    const file = await drive.info(prev.id,signal);
    return file.trashed ? null : file.version;
  } catch (e) {
    if (e.name==='NotFoundError'||e.status===404) return null;
    throw e;
  }
}
async function write(drive,root,row,file,replace,signal) {
  const {item,prev,stamp} = row;
  const parent = item.path.slice(0,-1);
  const original = item.path.at(-1);
  let name = original + '.pdf';
  if (replace && (!prev || !stamp || await status(drive,root,prev,signal)!==stamp)) {
    throw new Error('Tệp đích vừa thay đổi. Quét lại trước khi ghi đè.');
  }
  if (!root) {
    const folder = replace ? null : await drive.ensureFolder(parent,signal);
    if (!replace && prev) name = original+' - '+Date.now()+'.pdf';
    const uploaded = await drive.upload(folder,name,file,replace ? prev.id : null,signal);
    return {id:uploaded.id,stamp:uploaded.version};
  }
  const targetPath = replace ? prev.parent : parent;
  const dir = await directory(root,targetPath,true);
  if (replace) name = prev.name;
  else {
    let i = 1;
    while (await localFile(dir,name)) name = original+` (${++i}).pdf`;
  }
  const handle = await dir.getFileHandle(name,{create:true});
  const writer = await handle.createWritable();
  try {
    await writer.write(file);
    signal.throwIfAborted();
    await writer.close();
  } catch (e) {await writer.abort().catch(()=>{});throw e;}
  return {parent:targetPath,name,stamp:localStamp(await handle.getFile())};
}

export function installSync({$,drive,progress,say,run}) {
  let session, localRoot;
  const preview = ()=>$('method').value==='preview';
  const local = ()=>$('target').value==='local';
  const target = ()=>Number($('qualityGoal').value);
  const reset = () => {session = undefined; $('report').hidden = true; say();};
  const showSettings=()=>{
    $('previewOptions').hidden=!preview();
    $('pick').hidden=!local();
    reset();
  };
  $('methods').hidden=$('targetBox').hidden=!drive;
  $('folder').oninput=reset;
  $('target').onchange=$('method').onchange=showSettings;
  $('qualityGoal').onchange=$('strict').onchange=reset;
  $('current').onclick = async ()=>{
    try {
      const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
      if (!tab?.url) throw new Error();
      locationFor(tab.url);
      $('folder').value=tab.url;
      reset();
    } catch {say('Mở thư mục Drive và bấm biểu tượng Nét PDF, hoặc dán liên kết thư mục.','bad');}
  };
  chrome.tabs.query({active:true,currentWindow:true}).then(([tab])=>{
    if (!$('folder').value && tab?.url?.startsWith('https://drive.google.com/') && tab.url.includes('/folders/')) {
      $('folder').value=tab.url;
    }
  });
  $('pick').onclick = ()=>run(async()=>{
    localRoot=await window.showDirectoryPicker({mode:'readwrite',id:'netpdf'});
    $('pick').textContent='Lưu tại '+(localRoot.name||'thư mục đã chọn')+' · Đổi thư mục';
    reset();
  });

  function counters() {
    if (!session) return;
    const rows=session.rows.filter(r=>!r.item.blocked);
    $('summary').textContent=`${rows.filter(r=>r.input.checked).length} / ${rows.length} tệp đã chọn`;
    $('copy').textContent=preview()?'Xuất PDF đã chọn':'Lưu mục đã chọn';
  }
  function render(row) {
    const {item,state,stamp,prev} = row;
    const root = document.createElement('article');
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.disabled = Boolean(item.blocked);
    row.recommended = !input.disabled && state !== 'Đã lưu' && state !== 'Bản đã lưu đã thay đổi' &&
      !state.startsWith('Thiếu ngày sửa');
    input.checked = row.recommended;
    input.onchange=counters;
    input.setAttribute('aria-label',item.name || item.path.at(-1));
    const link = document.createElement('a');
    link.textContent = (item.path.length>1?item.path.slice(1):item.path).join(' / ');
    link.title = item.path.join(' / ');
    link.href = driveURL(item);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    label.append(input,link);
    const text = document.createElement('small');
    if (state==='Đã lưu') text.dataset.state='saved';
    text.textContent = state+(state==='Đã lưu' && prev?.min ? ' · '+prev.min+' px' : '');
    root.append(label,text);
    const select = document.createElement('select');
    if (prev && stamp && !input.disabled && prev.path.join('/')===item.path.join('/')) {
      select.add(new Option('Giữ cả hai bản','keep'));
      select.add(new Option('Ghi đè bản đã lưu','replace'));
      select.setAttribute('aria-label','Xử lý '+item.name);
      root.append(select);
    }
    $('items').append(root);
    return Object.assign(row,{input,select,text});
  }

  $('scan').onclick = () => run(async signal => {
    reset();
    const location = locationFor($('folder').value);
    const {id} = location;
    if (local() && !localRoot) throw new Error('Chọn thư mục lưu trên máy trước khi quét.');
    if (preview() && !await chrome.permissions.request(access)) throw new Error('Cần quyền mở các tab drive.google.com để quét và đọc bản xem trước.');
    const dest=local()?localRoot:null;
    if (drive) await drive.connect(dest ? false : 'both',signal);
    const account=drive?.account || 'browser-'+(location.account||'0');
    const key = [account,id,dest?'local':'drive'];
    const inventory = (await storage(key)) || [];
    let index = dest ? -1 : 0;
    if (dest) {
      for (let k=0;k<inventory.length;k++) if (await dest.isSameEntry(inventory[k].local)) {index=k;break;}
    }
    if (index < 0 || !inventory[index]) index = inventory.push({local:dest,entries:[]})-1;
    const saved = new Map(inventory[index].entries);
    const observed = new Map(inventory[index].observed);
    const notify=path=>progress('Đang quét '+path,0);
    const files = drive ? await drive.scan(id,signal,notify) : await scanFolderUI(location,signal,notify);
    $('items').replaceChildren();
    const rows = [], seen = new Set();
    for (const item of files) {
      signal.throwIfAborted();
      if (preview()) {
        item.account=location.account;
        item.blocked=classifyPreview(item);
      }
      seen.add(item.id);
      const prev = saved.get(item.id);
      const stamp = await status(drive,dest,prev,signal);
      let state = item.blocked ? observation(item,observed.get(item.id))+' · '+item.blocked : diff(item,prev,stamp);
      if (state==='Đã lưu' && preview() && $('strict').checked && prev.min && prev.min<target()) state='Có thể nâng độ nét';
      rows.push(render({item,prev,stamp,state}));
    }
    for (const [id,prev] of saved) {
      if (!seen.has(id)) render({item:{id,path:prev.path,blocked:true},state:'Không còn thấy ở nguồn · Giữ bản đã lưu'});
    }
    for (const [id,prev] of observed) {
      if (!seen.has(id) && !saved.has(id)) render({item:{id,path:prev.path,blocked:true},state:'Không còn thấy ở nguồn'});
    }
    signal.throwIfAborted();
    inventory[index].observed = files.map(({id,path,modifiedTime,version,md5Checksum})=>[id,{path,modifiedTime,version,md5Checksum}]);
    await storage(key,inventory);
    session = {key,inventory,index,saved,rows,local:dest};
    $('report').hidden = false;
    $('rootName').textContent=files[0]?.path[0] || 'Thư mục trống';
    $('items').scrollTop=0;
    counters();
    const missing=rows.filter(r=>r.item.fromList && !r.item.blocked && !r.item.modifiedTime).length;
    say(`Đã quét ${files.length} tệp. ${rows.filter(r=>r.input.checked).length} mục được chọn.`+
      (missing?` ${missing} tệp thiếu ngày sửa. Mở Drive dạng danh sách để so sánh chính xác hơn.`:''));
    $('report').scrollIntoView({block:'start'});
  });

  for (const key of ['all','clear','selectAll']) $(key).onclick = () => {
    for (const row of session.rows) {
      if (!row.item.blocked) row.input.checked=key==='selectAll'||(key==='all' && row.recommended);
    }
    counters();
  };

  $('copy').onclick = () => run(async signal => {
    const {key,inventory,index,saved,rows,local:dest} = session;
    const selected = rows.filter(r=>r.input.checked && !r.item.blocked);
    if (!selected.length) throw new Error('Chưa chọn tài liệu nào.');
    if (selected.some(r=>r.select.value==='replace') && !confirm('Ghi đè các bản đã chọn? Nét bút đã lưu trong PDF cũ có thể bị mất.')) {
      throw new DOMException('Dừng','AbortError');
    }
    if (drive) {
      await drive.connect(dest ? false : 'both',signal);
      if (drive.account !== key[0]) throw new Error('Tài khoản đã đổi. Hãy quét lại.');
    }
    const parallel=preview()?Math.min(5,Math.max(1,Number($('parallel').value))):1;
    const encode=limit(2), commit=limit(1), active=new Map();
    const goal=target(), strict=$('strict').checked;
    let done=0, failed=0;
    const update=()=>{
      const fractions=[...active.values()].reduce((a,b)=>a+b,0);
      progress(`Đã lưu ${done}/${selected.length} · Đang chạy ${active.size} · Lỗi ${failed}`,
        (done+failed+fractions)/selected.length);
    };
    try {
      await pool(selected,parallel,signal,async row=>{
        const {item} = row;
        const notify=(message,fraction)=>{
          active.set(row,fraction);
          row.text.dataset.state='busy';
          row.text.textContent=message;
          update();
        };
        notify('Đang mở…',0);
        try {
          const result=preview() ? await exportDocument(item,{signal,notify,encode,target:goal,strict}) :
            {file:await drive.download(item,signal)};
          notify('Đang lưu…',.99);
          // Serialize destination checks + writes and the matching IndexedDB checkpoint.
          await commit(async()=>{
            signal.throwIfAborted();
            if (drive) {
              const current=await drive.info(item.id,signal);
              if (current.version!==item.version || current.trashed) throw new Error('Tệp nguồn vừa thay đổi. Hãy quét lại.');
            }
            const written=await write(drive,dest,row,result.file,row.select.value==='replace',signal);
            const {path,version,modifiedTime,md5Checksum}=item;
            const record={...written,path,version,modifiedTime,md5Checksum,min:result.min,total:result.total};
            saved.set(item.id,record);
            inventory[index].entries=[...saved];
            await storage(key,inventory);
            row.prev=record;
            row.stamp=record.stamp;
          });
          row.input.checked = row.recommended = false;
          row.state='Đã lưu';
          row.text.dataset.state='saved';
          row.text.textContent='Đã lưu'+(result.total?` · ${result.total} trang · ${result.min} px`:'');
          row.select.value='keep';
          done++;
        } catch(e) {
          if (signal.aborted) {
            row.text.textContent='Đã dừng · Chưa lưu';
            row.text.dataset.state='';
            return;
          }
          failed++;
          row.text.dataset.state='error';
          row.text.textContent='Chưa lưu · '+e.message;
        } finally {
          active.delete(row);
          update();
        }
      });
      say(`Đã lưu ${done}/${selected.length} tài liệu.`+
        (failed?` ${failed} tệp chưa lưu vẫn được chọn để thử lại.`:''),failed?'bad':'good');
    } finally {counters();}
  });
}
