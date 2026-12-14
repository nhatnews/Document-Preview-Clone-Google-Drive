import {diff, folderId, observation} from './drive.mjs';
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
  let session;
  const reset = () => {session = undefined; $('report').hidden = true; say();};
  $('folder').oninput = $('target').onchange = reset;
  function render(row) {
    const {item,state,stamp,prev} = row;
    const root = document.createElement('article');
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.disabled = Boolean(item.blocked);
    input.checked = !input.disabled && state !== 'Đã lưu' && state !== 'Bản đã lưu đã thay đổi';
    const link = document.createElement('a');
    link.textContent = item.path.join(' / ');
    link.href = 'https://drive.google.com/open?id='+encodeURIComponent(item.id);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    label.append(input,link);
    const text = document.createElement('small');
    text.textContent = state;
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
    const id = folderId($('folder').value);
    const local = $('target').value==='local' ? await window.showDirectoryPicker({mode:'readwrite'}) : null;
    await drive.connect(local ? false : 'both',signal);
    const key = [drive.account,id,local?'local':'drive'];
    const inventory = (await storage(key)) || [];
    let index = local ? -1 : 0;
    if (local) {
      for (let k=0;k<inventory.length;k++) if (await local.isSameEntry(inventory[k].local)) {index=k;break;}
    }
    if (index < 0 || !inventory[index]) index = inventory.push({local,entries:[]})-1;
    const saved = new Map(inventory[index].entries);
    const observed = new Map(inventory[index].observed);
    const files = await drive.scan(id,signal,path=>progress('Đang quét '+path,0));
    $('items').replaceChildren();
    const rows = [], seen = new Set();
    for (const item of files) {
      signal.throwIfAborted();
      seen.add(item.id);
      const prev = saved.get(item.id);
      const stamp = await status(drive,local,prev,signal);
      const state = item.blocked ? observation(item,observed.get(item.id))+' · '+item.blocked : diff(item,prev,stamp);
      rows.push(render({item,prev,stamp,state}));
    }
    for (const [id,prev] of saved) {
      if (!seen.has(id)) render({item:{id,path:prev.path,blocked:true},state:'Không còn thấy ở nguồn · Giữ bản đã lưu'});
    }
    for (const [id,prev] of observed) {
      if (!seen.has(id) && !saved.has(id)) render({item:{id,path:prev.path,blocked:true},state:'Không còn thấy ở nguồn'});
    }
    // A complete scan can update the inventory, but only a successful write updates saved entries.
    signal.throwIfAborted();
    inventory[index].observed = files.map(({id,path,modifiedTime,version,md5Checksum})=>[id,{path,modifiedTime,version,md5Checksum}]);
    await storage(key,inventory);
    session = {key,inventory,index,saved,rows,local};
    $('report').hidden = false;
    $('summary').textContent = files.length+' tệp ở nguồn';
    say(`${rows.filter(r=>r.input.checked).length} tệp được chọn. Kiểm tra danh sách trước khi lưu.`);
  });
  $('all').onclick = () => {
    const rows = session.rows.filter(r=>!r.item.blocked && r.state !== 'Đã lưu');
    const value = !rows.every(r=>r.input.checked);
    rows.forEach(r=>r.input.checked=value);
  };
  $('copy').onclick = () => run(async signal => {
    const {key,inventory,index,saved,rows,local} = session;
    const selected = rows.filter(r=>r.input.checked && !r.item.blocked);
    if (!selected.length) throw new Error('Chưa chọn tài liệu nào.');
    if (selected.some(r=>r.select.value==='replace') && !confirm('Ghi đè các bản đã chọn? Nét bút đã lưu trong PDF cũ có thể bị mất.')) {
      throw new DOMException('Dừng','AbortError');
    }
    await drive.connect(local ? false : 'both',signal);
    if (drive.account !== key[0]) throw new Error('Tài khoản đã đổi. Hãy quét lại.');
    let done = 0;
    for (const [i,row] of selected.entries()) {
      const {item} = row;
      signal.throwIfAborted();
      progress(`${i+1}/${selected.length} · ${item.name}`, i/selected.length);
      try {
        const file = await drive.download(item,signal);
        const current = await drive.info(item.id,signal);
        if (current.version !== item.version) throw new Error('Tệp nguồn vừa thay đổi. Hãy quét lại.');
        const result = await write(drive,local,row,file,row.select.value==='replace',signal);
        const {path,version,modifiedTime,md5Checksum} = item;
        const record = {...result,path,version,modifiedTime,md5Checksum};
        saved.set(item.id,record);
        inventory[index].entries = [...saved];
        await storage(key,inventory);
        row.input.checked = false;
        row.text.textContent = row.state = 'Đã lưu';
        row.prev = record;
        row.stamp = record.stamp;
        row.select.value = 'keep';
        done++;
      } catch(e) {
        if (e.name==='AbortError') throw e;
        row.text.textContent = 'Chưa lưu · '+e.message;
      }
    }
    say(`Đã lưu ${done}/${selected.length} tài liệu. Các bản cũ được giữ trừ khi bạn đã chọn ghi đè.`,done===selected.length?'good':'bad');
  });
}
