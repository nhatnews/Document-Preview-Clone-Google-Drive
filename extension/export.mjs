import { addPage, PDF } from './format.mjs';
import { callPreview } from './preview.mjs';

export function delay(ms, signal) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const stop = () => {clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);
    signal.addEventListener('abort',stop,{once:true});
  });
}

// During zoom Drive briefly removes the current image before painting a sharper one.
async function waitForImage(read,signal,background=false) {
  const until=Date.now()+(background?4000:9000);
  while (true) {
    signal.throwIfAborted();
    try { return await read(); }
    catch(e) {
      if (!/chờ trang rõ|vùng xem trước|đang tải/i.test(e.message)) throw e;
      if (Date.now()>=until) {
        if (background) return;
        throw e;
      }
      await delay(320,signal);
    }
  }
}

export async function zoomPreview(source, signal, notify, target=3200, background=false) {
  const {tabId,documentId,name} = source;
  if (!source.canZoom || Math.min(source.width,source.height)>=target) return source;
  let clicked=false, best=Math.min(source.width,source.height), since=Date.now();
  for (let i=0;i<14;i++) {
    signal.throwIfAborted();
    notify('Đang tăng zoom…',i/14);
    const reply = await waitForImage(()=>callPreview(tabId,'zoom',{documentId,name,target}),signal,background);
    if (!reply) return;
    if (reply.done) break;
    if (reply.shortSide>best) { best=reply.shortSide; since=Date.now(); }
    if (background && Date.now()-since>3000) return;
    clicked=true;
    await delay(480,signal);
  }
  notify('Đang chờ ảnh rõ…',.95);
  if (clicked) await delay(900,signal);
  let last;
  const deadline=Date.now()+6000;
  while (true) {
    signal.throwIfAborted();
    const data = await waitForImage(()=>callPreview(tabId,'probe'),signal,background);
    if (!data) return;
    if (data.documentId!==documentId || data.name!==name) throw new Error('Tài liệu đã thay đổi. Hãy đo lại.');
    if (background && Math.min(data.width,data.height)<target && Date.now()-since>3000) return;
    if (last?.width===data.width && last.height===data.height &&
        (Math.min(data.width,data.height)>=target || Date.now()>=deadline)) return {...data,tabId};
    if (Date.now()>deadline+2500) throw new Error('Ảnh chưa ổn định sau khi tăng zoom.');
    last=data;
    await delay(380,signal);
  }
}

// The same capture and lossless encoder are used in the single and folder views.
export async function collectPages({source,total,format='pdf',name,signal,notify,minimum=0,encode=fn=>fn(),focus}) {
  if (!Number.isInteger(total) || total<1 || total>3000) throw new Error('Chưa xác định được tổng số trang hợp lệ.');
  const {files,tabId,documentId} = source;
  const pdf = format==='pdf' ? new PDF() : null;
  const pages = [];
  let min=Infinity;
  const id = crypto.randomUUID();
  let began = false;
  const end = () => callPreview(tabId,'end',{id,documentId}).catch(() => {});
  try {
    if (!files) {
      signal.throwIfAborted();
      const live = await waitForImage(()=>callPreview(tabId,'begin',{id,documentId}),signal);
      began = true;
      signal.addEventListener('abort',end,{once:true});
      if (live.url !== source.url || live.name !== source.name || live.width !== source.width ||
          live.height !== source.height || (source.count && live.count && live.count!==source.count)) {
        throw new Error('Trang hoặc mức zoom đã thay đổi. Hãy thử lại.');
      }
    }
    for (let i=1; i<=total; i++) {
      signal.throwIfAborted();
      notify(`Trang ${i}/${total}`,(i-1)/total);
      let image = files?.[i-1];
      if (!files) {
        const read=background=>callPreview(tabId,'next',{id,documentId,minimum,background});
        let result=await read(Boolean(focus));
        if (result.needsFocus) {
          notify(`Trang ${i}/${total} · Chờ đưa cửa sổ Drive lên trước…`,(i-1)/total);
          result=await focus(()=>read(false));
        }
        signal.throwIfAborted();
        if (result.number!==i) throw new Error('Sai thứ tự trang. Hãy thử lại.');
        image = await (await fetch(result.data)).blob();
      }
      const {width,height,file} = await encode(async()=>{
        signal.throwIfAborted();
        return addPage(pdf,image,signal);
      });
      min=Math.min(min,width,height);
      if (!pdf) pages.push({name:`${name} - ${String(i).padStart(4,'0')}.png`,file});
    }
  } finally {
    signal.removeEventListener('abort',end);
    if (began) await end();
  }
  signal.throwIfAborted();
  return {min,pages,pdf:pdf?.finish()};
}
