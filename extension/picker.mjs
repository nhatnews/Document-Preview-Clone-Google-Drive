import {selectDirectory} from './local.mjs';

const channel = new BroadcastChannel(location.hash.slice(1));
const choose = document.getElementById('choose');
const status = document.getElementById('status');
channel.onmessage = async event => {
  if (event.data !== 'close') return;
  try {
    const tab = await chrome.tabs.getCurrent();
    await chrome.tabs.remove(tab.id);
  } catch { window.close(); }
};
choose.onclick = async () => {
  choose.disabled = true;
  status.textContent = '';
  try {
    const folder = await selectDirectory();
    if (folder) channel.postMessage(folder);
    else status.textContent = 'Chưa chọn được thư mục. Hãy thử một thư mục con hoặc bấm Hủy để quay lại.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    choose.disabled = false;
  }
};
document.getElementById('cancel').onclick = () => channel.postMessage(null);
window.addEventListener('pagehide', () => channel.postMessage(null));
