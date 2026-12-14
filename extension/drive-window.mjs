import { delay } from './export.mjs';

// Only the selected tab in each window can reliably repaint Drive's virtual
// lists and lazy pages. Stagger the windows so they don't fully cover each other.
const slots=new Set();
function bounds(slot) {
  const width=Math.min(1100,screen.availWidth), height=Math.min(820,screen.availHeight);
  return {width,height,
    left:screen.availLeft+Math.min(slot*24,screen.availWidth-width),
    top:screen.availTop+Math.min(slot*24,screen.availHeight-height)};
}

const hiddenMessage='Hãy giữ cửa sổ xử lý Drive mở và không thu nhỏ trong lúc quét và xuất PDF.';

// Own only the tab we opened, never the user's original tab or an entire
// window. In particular, don't close a tab the user has navigated elsewhere.
export async function withDriveWindow(url,signal,task) {
  signal.throwIfAborted();
  let slot=0;
  while (slots.has(slot)) slot++;
  slots.add(slot);
  let tabId, windowId, closing;
  const target=new URL(url);
  const path=p=>p.replace(/\/u\/\d+\//,'/').replace(/\/$/,'');
  const belongs=tab=>{
    const address=tab.pendingUrl || tab.url;
    if (!address) return false;
    const location=new URL(address);
    return location.origin===target.origin && path(location.pathname)===path(target.pathname);
  };
  const close=()=>closing ??= chrome.tabs.get(tabId).then(tab=>{
    if (belongs(tab)) return chrome.tabs.remove(tabId);
  }).catch(()=>{}); // Already closed.
  const check=async(loading=false)=>{
    signal.throwIfAborted();
    const tab=await chrome.tabs.get(tabId);
    // Chrome may omit both URLs while the first navigation is committing.
    if (loading && (tab.status!=='complete' || tab.pendingUrl)) return tab;
    if (!belongs(tab)) throw new Error('Tab Drive đã chuyển sang trang khác. Đã dừng để tránh đọc nhầm tài liệu.');
    return tab;
  };
  // Drive can defer high-resolution images even in a visible, unfocused
  // window. Only stalled operations take turns in front, across all panels.
  const focus=fn=>navigator.locks.request('net-pdf-preview-focus',{signal},async()=>{
    const tab=await check();
    if (!tab.active || tab.windowId!==windowId || (await chrome.windows.get(windowId)).state==='minimized') {
      throw new Error(hiddenMessage);
    }
    const previous=await chrome.windows.getLastFocused();
    try {
      signal.throwIfAborted();
      await chrome.windows.update(windowId,{focused:true});
      await delay(250,signal);
      await check();
      return await fn();
    } finally {
      // Don't undo a manual switch by the user while the operation was running.
      if (previous.focused && previous.id!==windowId &&
          (await chrome.windows.get(windowId).catch(()=>null))?.focused) {
        await chrome.windows.update(previous.id,{focused:true}).catch(()=>{});
      }
    }
  });
  try {
    const win=await chrome.windows.create({url,type:'popup',focused:false,...bounds(slot)});
    windowId=win.id;
    const [tab]=win.tabs?.length ? win.tabs : await chrome.tabs.query({windowId});
    if (!tab) throw new Error('Không mở được cửa sổ xử lý Drive.');
    tabId=tab.id;
    signal.addEventListener('abort',close,{once:true});
    const deadline=Date.now()+45000;
    while (Date.now()<deadline) {
      const info=await check(true);
      if (info.status==='complete' && !info.pendingUrl) {
        const result=await task({tabId,check,focus});
        await check();
        return result;
      }
      await delay(230,signal);
    }
    throw new Error('Drive tải quá lâu. Hãy thử lại.');
  } catch (error) {
    signal.throwIfAborted();
    if (/No tab with id|tab was closed|No window with id/i.test(error.message)) {
      throw new Error('Cửa sổ xử lý Drive đã đóng. Hãy thử lại.');
    }
    if (windowId!=null && (await chrome.windows.get(windowId).catch(()=>null))?.state==='minimized') {
      throw new Error(hiddenMessage);
    }
    throw error;
  } finally {
    signal.removeEventListener('abort',close);
    if (tabId!=null) await close();
    slots.delete(slot);
  }
}
