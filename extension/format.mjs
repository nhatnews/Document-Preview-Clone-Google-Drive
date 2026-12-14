// A4 at the short edge. Preserve the source ratio, including landscape pages.
export const A4 = 210 / 25.4 * 72;
export const ppi = (w, h) => Math.round(Math.min(w, h) * 72 / A4);
export function baseName(name) {
  return name.replace(/\.(pdf|pptx?|docx?|png|jpe?g|webp|zip)$/i, '')
    .normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim().slice(0, 145).replace(/[. ]+$/, '') || 'Tai-lieu';
}
const encoder = new TextEncoder();
const ascii = s => encoder.encode(s);
const pt = n => +n.toFixed(5);

export class PDF {
  #parts = [];
  #offsets = [0];
  #length = 0;
  #pages = [];
  constructor() {
    this.#append('%PDF-1.7\n%', new Uint8Array([226, 227, 207, 211]), '\n');
    this.#object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  }
  #append(...parts) {
    for (const part of parts) {
      const data = typeof part === 'string' ? ascii(part) : part;
      this.#parts.push(data);
      this.#length += data.size ?? data.byteLength;
    }
  }
  #object(id, ...body) {
    this.#offsets[id] = this.#length;
    this.#append(`${id} 0 obj\n`, ...body, '\nendobj\n');
  }
  // Input is a single zlib stream of opaque 8-bit RGB pixels, row major.
  add(width, height, rgb) {
    const scale = A4 / Math.min(width, height);
    const w = pt(scale * width), h = pt(scale * height);
    const id = 3 + this.#pages.length * 3;
    this.#pages.push(`${id} 0 R`);
    this.#object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}]
/Resources << /XObject << /Im ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
    this.#object(id + 1, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height}
/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${rgb.size} >>\nstream\n`, rgb, '\nendstream');
    const commands = `q\n${w} 0 0 ${h} 0 0 cm\n/Im Do\nQ\n`;
    this.#object(id + 2, `<< /Length ${commands.length} >>\nstream\n`, commands, 'endstream');
  }
  finish() {
    if (!this.#pages.length) throw new Error('Chưa có trang nào để lưu.');
    this.#object(2, `<< /Type /Pages /Count ${this.#pages.length} /Kids [${this.#pages.join(' ')}] >>`);
    const start = this.#length;
    const n = this.#offsets.length;
    this.#append(`xref\n0 ${n}\n0000000000 65535 f \n`);
    for (const at of this.#offsets.slice(1)) this.#append(`${String(at).padStart(10, '0')} 00000 n \n`);
    this.#append(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(this.#parts, { type: 'application/pdf' });
  }
}

export function validateSize(w, h) {
  if (w < 1 || h < 1 || w > 16384 || h > 16384 || w * h > 48000000) {
    throw new Error(`Ảnh ${w} × ${h} px ngoài giới hạn. Hãy giảm zoom một nấc.`);
  }
}

// Work in strips so we never allocate an extra full-page RGB copy.
async function compress(ctx, width, height, signal) {
  const deflater = new CompressionStream('deflate');
  const result = new Response(deflater.readable).blob();
  const writer = deflater.writable.getWriter();
  try {
    for (let y = 0; y < height; y += 96) {
      signal?.throwIfAborted();
      const data = ctx.getImageData(0, y, width, Math.min(96, height-y)).data;
      const rgb = new Uint8Array(data.length / 4 * 3);
      for (let i = 0, j = 0; i < data.length; i += 4) {
        rgb[j++] = data[i]; rgb[j++] = data[i+1]; rgb[j++] = data[i+2];
      }
      await writer.write(rgb);
    }
    await writer.close();
    return await result;
  } catch (e) {
    await writer.abort(e).catch(() => {});
    await result.catch(() => {});
    throw e;
  }
}

export async function addPage(pdf, file, signal) {
  const img = await createImageBitmap(file);
  const { width, height } = img;
  let canvas;
  try {
    validateSize(width, height);
    canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', {alpha: false, willReadFrequently: true});
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0);
    img.close();
    if (pdf) pdf.add(width, height, await compress(ctx, width, height, signal));
    else if (file.type !== 'image/png') file = await canvas.convertToBlob({ type: 'image/png' });
    return {width, height, file};
  } finally {
    img.close();
    if (canvas) canvas.width = canvas.height = 1;
  }
}

// PNGs are compressed already. A stored ZIP keeps both the original bytes and order.
const table = Uint32Array.from({length:256}, (_,n) => {
  for (let i=0; i<8; i++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : (n >>> 1);
  return n;
});
function header(...values) {
  const data = new Uint8Array(values.reduce((s,v) => s + (Array.isArray(v) ? 4 : 2), 0));
  const view = new DataView(data.buffer);
  let at = 0;
  for (const v of values) {
    if (Array.isArray(v)) { view.setUint32(at, v[0], true); at += 4; }
    else { view.setUint16(at, v, true); at += 2; }
  }
  return data;
}
export async function zip(pages) {
  const parts = [], toc = [];
  let size = 0, tocSize = 0;
  for (const {name, file} of pages) {
    const path = ascii(name);
    let crc = -1;
    for (const byte of new Uint8Array(await file.arrayBuffer())) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
    const common = [20, 2048, 0, 0, 33, [~crc], [file.size], [file.size], path.length, 0];
    const local = header([0x04034b50], ...common);
    const central = header([0x02014b50], 20, ...common, 0, 0, 0, [0], [size]);
    parts.push(local, path, file);
    toc.push(central, path);
    size += local.length + path.length + file.size;
    tocSize += central.length + path.length;
    if (size + tocSize >= 2**32 || pages.length >= 65535) throw new Error('Tệp ZIP quá lớn. Hãy chia nhỏ tài liệu.');
  }
  return new Blob([...parts, ...toc, header([0x06054b50], 0, 0, pages.length, pages.length, [tocSize], [size], 0)],
    {type:'application/zip'});
}
