import { addPage, baseName, PDF, ppi, zip } from './format.mjs';
import { callPreview } from './preview.mjs';
import { Drive, installSync } from './sync.mjs';

const $ = id => document.getElementById(id);
const configured = Boolean(chrome.runtime.getManifest().oauth2?.client_id);
const drive = configured ? new Drive() : null;
let source = null, job, generation = 0;
const count = n => n.toLocaleString('vi-VN');
const bytes = n => n < 1048576 ? count(Math.ceil(n/1024))+' KB' :
  (n / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' MB';

function say(message='', state='') {
  $('status').textContent = message;
  $('status').className = state;
}
function progress(message, fraction) {
  say(message);
  document.querySelector('progress').value = fraction;
}
function refresh() {
  const ext = $('format').value;
  $('export').textContent = {pdf:'Xuất PDF', zip:'Xuất tệp ZIP', png:'Lưu ảnh PNG'}[ext];
  $('detail').textContent = ext === 'pdf' ? 'Giữ tỉ lệ gốc · PDF ảnh · Nén không mất dữ liệu'
    : ext === 'zip' ? 'Một tệp ZIP · PNG đánh số theo thứ tự trang' : 'Mỗi trang một ảnh · Chọn thư mục lưu khi xuất';
  $('pages').readOnly = Boolean(source?.files);
  $('zoom').hidden = !source?.canZoom || Math.min(source.width,source.height) >= 3200;
  $('trial').disabled = $('export').disabled = !source || !!job;
}
async function run(task) {
  if (job) return;
  job = new AbortController();
  const controls = [...document.querySelectorAll('input,select,button:not(#stop)')].filter(el => !el.disabled);
  controls.forEach(el => el.disabled = true);
  $('activity').hidden = false;
  progress('Đang chuẩn bị…', 0);
  try {
    await task(job.signal);
  } catch (e) {
    say(e.name === 'AbortError' ? 'Đã dừng. Các tệp lưu xong vẫn được giữ.' : e.message, 'bad');
  } finally {
    $('activity').hidden = true;
    controls.forEach(el => el.disabled = false);
    job = null;
    refresh();
  }
}

function display(data) {
  source = data;
  const { width, height, name, files, count:n } = data;
  $('source').textContent = files ? `${files.length} ẢNH TRÊN MÁY` : 'TRANG ĐANG XEM';
  $('size').textContent = `${count(width)} × ${count(height)} px`;
  $('quality').textContent = `≈ ${ppi(width,height)} ppi theo cạnh ngắn A4`;
  $('tip').textContent = files ? 'Ảnh được xếp theo tên, từ số nhỏ đến số lớn. Thông số trên thuộc ảnh đầu tiên.'
    : Math.min(width,height) >= 3200 ? 'Đã đạt mức 3.200 px theo cạnh ngắn. Thử trang đầu để kiểm tra chữ nhỏ trước khi xuất.'
    : 'Tăng zoom trong Drive rồi đo lại. Số pixel thực tế phụ thuộc vào bản xem trước.';
  $('name').value = baseName(name);
  $('pages').value = n || '';
  refresh();
}

async function measure() {
  if (job) return;
  const current = ++generation;
  const previous = source;
  const customName = $('name').value;
  const previousCount = $('pages').value;
  source = null;
  refresh();
  say();
  try {
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    if (!tab?.url?.startsWith('https://drive.google.com/')) {
      throw new Error('Mở tài liệu trên Drive rồi bấm biểu tượng Nét PDF.');
    }
    const data = await callPreview(tab.id, 'probe');
    if (current !== generation) return;
    display({...data,tabId:tab.id});
    if (data.documentId === previous?.documentId && data.name === previous.name) {
      $('name').value = customName;
      if (!data.count) $('pages').value = previousCount;
    }
    if (!$('pages').value) say('Nhập tổng số trang ghi trên thanh công cụ của Drive.');
  } catch (e) {
    if (current !== generation) return;
    $('size').textContent = 'Chưa có tài liệu';
    $('source').textContent = 'GOOGLE DRIVE';
    $('quality').textContent = 'Hoặc chọn ảnh trên máy';
    $('name').value = $('pages').value = '';
    $('tip').textContent = e.message.includes('Cannot access') ? 'Bấm biểu tượng Nét PDF trên tab Drive để cấp quyền đọc.' : e.message;
  }
}
$('choose').onclick = () => $('images').click();
$('images').onchange = async e => {
  const files = [...e.target.files].sort((a,b) => a.name.localeCompare(b.name, 'vi', {numeric:true}));
  e.target.value = '';
  if (!files.length) return;
  ++generation;
  source = null;
  await run(async () => {
    const img = await createImageBitmap(files[0]);
    display({files, width:img.width, height:img.height, count:files.length,
      name:files.length === 1 ? files[0].name : 'Tai-lieu'});
    img.close();
    say();
  });
};
$('measure').onclick = measure;
$('zoom').onclick = () => run(async signal => {
  const {tabId,documentId,name} = source;
  const filename = $('name').value, total = $('pages').value;
  for (let i=0;i<14;i++) {
    signal.throwIfAborted();
    progress('Đang tăng zoom trong Drive…',i/14);
    if ((await callPreview(tabId,'zoom',{documentId,name})).done) break;
    await new Promise(resolve=>setTimeout(resolve,480));
  }
  progress('Đang chờ Drive tải ảnh…',.95);
  await new Promise(resolve=>setTimeout(resolve,1600));
  signal.throwIfAborted();
  const data = await callPreview(tabId,'probe');
  if (data.documentId!==documentId || data.name!==name) throw new Error('Tài liệu đã thay đổi. Hãy đo lại.');
  display({...data,tabId});
  $('name').value = filename;
  if (!data.count) $('pages').value = total;
  say(Math.min(data.width,data.height)>=3200 ? 'Đã đạt mục tiêu. Giữ nguyên zoom trong lúc xuất.'
    : 'Chưa đạt 3.200 px. Hãy chờ ảnh rõ rồi đo lại. Extension giữ nguyên số pixel Drive cung cấp.');
});
$('format').onchange = refresh;
$('stop').onclick = () => job?.abort();

function download(file, name) {
  const link = document.createElement('a');
  link.download = name;
  link.href = URL.createObjectURL(file);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
async function exportPages(signal, trial) {
  const {files,tabId,documentId} = source;
  const total = trial ? 1 : Number($('pages').value);
  if (!Number.isInteger(total) || total < 1 || total > 3000) throw new Error('Nhập tổng số trang từ 1 đến 3.000.');
  if (!trial && source.count && total !== source.count) throw new Error(`Đã phát hiện ${source.count} trang. Hãy đo lại nếu tổng số trang chưa đúng.`);
  const name = baseName($('name').value) + (trial ? ' - Trang 1' : '');
  const format = $('format').value;
  const cloud = drive && $('destination').value === 'cloud';
  const folder = format==='png' && !cloud && total>1 ? await window.showDirectoryPicker({mode:'readwrite'}) : null;
  if (cloud) await drive.connect(true, signal);
  const pdf = format === 'pdf' ? new PDF() : null;
  const pages = [], widths = [];
  const id = crypto.randomUUID();
  let began = false;
  const end = () => callPreview(tabId,'end',{id,documentId}).catch(() => {});
  try {
    if (!files) {
      const live = await callPreview(tabId,'begin',{id,documentId});
      began = true;
      signal.addEventListener('abort',end,{once:true});
      if (live.url !== source.url || live.name !== source.name || live.width !== source.width || live.height !== source.height) {
        throw new Error('Trang hoặc mức zoom đã thay đổi. Bấm Đo lại trước khi xuất.');
      }
    }
    for (let i=1; i<=total; i++) {
      signal.throwIfAborted();
      progress(`Đang xử lý trang ${i}/${total}…`,(i-1)/total);
      let image = files?.[i-1];
      if (!files) {
        const result = await callPreview(tabId,'next',{id,documentId});
        signal.throwIfAborted();
        image = await (await fetch(result.data)).blob();
      }
      const {width,height,file} = await addPage(pdf,image,signal);
      widths.push(Math.min(width,height));
      if (!pdf) pages.push({name:`${name} - ${String(i).padStart(4,'0')}.png`,file});
    }
  } finally {
    signal.removeEventListener('abort',end);
    if (began) await end();
  }
  signal.throwIfAborted();
  const min = Math.min(...widths);
  if (!files && min < .9 * Math.min(source.width,source.height) &&
      !confirm(`Có trang chỉ đạt ${count(min)} px theo cạnh ngắn. Vẫn lưu tài liệu?`)) {
    throw new Error('Chưa lưu. Hãy chờ trang nét rồi thử lại.');
  }
  progress('Đang đóng gói…',.98);
  const results = format === 'png' ? pages : [{name:name+'.'+format, file:pdf ? pdf.finish() : await zip(pages)}];
  let size = 0;
  for (const item of results) {
    signal.throwIfAborted();
    const {file,name:filename} = item;
    if (cloud) await drive.saveSingle(filename,file,signal);
    else if (folder) {
      try {
        await folder.getFileHandle(filename);
        throw new Error(`Đã có ${filename}. Chọn thư mục trống để tránh ghi đè.`);
      } catch (e) { if (e.name !== 'NotFoundError') throw e; }
      const handle = await folder.getFileHandle(filename,{create:true});
      const writer = await handle.createWritable();
      try {await writer.write(file); await writer.close();} catch(e) { await writer.abort().catch(()=>{}); throw e; }
    } else download(file,filename);
    size += file.size;
  }
  const where = cloud ? 'Đã lưu lên Drive' : folder ? 'Đã lưu vào thư mục' : 'Đã tạo tệp và yêu cầu Chrome tải xuống';
  say(`${where}. ${total} trang · ${bytes(size)}.\nCạnh ngắn nhỏ nhất ${count(min)} px (≈ ${ppi(min,min)} ppi).`,'good');
}
$('trial').onclick = () => run(signal => exportPages(signal,true));
$('export').onclick = () => run(signal => exportPages(signal,false));

for (const id of ['single','batch']) $(id).onclick = () => {
  $('one').hidden = id !== 'single';
  $('many').hidden = id !== 'batch';
  for (const key of ['single','batch']) $(key).setAttribute('aria-pressed',String(key===id));
  say();
};
$('setup').hidden = configured;
$('sync').hidden = $('savebox').hidden = !configured;
if (configured) {
  $('mode').textContent = 'Máy và Drive';
  installSync({$,drive,progress,say,run});
}
measure();
