import { baseName } from './format.mjs';
const api = 'https://www.googleapis.com/drive/v3/';
const pdf = 'application/pdf';
const dir = 'application/vnd.google-apps.folder';
const editors = ['document','presentation','spreadsheet','drawing'].map(type=>'application/vnd.google-apps.'+type);
const folderFields = 'id,name,mimeType,trashed,capabilities(canAddChildren,canListChildren)';
const fields = 'id,name,mimeType,modifiedTime,version,md5Checksum,resourceKey,capabilities(canDownload,canAddChildren,canListChildren),trashed,appProperties';

export function folderId(value) {
  const input = value.trim();
  const id = input.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)\/?(?:[?#].*)?$/)?.[1] || input;
  if (!/^[\w-]{8,}$/.test(id)) throw new Error('Nhập liên kết thư mục Google Drive.');
  return id;
}
export function classify(file) {
  if (file.mimeType !== pdf && !editors.includes(file.mimeType)) return 'Loại tệp chưa hỗ trợ';
  if (!file.capabilities?.canDownload) return 'Chỉ xem · Không có quyền tải';
  return '';
}
export function classifyPreview(file) {
  if (file.shortcut) return 'Bỏ qua lối tắt';
  if (file.mimeType===pdf || /\.(pdf|docx?|pptx?)$/i.test(file.name)) return '';
  return 'Chưa hỗ trợ xem trước loại tệp này';
}
export function childPaths(parent,children) {
  const names=new Set(), entries=[];
  for (const child of children.slice().sort((a,b)=>a.id.localeCompare(b.id))) {
    if (child.appProperties?.netOutput) continue;
    const base=baseName(child.name);
    let name=base, duplicate=0;
    while (names.has(name.toLowerCase())) {
      duplicate++;
      name=base+' - '+child.id.slice(-8)+(duplicate>1?'-'+duplicate:'');
    }
    names.add(name.toLowerCase());
    entries.push({...child,path:[...parent,name]});
  }
  return entries;
}
export const sortByPath=(a,b)=>a.path.join('/').localeCompare(b.path.join('/'),'vi',{numeric:true});
export function diff(item, prev, dest) {
  if (item.blocked) return item.blocked;
  if (!prev) return 'Mới';
  if (!dest) return 'Thiếu bản đã lưu';
  if (dest !== prev.stamp) return 'Bản đã lưu đã thay đổi';
  if (item.path.join('/') !== prev.path.join('/')) return 'Đổi tên hoặc vị trí';
  if (item.fromList && !item.modifiedTime) return 'Thiếu ngày sửa · Kiểm tra thủ công';
  if (item.fromList && (item.modifiedTime!==prev.modifiedTime || item.version!==prev.version)) return 'Có thay đổi ở nguồn';
  if (item.md5Checksum && prev.md5Checksum) return item.md5Checksum === prev.md5Checksum ? 'Đã lưu' : 'Có bản mới';
  if (item.modifiedTime !== prev.modifiedTime || item.version !== prev.version) return 'Cần kiểm tra';
  return 'Đã lưu';
}
export function observation(item, last) {
  if (!last) return 'Mới thấy';
  if (item.path.join('/') !== last.path.join('/')) return 'Đổi tên hoặc vị trí';
  if (item.md5Checksum && last.md5Checksum) return item.md5Checksum === last.md5Checksum ? 'Không đổi' : 'Nội dung đã đổi';
  return item.version === last.version && item.modifiedTime === last.modifiedTime ? 'Không đổi' : 'Cần kiểm tra';
}

export class Drive {
  async connect(write, signal, interactive=true) {
    const modes = write === 'both' ? ['drive.file','drive.readonly'] : [write ? 'drive.file' : 'drive.readonly'];
    const scopes = modes.map(s=>'https://www.googleapis.com/auth/'+s);
    const {token,grantedScopes} = await chrome.identity.getAuthToken({interactive,scopes});
    if (!token || (grantedScopes && scopes.some(scope=>!grantedScopes.includes(scope)))) {
      if (token) await chrome.identity.removeCachedAuthToken({token});
      throw new Error('Chưa cấp đủ quyền Drive để đọc danh sách và thực hiện thao tác này.');
    }
    this.token = token;
    const {user} = await this.json('about?fields=user(permissionId,emailAddress)',signal);
    this.account = user.permissionId;
    this.email = user.emailAddress;
  }
  async request(path,signal,init={}) {
    const url = new URL(path,api);
    if (url.origin !== 'https://www.googleapis.com') throw new Error('Địa chỉ Google Drive không hợp lệ.');
    const res = await fetch(url,{...init,signal,headers:{...init.headers,Authorization:'Bearer '+this.token}});
    if (res.ok) return res;
    if (res.status === 401) await chrome.identity.removeCachedAuthToken({token:this.token});
    const reason = (await res.json().catch(()=>null))?.error?.message;
    const error = new Error(reason || 'Drive trả về lỗi '+res.status);
    error.status = res.status;
    throw error;
  }
  async json(path,signal) {return (await this.request(path,signal)).json();}
  async info(id,signal) {
    return this.json('files/'+encodeURIComponent(id)+'?supportsAllDrives=true&fields='+fields,signal);
  }
  async children(id,signal,extra='',projection=fields) {
    const results = [];
    let token;
    do {
      const params = new URLSearchParams({
        q:`'${id}' in parents and trashed=false`+extra, pageSize: '1000',
        fields:`nextPageToken,incompleteSearch,files(${projection})`,
        includeItemsFromAllDrives:'true',supportsAllDrives:'true'
      });
      if (token) params.set('pageToken',token);
      const page = await this.json('files?'+params,signal);
      if (page.incompleteSearch) throw new Error('Drive trả về danh sách chưa đủ. Vui lòng quét lại.');
      results.push(...(page.files || []));
      token = page.nextPageToken;
    } while (token);
    return results;
  }
  async folders(id,signal) {
    const folders = await this.children(id,signal,` and mimeType='${dir}'`,folderFields);
    return folders.sort((a,b)=>a.name.localeCompare(b.name,'vi',{numeric:true}));
  }
  async destination(id,signal) {
    let root;
    try {
      root = await this.info(id || 'root',signal);
    } catch (error) {
      if (error.status===404) throw new Error('Không tìm thấy thư mục đích. Kiểm tra liên kết và tài khoản Drive.');
      throw error;
    }
    requireDestination(root);
    return new DriveDestination(this,root,!id);
  }
  async scan(id,signal,update,destination) {
    const root = await this.info(id,signal);
    if (root.mimeType!==dir || root.trashed || root.appProperties?.netOutput) throw new Error('Hãy chọn một thư mục nguồn hợp lệ.');
    const stack = [{id,path:[baseName(root.name)]}], seen = new Set(), files = [];
    while (stack.length) {
      const folder = stack.pop();
      if (seen.has(folder.id)) continue;
      seen.add(folder.id);
      destination?.checkSource(folder.id);
      update(folder.path.join(' / '));
      const children = await this.children(folder.id,signal);
      for (const child of childPaths(folder.path,children)) {
        if (child.mimeType === dir) stack.push({id:child.id,path:child.path});
        else files.push({...child,blocked:classify(child)});
      }
    }
    return files.sort(sortByPath);
  }
  async download(item,signal) {
    if (classify(item)) throw new Error(classify(item));
    const path = item.mimeType===pdf ? '?alt=media&supportsAllDrives=true' : '/export?mimeType=application%2Fpdf';
    const res = await this.request('files/'+encodeURIComponent(item.id)+path,signal);
    const blob = await res.blob();
    if (!(await blob.slice(0,1024).text()).includes('%PDF-')) throw new Error('Drive không trả về PDF hợp lệ.');
    return blob;
  }
  async ensureFolder(path,signal) {
    let parent = 'root';
    for (const name of ['Nét PDF',...path]) {
      const q = ` and mimeType='${dir}' and appProperties has { key='netOutput' and value='1' }`;
      let folder = (await this.children(parent,signal,q)).find(f=>f.name===name);
      if (!folder) folder = await this.createFolder(parent,name,signal);
      parent = folder.id;
    }
    return parent;
  }
  async createFolder(parent,name,signal) {
    const res = await this.request('files?supportsAllDrives=true&fields='+folderFields,signal,{
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name,parents:[parent],mimeType:dir,appProperties:{netOutput:'1'}})
    });
    return res.json();
  }
  async upload(parent,name,file,id,signal) {
    const meta = id ? {} : {parents:[parent],name,appProperties:{netOutput:'1'}};
    const init = await this.request('/upload/drive/v3/files'+(id?'/'+encodeURIComponent(id):'')+'?uploadType=resumable&supportsAllDrives=true&fields=id,version,name', signal, {
      method:id?'PATCH':'POST', headers:{'Content-Type':'application/json; charset=UTF-8',
        'X-Upload-Content-Type':file.type,'X-Upload-Content-Length':String(file.size)},body:JSON.stringify(meta)
    });
    const location = init.headers.get('Location');
    if (!location) throw new Error('Thiếu địa chỉ tải lên từ Drive.');
    const result = await this.request(location,signal,{method:'PUT',headers:{'Content-Type':file.type},body:file});
    return result.json();
  }
  async saveSingle(name,file,signal) {
    return this.upload(await this.ensureFolder([],signal),name,file,null,signal);
  }
}

const nameKey = name => name.normalize('NFC').toLowerCase();
function requireDestination(folder) {
  if (folder.trashed || folder.mimeType!==dir) throw new Error('Thư mục đích không hợp lệ hoặc đã bị xóa.');
  if (!folder.capabilities?.canAddChildren || !folder.capabilities.canListChildren) {
    throw new Error(`Cần quyền xem danh sách và thêm tệp vào “${folder.name}”.`);
  }
}

// The selected folder receives the contents of the source. Keep the original
// Nét PDF/<source> layout when the user hasn't picked a custom destination.
class DriveDestination {
  constructor(drive,root,useDefault) {
    this.drive=drive;
    this.root=root;
    this.useDefault=useDefault;
    this.sources=new Set();
    this.listings=new Map();
  }
  checkSource(id) {
    if (id===this.root.id) throw new Error('Hãy chọn thư mục đích nằm ngoài thư mục nguồn.');
    this.sources.add(id);
  }
  async listing(id,signal,fresh) {
    if (!fresh && this.listings.has(id)) return this.listings.get(id);
    // Include files and folders created outside the extension, even on a first scan.
    const children=await this.drive.children(id,signal,'',folderFields);
    const byName=new Map();
    for (const child of children) {
      const key=nameKey(child.name);
      if (!byName.has(key)) byName.set(key,[]);
      byName.get(key).push(child);
    }
    if (!fresh) this.listings.set(id,byName);
    return byName;
  }
  async resolve(item,signal,writing=false) {
    const path=this.useDefault ? ['Nét PDF',...item.path.slice(0,-1)] : item.path.slice(1,-1);
    const name=item.path.at(-1)+'.pdf';
    let parent=writing ? await this.drive.info(this.root.id,signal) : this.root;
    requireDestination(parent);
    for (const part of path) {
      const listing=await this.listing(parent.id,signal,writing);
      const matches=listing.get(nameKey(part)) || [];
      if (matches.length>1 || (matches.length && matches[0].mimeType!==dir)) {
        throw new Error(`Không xác định được thư mục con “${part}” trong “${parent.name}”. Kiểm tra tên trùng ở đích.`);
      }
      if (!matches.length && !writing) return {exists:false};
      parent=matches[0] || await this.drive.createFolder(parent.id,part,signal);
      if (this.sources.has(parent.id)) throw new Error('Đường dẫn đích đi vào thư mục nguồn. Hãy chọn nơi lưu khác.');
      requireDestination(parent);
    }
    const listing=await this.listing(parent.id,signal,writing);
    return {parent:parent.id,name,exists:listing.has(nameKey(name))};
  }
  async save(item,file,signal) {
    // The scan is advisory. Resolve the live path again under the writer lock.
    const {parent,name,exists}=await this.resolve(item,signal,true);
    if (exists) return null;
    const uploaded=await this.drive.upload(parent,name,file,null,signal);
    return {id:uploaded.id,stamp:uploaded.version};
  }
}
