const mode = 'readwrite';

export async function writable(folder) {
  return await folder.queryPermission({mode}) === 'granted';
}

export async function selectDirectory() {
  if (!window.showDirectoryPicker) throw new Error('Trình duyệt này chưa hỗ trợ chọn thư mục. Hãy dùng Chrome trên máy tính.');
  try {
    const folder = await window.showDirectoryPicker({mode, id:'netpdf'});
    if (await folder.requestPermission({mode}) === 'granted') return folder;
  } catch (error) {
    if (error.name === 'AbortError') return null;
    if (!['NotAllowedError','SecurityError'].includes(error.name)) throw error;
  }
  throw new Error('Chưa có quyền đọc và ghi. Chọn một thư mục con rồi cho phép Chrome truy cập.');
}

// Chrome can revoke a session grant when the last extension tab closes, even
// with the side panel open. Keep the picker until the panel releases the folder.
export async function pickDirectory(signal) {
  const currentTab = await chrome.tabs.getCurrent();
  signal.throwIfAborted();
  if (currentTab) {
    const folder = await selectDirectory();
    return folder && {folder};
  }
  const [previous] = await chrome.tabs.query({active:true,currentWindow:true});
  signal.throwIfAborted();
  const id = crypto.randomUUID();
  const url = chrome.runtime.getURL('picker.html#'+id);
  const tab = await chrome.tabs.create({url,windowId:previous?.windowId,openerTabId:previous?.id});
  const channel = new BroadcastChannel(id);
  let closed = false;
  const release = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('pagehide',release);
    channel.postMessage('close');
    channel.close();
  };
  window.addEventListener('pagehide',release);
  let removed, stop, folder;
  try {
    folder = await new Promise((resolve,reject) => {
      removed = tabId => { if (tabId === tab.id) resolve(null); };
      stop = () => reject(signal.reason);
      chrome.tabs.onRemoved.addListener(removed);
      signal.addEventListener('abort',stop,{once:true});
      signal.throwIfAborted();
      channel.onmessage = event => resolve(event.data);
      channel.onmessageerror = () => reject(new Error('Không nhận được thư mục. Hãy chọn lại.'));
    });
    signal.throwIfAborted();
    if (!folder) return null;
    channel.postMessage('ready');
    return {folder,release};
  } finally {
    chrome.tabs.onRemoved.removeListener(removed);
    signal.removeEventListener('abort',stop);
    channel.onmessage = channel.onmessageerror = null;
    if (!folder || signal.aborted) release();
    // Stop can run before the new tab has installed its message listener.
    if (signal.aborted) {
      const current = await chrome.tabs.get(tab.id).catch(()=>null);
      if ((current?.pendingUrl || current?.url) === url) await chrome.tabs.remove(tab.id).catch(()=>{});
    }
  }
}
