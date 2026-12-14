// Runs in Chrome's isolated world. Only rendered img/canvas pixels are read.
// No Drive endpoints, page scripts, cookies, or external requests are used here.
export async function previewCommand(op, options = {}) {
  if (location.origin !== 'https://drive.google.com') return null;
  if (window !== window.top && (!window.frameElement || !window.frameElement.getClientRects().length)) return null;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const key = '__netPdfRead';
  const fail = message => { throw new Error(message); };
  function dimensions(el) {
    return el.tagName === 'IMG' ? [el.naturalWidth, el.naturalHeight] : [el.width, el.height];
  }
  function scroller(el) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (p.scrollHeight - p.clientHeight > 8 && /auto|scroll|overlay/.test(getComputedStyle(p).overflowY)) return p;
    }
    return document.scrollingElement;
  }
  function candidates(scope) {
    return [...scope.querySelectorAll('img,canvas')].map(el => {
      const rect = el.getBoundingClientRect();
      const [w,h] = dimensions(el);
      return {el,rect,w,h};
    }).filter(({el, rect, w, h}) =>
      rect.width >= 160 && rect.height >= 130 && w >= 320 && h >= 220 &&
      !el.closest('[hidden], [role=navigation], [role=toolbar]') &&
      // Drive marks visible page images as decorative when a text layer exists.
      (!el.closest('[aria-hidden=true]') || el.closest('[role=document]')) &&
      getComputedStyle(el).visibility === 'visible' && getComputedStyle(el).opacity !== '0' &&
      (el.tagName === 'CANVAS' || el.complete));
  }
  function identify() {
    const list = candidates(document).filter(({rect:r}) => r.bottom > 0 && r.right > 0 &&
      r.top < innerHeight && r.left < innerWidth);
    list.sort((a,b) => b.rect.width*b.rect.height - a.rect.width*a.rect.height || b.w-a.w);
    const page = list[0];
    if (!page || (page.el.closest('[role=grid], [role=listbox]') && !page.el.closest('[role=dialog], [role=document]'))) {
      fail('Mở một tệp ở chế độ xem trước, chờ trang rõ rồi đo lại. Cũng có thể chọn ảnh PNG trên máy.');
    }
    const root = scroller(page.el);
    const viewer = document.body;
    const header = viewer.innerText.slice(0,600);
    const labels = [...viewer.querySelectorAll('[aria-label], input[aria-valuemax]')];
    let count = 0;
    for (const el of labels) {
      const label = el.getAttribute('aria-label') || '';
      const n = label.match(/(?:trang|page)\s*\d+\s*(?:of|trên|\/|trong (?:tổng )?số)\s*(\d+)/i)?.[1]
        || (/(trang|page)/i.test(label) && (el.getAttribute('aria-valuemax') || el.max));
      if (Number(n) > 0) { count = Number(n); break; }
    }
    count ||= Number(header.match(/(?:trang|page)\s*\d*\s*\/\s*(\d+)/i)?.[1]) || 0;
    const title = document.title.replace(/\s*[-–]\s*Google Drive.*$/i,'').trim();
    const heading = [...viewer.querySelectorAll('[role=heading], h1, [data-tooltip]')]
      .find(el => el.getClientRects().length && /\.(pdf|docx?|pptx?)$/i.test(el.textContent.trim()) && el.textContent.length < 170);
    const toolbarName = header.split('\n')
      .find(line=>/\.(pdf|docx?|pptx?)$/i.test(line.trim()));
    const name = /\.(pdf|docx?|pptx?)$/i.test(title) ? title : (toolbarName || heading?.textContent.trim() || title || 'Tai-lieu');
    return { root, page, name, count };
  }
  try {
    const previous = globalThis[key];
    const zoomButton = () => [...document.querySelectorAll('[aria-label]')].find(el =>
      /^(zoom in|phóng to)$/i.test(el.ariaLabel?.trim() || '') && el.getClientRects().length &&
      !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    if (op === 'zoom') {
      const button = zoomButton();
      if (!button || previous) return {done:true};
      const {page,name} = identify();
      if (name !== options.name) fail('Đã chuyển sang tài liệu khác. Hãy đo lại.');
      if (Math.min(page.w,page.h) >= (options.target || 3200)) return {done:true};
      button.click();
      return {done:false,shortSide:Math.min(page.w,page.h)};
    }
    if (op === 'end') {
      if (previous?.id === options.id) {
        previous.root.scrollTop = previous.initial;
        delete globalThis[key];
      }
      return {ok:true};
    }
    if (op === 'probe' || op === 'begin') {
      const {root, page, name, count} = identify();
      if (op === 'begin') {
        if (previous && Date.now() - previous.time < 20000) fail('Một phiên đọc tài liệu khác đang chạy.');
        globalThis[key] = {
          id: options.id, root, initial:root.scrollTop, url:location.href, title:document.title,
          time: Date.now(), bottom: -Infinity, read: 0
        };
        root.scrollTop = 0;
      }
      return {name, count, width:page.w, height:page.h, url:location.href, canZoom:Boolean(zoomButton()),
        viewer:location.pathname.startsWith('/viewer/')};
    }
    const s = previous;
    if (!s || s.id !== options.id) fail('Phiên đọc đã kết thúc. Hãy đo lại.');
    const {root} = s;
    function guard() {
      if (globalThis[key] !== s || !root.isConnected || location.href !== s.url || document.title !== s.title) {
        fail('Tài liệu đã thay đổi. Đã dừng để tránh trộn trang.');
      }
      s.time = Date.now();
    }
    // A viewer may recycle page elements. Track each page by its position in the scroll area.
    const limit = Date.now()+(options.background?4000:18000);
    let stable = '', since = 0, lastAdvance = Date.now(), shortSide = 0;
    while (Date.now() < limit) {
      guard();
      const top = root === document.scrollingElement ? 0 : root.getBoundingClientRect().top;
      const visible = candidates(root).filter(p => p.rect.bottom > top && p.rect.top < top + root.clientHeight)
        .map(p => ({...p, y: p.rect.top - top + root.scrollTop}))
        .filter(p => p.y >= s.bottom - 5 && scroller(p.el) === root)
        .sort((a,b) => a.y-b.y || b.w-a.w);
      const p = visible[0];
      if (p) {
        const {el,rect,w,h,y} = p;
        const target = Math.min(Math.max(0,y - 10), root.scrollHeight - root.clientHeight);
        if (Math.abs(target-root.scrollTop)>12) {
          root.scrollTop = target;
          lastAdvance = Date.now();
          await pause(120);
          continue;
        }
        const stamp = [Math.round(y),w,h,el.currentSrc].join(':');
        if (stable !== stamp) { stable = stamp; since = Date.now(); }
        shortSide = Math.min(w,h);
        if (shortSide >= (options.minimum || 0) && Date.now() - since >= 650 && !el.closest('[aria-busy=true]')) {
          const labelled = el.closest('[data-page-number], [aria-label^="Page " i], [aria-label^="Trang " i]');
          const label = labelled?.getAttribute('aria-label') || '';
          const pageNumber = Number(labelled?.dataset.pageNumber || label.match(/^(?:trang|page)\s*(\d+)\b/i)?.[1]);
          if (pageNumber && pageNumber !== s.read+1) fail(`Cần trang ${s.read+1} nhưng gặp trang ${pageNumber}. Hãy chờ Drive tải lại.`);
          if (w*h>48000000 || Math.max(w,h)>16384) fail('Trang quá lớn. Hãy giảm zoom một nấc.');
          if (el.decode) await el.decode();
          if (!el.isConnected || dimensions(el)[0] !== w || dimensions(el)[1] !== h ||
              stamp !== [Math.round(y),w,h,el.currentSrc].join(':')) {
            stable = '';
            continue;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          try {
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0,0,w,h);
            ctx.drawImage(el,0,0,w,h);
            const data = canvas.toDataURL('image/png');
            if (!data.startsWith('data:image/png;base64,')) fail('Chrome không thể đọc ảnh ở kích thước này.');
            guard();
            s.bottom = y+rect.height;
            s.read++;
            return {data, width:w, height:h, number:s.read};
          } finally { canvas.width = canvas.height = 1; }
        }
      } else if (Date.now()-lastAdvance > 550) {
        // Scroll only as far as the next page boundary; never skip a slow page.
        const next = Math.min(root.scrollHeight-root.clientHeight, Number.isFinite(s.bottom) ? s.bottom+5 : 0);
        if (next > root.scrollTop+1) root.scrollTop = next;
        lastAdvance = Date.now();
      }
      await pause(105);
    }
    // The panel can retry this same page in front. Neither read nor bottom
    // advances until the page passes the original resolution/order checks.
    if (options.background) return {needsFocus:true};
    if (shortSide && shortSide < options.minimum) fail(`Trang ${s.read+1} chỉ đạt ${shortSide} px, cần ${options.minimum} px.`);
    fail(`Chưa đọc được trang ${s.read+1}. Kiểm tra tổng số trang, kết nối và chế độ xem từng trang.`);
  } catch (error) {
    return {error: error.name === 'SecurityError' ?
      'Chrome giới hạn đọc ảnh này. Hãy chọn các ảnh PNG được phép lưu trên máy.' : error.message};
  }
}

export async function callPreview(tabId, op, options) {
  // When a preview opens over the file list, Drive renders it in a separate same-origin frame.
  const target = op === 'probe' ? {tabId, allFrames:true} : {tabId, documentIds:[options.documentId]};
  const frames = await chrome.scripting.executeScript({
    target, func:previewCommand, args:[op, options || {}]
  });
  const injection = frames.find(f=>f.result?.viewer) || frames.find(f=>f.result && !f.result.error) || frames[0];
  const reply = injection?.result;
  if (!reply || reply.error) throw new Error(reply?.error || 'Không đọc được vùng xem trước.');
  return {...reply, documentId:injection.documentId};
}
