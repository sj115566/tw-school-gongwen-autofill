/*
 * 公文 zip 解壓與附件預覽小工具（kcg-zip.js，高雄版 SWeb 公告面板用）
 * 掛在 globalThis.GW_ZIP，共用的 panel.js 有偵測到才會：
 *   1. 讓拖放區接受「公文 zip」，解開後把本文 PDF 與附件交給原本的解析流程
 *   2. 在附件清單每列加「👁」按鈕，上傳前可先點開確認內容
 *
 * 只用瀏覽器內建 API（DataView 讀 ZIP 目錄、DecompressionStream('deflate-raw') 解壓、TextDecoder 處理 Big5 檔名），
 * 不引入第三方套件、不需要任何新權限，全程在本機處理。
 *
 * 安全防護：
 *   - 壓縮檔本身上限 50MB、解開後總大小上限 80MB（防 zip bomb，解壓時邊解邊算，超過立即中止）、檔案數上限 50 個
 *   - 有密碼（加密）的壓縮檔整包拒絕，提示先自己解壓縮
 *   - 檔名只取最後一段並消毒：不會出現 ..、路徑、控制字元；__MACOSX、.DS_Store、desktop.ini、Thumbs.db、~$ 暫存檔一律略過
 *   - 子資料夾扁平化，同名檔自動加「 (2)」去重；CRC 不符的條目略過
 */
(function (root) {
  'use strict';

  const LIMITS = {
    maxZipBytes: 50 * 1024 * 1024,
    maxTotalBytes: 80 * 1024 * 1024,
    maxEntries: 50,
    maxRecords: 1000, // 目錄紀錄（含資料夾、垃圾檔）的硬上限，避免惡意檔案塞爆
  };

  const MSG = {
    TOO_BIG: (n) => `這個壓縮檔太大了（${(n / 1048576).toFixed(1)} MB，上限 ${LIMITS.maxZipBytes / 1048576} MB），請先解壓縮，只拖入要公告的檔案。`,
    BOMB: () => `這個壓縮檔解開後超過 ${LIMITS.maxTotalBytes / 1048576} MB，為了安全不幫您解開，請先解壓縮，只拖入要公告的檔案。`,
    TOO_MANY: (n) => `這個壓縮檔裡有 ${n} 個檔案（上限 ${LIMITS.maxEntries} 個），請先解壓縮，只拖入要公告的檔案。`,
    ENCRYPTED: () => '這個壓縮檔有密碼，請先解壓縮再拖進來。',
    BAD_ZIP: () => '這個壓縮檔讀不出來（可能已損毀或不是 zip 格式），請先用電腦解壓縮看看，再把檔案拖進來。',
    ZIP64: () => '這個壓縮檔格式太新或太大（ZIP64），請先解壓縮，只拖入要公告的檔案。',
    NO_STREAM: () => '這個瀏覽器不支援解壓縮，請先自己解壓縮，再把檔案拖進來。',
    EMPTY: () => '這個壓縮檔裡沒有可用的檔案。',
  };

  function zipError(code, ...args) {
    const e = new Error(MSG[code] ? MSG[code](...args) : code);
    e.code = code;
    return e;
  }

  const MIME = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', bmp: 'image/bmp', txt: 'text/plain', csv: 'text/csv',
    odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
    odp: 'application/vnd.oasis.opendocument.presentation',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    rtf: 'application/rtf', zip: 'application/zip',
  };
  const extOf = (name) => ((String(name).match(/\.([A-Za-z0-9]+)$/) || [])[1] || '').toLowerCase();
  const mimeOf = (name) => MIME[extOf(name)] || 'application/octet-stream';

  function isZipFile(file) {
    if (!file) return false;
    return /\.zip$/i.test(file.name || '') || /^application\/(x-)?zip(-compressed)?$/i.test(file.type || '');
  }

  // ---------- 檔名 ----------
  const JUNK_BASE = /^(?:\.ds_store|desktop\.ini|thumbs\.db|ehthumbs\.db|icon\r?)$/i;
  // 回傳消毒後的檔名；是垃圾檔或不合法就回傳 ''（呼叫端略過）
  function sanitizeName(raw) {
    const parts = String(raw || '').replace(/\\/g, '/').split('/').filter((s) => s !== '');
    if (!parts.length) return '';
    if (parts.some((s) => /^__MACOSX$/i.test(s))) return '';
    let base = parts[parts.length - 1];
    if (JUNK_BASE.test(base) || base.startsWith('._') || base.startsWith('~$') || base.startsWith('.')) return '';
    base = base
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/^[\s.]+|[\s.]+$/g, '');
    if (!base || base === '.' || base === '..' || /^\.+$/.test(base)) return '';
    if (base.length > 180) {
      const ext = (base.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
      base = base.slice(0, 180 - ext.length) + ext;
    }
    return base;
  }

  function uniqueName(name, taken) {
    let out = name;
    let n = 2;
    while (taken.has(out.toLowerCase())) {
      const m = name.match(/^(.*?)(\.[A-Za-z0-9]{1,8})?$/);
      out = `${m[1]} (${n++})${m[2] || ''}`;
    }
    taken.add(out.toLowerCase());
    return out;
  }

  function decodeName(bytes, utf8Flag) {
    if (utf8Flag) return new TextDecoder('utf-8').decode(bytes);
    // 沒有 UTF-8 旗標：先試 UTF-8（很多工具不設旗標），不合法再當 Big5（Windows 中文版內建壓縮）
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { /* fall through */ }
    try { return new TextDecoder('big5').decode(bytes); } catch (e) { /* fall through */ }
    return new TextDecoder('latin1').decode(bytes);
  }

  // Info-ZIP Unicode Path（0x7075）：舊工具會另外存一份 UTF-8 檔名
  function unicodePathFromExtra(u8, start, len) {
    let p = start;
    const end = start + len;
    while (p + 4 <= end) {
      const id = u8[p] | (u8[p + 1] << 8);
      const sz = u8[p + 2] | (u8[p + 3] << 8);
      if (id === 0x7075 && sz >= 5 && p + 4 + sz <= end && u8[p + 4] === 1) {
        try { return new TextDecoder('utf-8', { fatal: true }).decode(u8.subarray(p + 9, p + 4 + sz)); } catch (e) { return ''; }
      }
      p += 4 + sz;
    }
    return '';
  }

  // ---------- CRC32 ----------
  let CRC_TABLE = null;
  function crc32(u8) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        CRC_TABLE[i] = c >>> 0;
      }
    }
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // ---------- 解壓 ----------
  async function inflateRaw(bytes, limit) {
    if (typeof DecompressionStream !== 'function') throw zipError('NO_STREAM');
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) {
          try { await reader.cancel(); } catch (e) { /* ignore */ }
          throw zipError('BOMB');
        }
        chunks.push(value);
      }
    } catch (e) {
      if (e && e.code) throw e;
      throw zipError('BAD_ZIP');
    }
    const out = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }

  function findEocd(dv) {
    const min = Math.max(0, dv.byteLength - 22 - 0xffff);
    for (let p = dv.byteLength - 22; p >= min; p--) {
      if (dv.getUint32(p, true) === 0x06054b50) return p;
    }
    return -1;
  }

  /**
   * 解開 zip。回傳 { files: File[], skipped: [{ name, reason }] }
   * 失敗時丟出帶 code 的 Error（TOO_BIG、BOMB、TOO_MANY、ENCRYPTED、BAD_ZIP、ZIP64、NO_STREAM、EMPTY），message 可直接給老師看
   * opts.taken：已用掉的檔名（小寫 Set），讓多個 zip／一起拖入的散檔不會撞名
   */
  async function extract(file, opts) {
    const taken = (opts && opts.taken) || new Set();
    if (!file || typeof file.arrayBuffer !== 'function') throw zipError('BAD_ZIP');
    if (file.size > LIMITS.maxZipBytes) throw zipError('TOO_BIG', file.size);
    const buf = await file.arrayBuffer();
    if (buf.byteLength < 22) throw zipError('BAD_ZIP');
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    const eocd = findEocd(dv);
    if (eocd < 0) throw zipError('BAD_ZIP');
    const records = dv.getUint16(eocd + 10, true);
    const cdSize = dv.getUint32(eocd + 12, true);
    const cdOff = dv.getUint32(eocd + 16, true);
    if (records === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) throw zipError('ZIP64');
    if (records > LIMITS.maxRecords) throw zipError('TOO_MANY', records);
    if (cdOff + cdSize > eocd) throw zipError('BAD_ZIP');

    // 第一輪：讀目錄、檢查加密、數量與宣告大小，全部通過才開始解壓
    const entries = [];
    const skipped = [];
    let p = cdOff;
    for (let i = 0; i < records; i++) {
      if (p + 46 > eocd || dv.getUint32(p, true) !== 0x02014b50) throw zipError('BAD_ZIP');
      const flags = dv.getUint16(p + 8, true);
      const method = dv.getUint16(p + 10, true);
      const crc = dv.getUint32(p + 16, true);
      const compSize = dv.getUint32(p + 20, true);
      const size = dv.getUint32(p + 24, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      if (p + 46 + nameLen + extraLen + commentLen > eocd) throw zipError('BAD_ZIP');
      const nameBytes = u8.subarray(p + 46, p + 46 + nameLen);
      const rawName = unicodePathFromExtra(u8, p + 46 + nameLen, extraLen) || decodeName(nameBytes, !!(flags & 0x800));
      p += 46 + nameLen + extraLen + commentLen;
      if (/[\\/]$/.test(rawName)) continue; // 資料夾
      if ((flags & 0x1) || method === 99) throw zipError('ENCRYPTED');
      if (compSize === 0xffffffff || size === 0xffffffff || localOff === 0xffffffff) throw zipError('ZIP64');
      const name = sanitizeName(rawName);
      if (!name) { skipped.push({ name: rawName, reason: 'junk' }); continue; }
      if (method !== 0 && method !== 8) { skipped.push({ name, reason: 'method' }); continue; }
      entries.push({ rawName, name, method, crc, compSize, size, localOff });
    }
    if (entries.length > LIMITS.maxEntries) throw zipError('TOO_MANY', entries.length);
    const declared = entries.reduce((s, e) => s + e.size, 0);
    if (declared > LIMITS.maxTotalBytes) throw zipError('BOMB');

    // 第二輪：逐個解壓（實際大小不能超過宣告大小，總量也不能超過上限）
    const files = [];
    let total = 0;
    for (const e of entries) {
      const lp = e.localOff;
      if (lp + 30 > buf.byteLength || dv.getUint32(lp, true) !== 0x04034b50) throw zipError('BAD_ZIP');
      if (dv.getUint16(lp + 6, true) & 0x1) throw zipError('ENCRYPTED');
      const start = lp + 30 + dv.getUint16(lp + 26, true) + dv.getUint16(lp + 28, true);
      const end = start + e.compSize;
      if (end > buf.byteLength) throw zipError('BAD_ZIP');
      const comp = u8.subarray(start, end);
      let data;
      if (e.method === 0) {
        if (e.compSize !== e.size) throw zipError('BAD_ZIP');
        data = comp.slice();
      } else {
        data = await inflateRaw(comp, Math.min(e.size, LIMITS.maxTotalBytes - total));
      }
      total += data.length;
      if (total > LIMITS.maxTotalBytes) throw zipError('BOMB');
      if (data.length !== e.size || crc32(data) !== e.crc) { skipped.push({ name: e.name, reason: 'crc' }); continue; }
      const finalName = uniqueName(e.name, taken);
      files.push(new File([data], finalName, { type: mimeOf(finalName) }));
    }
    if (!files.length) throw zipError('EMPTY');
    return { files, skipped };
  }

  // ---------- 附件預覽 ----------
  const PREVIEW_IMG = /^(png|jpe?g|gif|webp|bmp)$/;
  // 'tab'＝可以另開分頁預覽；'text'＝純文字（先轉 UTF-8 再預覽）；'download'＝瀏覽器開不了，改下載
  function previewKind(name) {
    const ext = extOf(name);
    if (ext === 'pdf' || PREVIEW_IMG.test(ext)) return 'tab';
    if (ext === 'txt' || ext === 'csv') return 'text';
    return 'download';
  }

  // 純文字：UTF-8 讀不通就當 Big5（臺灣公務系統匯出的 csv 常是 Big5），轉成 UTF-8 才不會變亂碼
  // 依檔案實際的副檔名（file.name）判斷，不看老師改過的上傳檔名
  async function toPreviewBlob(file) {
    const kind = previewKind(file.name);
    if (kind === 'text') {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) {
        try { text = new TextDecoder('big5').decode(bytes); } catch (e2) { text = new TextDecoder('utf-8').decode(bytes); }
      }
      return new Blob([text], { type: 'text/plain;charset=utf-8' });
    }
    return new Blob([file], { type: mimeOf(file.name) });
  }

  const api = { LIMITS, isZipFile, sanitizeName, uniqueName, extract, previewKind, toPreviewBlob, mimeOf, crc32 };
  root.GW_ZIP = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
