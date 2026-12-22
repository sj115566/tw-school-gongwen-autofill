/*
 * 背景程式：在「公文系統」和「校網」之間傳遞檔案，並把公文存到下載資料夾整理好。
 * 檔案只暫存在本機瀏覽器（IndexedDB），校網面板取走後立即刪除。
 */
'use strict';

// 版本設定（資訊組長版／各處室版不同的地方都在 edition.js）
try { importScripts('edition.js'); } catch (e) { /* 沒有就用資訊組長版預設 */ }
const EDITION = globalThis.GW_EDITION || {};

// pdf.js：存檔前讀公文「附件：」欄，把流水號檔名換成中文名稱
try { importScripts('vendor/pdf.min.js', 'vendor/pdf.worker.min.js'); } catch (e) { /* 讀不到就保留原檔名 */ }
// 共用公告標題規則（去掉「檢送」「本校」「請查照」），讓資料夾名稱好找
try { importScripts('parser.js'); } catch (e) { /* 沒載入就用原始主旨 */ }

const DEFAULT_CREATE_URL = EDITION.defaultCreateUrl !== undefined
  ? EDITION.defaultCreateUrl
  : 'https://www.smes.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news';
const DB_NAME = 'gongwen-handoff';
const STORE = 'jobs';
const MAX_AGE_MS = 30 * 60 * 1000; // 30 分鐘內沒取走就作廢

function normalizeCreateUrl(u) {
  const raw = String(u || '').trim();
  if (!raw) return '';
  try {
    const s = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
    const p = new URL(s);
    if (p.protocol !== 'https:' && p.protocol !== 'http:') return '';
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.tyc\.edu\.tw$/i.test(p.hostname)) return '';
    const tilde = p.pathname.match(/^\/(~[^/]+)/);
    const prefix = tilde ? '/' + tilde[1] : '';
    const t = (p.searchParams.get('type') || '').toLowerCase();
    if (/\/modules\/school\//i.test(p.pathname) && /op=school_content_create/i.test(p.search)) {
      // 若之前誤記到行事曆（type=calendar）等非公告頁，自動改回該校的新增公告網址
      if (!t || t === 'news') return `https://${p.host}${p.pathname}${p.search}`;
    } else if (/\/modules\/school\//i.test(p.pathname)) {
      // 老師直接貼貴校「處室公告頁」或「處室首頁」網址時，保留 department_id（與公告的 page_id），不再砍掉
      const d = (p.searchParams.get('department_id') || '').trim();
      const pg = (p.searchParams.get('page_id') || '').trim();
      if (/^\d+$/.test(d) && (!t || t === 'news')) {
        const qp = new URLSearchParams();
        qp.set('op', 'school_content_create');
        qp.set('department_id', d);
        if (/^\d+$/.test(pg)) qp.set('page_id', pg);
        qp.set('type', 'news');
        return `https://${p.host}${p.pathname}?${qp.toString()}`;
      }
    }
    return `https://${p.host}${prefix}/modules/school/index.php?op=school_content_create&type=news`;
  } catch (e) { return ''; }
}
function getDeptId(u) {
  try {
    const d = (new URL(u).searchParams.get('department_id') || '').trim();
    return /^\d+$/.test(d) ? d : '';
  } catch (e) { return ''; }
}
function hasFullNewsParams(u) {
  try {
    const p = new URL(u);
    const t = (p.searchParams.get('type') || '').toLowerCase();
    return /op=school_content_create/i.test(p.search) && !!p.searchParams.get('department_id') && !!p.searchParams.get('page_id') && (!t || t === 'news');
  } catch (e) { return false; }
}
function sameSchoolHost(a, b) {
  try { return new URL(a).host.toLowerCase() === new URL(b).host.toLowerCase(); } catch (e) { return false; }
}
function resolveCreateUrl(cfg, fallback) {
  const fromOpts = normalizeCreateUrl(cfg && cfg.gwConfig && cfg.gwConfig.createUrl);
  const fromAuto = normalizeCreateUrl(cfg && cfg.createUrl);
  if (fromOpts) {
    if (hasFullNewsParams(fromOpts)) return fromOpts;
    const optsDept = getDeptId(fromOpts);
    // 設定頁指定了處室（department_id）但缺 page_id：只有同校「同處室」的記憶才能補齊，絕不讓別處室的舊記憶蓋掉
    if (optsDept) {
      if (fromAuto && hasFullNewsParams(fromAuto) && sameSchoolHost(fromOpts, fromAuto) && getDeptId(fromAuto) === optsDept) {
        return fromAuto;
      }
      return fromOpts;
    }
    // 設定頁只貼了學校首頁（沒指定處室）：沿用同校已記憶的完整處室新增公告網址，避免 XOOPS 缺參數報 TypeError
    if (fromAuto && hasFullNewsParams(fromAuto) && sameSchoolHost(fromOpts, fromAuto)) {
      return fromAuto;
    }
    return fromOpts;
  }
  if (fromAuto) return fromAuto;
  return normalizeCreateUrl(fallback);
}
function officeMatchScore(label, officeName) {
  const text = String(label || '').replace(/<[^>]+>/g, '').replace(/\s+/g, '');
  const office = String(officeName || '').trim().replace(/\s+/g, '');
  if (!text || !office) return 0;
  if (text === office) return 3;
  if (text.includes(office)) return 2;
  const stem = office.replace(/[處室組]$/, '');
  if (stem.length >= 2 && text.includes(stem)) return 1;
  return 0;
}
function findOfficeDeptIdFromHtml(html, officeName) {
  const office = String(officeName || '').trim();
  if (!office) return '';
  const cleanHtml = String(html || '').replace(/&amp;/g, '&');
  const dre = /<a\b[^>]*href=["']([^"']*modules\/school\/index\.php\?[^"']*department_id=(\d+)[^"']*)["'][^>]*>([\s\S]{1,200}?)<\/a>/gi;
  let best = { score: 0, d: '' };
  let m;
  while ((m = dre.exec(cleanHtml))) {
    const score = officeMatchScore(m[3], office);
    if (score > best.score) best = { score, d: m[2] };
    if (score === 3) break;
  }
  return best.d;
}
// 從桃園市 XOOPS 校網 HTML 自動找出「新增公告」必備的 department_id 與 page_id（依指定處室編號或使用者處室優先對應）
function extractNewsCreateUrlFromHtml(html, baseUrl, officeName, preferredDeptId) {
  try {
    const p = new URL(baseUrl);
    const tilde = p.pathname.match(/^\/(~[^/]+)/);
    const prefix = tilde ? '/' + tilde[1] : '';
    const cleanHtml = String(html || '').replace(/&amp;/g, '&');
    const pairs = [];
    const re = /modules\/school\/index\.php\?([^"'<>\s]+)/gi;
    let m;
    while ((m = re.exec(cleanHtml))) {
      const q = new URLSearchParams(m[1]);
      if ((q.get('type') || '').toLowerCase() === 'news' && q.get('department_id') && q.get('page_id')) {
        const d = q.get('department_id');
        const pg = q.get('page_id');
        if (!pairs.some((x) => x.d === d && x.p === pg)) pairs.push({ d, p: pg });
      }
    }
    if (!pairs.length) return '';
    const wantDept = String(preferredDeptId || getDeptId(baseUrl) || '').trim();
    if (wantDept) {
      const exact = pairs.find((x) => x.d === wantDept);
      return exact
        ? `https://${p.host}${prefix}/modules/school/index.php?op=school_content_create&department_id=${exact.d}&page_id=${exact.p}&type=news`
        : '';
    }
    let chosen = null;
    const office = String(officeName || '').trim();
    if (office) {
      const matchedDept = findOfficeDeptIdFromHtml(cleanHtml, office);
      if (matchedDept) {
        chosen = pairs.find((x) => x.d === matchedDept) || null;
      }
    }
    if (!chosen) chosen = pairs.find((x) => x.d === '2') || pairs[0];
    return `https://${p.host}${prefix}/modules/school/index.php?op=school_content_create&department_id=${chosen.d}&page_id=${chosen.p}&type=news`;
  } catch (e) { return ''; }
}
async function fetchHtmlQuick(url, timeoutMs = 6000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { credentials: 'include', signal: ac.signal });
    return resp.ok ? await resp.text() : '';
  } catch (e) {
    return '';
  } finally {
    clearTimeout(timer);
  }
}
async function ensureFullNewsCreateUrl(targetUrl, officeName) {
  if (!targetUrl || hasFullNewsParams(targetUrl)) return targetUrl;
  try {
    const p = new URL(targetUrl);
    const tilde = p.pathname.match(/^\/(~[^/]+)/);
    const prefix = tilde ? '/' + tilde[1] : '';
    const baseRoot = `https://${p.host}${prefix}`;
    const wantDept = getDeptId(targetUrl);

    // 1. 若老師貼的網址已指定處室編號（department_id），直接查該處室頁找真正的公告 page_id，絕不改回其他處室
    if (wantDept) {
      const deptHtml = await fetchHtmlQuick(`${baseRoot}/modules/school/index.php?department_id=${wantDept}`);
      const fromDept = extractNewsCreateUrlFromHtml(deptHtml, targetUrl, officeName, wantDept);
      if (fromDept) {
        chrome.storage.local.set({ createUrl: fromDept }).catch(() => {});
        return fromDept;
      }
      const homeHtml = await fetchHtmlQuick(`${baseRoot}/`);
      const fromHome = extractNewsCreateUrlFromHtml(homeHtml, targetUrl, officeName, wantDept);
      if (fromHome) {
        chrome.storage.local.set({ createUrl: fromHome }).catch(() => {});
        return fromHome;
      }
      // 查不到 page_id 時仍堅持保留老師指定的處室編號（不退回 department_id=2）
      return `${baseRoot}/modules/school/index.php?op=school_content_create&department_id=${wantDept}&page_id=2&type=news`;
    }

    // 2. 只有學校首頁：先查首頁 HTML
    const homeHtml = await fetchHtmlQuick(`${baseRoot}/`);
    // 若首頁選單有找到對應處室的 department_id，但首頁本身沒有該處室的 type=news&page_id，就再進該處室頁抓真正的 page_id
    const matchedDept = officeName ? findOfficeDeptIdFromHtml(homeHtml, officeName) : '';
    if (matchedDept) {
      const direct = extractNewsCreateUrlFromHtml(homeHtml, targetUrl, officeName, matchedDept);
      if (direct) {
        chrome.storage.local.set({ createUrl: direct }).catch(() => {});
        return direct;
      }
      const deptHtml = await fetchHtmlQuick(`${baseRoot}/modules/school/index.php?department_id=${matchedDept}`);
      const fromDept = extractNewsCreateUrlFromHtml(deptHtml, targetUrl, officeName, matchedDept);
      if (fromDept) {
        chrome.storage.local.set({ createUrl: fromDept }).catch(() => {});
        return fromDept;
      }
    }

    const found = extractNewsCreateUrlFromHtml(homeHtml, targetUrl, officeName);
    if (found) {
      chrome.storage.local.set({ createUrl: found }).catch(() => {});
      return found;
    }
    // 備援：XOOPS 校網模組無參數一定會拋 TypeError，改補標準預設公告參數（department_id=2&page_id=2）
    return `${baseRoot}/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news`;
  } catch (e) {
    return targetUrl;
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function dbDo(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    tx.onerror = () => reject(tx.error);
  });
}

// 民國年月資料夾：「115/11/05」→「115年11月」
function rocMonth(dateText) {
  const m = String(dateText || '').match(/(\d{2,3})\/(\d{1,2})/);
  if (m) return `${m[1]}年${m[2].padStart(2, '0')}月`;
  const d = new Date();
  return `${d.getFullYear() - 1911}年${String(d.getMonth() + 1).padStart(2, '0')}月`;
}
const clean = (s, n) => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, '').replace(/[.。]+$/, '').slice(0, n);

function shortTitle(meta) {
  if (!meta.subject) return '';
  try {
    if (self.GongwenParser) return self.GongwenParser.buildTitle({ subject: meta.subject, agency: meta.agency || '' }) || meta.subject;
  } catch (e) { /* ignore */ }
  return meta.subject;
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/*
 * 存檔用的中文檔名：讀公文本文的「附件：」欄
 *   376439638X_1150008525_print.pdf   → 〈公告標題〉（公文）.pdf
 *   376439638X_1150008525_ATTACH1.pdf → 115年11研習整合文件.pdf
 * 讀不到就保留原檔名（照樣存檔，不讓整個流程失敗）
 */
async function chineseNames(files, nameOpts = {}) {
  const P = self.GongwenParser;
  const lib = self.pdfjsLib;
  const names = files.map((f) => f.name);
  if (!P || !lib) return { names, g: null };
  try {
    const main = files.find((f) => f.isMain) || files.find((f) => P.isMainDocName(f.name)) || files.find((f) => /\.pdf$/i.test(f.name) && !(P.attachIndex && P.attachIndex(f.name)));
    if (!main) return { names, g: null };
    const g = P.parseGongwen(await P.readPdf(lib, b64ToBytes(main.b64), { maxPages: 5 }));
    if (!g.subject) return { names, g: null };
    const others = files.filter((f) => f !== main);
    return {
      g,
      names: files.map((f) => (f === main ? P.mainDocFileName(g, nameOpts)
        : P.renameAttachment(f.name, g, { total: others.length, order: others.indexOf(f) + 1, appendFileType: !!nameOpts.appendFileType }))),
    };
  } catch (e) {
    return { names, g: null };
  }
}

// 同一資料夾裡檔名重複時加「(2)」
function uniqueNames(names) {
  const seen = new Set();
  return names.map((n) => {
    let out = n;
    const dot = n.lastIndexOf('.');
    for (let i = 2; seen.has(out.toLowerCase()); i++) out = dot > 0 ? `${n.slice(0, dot)}(${i})${n.slice(dot)}` : `${n}(${i})`;
    seen.add(out.toLowerCase());
    return out;
  });
}

async function saveCopies(meta, files, nameOpts = {}) {
  const parsed = await chineseNames(files, nameOpts);
  const names = uniqueNames(parsed.names.map((n) => clean(n, 120)));
  // 資料夾名稱優先用公文 PDF 讀到的主旨與發文機關（清單欄位各頁不同，不一定準）
  let title = '';
  try { if (parsed.g) title = self.GongwenParser.buildTitle(parsed.g); } catch (e) { /* ignore */ }
  const folder = ['公文', rocMonth(meta.date), clean([meta.docNo, clean(title || shortTitle(meta), 40)].filter(Boolean).join('_'), 70) || '未命名公文'].join('/');
  let n = 0;
  for (const [i, f] of files.entries()) {
    await chrome.downloads.download({
      url: `data:${f.type || 'application/octet-stream'};base64,${f.b64}`,
      filename: `${folder}/${names[i]}`,
      conflictAction: 'overwrite',
      saveAs: false,
    });
    n++;
  }
  return { saved: n, folder };
}

async function handleHandoff(msg, sender) {
  const { action, meta = {}, files = [] } = msg;
  if (!files.length) throw new Error('沒有收到檔案');
  const isKcg = (meta && meta.source === 'kcg') || /^https:\/\/dmedu\.kcg\.gov\.tw\//i.test((sender && (sender.url || (sender.tab && sender.tab.url))) || '');
  const cfg = await chrome.storage.local.get(['createUrl', 'saveCopy', 'gwConfig']);
  let targetUrl = '';
  if (action === 'post') {
    if (isKcg) {
      targetUrl = 'https://portal.kh.edu.tw/redirect.php?func=kh:school';
    } else {
      targetUrl = resolveCreateUrl(cfg, DEFAULT_CREATE_URL);
      if (!targetUrl) {
        await chrome.storage.local.set({ needCreateUrlHint: Date.now() }).catch(() => {});
        chrome.runtime.openOptionsPage();
        throw new Error('尚未設定貴校校網網址：已開啟「⚙ 我的設定」並定位到校網網址欄位，請貼上貴校首頁網址（如 https://www.smes.tyc.edu.tw）並存檔後再試');
      }
      targetUrl = await ensureFullNewsCreateUrl(targetUrl, cfg.gwConfig && cfg.gwConfig.office);
    }
  }
  let saved = 0;
  let folder = '';
  const nameOpts = {
    appendFileType: !!(cfg.gwConfig && cfg.gwConfig.appendFileType),
    includeDocNoInMain: !!(cfg.gwConfig && cfg.gwConfig.includeDocNoInMain),
  };
  if (action === 'save' || (action === 'post' && cfg.saveCopy !== false)) {
    ({ saved, folder } = await saveCopies(meta, files, nameOpts));
  }
  if (action === 'post') {
    const id = Date.now();
    await dbDo('readwrite', (s) => { s.clear(); return s.put({ id, ts: id, meta, files }); });
    await chrome.storage.local.set({ pendingHandoff: id });
    await chrome.tabs.create({ url: isKcg ? targetUrl : targetUrl + '#gongwen-handoff' });
  }
  return { ok: true, saved, folder };
}

async function handleTake() {
  const { pendingHandoff } = await chrome.storage.local.get('pendingHandoff');
  if (!pendingHandoff) return { ok: true, files: [] };
  const rec = await dbDo('readonly', (s) => s.get(pendingHandoff));
  await dbDo('readwrite', (s) => s.delete(pendingHandoff));
  await chrome.storage.local.remove('pendingHandoff');
  if (!rec || Date.now() - rec.ts > MAX_AGE_MS) return { ok: true, files: [], expired: !!rec };
  return { ok: true, files: rec.files, meta: rec.meta };
}

// 決行公文「🗄 歸檔」最後的「確定」：公文系統按下後要開 localhost:61161 的簽章小視窗讀憑證卡，
// 程式用 .click() 代按沒有「真人點擊」身分，簽章會失敗（P11 錯誤）。改用 chrome.debugger
// 在公文製作視窗送一次真的滑鼠點擊，點完立刻解除。只接受公文製作頁（edms）發來的請求。
async function trustedClick(msg, sender) {
  const tabId = sender && sender.tab && sender.tab.id;
  if (!tabId || !/^https:\/\/edms\.tycg\.gov\.tw\/DocEditorHome/i.test(sender.url || sender.tab.url || '')) {
    return { ok: false, error: '只能在公文製作視窗使用' };
  }
  const x = Number(msg.x), y = Number(msg.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: '按鈕位置不明' };
  const target = { tabId };
  await chrome.debugger.attach(target, '1.3');
  try {
    const send = (type, extra) => chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent',
      Object.assign({ type, x, y, button: 'left', clickCount: 1 }, extra || {}));
    await send('mouseMoved', { button: 'none', clickCount: 0 });
    await send('mousePressed');
    await new Promise((r) => setTimeout(r, 60));
    await send('mouseReleased');
    await new Promise((r) => setTimeout(r, 400));
  } finally {
    try { await chrome.debugger.detach(target); } catch (e) { /* 已解除 */ }
  }
  return { ok: true };
}

// 高雄市第三代公文編輯器（dmedu.kcg.gov.tw/tdym/oa/）的 SVG 畫布與 Sencha Touch 下拉需要真實使用者輸入事件；
// 透過既有 debugger 權限送出單次點擊／輸入後立刻 detach，嚴格限定僅在高雄編輯器網址運作，絕不碰憑證 PIN 碼。
async function kcgTrustedInput(msg, sender) {
  const tabId = sender && sender.tab && sender.tab.id;
  const senderUrl = (sender && (sender.url || (sender.tab && sender.tab.url))) || '';
  if (!tabId || !/^https:\/\/dmedu\.kcg\.gov\.tw\/tdym\/oa\//i.test(senderUrl)) {
    return { ok: false, error: '只能在高雄公文編輯器使用' };
  }
  const x = Number(msg && msg.x);
  const y = Number(msg && msg.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: '元件位置不明' };
  const target = { tabId };
  await chrome.debugger.attach(target, '1.3');
  try {
    const mouse = (type, extra) => chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent',
      Object.assign({ type, x, y, button: 'left', clickCount: 1 }, extra || {}));
    await mouse('mouseMoved', { button: 'none', clickCount: 0 });
    await mouse('mousePressed');
    await new Promise((r) => setTimeout(r, 50));
    await mouse('mouseReleased');
    if (msg.action === 'type') {
      await new Promise((r) => setTimeout(r, 150));
      if (msg.selectAll !== false) {
        await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
          type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
        });
        await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
          type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2,
        });
        await new Promise((r) => setTimeout(r, 50));
        await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
          type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8,
        });
        await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
          type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8,
        });
        await new Promise((r) => setTimeout(r, 50));
      }
      if (msg.text) {
        await chrome.debugger.sendCommand(target, 'Input.insertText', { text: String(msg.text) });
        await new Promise((r) => setTimeout(r, 150));
      }
    } else {
      await new Promise((r) => setTimeout(r, 180));
    }
  } finally {
    try { await chrome.debugger.detach(target); } catch (e) { /* 已解除 */ }
  }
  return { ok: true };
}

// Word／Excel／PowerPoint 附件轉 PDF：交給本機轉檔元件（native/gw-convert-host，呼叫 LibreOffice）。
// 元件傳回的訊息每則上限 1 MB，所以 PDF 會分段（chunk）送回再接起來。
// 轉檔元件名稱由 edition.js 決定：兩版名稱不同，裝在同一台電腦也不會互相蓋掉
const CONVERT_HOST = EDITION.convertHost || 'tw.edu.smes.gw_convert';
function convertOffice(msg) {
  return new Promise((resolve) => {
    let port;
    try { port = chrome.runtime.connectNative(CONVERT_HOST); } catch (e) {
      resolve({ ok: false, code: 'NO_HOST', error: String(e && e.message || e) });
      return;
    }
    const parts = [];
    let finished = false;
    const finish = (r) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { port.disconnect(); } catch (e) { /* ignore */ }
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, code: 'TIMEOUT', error: '轉檔超過 150 秒' }), 150000);
    port.onMessage.addListener((m) => {
      if (!m) return;
      if (m.type === 'chunk') parts[m.i] = m.data;
      else if (m.type === 'done') finish({ ok: true, data: parts.join(''), size: m.size });
      else if (m.type === 'error') finish({ ok: false, code: m.code || 'FAILED', error: m.message || '' });
    });
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError;
      finish({ ok: false, code: 'NO_HOST', error: (err && err.message) || '轉檔元件沒有回應' });
    });
    port.postMessage({ type: 'convert', ext: msg.ext, data: msg.data });
  });
}

// 自動送出成功後關掉公文製作視窗：只關發出請求的那個公文製作分頁／視窗
async function closeEditor(sender) {
  const tab = sender && sender.tab;
  if (!tab || !/^https:\/\/edms\.tycg\.gov\.tw\/DocEditorHome/i.test(sender.url || tab.url || '')) return { ok: false };
  await chrome.tabs.remove(tab.id);
  return { ok: true };
}

// ---------- 我的設定：第一次安裝自動打開；按「立即套用更新」重啟後自動開啟公文系統分頁 ----------
const ODIS_URL = 'https://odis.tycg.gov.tw/';
async function handleInstalled(d) {
  if (d && d.reason === 'install' && EDITION.openOptionsOnInstall) {
    chrome.runtime.openOptionsPage();
  }
  await chrome.storage.local.remove('pendingUpdateVer').catch(() => {});
  if (d && d.reason === 'update') {
    const r = await chrome.storage.local.get('justUpdatedFromOptions').catch(() => ({}));
    const ts = Number(r && r.justUpdatedFromOptions) || 0;
    await chrome.storage.local.remove('justUpdatedFromOptions').catch(() => {});
    // 只有使用者親自點「立即套用更新」（設定頁被關掉）才自動開公文系統分頁，避免背景靜默更新打擾
    if (ts && Date.now() - ts < 3 * 60 * 1000) {
      const ver = chrome.runtime.getManifest().version;
      await chrome.storage.local.set({ justUpdatedBannerVer: { ver, ts: Date.now() } }).catch(() => {});
      await chrome.tabs.create({ url: ODIS_URL }).catch(() => {});
    }
  }
}
chrome.runtime.onInstalled.addListener((d) => { handleInstalled(d); });
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// Chrome 背景抓好新版時記下版本號，讓設定頁顯示「一鍵立即套用」（不需開開發人員模式）
if (chrome.runtime.onUpdateAvailable) {
  chrome.runtime.onUpdateAvailable.addListener((details) => {
    const ver = (details && details.version) || '';
    if (ver) chrome.storage.local.set({ pendingUpdateVer: ver }).catch(() => {});
  });
}

function checkStoreUpdate() {
  return new Promise((resolve) => {
    if (!chrome.runtime.requestUpdateCheck) {
      return resolve({ ok: false, error: '目前瀏覽器不支援即時檢查更新' });
    }
    try {
      chrome.runtime.requestUpdateCheck((status, details) => {
        const err = chrome.runtime.lastError;
        if (err) return resolve({ ok: false, error: err.message || '檢查更新失敗' });
        const version = (details && details.version) || '';
        if (status === 'update_available' && version) {
          chrome.storage.local.set({ pendingUpdateVer: version }).catch(() => {});
        }
        resolve({ ok: true, status: status || 'no_update', version });
      });
    } catch (e) {
      resolve({ ok: false, error: String(e && e.message || e) });
    }
  });
}

async function applyStoreUpdate() {
  await chrome.storage.local.remove('pendingUpdateVer').catch(() => {});
  await chrome.storage.local.set({ justUpdatedFromOptions: Date.now() }).catch(() => {});
  setTimeout(() => chrome.runtime.reload(), 120);
  return { ok: true };
}

async function openSchoolCreate(msg) {
  const raw = (msg && msg.createUrl) || '';
  const office = (msg && msg.office) || '';
  const cfg = await chrome.storage.local.get(['createUrl', 'gwConfig']);
  let url = normalizeCreateUrl(raw) || resolveCreateUrl(cfg, DEFAULT_CREATE_URL);
  if (!url) return { ok: false, error: '請先在上方輸入貴校首頁網址（例如 https://www.smes.tyc.edu.tw）' };
  url = await ensureFullNewsCreateUrl(url, office || (cfg.gwConfig && cfg.gwConfig.office));
  await chrome.tabs.create({ url });
  return { ok: true, url };
}

// 打開「我的設定」；有帶 fix 代表哪一格出錯，先記下來讓設定頁停在那裡
async function openOptions(fix) {
  if (fix && ['unit', 'parent', 'cls'].includes(fix.field)) {
    const s = (v) => String(v || '').slice(0, 200);
    await chrome.storage.local.set({ gwFix: { field: fix.field, tpl: s(fix.tpl), unit: s(fix.unit), msg: s(fix.msg), ts: Date.now() } }).catch(() => {});
  }
  await chrome.runtime.openOptionsPage();
  return { ok: true };
}

async function prepareEmail(msg) {
  const { meta = {}, files = [] } = msg || {};
  const P = self.GongwenParser;
  const lib = self.pdfjsLib;
  if (!P) throw new Error('解析元件未載入');
  const cfg = await chrome.storage.local.get('gwConfig').catch(() => ({}));
  const nameOpts = {
    appendFileType: !!(cfg && cfg.gwConfig && cfg.gwConfig.appendFileType),
    includeDocNoInMain: !!(cfg && cfg.gwConfig && cfg.gwConfig.includeDocNoInMain),
  };
  const kept = [];
  const skipped = [];
  let main = null;
  let g = null;
  for (const f of files) {
    if (P.isNoiseAttachment && P.isNoiseAttachment(f.name)) {
      skipped.push(f.name);
      continue;
    }
    if (!main && (f.isMain || P.isMainDocName(f.name))) main = f;
    kept.push(f);
  }
  if (!main && kept.length) main = kept.find((f) => /\.pdf$/i.test(f.name)) || null;
  if (main && lib) {
    try {
      const pdf = await P.readPdf(lib, b64ToBytes(main.b64), { maxPages: 10 });
      const parsed = P.parseGongwen(pdf);
      if (parsed && (parsed.subject || parsed.docNo || parsed.agency)) g = parsed;
    } catch (e) { /* 掃描檔或讀取失敗就改用清單 meta */ }
  }
  const usedNames = new Set();
  const others = kept.filter((f) => f !== main);
  const renamed = [];
  for (let i = 0; i < kept.length; i++) {
    const f = kept[i];
    if (f === main && g) {
      renamed.push({ origName: f.name, name: P.mainDocFileName(g, nameOpts), size: f.size || 0, type: f.type || 'application/pdf', isMain: true });
      continue;
    }
    const rmeta = {};
    let nm = g ? P.renameAttachment(f.name, g, { total: others.length, order: others.indexOf(f) + 1, usedNames, appendFileType: nameOpts.appendFileType, meta: rmeta }) : f.name;
    // 若仍為推測預設名且為 PDF，順便讀取第 1～2 頁標題
    if (rmeta.inferred && /\.pdf$/i.test(f.name) && lib && P.extractAttachmentTitle) {
      try {
        const apdf = await P.readPdf(lib, b64ToBytes(f.b64), { maxPages: 2 });
        const t = P.extractAttachmentTitle(apdf, { maxPages: 2 });
        if (t) {
          const ext = (nm.match(/\.[A-Za-z0-9]+$/) || ['.pdf'])[0];
          nm = P.applyFormatTag(P.sanitizeFileName(t) + ext, nameOpts.appendFileType);
        }
      } catch (e) { /* ignore */ }
    }
    renamed.push({ origName: f.name, name: nm, size: f.size || 0, type: f.type || 'application/octet-stream', isMain: f === main });
  }
  const uniq = uniqueNames(renamed.map((x) => clean(x.name, 120)));
  renamed.forEach((x, i) => { x.name = uniq[i]; });
  const draft = P.buildEmailDraft(g, meta, renamed.map((x) => x.name), skipped);
  return { ok: true, draft, files: renamed };
}

async function saveEmailFiles(msg) {
  const { subject = '', files = [] } = msg || {};
  if (!files.length) return { ok: true, saved: 0 };
  const folder = ['公文轉寄', clean(String(subject).replace(/^【(?:最速件|速件)】/, ''), 40) || '轉寄附件'].join('/');
  const names = uniqueNames(files.map((f) => clean(f.name, 120)));
  let n = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (!f || !f.b64) continue;
    await chrome.downloads.download({
      url: `data:${f.type || 'application/octet-stream'};base64,${f.b64}`,
      filename: `${folder}/${names[i]}`,
      conflictAction: 'uniquify',
      saveAs: false,
    });
    n++;
  }
  return { ok: true, saved: n, folder };
}

async function emailFromText(msg) {
  const P = self.GongwenParser;
  if (!P) throw new Error('解析元件未載入');
  const { meta = {}, bodyText = '', attachmentNames = [] } = msg || {};
  const kept = [];
  const skipped = [];
  for (const nm of attachmentNames) {
    if (P.isNoiseAttachment && P.isNoiseAttachment(nm)) skipped.push(nm);
    else if (nm) kept.push(nm);
  }
  const paras = String(bodyText || '').split(/\n+/).map((s) => s.trim()).filter(Boolean).map((text) => ({ level: 0, text }));
  const g = {
    agency: meta.agency || '',
    date: meta.date || '',
    docNo: meta.docNo || '',
    speed: meta.speed || '',
    subject: meta.subject || '',
    sectionOrder: paras.length ? ['主旨', '說明'] : ['主旨'],
    paragraphs: paras.length ? { 說明: paras } : {},
    links: [],
  };
  return { ok: true, draft: P.buildEmailDraft(g, meta, kept, skipped) };
}

function probeConvertHost() {
  return new Promise((resolve) => {
    let port;
    try { port = chrome.runtime.connectNative(CONVERT_HOST); } catch (e) {
      resolve({ ok: true, installed: false, host: CONVERT_HOST });
      return;
    }
    let done = false;
    const finish = (installed) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { port.disconnect(); } catch (e) { /* ignore */ }
      resolve({ ok: true, installed, host: CONVERT_HOST });
    };
    const timer = setTimeout(() => finish(true), 700);
    port.onMessage.addListener(() => finish(true));
    port.onDisconnect.addListener(() => finish(false));
    try { port.postMessage({ type: 'ping' }); } catch (e) { finish(false); }
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const job = msg && msg.type === 'GW_OPEN_OPTIONS' ? openOptions(msg.fix)
    : msg && msg.type === 'GW_HANDOFF' ? handleHandoff(msg, sender)
    : msg && msg.type === 'GW_TAKE' ? handleTake()
      : msg && msg.type === 'GW_PREPARE_EMAIL' ? prepareEmail(msg)
        : msg && msg.type === 'GW_SAVE_EMAIL_FILES' ? saveEmailFiles(msg)
          : msg && msg.type === 'GW_EMAIL_FROM_TEXT' ? emailFromText(msg)
            : msg && msg.type === 'GW_PROBE_CONVERT' ? probeConvertHost()
      : msg && msg.type === 'GW_TRUSTED_CLICK' ? trustedClick(msg, sender)
        : msg && msg.type === 'GW_KCG_TRUSTED_INPUT' ? kcgTrustedInput(msg, sender)
        : msg && msg.type === 'GW_CONVERT' ? convertOffice(msg)
          : msg && msg.type === 'GW_CLOSE_EDITOR' ? closeEditor(sender)
            : msg && msg.type === 'GW_CHECK_UPDATE' ? checkStoreUpdate()
              : msg && msg.type === 'GW_APPLY_UPDATE' ? applyStoreUpdate()
                : msg && msg.type === 'GW_OPEN_SCHOOL_CREATE' ? openSchoolCreate(msg)
                  : null;
  if (!job) return false;
  job.then(sendResponse, (err) => sendResponse({ ok: false, error: String(err && err.message || err) }));
  return true; // 非同步回覆
});
