import {selectDirectory} from './local.mjs';

const channel = new BroadcastChannel(location.hash.slice(1));
const choose = document.getElementById('choose');
const cancel = document.getElementById('cancel');
const status = document.getElementById('status');
channel.onmessage = async event => {
  if (event.data === 'ready') {
    document.title = 'Thư mục lưu · Nét PDF';
    choose.hidden = cancel.hidden = true;
    document.querySelector('h1').textContent = 'Đã chọn thư mục lưu';
    document.getElementById('hint').textContent = 'Giữ tab này mở trong lúc quét và xuất PDF. Bạn có thể làm việc ở tab khác. Khi bạn đóng bảng bên hoặc đổi nơi lưu, Nét PDF sẽ tự đóng tab này.';
    const tab = await chrome.tabs.getCurrent();
    if (tab?.active && tab.openerTabId != null) {
      await chrome.tabs.update(tab.openerTabId,{active:true}).catch(()=>{});
    }
    return;
  }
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
cancel.onclick = () => channel.postMessage(null);
window.addEventListener('pagehide', () => channel.postMessage(null));
