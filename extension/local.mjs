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

// Chrome may dismiss the directory permission prompt in a side panel.
// A regular tab can show it. BroadcastChannel preserves the directory handle.
export async function pickDirectory(signal) {
  const currentTab = await chrome.tabs.getCurrent();
  signal.throwIfAborted();
  if (currentTab) return selectDirectory();
  const id = crypto.randomUUID();
  const url = chrome.runtime.getURL('picker.html#'+id);
  const tab = await chrome.tabs.create({url});
  const channel = new BroadcastChannel(id);
  const closePicker = () => channel.postMessage('close');
  window.addEventListener('pagehide',closePicker);
  let removed, stop;
  try {
    return await new Promise((resolve,reject) => {
      removed = tabId => { if (tabId === tab.id) resolve(null); };
      stop = () => reject(signal.reason);
      chrome.tabs.onRemoved.addListener(removed);
      signal.addEventListener('abort',stop,{once:true});
      signal.throwIfAborted();
      channel.onmessage = event => resolve(event.data);
      channel.onmessageerror = () => reject(new Error('Không nhận được thư mục. Hãy chọn lại.'));
    });
  } finally {
    window.removeEventListener('pagehide',closePicker);
    chrome.tabs.onRemoved.removeListener(removed);
    signal.removeEventListener('abort',stop);
    // Acknowledge receipt on this picker's private channel. The panel may
    // not be able to see the helper URL in chrome.tabs.get().
    closePicker();
    channel.close();
    // Stop can run before the new tab has installed its message listener.
    if (signal.aborted) {
      const current = await chrome.tabs.get(tab.id).catch(()=>null);
      if ((current?.pendingUrl || current?.url) === url) await chrome.tabs.remove(tab.id).catch(()=>{});
    }
  }
}
