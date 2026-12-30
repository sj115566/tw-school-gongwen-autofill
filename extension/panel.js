/*
 * 校網「新增公告」頁右下角的「公文自動填入」面板
 * 流程：拖入公文 PDF（*_print.pdf）＋附件 → 自動整理 → 預覽修改 → 填入表單 → 由使用者按「儲存」
 */
(function () {
  'use strict';
  if (window.__gongwenPanelLoaded) return;
  window.__gongwenPanelLoaded = true;
  // 其他縣市校網的轉接模組（例如高雄 SWeb：kcg-sweb.js）：有載入就由它判斷表單、填表與接手；桃園 XOOPS／NSS 不受影響
  const CMS = globalThis.GW_CMS_ADAPTER || null;
  let pageType = (new URLSearchParams(location.search).get('type') || '').toLowerCase();
  let cmsForm = null;
  if (CMS && CMS.detectForm) {
    const res = CMS.detectForm(document);
    if (!res || res.skip) return;
    cmsForm = res.form;
    if (res.pageType) pageType = res.pageType;
  } else if (pageType && pageType !== 'news') {
    // XOOPS 校網模組的「行事曆」等頁面也共用 op=school_content_create（只差在 type=calendar）；非公告頁不啟動也不覆蓋記憶網址
    return;
  }

  // NSS（New SiteServer）校網：表單是 SPA，老師可能先在列表頁停超過 30 秒才點「新增公告」；
  // 先記下公文系統送來的 #gongwen-handoff／#gongwen-open 標記，並持續偵測 SPA 切換：進表單顯示、離開表單自動收起。
  const NSS = globalThis.GongwenNSS || null;
  const IS_NSS = !cmsForm && !!(NSS && NSS.isNssPath(location.pathname));
  let pendingHandoffHash = /gongwen-handoff/.test(location.hash);
  let pendingOpenHash = /gongwen-open/.test(location.hash);
  let nssPanelCtrl = null;
  if (IS_NSS) {
    const syncNssLifecycle = () => {
      const onForm = NSS.isNssFormPage(document, location.pathname);
      if (onForm) {
        if (!nssPanelCtrl) nssPanelCtrl = initPanel();
        if (nssPanelCtrl) nssPanelCtrl.setActive(true);
      } else if (nssPanelCtrl) {
        nssPanelCtrl.setActive(false);
      }
    };
    let nssTimer = 0;
    const scheduleNssSync = () => {
      if (nssTimer) return;
      nssTimer = setTimeout(() => { nssTimer = 0; syncNssLifecycle(); }, 200);
    };
    new MutationObserver(scheduleNssSync).observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('popstate', scheduleNssSync);
    window.addEventListener('hashchange', () => {
      if (/gongwen-handoff/.test(location.hash)) pendingHandoffHash = true;
      if (/gongwen-open/.test(location.hash)) pendingOpenHash = true;
      scheduleNssSync();
    });
    setInterval(syncNssLifecycle, 1200);
    syncNssLifecycle();
    return;
  }
  if (!cmsForm && (!document.getElementById('myForm') || !document.getElementById('content_title'))) return;
  initPanel();

  function initPanel() {
  if (window.__gongwenPanel) return nssPanelCtrl;
  window.__gongwenPanel = true;
  const form = cmsForm || (IS_NSS ? (document.querySelector('form') || document.body) : document.getElementById('myForm'));

  const P = globalThis.GongwenParser;
  const pdfjsLib = globalThis.pdfjsLib;
  // 縣市版有載入 zip 小工具（GW_ZIP，例如 kcg-zip.js）時：拖放區接受公文 zip，附件清單可先點開確認；沒載入時行為完全不變
  const ZIP = globalThis.GW_ZIP || null;
  const ATTACH_PREVIEW = !!(ZIP && ZIP.previewKind && ZIP.toPreviewBlob);

  // ---------- 設定（記住上次選的發布者、是否附公文本文） ----------
  const hasChromeStorage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  const settings = {
    async get() {
      // uid 空白＝預設「我的設定」裡填的職稱（找不到才用校網頁面預設）；選過別人後記住
      const def = { uid: '', attachMain: false, includeSubject: false, saveCopy: true, gwConfig: null };
      try {
        if (hasChromeStorage) return Object.assign(def, await chrome.storage.local.get(Object.keys(def)));
        return Object.assign(def, JSON.parse(localStorage.getItem('gongwen-settings') || '{}'));
      } catch (e) { return def; }
    },
    async set(obj) {
      try {
        if (hasChromeStorage) return await chrome.storage.local.set(obj);
        const cur = JSON.parse(localStorage.getItem('gongwen-settings') || '{}');
        localStorage.setItem('gongwen-settings', JSON.stringify(Object.assign(cur, obj)));
      } catch (e) { /* ignore */ }
    },
  };

  // ---------- 讀取校網表單上的選項 ----------
  const labelOf = (el) => (el.closest('label') ? el.closest('label').innerText : (el.parentElement ? el.parentElement.innerText : '')).trim();
  // 非網站總管理員（一般教師／組長）登入 XOOPS 時，form.uid 可能是 <input type="hidden"> 而非 <select>，沒有 .options
  const uidSelect = IS_NSS ? null : (form.uid && form.uid.options ? form.uid : null);
  const pageUids = [...(uidSelect ? uidSelect.options : [])].map((o) => ({ value: o.value, text: o.text }));
  const nssCats = IS_NSS ? NSS.discoverCategories(document) : [];
  const pageTags = IS_NSS
    ? nssCats.map((text) => ({ value: text, text, el: null }))
    : [...form.querySelectorAll('input[name="tags[]"]')].map((el) => ({ value: el.value, text: labelOf(el), el }));

  // ---------- 介面 ----------
  const host = document.createElement('div');
  host.id = 'gongwen-autofill-host';
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif; }
    .launcher { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; border: 0; cursor: pointer;
      background: #2f6f3e; color: #fff; font-size: 16px; font-weight: 700; padding: 12px 18px; border-radius: 999px;
      box-shadow: 0 6px 20px rgba(0,0,0,.25); letter-spacing: .05em; }
    .launcher:hover { background: #255a32; }
    .drawer { position: fixed; top: 0; right: 0; height: 100vh; width: min(520px, 100vw); z-index: 2147483001;
      background: #fbfaf6; color: #222; box-shadow: -8px 0 30px rgba(0,0,0,.25); display: none; flex-direction: column; }
    .drawer.open { display: flex; }
    header { background: #2f6f3e; color: #fff; padding: 14px 18px; display: flex; align-items: center; gap: 10px; }
    header h2 { margin: 0; font-size: 18px; flex: 1; }
    header .ver-pill { font-size: 11.5px; background: rgba(255,255,255,.18); border: 1px solid rgba(255,255,255,.42); border-radius: 999px; padding: 1px 8px; opacity: .95; }
    header button { background: transparent; border: 1px solid rgba(255,255,255,.6); color: #fff; border-radius: 6px; padding: 4px 10px; cursor: pointer; font-size: 14px; }
    .body { padding: 16px 18px 24px; overflow-y: auto; flex: 1; font-size: 15px; line-height: 1.6; }
    .drop { border: 2px dashed #8aa98f; border-radius: 12px; padding: 22px 14px; text-align: center; background: #fff; cursor: pointer; transition: .15s; }
    .drop.over { background: #eef6ef; border-color: #2f6f3e; }
    .drop b { color: #2f6f3e; font-size: 17px; }
    .drop small { display: block; color: #666; margin-top: 6px; }
    .pro-tip { margin: 10px 0 0; padding: 9px 12px; border-radius: 8px; background: #eef6ef; border-left: 4px solid #2f6f3e; color: #1f4d2c; font-size: 13px; line-height: 1.55; }
    .status { margin: 12px 0; padding: 10px 12px; border-radius: 8px; display: none; white-space: pre-wrap; }
    .status.show { display: block; }
    .status.info { background: #eef3fb; color: #1f4f8f; }
    .status.ok { background: #eaf6ec; color: #22622f; }
    .status.err { background: #fdecea; color: #a12a1f; }
    .result { display: none; }
    .result.show { display: block; }
    label.f { display: block; font-weight: 700; margin: 14px 0 4px; color: #333; }
    input[type=text], select { width: 100%; padding: 8px 10px; border: 1px solid #c9c9c0; border-radius: 6px; font-size: 15px; background: #fff; }
    .meta { font-size: 13px; color: #555; background: #f1efe6; border-radius: 8px; padding: 8px 10px; }
    .hint { font-size: 12.5px; color: #777; margin-top: 3px; }
    .row { display: flex; gap: 8px; align-items: center; margin: 6px 0; }
    .row input[type=text] { flex: 1; }
    .row .size { font-size: 12px; color: #777; white-space: nowrap; }
    .ord-btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 5px; padding: 1px 6px; font-size: 12px; cursor: pointer; line-height: 1.4; }
    .ord-btn:hover:not(:disabled) { background: #e2e8f0; }
    .ord-btn:disabled { opacity: .35; cursor: default; }
    .prev-btn { border: 1px solid #93c5fd; background: #eff6ff; color: #1e40af; border-radius: 5px; padding: 1px 6px; font-size: 12px; cursor: pointer; line-height: 1.4; white-space: nowrap; }
    .prev-btn:hover { background: #dbeafe; border-color: #3b82f6; }
    .url { font-size: 11.5px; color: #888; word-break: break-all; margin: -2px 0 6px 26px; }
    .opt { display: flex; gap: 8px; align-items: center; margin: 6px 0; font-size: 14px; }
    .preview { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 10px 14px; font-size: 14px; max-height: 340px; overflow: auto; }
    .preview p { margin: .4em 0; }
    .preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 14px 0 4px; }
    .preview-head label.f { margin: 0; }
    .copy-btn { border: 1px solid #2f6f3e; background: #fff; color: #2f6f3e; border-radius: 999px; padding: 3px 11px; font-size: 12.5px; font-weight: 700; cursor: pointer; }
    .copy-btn:hover { background: #eaf6ec; }
    .preview ul, .preview ol { margin: .2em 0 .4em; padding-left: 1.4em; }
    .preview .list-unstyled { list-style: none; padding-left: 0; }
    .preview .ps-3 { padding-left: 1rem; }
    .preview .mb-3 { margin-bottom: 1rem; }
    .preview a { color: #1a5bb5; }
    .actions { position: sticky; bottom: -24px; background: #fbfaf6; padding: 14px 0 6px; margin-top: 16px; display: flex; gap: 10px; }
    .primary { flex: 1; background: #c0392b; color: #fff; border: 0; border-radius: 8px; padding: 12px; font-size: 17px; font-weight: 700; cursor: pointer; }
    .primary:hover { background: #a93226; }
    .ghost { background: #fff; border: 1px solid #bbb; border-radius: 8px; padding: 12px 14px; cursor: pointer; font-size: 15px; }
    .warn { color: #a15c00; font-size: 13px; }
    .att-tip { margin: 4px 0 6px 26px; padding: 6px 10px; border-radius: 6px; border-left: 3px solid #60a5fa; background: #f1f5f9; color: #334155; font-size: 12.5px; line-height: 1.5; }
    .chip-row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; margin: 5px 0 2px; }
    .chip { border: 1px solid #93c5fd; background: #fff; color: #1e40af; border-radius: 999px; padding: 2px 9px; font-size: 12px; font-weight: 600; cursor: pointer; }
    .chip:hover { background: #dbeafe; border-color: #3b82f6; }
    .replace-row { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; margin: 2px 0 8px 26px; }
    .replace-btn { border: 1px solid #8a4b08; background: #fff8ee; color: #8a4b08; border-radius: 6px; padding: 3px 10px; font-size: 12.5px; font-weight: 700; cursor: pointer; }
    .replace-btn:hover { background: #fbe9d0; }
    .a11y { margin-top: 8px; padding: 8px 10px; border-radius: 8px; font-size: 13.5px; white-space: pre-wrap; }
    .a11y.good { background: #eaf6ec; color: #22622f; }
    .a11y.bad { background: #fff4e0; color: #8a4b00; }
    @media (max-width: 600px) { .launcher { right: 12px; bottom: 12px; font-size: 15px; } }
  </style>
  <button class="launcher" id="launcher" title="把公文 PDF 轉成校網公告">📄 公文自動填入</button>
  <section class="drawer" id="drawer" aria-label="公文自動填入">
    <header><h2>📄 公文 → 校網公告</h2><span class="ver-pill" id="verPill" hidden></span><button id="close">關閉</button></header>
    <div class="body">
      <div class="drop" id="drop" tabindex="0">
        <b>把公文 PDF 和附件拖到這裡</b>
        <small>或點這裡選檔（可一次多選）<br>公文本文：檔名結尾 _print.pdf｜附件：_ATTACH1、_ATTACH2…</small>
        <input type="file" id="file" multiple hidden>
      </div>
      <div class="pro-tip">💡 <b>更快的做法：</b>在桃園市公文系統點每列文號底下的「<b>📤 送校網</b>」，不用手動下載 PDF，本文與附件會整包自動帶到這裡！</div>
      <div class="status" id="status"></div>
      <div class="result" id="result">
        <div class="meta" id="meta"></div>
        <label class="f" for="title">公告標題</label>
        <input type="text" id="title">
        <div class="hint">已自動去掉「檢送…」「…請查照」等公文用語，可自行修改</div>
        <label class="f" for="uid">發布者</label>
        <select id="uid"></select>
        <input type="text" id="publisher" placeholder="例如：資訊組長" hidden>
        <label class="f" for="${IS_NSS ? 'tagNss' : 'tag'}">${IS_NSS ? '同步顯示至分類' : '標籤'}</label>
        <select id="tag"></select>
        <input type="text" id="tagNss" list="tagNssList" placeholder="留空＝不加分類，可直接選或輸入貴校分類名稱" hidden>
        <datalist id="tagNssList"></datalist>
        <label class="f" for="disable">下架時間</label>
        <input type="text" id="disable" placeholder="YYYY-MM-DD HH:MM:SS">
        <div class="hint" id="disableReason"></div>
        <label class="f">相關附檔（勾選的才會上傳，檔名可改）</label>
        <div id="files"></div>
        <label class="f" id="linksLabel">附件裡找到的連結（會加在內文最後）</label>
        <div id="links"></div>
        <label class="f">內文選項</label>
        <label class="opt"><input type="checkbox" id="includeSubject"> 內文開頭加上公文「主旨」</label>
        <label class="opt"><input type="checkbox" id="saveCopy"> 從公文系統「📤 送校網」時，同時存一份到「下載／公文」資料夾</label>
        <div class="preview-head">
          <label class="f">內文預覽</label>
          <span style="display:inline-flex;gap:6px;">
            <button type="button" class="copy-btn" id="copyRawHtml" title="複製無障礙 HTML 原始碼，若貼上編輯器格式跑掉可切「原始碼」直接貼">〈/〉複製原始碼</button>
            <button type="button" class="copy-btn" id="copyHtml" title="複製整理好的無障礙內文，可貼到其他編輯器或舊公告">📋 複製內文</button>
          </span>
        </div>
        <div class="preview" id="preview"></div>
        <div class="a11y" id="a11y" role="status"></div>
        <div class="actions">
          <button class="ghost" id="reset">重新選檔</button>
          <button class="primary" id="fill">填入校網表單</button>
        </div>
        <div class="hint">按下後只會「填好表單」，不會自動送出。請檢查畫面後，自己按頁面下方的「${IS_NSS ? '發布' : '儲存'}」。</div>
      </div>
    </div>
  </section>`;

  const $ = (id) => root.getElementById(id);
  try {
    const ver = chrome.runtime && chrome.runtime.getManifest && (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version);
    if (ver) { const vp = $('verPill'); if (vp) { vp.textContent = 'v' + ver; vp.hidden = false; } }
  } catch (e) { /* ignore */ }
  const ui = {
    launcher: $('launcher'), drawer: $('drawer'), close: $('close'), drop: $('drop'), file: $('file'),
    status: $('status'), result: $('result'), meta: $('meta'), title: $('title'), uid: $('uid'), publisher: $('publisher'),
    tag: $('tag'), tagNss: $('tagNss'), tagNssList: $('tagNssList'),
    disable: $('disable'), disableReason: $('disableReason'), files: $('files'), links: $('links'),
    linksLabel: $('linksLabel'), includeSubject: $('includeSubject'), saveCopy: $('saveCopy'), preview: $('preview'), a11y: $('a11y'), fill: $('fill'), reset: $('reset'),
  };
  settings.get().then((cfg) => {
    ui.saveCopy.checked = cfg.saveCopy !== false;
    if (IS_NSS) {
      const ed = (globalThis.GW_EDITION && globalThis.GW_EDITION.defaults) || {};
      ui.publisher.value = String((cfg.gwConfig && cfg.gwConfig.title) || ed.title || '').trim();
    }
  });
  ui.saveCopy.addEventListener('change', () => settings.set({ saveCopy: ui.saveCopy.checked }));

  for (const o of pageUids) ui.uid.add(new Option(o.text, o.value));
  if (IS_NSS) {
    ui.uid.style.display = 'none';
    ui.publisher.hidden = false;
    ui.tag.style.display = 'none';
    ui.tagNss.hidden = false;
    const fillCatList = (cats) => {
      ui.tagNssList.textContent = '';
      for (const c of cats) {
        const opt = document.createElement('option');
        opt.value = c;
        ui.tagNssList.appendChild(opt);
      }
    };
    fillCatList(nssCats);
  } else {
    if (!pageUids.length) {
      const uidLabel = root.querySelector('label[for="uid"]');
      if (uidLabel) uidLabel.style.display = 'none';
      ui.uid.style.display = 'none';
    }
    for (const t of pageTags) ui.tag.add(new Option(t.text, t.text));
    ui.tag.add(new Option('（不設標籤）', ''));
  }
  if (ZIP) {
    // 檔案選擇器加上 .zip（原本不限格式；常見格式列在前面，仍可切換成「所有檔案」）
    ui.file.accept = '.zip,application/zip,.pdf,.odt,.ods,.odp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.rtf,.txt,.csv,.png,.jpg,.jpeg,.gif,.webp,.bmp';
    const dropB = ui.drop.querySelector('b');
    const dropSmall = ui.drop.querySelector('small');
    if (dropB) dropB.textContent = '把公文 PDF、附件或公文 zip 拖到這裡';
    if (dropSmall) {
      dropSmall.textContent = '';
      dropSmall.append('或點這裡選檔（可一次多選）', document.createElement('br'),
        '可拖入 PDF、附件，或直接拖入公文 zip（會自動解開）', document.createElement('br'),
        '公文本文：檔名結尾 _print.pdf｜附件：_ATTACH1、_ATTACH2…');
    }
  }
  if (CMS && CMS.customizeUi) CMS.customizeUi(root, ui);

  let state = null; // { g, attachments:[{file, name, include, isMain}], links:[{url,label,include}] }
  let filling = false;
  let leftNssForm = false;

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.drawer.classList.contains('open')) {
      ui.drawer.classList.remove('open');
      if (ui.launcher && ui.launcher.focus) { try { ui.launcher.focus(); } catch (err) { /* ignore */ } }
    }
  });

  const isCtxInvalid = (err) => {
    try { if (hasChromeStorage && (!chrome || !chrome.runtime || !chrome.runtime.id)) return true; } catch (e) { return true; }
    return /context invalidated|message port closed/i.test(String((err && err.message) || err || ''));
  };
  const showReloadStatus = () => {
    ui.status.innerHTML = '🔄 <b>「公文自動填入」剛剛在背景自動更新到最新版囉！</b>按一下重新整理就能繼續使用～ <button type="button" id="gw-reload-now" style="margin-left:8px;border:0;border-radius:999px;padding:4px 12px;background:#d97706;color:#fff;font-weight:700;cursor:pointer;">🔄 立即重新整理</button>';
    ui.status.className = 'status show info';
    const b = $('gw-reload-now');
    if (b) b.addEventListener('click', () => location.reload());
  };
  const bumpManualPostStat = () => {
    if (!hasChromeStorage) return;
    try {
      const d = new Date();
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      chrome.storage.local.get('gwStats', (r) => {
        const cur = (r && r.gwStats && r.gwStats.month === mk) ? { ...r.gwStats } : { month: mk, sign: 0, archive: 0, post: 0, save: 0, email: 0 };
        cur.post = (Number(cur.post) || 0) + 1;
        chrome.storage.local.set({ gwStats: cur });
      });
    } catch (e) { /* ignore */ }
  };
  const copyRawBtn = $('copyRawHtml');
  if (copyRawBtn) {
    copyRawBtn.addEventListener('click', async () => {
      if (!state) return;
      const html = currentHtml();
      try {
        await navigator.clipboard.writeText(html);
        setStatus('✓ 已複製無障礙 HTML 原始碼！到編輯器按左上角「原始碼」貼上即可～', 'ok');
      } catch (e) {
        setStatus('複製原始碼失敗，請改用「📋 複製內文」。', 'err');
      }
    });
  }
  const setStatus = (msg, kind = 'info', diag = null) => {
    ui.status.textContent = msg;
    // 出錯時附上「📋 複製問題資訊」（只帶版本、步驟、錯誤代碼，見 diag.js）
    if (diag && globalThis.GW_DIAG) {
      ui.status.append('\n', GW_DIAG.button(document, { place: 'post', ...diag }, '',
        'margin-top:8px;border:1px solid currentColor;border-radius:999px;padding:4px 12px;background:#fff;color:inherit;font:inherit;font-size:13px;font-weight:700;cursor:pointer'));
    }
    ui.status.className = 'status show ' + kind;
  };
  const clearStatus = () => { ui.status.className = 'status'; };
  const sizeText = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

  const PREVIEW_TAGS = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'OL', 'UL', 'LI', 'A', 'DIV', 'SPAN']);
  const PREVIEW_DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH']);
  const PREVIEW_STYLE_PROPS = new Set(['list-style', 'padding-left', 'margin', 'margin-bottom', 'margin-top']);
  function sanitizePreviewStyle(rawStyle) {
    const out = [];
    for (const part of String(rawStyle || '').split(';')) {
      const idx = part.indexOf(':');
      if (idx <= 0) continue;
      const prop = part.slice(0, idx).trim().toLowerCase();
      const val = part.slice(idx + 1).trim();
      if (!PREVIEW_STYLE_PROPS.has(prop)) continue;
      if (!val || /url\s*\(|expression\s*\(|javascript:/i.test(val) || !/^[a-zA-Z0-9\s.,%-]+$/.test(val)) continue;
      out.push(`${prop}: ${val}`);
    }
    return out.join('; ');
  }
  function sanitizePreviewHttpUrl(rawHref) {
    try {
      const u = new URL(String(rawHref || '').trim());
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '';
    } catch (e) {
      return '';
    }
  }
  function buildSafePreviewNodes(html, doc) {
    const parsed = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const cloneNode = (src) => {
      if (src.nodeType === 3) return doc.createTextNode(src.nodeValue || '');
      if (src.nodeType !== 1) return null;
      const tag = String(src.tagName || '').toUpperCase();
      if (PREVIEW_DROP_TAGS.has(tag)) return null;
      if (!PREVIEW_TAGS.has(tag)) {
        const frag = doc.createDocumentFragment();
        for (const ch of src.childNodes) {
          const built = cloneNode(ch);
          if (built) frag.appendChild(built);
        }
        return frag;
      }
      if (tag === 'A') {
        const safeHref = sanitizePreviewHttpUrl(src.getAttribute('href'));
        const el = doc.createElement(safeHref ? 'a' : 'span');
        if (safeHref) {
          el.setAttribute('href', safeHref);
          if (src.getAttribute('target') === '_blank') {
            el.setAttribute('target', '_blank');
            el.setAttribute('rel', 'noopener noreferrer');
          }
          const title = src.getAttribute('title');
          if (title) el.setAttribute('title', title);
        }
        for (const ch of src.childNodes) {
          const built = cloneNode(ch);
          if (built) el.appendChild(built);
        }
        return el;
      }
      const el = doc.createElement(tag.toLowerCase());
      const cls = String(src.getAttribute('class') || '')
        .split(/\s+/)
        .filter((tok) => /^[a-zA-Z0-9_-]+$/.test(tok))
        .join(' ');
      if (cls) el.className = cls;
      const safeStyle = sanitizePreviewStyle(src.getAttribute('style'));
      if (safeStyle) el.setAttribute('style', safeStyle);
      for (const ch of src.childNodes) {
        const built = cloneNode(ch);
        if (built) el.appendChild(built);
      }
      return el;
    };
    const out = [];
    for (const ch of parsed.body.childNodes) {
      const built = cloneNode(ch);
      if (built) out.push(built);
    }
    return out;
  }

  ui.launcher.addEventListener('click', () => ui.drawer.classList.add('open'));
  ui.close.addEventListener('click', () => ui.drawer.classList.remove('open'));
  ui.drop.addEventListener('click', () => ui.file.click());
  ui.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') ui.file.click(); });
  ui.drop.addEventListener('dragover', (e) => { e.preventDefault(); ui.drop.classList.add('over'); });
  ui.drop.addEventListener('dragleave', () => ui.drop.classList.remove('over'));
  ui.drop.addEventListener('drop', (e) => {
    e.preventDefault();
    ui.drop.classList.remove('over');
    handleFiles([...e.dataTransfer.files]);
  });
  ui.file.addEventListener('change', () => { handleFiles([...ui.file.files]); ui.file.value = ''; });
  ui.reset.addEventListener('click', () => {
    state = null;
    revokePreviewUrls();
    ui.result.classList.remove('show');
    clearStatus();
  });

  async function readPdfFile(file, maxPages) {
    const buf = await file.arrayBuffer();
    return P.readPdf(pdfjsLib, new Uint8Array(buf), { maxPages });
  }

  // ---------- Word／Excel 附件轉 PDF（校網無障礙規範：非開放格式要轉檔） ----------
  const OFFICE = /\.(docx?|xlsx?|pptx?|rtf)$/i;
  const CONVERT_HELP = {
    NO_HOST: '這台電腦尚未安裝「Word 自動轉 PDF」選用元件（可將原檔另存 PDF 後點下方「🔄 改選已轉好的 PDF／ODT」直接替換，或由資訊組點右上角外掛「⚙ 設定 → ❓ 幫助」一鍵複製安裝指令）',
    NO_LIBREOFFICE: '這台電腦找不到 LibreOffice 或 Microsoft Office，無法自動轉 PDF',
    TIMEOUT: '本機轉檔超過 120 秒未完成',
    BAD_INPUT: '不支援的檔案格式',
    FAILED: '本機自動轉 PDF 失敗',
  };
  // 縣市版沒有附轉檔元件時（例如高雄版）：Word／Excel 附件不嘗試轉檔，改用縣市版的提示請老師自己另存
  const OFFICE_HINT = (CMS && CMS.officeHint) || null;
  const toB64 = (buf) => {
    const u = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = (b64) => {
    const s = atob(b64);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  };
  async function convertToPdf(file) {
    const ext = (file.name.match(/\.[A-Za-z0-9]+$/) || [''])[0].toLowerCase();
    let r;
    try {
      r = await chrome.runtime.sendMessage({ type: 'GW_CONVERT', ext, data: toB64(await file.arrayBuffer()) });
    } catch (e) {
      r = { ok: false, code: 'NO_HOST', error: String(e && e.message || e) };
    }
    if (!r || !r.ok) {
      const code = (r && r.code) || 'FAILED';
      const err = new Error(CONVERT_HELP[code] || CONVERT_HELP.FAILED);
      err.code = code;
      throw err;
    }
    return new File([fromB64(r.data)], file.name.replace(/\.[A-Za-z0-9]+$/, '.pdf'), { type: 'application/pdf' });
  }

  // ---------- 附件先點開確認（有載入 GW_ZIP 才有） ----------
  // 另開分頁預覽用的 blob 網址：同一個檔案重複點只建一次；重新選檔、換一批檔案或離開頁面時全部釋放
  let previewUrls = new Map();
  function revokePreviewUrls() {
    for (const url of previewUrls.values()) { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }
    previewUrls = new Map();
  }
  window.addEventListener('pagehide', revokePreviewUrls);
  async function previewAttachment(a) {
    const f = a && a.file;
    if (!f) return;
    const kind = ZIP.previewKind(f.name);
    try {
      if (kind === 'download') {
        // 瀏覽器開不了（Word／Excel／ODF／壓縮檔…）：用原檔觸發本機下載，讓老師用電腦上的軟體打開確認
        const url = URL.createObjectURL(f);
        const link = document.createElement('a');
        link.href = url;
        link.download = String(a.name || f.name).replace(/[\\/:*?"<>|]/g, '_');
        link.rel = 'noopener';
        link.click();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 30000);
        setStatus(`此格式瀏覽器無法直接預覽，已為您下載「${link.download}」，請從下載列打開確認內容（確認後可刪除下載的那份）。`, 'info');
        return;
      }
      let url = previewUrls.get(f);
      if (!url) {
        url = URL.createObjectURL(await ZIP.toPreviewBlob(f));
        previewUrls.set(f, url);
      }
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.click();
      setStatus(`👁 已另開分頁顯示「${a.name || f.name}」，請確認內容是否正確、有沒有選錯檔或含個資。`, 'ok');
    } catch (e) {
      setStatus('這個附件打不開預覽：' + (e && e.message ? e.message : e), 'err');
    }
  }

  // 公文 zip：解開後把本文與附件換進檔案清單（跟一起拖入的散檔用同一套去重名單）
  async function expandZips(files) {
    if (!ZIP || !files.some((f) => ZIP.isZipFile(f))) return { files, notes: [] };
    const taken = new Set(files.filter((f) => !ZIP.isZipFile(f)).map((f) => String(f.name).toLowerCase()));
    const out = [];
    const notes = [];
    for (const f of files) {
      if (!ZIP.isZipFile(f)) { out.push(f); continue; }
      setStatus(`解開壓縮檔中：${f.name}…`);
      const r = await ZIP.extract(f, { taken });
      out.push(...r.files);
      notes.push(`🗜 已解開「${f.name}」：${r.files.length} 個檔案`);
      const junk = r.skipped.filter((s) => s.reason === 'junk').length;
      const bad = r.skipped.filter((s) => s.reason !== 'junk').map((s) => s.name);
      if (junk) notes.push(`　（已略過 ${junk} 個系統暫存檔，例如 __MACOSX、.DS_Store）`);
      if (bad.length) notes.push('⚠ 壓縮檔內這些檔案解不開，請另外拖入：' + bad.join('、'));
    }
    return { files: out, notes };
  }

  async function handleFiles(files, handoffMeta) {
    if (!files.length) return;
    if (!pdfjsLib || !P) return setStatus('PDF 解析元件沒有載入，請重新整理頁面再試一次。', 'err');
    revokePreviewUrls();
    let zipNotes = [];
    if (ZIP) {
      try {
        ({ files, notes: zipNotes } = await expandZips(files));
      } catch (err) {
        ui.result.classList.remove('show');
        return setStatus((err && err.code ? '' : '壓縮檔解開失敗：') + (err && err.message ? err.message : err), 'err');
      }
    }
    setStatus('讀取中…（附件較大時要等幾秒）');
    ui.result.classList.remove('show');
    try {
      const pdfs = files.filter((f) => /\.pdf$/i.test(f.name));
      let main = pdfs.find((f) => f._gwIsMain) || pdfs.find((f) => P.isMainDocName(f.name));
      let mainPdf = null;
      if (main) {
        mainPdf = await readPdfFile(main, 30);
      } else {
        for (const f of pdfs) {
          const pdf = await readPdfFile(f, 5);
          if (P.looksLikeGongwen(pdf)) { main = f; mainPdf = await readPdfFile(f, 30); break; }
        }
        if (!main && pdfs.length) {
          main = pdfs[0];
          mainPdf = await readPdfFile(main, 5);
        }
      }
      if (!main) {
        return setStatus('找不到公文 PDF。請一起選入公文系統下載的「…_print.pdf」。', 'err');
      }
      const g = P.parseGongwen(mainPdf);
      let isScannedFallback = false;
      if (!g.subject) {
        isScannedFallback = true;
        const hm = handoffMeta || {};
        g.agency = g.agency || hm.agency || '';
        g.date = g.date || hm.date || '';
        g.docNo = g.docNo || hm.docNo || '';
        g.subject = (hm.subject || '').trim() || main.name.replace(/_print\.pdf$/i, '').replace(/\.pdf$/i, '') || '掃描公文';
      }

      const cfg = await settings.get();
      const nameOpts = {
        appendFileType: !!(cfg.gwConfig && cfg.gwConfig.appendFileType),
        includeDocNoInMain: !!(cfg.gwConfig && cfg.gwConfig.includeDocNoInMain),
        fallbackDate: handoffMeta && handoffMeta.date,
      };
      const links = g.links.map((l) => ({ url: l.url, label: l.label || '', include: true }));
      const attachments = [];
      const others = files.filter((f) => f !== main);
      const usedNames = new Set(); // 推測檔名用掉的標籤
      const taken = new Set(); // 最後的檔名（含本文），兩個附件讀到同一個標題時不會顯示成一樣
      const mainName = P.uniqueFileName(P.mainDocFileName(g, nameOpts), taken);
      const defaultTopic = P.shortTopicName ? P.shortTopicName(g) : '公文';
      for (const [i, orig] of others.entries()) {
        let f = orig;
        const meta = {};
        const baseName = P.renameAttachment(orig.name, g, { total: others.length, order: i + 1, usedNames, meta });
        let name = P.applyFormatTag(baseName, nameOpts.appendFileType);
        const a = {
          file: f,
          name,
          include: true,
          isMain: false,
          inferred: !!meta.inferred,
          inferredLabel: meta.inferredLabel || '',
          topic: meta.topic || defaultTopic,
        };
        if (OFFICE.test(orig.name) && !OFFICE_HINT) {
          setStatus(`轉成 PDF 中：${orig.name}…`);
          try {
            f = await convertToPdf(orig);
            a.file = f;
            a.name = P.applyFormatTag(baseName.replace(/\.[A-Za-z0-9]+$/, '') + '.pdf', nameOpts.appendFileType);
            a.convertedFrom = orig.name;
          } catch (e) {
            a.convertError = e.message;
          }
        }
        attachments.push(a);
        let pdf = null;
        if (/\.pdf$/i.test(f.name)) {
          try {
            pdf = await readPdfFile(f, 10);
            // 若「附件：」欄與「說明」都沒給名字，改讀附件第 1～2 頁文字抓真實文件標題（純本機規則式，免 AI）
            if (a.inferred && P.extractAttachmentTitle) {
              const extracted = P.extractAttachmentTitle(pdf, { maxPages: 2 });
              if (extracted) {
                const ext = (String(a.name).match(/\.[A-Za-z0-9]+$/) || ['.pdf'])[0];
                const rawName = P.sanitizeFileName(extracted) + ext;
                a.name = P.applyFormatTag(rawName, nameOpts.appendFileType);
                a.extractedTitle = extracted;
                a.inferred = false;
                a.inferredLabel = '';
              }
            }
          } catch (e) { /* 附件讀不到文字不影響 */ }
        }
        a.name = P.uniqueFileName(a.name, taken);
        if (pdf) {
          try {
            for (const l of P.labelLinks(pdf)) {
              if (!links.some((x) => x.url === l.url)) links.push({ url: l.url, label: l.label, include: true, from: a.name });
            }
          } catch (e) { /* 附件讀不到連結不影響 */ }
        }
      }
      const title = P.buildTitle(g);
      attachments.unshift({
        file: main,
        name: mainName,
        include: isScannedFallback ? true : !!cfg.attachMain,
        isMain: true,
      });

      // 公文附件欄列了、但沒有一起選進來的檔案
      const missing = g.attachmentMap.filter((a) => !files.some((f) => f.name.toLowerCase() === a.file.toLowerCase()));

      state = { g, attachments, links, appendFileType: nameOpts.appendFileType, fromHandoff: !!handoffMeta, statCounted: false };
      ui.title.value = title;
      // 發布者：記住的人 → 「我的設定」填的職稱（例如教學組長）→ 校網頁面預設（登入者，常是「石門國小管理員」）
      // 沒存過設定時用 edition.js 的預設職稱（資訊組長版＝資訊組長；各處室版＝空白，沿用校網預設）
      const ed = (globalThis.GW_EDITION && globalThis.GW_EDITION.defaults) || {};
      const myTitle = String((cfg.gwConfig && cfg.gwConfig.title) || ed.title || '').trim();
      const mine = myTitle ? pageUids.find((o) => o.text.trim().startsWith(myTitle)) || pageUids.find((o) => o.text.includes(myTitle)) : null;
      if (IS_NSS && !ui.publisher.value.trim() && myTitle) ui.publisher.value = myTitle;
      ui.uid.value = !pageUids.length ? ''
        : pageUids.some((o) => o.value === String(cfg.uid)) ? String(cfg.uid)
          : mine ? mine.value
            : (uidSelect ? uidSelect.value : '');
      if (IS_NSS) {
        const freshCats = NSS.discoverCategories(document);
        ui.tagNssList.textContent = '';
        for (const c of freshCats) {
          const opt = document.createElement('option');
          opt.value = c;
          ui.tagNssList.appendChild(opt);
        }
        ui.tagNss.value = NSS.pickCategory(NSS.guessCategoryCandidates(title, g.subject), freshCats) || '最新消息';
      } else {
        const tag = P.guessTag(g, title);
        ui.tag.value = pageTags.some((t) => t.text === tag) ? tag : '';
      }
      const dis = P.guessDisableTime(g, new Date());
      ui.disable.value = dis.value;
      ui.disableReason.textContent = dis.reason;
      ui.includeSubject.checked = !!cfg.includeSubject;
      const agencyEl = document.createElement('b');
      agencyEl.textContent = g.agency || '（未讀到發文機關）';
      ui.meta.replaceChildren(
        agencyEl,
        document.createTextNode(' ' + (g.docType || '')),
        document.createElement('br'),
        document.createTextNode(`發文日期：${g.date || '—'}　字號：${g.docNo || '—'}`),
        document.createElement('br'),
        document.createTextNode(`主旨：${g.subject || ''}`)
      );
      renderFiles();
      renderLinks();
      renderPreview();
      ui.result.classList.add('show');
      const msg = isScannedFallback
        ? [`📷 這份 PDF 讀不到文字（可能是掃描圖檔），已改用「掃描檔模式」帶入公文與 ${attachments.filter((a) => !a.isMain).length} 個附件！請確認上方標題，並於校網補上簡短說明即可。`]
        : [`讀取完成：${attachments.filter((a) => !a.isMain).length} 個附件、${links.length} 個連結。`];
      if (zipNotes.length) msg.unshift(...zipNotes);
      if (ATTACH_PREVIEW) msg.push('👁 上傳前可點附檔旁的「👁 開啟」先確認內容，看有沒有選錯檔或含個資。');
      if (dis.warning) msg.push(dis.warning);
      if (missing.length) msg.push('⚠ 公文列了但沒選進來的附件：' + missing.map((m) => m.name || m.file).join('、'));
      const conv = attachments.filter((a) => a.convertedFrom);
      const convBad = attachments.filter((a) => a.convertError);
      if (conv.length) msg.push('📄 已轉成 PDF：' + conv.map((a) => a.convertedFrom).join('、'));
      if (convBad.length) msg.push('⚠ 沒轉成 PDF：' + convBad.map((a) => a.file.name).join('、') + '。' + convBad[0].convertError);
      const officeKeep = OFFICE_HINT ? attachments.filter((a) => !a.isMain && OFFICE.test(a.file.name)) : [];
      if (officeKeep.length) msg.push('⚠ ' + officeKeep.map((a) => a.file.name).join('、') + ' ' + OFFICE_HINT.summary);
      setStatus(msg.join('\n'), isScannedFallback || missing.length || convBad.length || officeKeep.length || dis.warning ? 'info' : 'ok');
    } catch (err) {
      console.error('[公文自動填入]', err);
      setStatus('讀取失敗：' + (err && err.message ? err.message : err), 'err', { err });
    }
  }

  function renderFiles() {
    ui.files.replaceChildren();
    const fileA11y = P.checkAttachmentA11y(state.attachments);
    state.attachments.forEach((a, idx) => {
      const row = document.createElement('div');
      row.className = 'row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!a.include;
      cb.setAttribute('aria-label', '上傳這個附檔');
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = String(a.name || '');
      nameInput.title = String(a.name || '');
      nameInput.setAttribute('aria-label', '附檔檔名');
      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'ord-btn ord-up';
      upBtn.title = '往上移（調整上傳順序）';
      upBtn.setAttribute('aria-label', `將「${a.name || ''}」往上移`);
      upBtn.disabled = idx === 0;
      upBtn.textContent = '↑';
      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'ord-btn ord-down';
      downBtn.title = '往下移（調整上傳順序）';
      downBtn.setAttribute('aria-label', `將「${a.name || ''}」往下移`);
      downBtn.disabled = idx === state.attachments.length - 1;
      downBtn.textContent = '↓';
      let prevBtn = null;
      if (ATTACH_PREVIEW) {
        prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'prev-btn';
        prevBtn.title = ZIP.previewKind(a.file.name) === 'download'
          ? '瀏覽器無法直接預覽這個格式，會下載一份讓您用電腦開啟確認'
          : '另開分頁預覽，確認內容、有無選錯或含個資';
        prevBtn.setAttribute('aria-label', `開啟「${a.name || ''}」確認內容`);
        prevBtn.textContent = '👁 開啟';
        prevBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          previewAttachment(a);
        });
      }
      const sizeEl = document.createElement('span');
      sizeEl.className = 'size';
      sizeEl.textContent = `${a.isMain ? '公文本文・' : ''}${sizeText(a.file.size)}`;
      if (prevBtn) row.append(cb, nameInput, upBtn, downBtn, prevBtn, sizeEl);
      else row.append(cb, nameInput, upBtn, downBtn, sizeEl);
      if (upBtn) upBtn.addEventListener('click', () => {
        if (idx <= 0) return;
        [state.attachments[idx - 1], state.attachments[idx]] = [state.attachments[idx], state.attachments[idx - 1]];
        renderFiles(); renderPreview();
      });
      if (downBtn) downBtn.addEventListener('click', () => {
        if (idx >= state.attachments.length - 1) return;
        [state.attachments[idx + 1], state.attachments[idx]] = [state.attachments[idx], state.attachments[idx + 1]];
        renderFiles(); renderPreview();
      });
      const warnBox = document.createElement('div');
      const QUICK_LABELS = ['實施計畫', '活動簡章', '活動海報', '報名表', '課程表', '統計名冊', '相關說明'];
      const buildQuickChips = (hostEl) => {
        const chips = document.createElement('div');
        chips.className = 'chip-row';
        for (const label of QUICK_LABELS) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip';
          btn.textContent = label;
          btn.addEventListener('click', () => {
            const ext = (String(a.name).match(/\.[A-Za-z0-9]+$/) || (a.file && String(a.file.name).match(/\.[A-Za-z0-9]+$/)) || ['.pdf'])[0];
            const topic = a.topic || (P.shortTopicName && state && state.g ? P.shortTopicName(state.g) : '公文');
            const raw = P.sanitizeFileName(`${topic}_${label}`) + ext;
            a.name = P.applyFormatTag(raw, !!(state && state.appendFileType));
            a.inferredConfirmed = true;
            nameInput.value = a.name;
            nameInput.title = a.name;
            updateRowWarns();
            renderPreview();
          });
          chips.appendChild(btn);
        }
        hostEl.appendChild(chips);
      };
      const updateRowWarns = () => {
        warnBox.replaceChildren();
        const list = P.checkAttachmentA11y([a]).perFile[0] || [];
        let hasNamingBlock = false;
        for (const msg of list) {
          const isBlock = msg.includes('WCAG 2.4.4');
          if (isBlock) hasNamingBlock = true;
          const w = document.createElement('div');
          w.className = isBlock ? 'warn' : 'att-tip';
          w.textContent = isBlock ? '　⚠ ' + msg : '💡 小提醒：' + msg;
          warnBox.appendChild(w);
        }
        if (a.include && !a.isMain && (hasNamingBlock || a.extractedTitle || (a.inferred && !a.inferredConfirmed))) {
          const tip = document.createElement('div');
          tip.className = 'att-tip';
          tip.textContent = hasNamingBlock
            ? '💡 點一下直接改名（已自動避開「附件N」，通過校網 AA 無障礙）：'
            : a.extractedTitle
              ? `💡 已自動讀取附件第 1 頁辨識標題「${a.extractedTitle}」（符合 AA 無障礙），若想微調可點選：`
              : `💡 系統依檔案格式暫定為「${a.inferredLabel}」（已避開附件編號，符合 AA 無障礙），若想換名可直接點選：`;
          buildQuickChips(tip);
          warnBox.appendChild(tip);
        }
      };
      cb.addEventListener('change', () => {
        a.include = cb.checked;
        if (a.isMain) settings.set({ attachMain: cb.checked });
        updateRowWarns();
        renderPreview();
      });
      nameInput.addEventListener('input', () => {
        a.name = nameInput.value;
        a.inferredConfirmed = true;
        nameInput.title = a.name;
        updateRowWarns();
        renderPreview();
      });
      ui.files.appendChild(row);
      if (a.convertedFrom) {
        const w = document.createElement('div');
        w.className = 'url';
        w.textContent = a.replacedManually
          ? `↑ 已手動替換原檔「${a.convertedFrom}」（保留整理後的中文檔名）`
          : `↑ 已由「${a.convertedFrom}」自動轉成 PDF（校網無障礙規範：非開放格式改上傳 PDF）`;
        ui.files.appendChild(w);
      } else if (!a.isMain && /\.(docx?|xlsx?|pptx?|rtf)$/i.test(a.name)) {
        const w = document.createElement('div');
        w.className = 'warn';
        w.textContent = OFFICE_HINT
          ? OFFICE_HINT.row
          : '　↑ 校網無障礙提醒：非開放格式（doc/docx/xls…）直接上傳會被校網跳窗提醒，建議轉成 PDF 或 ODT／ODS' + (a.convertError ? `。${a.convertError}` : '');
        const act = document.createElement('div');
        act.className = 'replace-row';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'replace-btn';
        btn.textContent = '🔄 改選已轉好的 PDF／ODT';
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = '.pdf,.odt,.ods,.odp';
        picker.hidden = true;
        btn.addEventListener('click', () => picker.click());
        picker.addEventListener('change', async () => {
          const picked = picker.files && picker.files[0];
          picker.value = '';
          if (!picked) return;
          const newExt = (picked.name.match(/\.[A-Za-z0-9]+$/) || ['.pdf'])[0].toLowerCase();
          const oldName = a.name;
          const cleanStem = oldName
            .replace(/\.[A-Za-z0-9]+$/, '')
            .replace(/[（(](?:Word|Excel|PPT|PDF|ODT|ODS|ODP)[)）]$/i, '')
            .trim();
          a.file = picked;
          a.name = P.applyFormatTag((cleanStem || picked.name.replace(/\.[A-Za-z0-9]+$/, '')) + newExt, !!(state && state.appendFileType));
          a.convertedFrom = oldName;
          a.replacedManually = true;
          a.convertError = '';
          if (/\.pdf$/i.test(picked.name)) {
            try {
              const pdf = await readPdfFile(picked, 10);
              for (const l of P.labelLinks(pdf)) {
                if (!state.links.some((x) => x.url === l.url)) state.links.push({ url: l.url, label: l.label, include: true, from: a.name });
              }
              renderLinks();
            } catch (e) { /* 附件讀不到連結不影響 */ }
          }
          renderFiles();
          renderPreview();
          setStatus(`✓ 已替換成開放格式：${a.name}`, 'ok');
        });
        act.append(btn, picker);
        ui.files.append(w, act);
      }
      // 無條件更新附檔提示：包含違反 AA 警告，以及自動辨識標題／推測檔名時的快速改名標籤
      updateRowWarns();
      ui.files.appendChild(warnBox);
    });
  }

  function renderLinks() {
    ui.links.replaceChildren();
    ui.linksLabel.style.display = state.links.length ? '' : 'none';
    state.links.forEach((l) => {
      const row = document.createElement('div');
      row.className = 'row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!l.include;
      cb.setAttribute('aria-label', '把這個連結加進內文');
      const label = document.createElement('input');
      label.type = 'text';
      label.value = String(l.label || '');
      label.placeholder = '連結文字';
      label.setAttribute('aria-label', '連結文字');
      row.append(cb, label);
      cb.addEventListener('change', () => { l.include = cb.checked; renderPreview(); });
      label.addEventListener('input', () => { l.label = label.value; renderPreview(); });
      const u = document.createElement('div');
      u.className = 'url';
      u.textContent = l.url;
      ui.links.append(row, u);
    });
  }

  const currentHtml = () => {
    const html = P.buildHtml(state.g, {
      includeSubject: ui.includeSubject.checked,
      links: state.links.filter((l) => l.include),
    });
    return (CMS && CMS.transformHtml) ? CMS.transformHtml(html) : html;
  };
  function renderPreview() {
    const html = currentHtml();
    ui.preview.replaceChildren(...buildSafePreviewNodes(html, document));
    const probs = [...P.checkA11y(html), ...P.checkAttachmentA11y(state ? state.attachments : []).summary];
    ui.a11y.className = 'a11y ' + (probs.length ? 'bad' : 'good');
    ui.a11y.textContent = probs.length
      ? '♿ 無障礙檢查發現：\n・' + probs.join('\n・')
      : '♿ 無障礙檢查通過（WCAG 2.2 AAA 規則）：內文與附檔命名皆有明確描述、沒有裸露網址、title 只標「另開新視窗」、Email 不加連結、沒有 h1/h2、沒有空白段落。';
  }
  ui.includeSubject.addEventListener('change', () => {
    settings.set({ includeSubject: ui.includeSubject.checked });
    renderPreview();
  });
  const copyHtmlBtn = $('copyHtml');
  if (copyHtmlBtn) {
    copyHtmlBtn.addEventListener('click', async () => {
      if (!state) return;
      const html = currentHtml();
      const plain = (ui.preview.innerText || '').trim();
      try {
        if (navigator.clipboard && window.ClipboardItem) {
          await navigator.clipboard.write([
            new ClipboardItem({
              'text/html': new Blob([html], { type: 'text/html' }),
              'text/plain': new Blob([plain], { type: 'text/plain' }),
            }),
          ]);
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(plain || html);
        } else {
          throw new Error('no clipboard');
        }
        setStatus('✓ 已複製整理好的無障礙內文，直接到目標欄位貼上即可！', 'ok');
      } catch (e) {
        try {
          const ta = document.createElement('textarea');
          ta.value = plain || html;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
          setStatus('✓ 已複製純文字內文，直接貼上即可！', 'ok');
        } catch (e2) {
          setStatus('複製失敗，請手動反白預覽內容後按 Ctrl+C。', 'err');
        }
      }
    });
  }

  function askEditorLength() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { window.removeEventListener('message', on); resolve(0); }, 800);
      function on(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GONGWEN_QUERY_RESULT') return;
        clearTimeout(timer);
        window.removeEventListener('message', on);
        resolve(e.data.contentLength || 0);
      }
      window.addEventListener('message', on);
      window.postMessage({ type: 'GONGWEN_QUERY' }, location.origin);
    });
  }

  function fillEditor(html, disableTime) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { window.removeEventListener('message', on); reject(new Error('內容編輯器沒有回應，請重新整理頁面')); }, 5000);
      function on(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GONGWEN_FILL_DONE') return;
        clearTimeout(timer);
        window.removeEventListener('message', on);
        e.data.ok ? resolve() : reject(new Error(e.data.msg || '填入內文失敗'));
      }
      window.addEventListener('message', on);
      window.postMessage({ type: 'GONGWEN_FILL', html, disableTime }, location.origin);
    });
  }

  ui.fill.addEventListener('click', async () => {
    if (!state || filling) return;
    const title = ui.title.value.trim();
    if (!title) return setStatus('請先填寫公告標題。', 'err');
    if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(ui.disable.value.trim()) && ui.disable.value.trim()) {
      return setStatus('下架時間格式要像 2026-11-17 23:59:59（也可以留空＝不下架）。', 'err');
    }
    const existing = IS_NSS ? NSS.editorTextLength(document) : await askEditorLength();
    const curTitle = (CMS && CMS.getCurrentTitle)
      ? CMS.getCurrentTitle(document, form)
      : IS_NSS
        ? ((NSS.findTitleInput(document) || {}).value || '').trim()
        : ((document.getElementById('content_title') || form.title || {}).value || '').trim();
    if ((curTitle || existing > 0) &&
      !window.confirm('表單上已經有內容，要用公文內容覆蓋嗎？')) return;

    filling = true;
    ui.fill.disabled = true;
    const origFillLabel = ui.fill.textContent;
    ui.fill.textContent = '填入中…';
    try {
      // 整理勾選的附檔（共用安全檔名＋去重複規則）
      const packedFiles = [];
      const used = new Set();
      for (const a of state.attachments.filter((x) => x.include)) {
        let name = P.sanitizeFileName(a.name || a.file.name) || a.file.name;
        const ext = (a.file.name.match(/\.[A-Za-z0-9]+$/) || [''])[0];
        if (ext && !name.toLowerCase().endsWith(ext.toLowerCase())) name += ext;
        let n = 2;
        const base = name.replace(/(\.[A-Za-z0-9]+)$/, '');
        while (used.has(name.toLowerCase())) name = `${base}(${n++})${ext}`;
        used.add(name.toLowerCase());
        packedFiles.push(new File([a.file], name, { type: a.file.type || 'application/octet-stream', lastModified: a.file.lastModified }));
      }

      if (CMS && CMS.fillForm) {
        await CMS.fillForm({
          doc: document,
          form,
          title,
          disableValue: ui.disable.value.trim(),
          html: currentHtml(),
          packedFiles,
          fillEditor,
          ui,
          toast,
          bumpManualPostStat,
          state,
        });
        return;
      }

      if (IS_NSS) {
        // NSS：標題／CKEditor5 內文（自動攤平清單防重複編號）／分類／下架日期／附件逐列新增；永遠不按發布或草稿
        const usedN = new Set();
        const nssFiles = [];
        for (const a of state.attachments.filter((x) => x.include)) {
          let name = P.sanitizeFileName(a.name || a.file.name) || a.file.name;
          const ext = (a.file.name.match(/\.[A-Za-z0-9]+$/) || [''])[0];
          if (ext && !name.toLowerCase().endsWith(ext.toLowerCase())) name += ext;
          let n = 2;
          const base = name.replace(/(\.[A-Za-z0-9]+)$/, '');
          while (usedN.has(name.toLowerCase())) name = `${base}(${n++})${ext}`;
          usedN.add(name.toLowerCase());
          nssFiles.push({ file: new File([a.file], name, { type: a.file.type || 'application/octet-stream', lastModified: a.file.lastModified }), name });
        }
        setStatus('填入 NSS 表單中…（附件逐列新增，請稍候）');
        const publisher = ui.publisher.value.trim();
        const nssCategory = ui.tagNss.value.trim();
        for (const f of nssFiles) f.buffer = await f.file.arrayBuffer();
        let rep = await NSS.fillFormViaBridge({
          title, publisher, html: currentHtml(), category: nssCategory,
          disableTime: ui.disable.value.trim(), files: nssFiles,
        });
        if (!rep) {
          rep = await NSS.fillForm(document, {
            title, publisher, html: currentHtml(), category: nssCategory,
            disableTime: ui.disable.value.trim(), files: nssFiles,
          });
        }
        if (state && !state.statCounted) { state.statCounted = true; bumpManualPostStat(); }
        const missing = [];
        if (!rep.title) missing.push('標題');
        if (publisher && !rep.publisher) missing.push('發布者');
        if (nssCategory && !rep.category) missing.push('分類「' + nssCategory + '」');
        if (ui.disable.value.trim() && !rep.disable) missing.push('下架日期');
        for (const f of rep.attachments.failed) missing.push('附件「' + (f.name || '未命名') + '」' + (f.error ? '（' + f.error + '）' : ''));
        if (missing.length) {
          const diag = (rep.details || []).length ? '\n\n🔍 診斷明細（可截圖回報至許願池或 GitHub Issues 協助排查）：\n' + rep.details.join('\n') : '';
          setStatus('⚠ 以下項目沒填進去，請在表單手動補上：' + missing.join('、') + '。其餘已填好，補完檢查後自己按「發布」。' + diag, 'err',
            { msg: '有欄位沒填進去', missing: missing.map((m) => m.split('「')[0]) });
          toast('⚠ 有項目沒填進去：' + missing.join('、') + '\n面板保持開啟，請對照表單手動補上後再發布。');
        } else {
          if (state) state.filledOk = true;
          ui.drawer.classList.remove('open');
          toast(`已填好：${rep.publisher ? '發布者、' : ''}標題、內文${rep.category ? '、分類「' + nssCategory + '」' : ''}、${rep.attachments.done.length} 個附檔${rep.disable ? '、下架日期' : ''}。` +
            '\n請檢查一下，沒問題就按下方「發布」（小幫手不會自動發布）。');
        }
        return;
      }
      // 標題
      const t = document.getElementById('content_title');
      t.value = title;
      t.dispatchEvent(new Event('input', { bubbles: true }));
      // 發布者（只有管理員的下拉選單才改寫；一般教師的 hidden uid 保留系統預設）
      if (uidSelect && ui.uid.value) {
        uidSelect.value = ui.uid.value;
        uidSelect.dispatchEvent(new Event('change', { bubbles: true }));
        settings.set({ uid: ui.uid.value });
      }
      // 標籤
      for (const tg of pageTags) {
        tg.el.checked = tg.text === ui.tag.value;
        tg.el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // 附檔（用新檔名重新包裝）
      const input = document.getElementById('content_files');
      const dt = new DataTransfer();
      for (const pf of packedFiles) dt.items.add(pf);
      if (input) {
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // 下架時間（文字欄位先填，日期選擇器交給 bridge）
      const dis = document.getElementById('floatingDisableTime');
      if (dis) dis.value = ui.disable.value.trim();
      // 內文
      await fillEditor(currentHtml(), ui.disable.value.trim());

      ui.drawer.classList.remove('open');
      // 真正按下「填入校網表單」成功後才計入「送校網」省時統計（避免只點開預覽關閉也誤算 +5 分）
      if (state && !state.statCounted) {
        state.statCounted = true;
        bumpManualPostStat();
      }
      if (state) state.filledOk = true;
      window.scrollTo({ top: Math.max(0, form.getBoundingClientRect().top + window.scrollY - 80), behavior: 'smooth' });
      toast(`已填好：標題、內文、${ui.tag.value ? '標籤「' + ui.tag.value + '」、' : ''}${dt.files.length} 個附檔、下架時間。\n請檢查一下，沒問題就按下方「儲存」。`);
    } catch (err) {
      if (isCtxInvalid(err)) { showReloadStatus(); return; }
      console.error('[公文自動填入]', err);
      setStatus('填入失敗：' + (err && err.message ? err.message : err), 'err', { err });
    } finally {
      filling = false;
      ui.fill.disabled = false;
      ui.fill.textContent = origFillLabel;
    }
  });

  // ---------- 從公文系統「📤 送校網」接手 ----------
  const hasRuntime = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage;
  function consumeHandoffIfNeeded() {
    if (!hasRuntime) return;
    if (pendingOpenHash || /gongwen-open/.test(location.hash)) {
      pendingOpenHash = false;
      try { history.replaceState(null, '', location.href.split('#')[0]); } catch (e) { /* ignore */ }
      ui.drawer.classList.add('open');
    } else if (pendingHandoffHash || /gongwen-handoff/.test(location.hash)) {
      pendingHandoffHash = false;
      try { history.replaceState(null, '', location.href.split('#')[0]); } catch (e) { /* ignore */ }
      takeHandoff();
    }
  }
  function takeHandoff() {
      ui.drawer.classList.add('open');
      setStatus('正在接收公文系統送來的檔案…');
      chrome.runtime.sendMessage({ type: 'GW_TAKE' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          if (isCtxInvalid(chrome.runtime.lastError)) { showReloadStatus(); return; }
          return setStatus('接收失敗：' + ((res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || '擴充功能沒有回應'), 'err', { msg: (res && res.error) || '擴充功能沒有回應' });
        }
        if (!res.files || !res.files.length) {
          return setStatus(res.expired ? '公文系統送來的檔案已超過 30 分鐘，請回公文系統再按一次「📤 送校網」。' : '沒有等待中的公文，請直接把 PDF 拖進來。', 'info');
        }
        const files = res.files.map((f) => {
          const bin = atob(f.b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const file = new File([bytes], f.name, { type: f.type || 'application/octet-stream' });
          file._gwIsMain = !!f.isMain; // 公文系統標記的本文（高雄的本文檔名不一定是 *_print.pdf）
          return file;
        });
        handleFiles(files, res.meta || null);
      });
  }
  if (hasRuntime) {
    if (CMS && CMS.autoHandoff) {
      CMS.autoHandoff({ takeHandoff, hasChromeStorage });
    } else {
      // 只有「新增公告」頁（type=news 或未指定）才記住網址，避免開過行事曆（type=calendar）誤蓋掉公告網址
      if (!pageType || pageType === 'news') {
        settings.set({ createUrl: location.href.split('#')[0] });
      }
      consumeHandoffIfNeeded();
    }
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:50%;top:20px;transform:translateX(-50%);z-index:2147483002;background:#22622f;color:#fff;' +
      'padding:14px 20px;border-radius:10px;font-size:16px;line-height:1.6;white-space:pre-wrap;box-shadow:0 8px 24px rgba(0,0,0,.25);max-width:min(92vw,560px);';
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 9000);
    el.addEventListener('click', () => el.remove());
  }

  return {
    setActive(active) {
      if (active) {
        if (document.body && !host.isConnected) document.body.appendChild(host);
        if (leftNssForm && state && state.filledOk) {
          state = null;
          ui.result.classList.remove('show');
          clearStatus();
        }
        leftNssForm = false;
        host.hidden = false;
        consumeHandoffIfNeeded();
      } else {
        leftNssForm = true;
        ui.drawer.classList.remove('open');
        host.hidden = true;
      }
    },
  };
  }
})();
