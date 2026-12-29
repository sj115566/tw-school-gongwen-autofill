/*
 * 自選存檔資料夾（高雄版）：老師在「⚙ 我的設定」用 Chrome 內建的資料夾選擇器選一個資料夾，
 * 之後「📥 存檔」「✉ 轉寄存附件」就直接寫進那個資料夾，不經過 Chrome 下載，
 * 所以就算 Chrome 開著「下載前先詢問每個檔案的儲存位置」也不會逐檔跳視窗，也不會改動老師的下載設定。
 *
 * 安全原則：
 *   - 只寫在老師選的資料夾「底下」：每一層名稱都消毒，「.」「..」、斜線、Windows 保留字一律換掉，不會跑到上層
 *   - 絕不覆蓋：同名檔案自動改成「檔名(2).pdf」「檔名(3).pdf」
 *   - 沒選資料夾、權限失效（授權時選了「這次允許」，關掉設定頁分頁後就會失效）、寫入失敗：回報原因，由背景程式改走原本的 Chrome 下載，不會漏存
 *   - 不需要新增任何權限（File System Access API 不用在 manifest 宣告）
 *
 * 背景程式（service worker）與設定頁都會載入；Node 測試可用 module.exports 測純函式與 createSaver。
 */
(function (root) {
  'use strict';

  const DB_NAME = 'gw-savedir';
  const STORE = 'kv';
  const KEY = 'root';
  const MAX_DUP = 999;
  // Windows 不能用的字元、控制字元；保留裝置名稱（CON、NUL、COM1…）
  const BAD_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]+/g;
  const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

  // 單一層名稱消毒：不能含路徑分隔、不能是「.」「..」或空白、結尾不能是點或空白
  function safeSegment(name, maxLen) {
    let s = String(name == null ? '' : name).replace(BAD_CHARS, '_').trim();
    s = s.replace(/[. ]+$/, '');
    if (s.length > (maxLen || 120)) {
      const dot = s.lastIndexOf('.');
      const ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : '';
      s = s.slice(0, (maxLen || 120) - ext.length).replace(/[. ]+$/, '') + ext;
    }
    if (!s || /^\.+$/.test(s)) return '_';
    if (RESERVED.test(s)) return '_' + s;
    return s;
  }

  // 背景程式給的資料夾路徑（例如「公文/115年12月/文號_主旨」）→ 寫在自選資料夾底下的各層名稱。
  // 自選資料夾就是原本的「下載／公文」，所以開頭的「公文」那一層拿掉；其他（例如「公文轉寄」）照留。
  function relSegments(folderPath) {
    const parts = String(folderPath || '').split(/[\\/]+/).map((p) => p.trim()).filter((p) => p && p !== '.' && p !== '..');
    if (parts[0] === '公文') parts.shift();
    return parts.map((p) => safeSegment(p, 80));
  }

  // 「名稱.pdf」→ 第 n 個候選：「名稱(n).pdf」
  function dupName(name, n) {
    if (n < 2) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)}(${n})${name.slice(dot)}` : `${name}(${n})`;
  }

  function b64ToBytes(b64) {
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // ---- IndexedDB：只存一個資料夾權杖（FileSystemDirectoryHandle） ----
  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function kv(mode, fn) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req && 'result' in req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
  const getHandle = () => kv('readonly', (s) => s.get(KEY)).then((h) => h || null);
  const setHandle = (h) => kv('readwrite', (s) => s.put(h, KEY));
  const clearHandle = () => kv('readwrite', (s) => s.delete(KEY));

  // granted：可以直接寫；prompt：要老師在設定頁按一次「重新允許」並選「每次造訪時允許」；denied：被拒絕；unset：還沒選
  async function permissionOf(handle) {
    if (!handle) return 'unset';
    if (typeof handle.queryPermission !== 'function') return 'granted';
    try { return await handle.queryPermission({ mode: 'readwrite' }); } catch (e) { return 'prompt'; }
  }

  // 找一個不會蓋掉既有檔案的名稱：同名檔案或同名資料夾都算已存在
  async function freeName(dir, name) {
    for (let n = 1; n <= MAX_DUP; n++) {
      const cand = dupName(name, n);
      try {
        await dir.getFileHandle(cand);
      } catch (e) {
        const code = e && e.name;
        if (code === 'NotFoundError') return cand;
        if (code === 'TypeMismatchError') continue; // 同名的是資料夾
        throw e;
      }
    }
    throw new Error('同名檔案太多（超過 ' + MAX_DUP + ' 個）');
  }

  const HINT_ASK = '若 Chrome 開著「下載前先詢問每個檔案的儲存位置」會逐檔跳出存檔視窗，可到「⚙ 我的設定」自選存檔資料夾就不會跳';

  function reasonText(reason, extra) {
    if (reason === 'unset') return '';
    if (reason === 'prompt' || reason === 'denied') return '自選存檔資料夾需要重新允許（授權時選了「這次允許」，關掉設定頁分頁後就會失效），這次先改存到 Chrome 下載資料夾；請到「⚙ 我的設定」按「🔓 重新允許」，在跳出的視窗選「每次造訪時允許」';
    if (reason === 'missing') return '找不到自選存檔資料夾（可能被移動、改名或刪除），這次先改存到 Chrome 下載資料夾；請到「⚙ 我的設定」重新選擇';
    return '寫入自選存檔資料夾失敗' + (extra ? '（' + extra + '）' : '') + '，沒存進去的檔案已改存到 Chrome 下載資料夾';
  }

  /*
   * 寫入自選資料夾。files：[{ name, b64 | bytes, type }]（name 已由背景程式去重）
   * 回傳 { ok, written, names, where, reason, note }
   *   ok=true：全部寫完；ok=false：written 之後的檔案要由呼叫端改走 Chrome 下載
   */
  function createSaver(opts) {
    const o = opts || {};
    const loadHandle = o.getHandle || getHandle;
    return async function saveFiles(folderPath, files) {
      const list = Array.isArray(files) ? files : [];
      let handle = null;
      try { handle = await loadHandle(); } catch (e) { handle = null; }
      if (!handle) return { ok: false, written: 0, names: [], reason: 'unset', note: '' };
      const perm = await permissionOf(handle);
      if (perm !== 'granted') return { ok: false, written: 0, names: [], reason: perm === 'denied' ? 'denied' : 'prompt', note: reasonText('prompt') };
      const segs = relSegments(folderPath);
      const where = ['自選資料夾「' + handle.name + '」'].concat(segs).join('／');
      let dir = handle;
      try {
        for (const seg of segs) dir = await dir.getDirectoryHandle(seg, { create: true });
      } catch (e) {
        const code = e && e.name;
        const reason = code === 'NotFoundError' ? 'missing' : code === 'NotAllowedError' || code === 'SecurityError' ? 'prompt' : 'error';
        return { ok: false, written: 0, names: [], reason, note: reasonText(reason, e && e.message), where };
      }
      const names = [];
      for (let i = 0; i < list.length; i++) {
        const f = list[i] || {};
        let created = '';
        let ws = null;
        try {
          const nm = await freeName(dir, safeSegment(f.name, 120));
          const fh = await dir.getFileHandle(nm, { create: true });
          created = nm;
          ws = await fh.createWritable();
          const bytes = f.bytes || b64ToBytes(f.b64);
          await ws.write(new Blob([bytes], { type: f.type || 'application/octet-stream' }));
          await ws.close();
          ws = null;
          names.push(nm);
        } catch (e) {
          if (ws) { try { await ws.abort(); } catch (e2) { /* ignore */ } }
          // 剛建立卻沒寫成功的空檔案收掉（只刪自己這次新建的，不會動到原有檔案）
          if (created) { try { await dir.removeEntry(created); } catch (e2) { /* ignore */ } }
          const code = e && e.name;
          const reason = code === 'NotAllowedError' || code === 'SecurityError' ? 'prompt' : code === 'NotFoundError' ? 'missing' : 'error';
          return { ok: false, written: i, names, reason, note: reasonText(reason, e && e.message), where };
        }
      }
      return { ok: true, written: list.length, names, where, reason: '', note: '' };
    };
  }

  // 設定頁顯示用
  async function status() {
    let handle = null;
    try { handle = await getHandle(); } catch (e) { handle = null; }
    return { name: handle ? handle.name : '', perm: await permissionOf(handle), handle };
  }

  const api = {
    safeSegment, relSegments, dupName, freeName, createSaver, permissionOf, reasonText,
    getHandle, setHandle, clearHandle, status, HINT_ASK,
    saveFiles: createSaver(),
  };
  root.GW_SAVE_DIR = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
