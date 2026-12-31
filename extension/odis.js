/*
 * 公文整合資訊系統（odis.tycg.gov.tw）：在公文清單與「電子檔」視窗加上
 *   📤 送校網：取得本文＋附件 → 自動開校網「新增公告」並帶入面板（同時可存一份到下載資料夾）
 *   📥 存檔：只把本文＋附件存到「下載／公文／年月／文號_主旨／」
 * 只做「讀取」：用的是公文系統本來的檢視頁與下載網址，不按簽收、歸檔、送出等任何會改變公文狀態的按鈕。
 */
(function () {
  'use strict';
  if (window.__gongwenOdis) return;
  window.__gongwenOdis = true;

  const EATT_PAGE = '/USER/USER_SHOW_EATTFILE.aspx';
  const DOWNLOAD = '/USER/USER_LIST_EATT_DownLoad.ashx';
  const AD = globalThis.GW_ODIS_ADAPTER || null;

  // ---------- 小工具 ----------
  function domEl(doc, tag, attrs, kids) {
    const e = doc.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k === 'style') e.style.cssText = v;
        else if (k === 'dataset' && typeof v === 'object') {
          for (const [dk, dv] of Object.entries(v)) e.dataset[dk] = String(dv);
        } else if (k === 'checked' || k === 'disabled' || k === 'type' || k === 'value' || k === 'id' || k === 'name' || k === 'placeholder' || k === 'title') {
          e[k] = v;
        } else {
          e.setAttribute(k, v === true ? '' : String(v));
        }
      }
    }
    if (kids != null) {
      for (const c of [].concat(kids)) {
        if (c == null || c === false) continue;
        e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
      }
    }
    return e;
  }
  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  const mimeOf = (name) => (/\.pdf$/i.test(name) ? 'application/pdf'
    : /\.odt$/i.test(name) ? 'application/vnd.oasis.opendocument.text'
      : /\.ods$/i.test(name) ? 'application/vnd.oasis.opendocument.spreadsheet'
        : /\.docx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : /\.xlsx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'application/octet-stream');

  // 從「電子檔」頁面的 HTML 取出檔案清單與機關代碼
  function parseEattDoc(doc) {
    const options = [...doc.querySelectorAll('#DL_EattList option')].filter((o) => o.value);
    const btn = [...doc.querySelectorAll('input,button')].find((b) => /fEatt_Download\(/.test(b.getAttribute('onclick') || ''));
    const gov = btn ? ((btn.getAttribute('onclick') || '').match(/fEatt_Download\('([^']+)'\)/) || [])[1] : '';
    return { gov, items: options.map((o) => ({ pk: o.value, name: o.text.trim() })) };
  }

  async function fetchEattDoc(gdocPk, govFk) {
    const url = EATT_PAGE + '?GDOC_PK=' + gdocPk + '&GOV_FK=' + govFk + '&LINK_DB=';
    const r = await fetch(url, { credentials: 'include' });
    if (!r.ok) throw new Error('公文系統回應 ' + r.status + '（可能已登出）');
    return new DOMParser().parseFromString(await r.text(), 'text/html');
  }

  async function downloadFiles(gov, items, onProgress) {
    if (AD && AD.isAdapterGov && AD.isAdapterGov(gov) && AD.downloadFiles) return AD.downloadFiles(items, onProgress);
    if (!gov || !items.length) throw new Error('這份公文沒有電子檔（可能是紙本公文）');
    const files = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      onProgress && onProgress(`下載 ${i + 1}/${items.length}`);
      const url = DOWNLOAD + '?cGOV_FK=' + encodeURIComponent(gov) + '&cGDOC_PK=' + encodeURIComponent(it.pk) +
        '&cEATT_FileName=' + encodeURIComponent(it.name);
      const r = await fetch(url, { credentials: 'include' });
      if (!r.ok) throw new Error(`下載「${it.name}」失敗（${r.status}）`);
      const buf = await r.arrayBuffer();
      if (!buf.byteLength) throw new Error(`「${it.name}」是空檔案`);
      files.push({ name: it.name, type: mimeOf(it.name), size: buf.byteLength, b64: toBase64(buf) });
    }
    return files;
  }

  function sendToBackground(action, meta, files) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'GW_HANDOFF', action, meta, files }, (res) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!res || !res.ok) return reject(new Error((res && res.error) || '擴充功能沒有回應'));
        resolve(res);
      });
    });
  }

  // ---------- 按鈕樣式 ----------
  function injectStyle(doc) {
    if (doc.getElementById('gw-odis-style')) return;
    const st = doc.createElement('style');
    st.id = 'gw-odis-style';
    st.textContent = `
      .gw-btns { display: inline-flex; gap: 4px; margin: 3px 0 0; flex-wrap: wrap; }
      .gw-btn { font: 12px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 4px; padding: 1px 6px; cursor: pointer;
        border: 1px solid #2f6f3e; background: #2f6f3e; color: #fff; white-space: nowrap; }
      .gw-btn.save { background: #fff; color: #2f6f3e; }
      .gw-btn:hover { filter: brightness(1.1); }
      .gw-btn:disabled { opacity: .6; cursor: wait; }
      .gw-btn:focus-visible { outline: 2px solid #c0392b; outline-offset: 1px; }
      .gw-bar { display: flex; gap: 8px; align-items: center; padding: 8px 10px; background: #e2eee4; border-bottom: 2px solid #2f6f3e;
        font: 14px/1.5 "Microsoft JhengHei", sans-serif; color: #1c2a21; flex-wrap: wrap; }
      .gw-bar .gw-btn { font-size: 14px; padding: 4px 12px; }
      .gw-msg { font-size: 12px; color: #2f6f3e; }
      html.gw-hidden td > .gw-btns { display: none !important; }
      html.gw-hide-post .gw-btn.post, html.gw-hide-save .gw-btn.save, html.gw-hide-email .gw-btn.email,
      html.gw-hide-sign .gw-btn.sign, html.gw-hide-archive .gw-btn.archive { display: none !important; }
      .gw-btn.email { background: #0f766e; border-color: #0f766e; }
      .gw-btn.batch-archive { background: #1d4ed8; border-color: #1d4ed8; margin-left: 6px; padding: 2px 10px; border-radius: 999px; font-size: 12.5px; font-weight: 700; vertical-align: middle; }
      .gw-sm-tpl.rec { border: 2px solid #eab308; background: #fefce8; }
      .gw-sm-tpl.rec:hover { background: #fef9c3; }
      .gw-rec-pill { display: inline-block; margin-right: 4px; padding: 0 6px; border-radius: 999px; background: #f59e0b; color: #fff; font-size: 11px; font-weight: 700; vertical-align: middle; }
      .gw-rec-note { font-size: 12px; color: #92400e; background: #fef9c3; border: 1px solid #fde047; border-radius: 6px; padding: 4px 8px; margin: 0 0 6px; }
      .gw-sm-casewarn { font-size: 12px; line-height: 1.45; color: #78350f; background: #fffbeb; border: 1.5px solid #d97706; border-radius: 7px; padding: 6px 8px; margin: 0 0 6px; display: grid; gap: 5px; }
      .gw-sm-casewarn-act { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .gw-sm-casebtn { border: 0; border-radius: 999px; padding: 3px 9px; background: #167942; color: #fff; font: 700 12px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-sm-casebtn.skip { background: transparent; color: #78350f; border: 1px solid #d97706; font-weight: 600; }
      .gw-sm-firstguard { font-size: 11.5px; line-height: 1.45; color: #1e3a8a; background: #eff6ff; border: 1px solid #93c5fd; border-radius: 6px; padding: 5px 7px; margin: -2px 0 6px; }
      .gw-modal-back { position: fixed; inset: 0; z-index: 2147483050; background: rgba(15, 23, 42, .48); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .gw-modal { width: min(680px, 100%); max-height: 88vh; overflow: hidden; display: flex; flex-direction: column; background: #fff; color: #1e293b; border-radius: 12px; box-shadow: 0 18px 46px rgba(0,0,0,.35); font: 14px/1.55 "Microsoft JhengHei", sans-serif; text-align: left; }
      .gw-modal.gw-batch-modal { height: min(680px, 85vh); }
      .gw-modal.gw-batch-modal .gw-modal-h, .gw-modal.gw-batch-modal .gw-modal-f { flex: none; }
      .gw-modal.gw-batch-modal .gw-modal-b { display: flex; flex-direction: column; overflow: hidden; min-height: 0; }
      .gw-modal.gw-batch-modal .gw-modal-b > :not(#gw-bm-list) { flex: none; }
      .gw-modal.gw-batch-modal #gw-bm-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding-right: 4px; }
      .gw-modal-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; background: #1e3a8a; color: #fff; font-size: 16px; font-weight: 700; }
      .gw-modal-h.email { background: #0f766e; }
      .gw-modal-x { border: 0; background: rgba(255,255,255,.18); color: #fff; border-radius: 6px; padding: 2px 9px; cursor: pointer; font-size: 15px; }
      .gw-modal-b { padding: 14px 16px; overflow-y: auto; flex: 1; }
      .gw-modal-f { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-end; padding: 10px 16px; border-top: 1px solid #e2e8f0; background: #f8fafc; }
      .gw-mbtn { border: 1px solid #cbd5e1; background: #fff; color: #1e293b; border-radius: 8px; padding: 6px 13px; font: 700 13.5px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-mbtn:hover { background: #f1f5f9; }
      .gw-mbtn.pri { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }
      .gw-mbtn.pri.email { background: #0f766e; border-color: #0f766e; }
      .gw-mbtn.danger { background: #b91c1c; border-color: #b91c1c; color: #fff; }
      .gw-batch-row { display: flex; gap: 10px; align-items: flex-start; padding: 9px 10px; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 7px; cursor: pointer; }
      .gw-batch-row:hover { background: #f8fafc; }
      .gw-batch-row input { width: 17px; height: 17px; margin-top: 3px; flex: none; }
      .gw-batch-info { flex: 1; min-width: 0; }
      .gw-batch-subj { font-weight: 700; color: #0f172a; word-break: break-word; }
      .gw-batch-meta { font-size: 12.5px; color: #475569; margin-top: 2px; }
      .gw-note-pill { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; font-weight: 700; margin-left: 6px; }
      .gw-note-pill.good { background: #dcfce7; color: #166534; }
      .gw-note-pill.warn { background: #fef3c7; color: #92400e; }
      .gw-note-pill.none { background: #f1f5f9; color: #475569; }
      .gw-batch-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin: 0 0 8px; padding: 10px 14px; background: #eff6ff; border: 2px solid #2563eb; border-radius: 8px; font: 13.5px/1.5 "Microsoft JhengHei", sans-serif; color: #1e3a8a; text-align: left; }
      .gw-batch-bar.paused { background: #fffbeb; border-color: #d97706; color: #78350f; }
      .gw-batch-expand { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin: 0 0 10px; padding: 9px 12px; background: #eff6ff; border: 1.5px solid #3b82f6; border-radius: 8px; font-size: 13px; color: #1e3a8a; }
      .gw-batch-expand.info { background: #f8fafc; border-color: #94a3b8; color: #334155; }
      .gw-batch-expand.ok { background: #dcfce7; border-color: #16a34a; color: #14532d; }
      .gw-email-field { width: 100%; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font: 14px/1.4 "Microsoft JhengHei", sans-serif; box-sizing: border-box; margin: 4px 0 10px; }
      .gw-email-preview { white-space: pre-wrap; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; font-size: 13px; max-height: 220px; overflow-y: auto; line-height: 1.6; }
      .gw-email-att { display: flex; gap: 8px; align-items: center; padding: 5px 8px; border: 1px solid #e2e8f0; border-radius: 6px; margin-bottom: 5px; font-size: 13px; }
      .gw-spd-badge { display: inline-block; padding: 1px 7px; border-radius: 999px; background: #dc2626; color: #fff; font-size: 12px; font-weight: 700; margin-right: 6px; }
      .gw-toggle { font: 13px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 999px; padding: 2px 10px; margin-left: 8px;
        cursor: pointer; border: 1px solid #2f6f3e; background: #fff; color: #2f6f3e; white-space: nowrap; vertical-align: middle; }
      .gw-toggle[aria-pressed="false"] { background: #2f6f3e; color: #fff; }
      .gw-toggle:focus-visible { outline: 2px solid #c0392b; outline-offset: 1px; }
      .gw-btn.sign { background: #8a4b08; border-color: #8a4b08; }
      .gw-btn.sign.review { background: #6d28d9; border-color: #6d28d9; }
      .gw-btn.archive { background: #1f4e79; border-color: #1f4e79; }
      .gw-signmenu { position: absolute; z-index: 2147483000; width: 290px; max-height: min(78vh, calc(100vh - 28px)); overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box;
        background: #fff; border: 2px solid #8a4b08; border-radius: 8px;
        box-shadow: 0 6px 20px rgba(0,0,0,.3); padding: 8px; font: 14px/1.5 "Microsoft JhengHei", sans-serif; color: #1c2a21; text-align: left; }
      .gw-sm-h { font-weight: bold; margin: 0 22px 6px 0; }
      .gw-sm-auto { display: block; font-size: 13px; margin: 0 0 6px; color: #8e1f14; font-weight: bold; }
      .gw-sm-cls { display: flex; gap: 10px; flex-wrap: wrap; font-size: 13px; margin: 0 0 6px; }
      .gw-sm-g { font-size: 13px; font-weight: bold; color: #5b21b6; margin: 8px 0 4px; padding-top: 6px; border-top: 1px dashed #c4b5fd; }
      .gw-sm-tpl { display: block; width: 100%; text-align: left; margin: 0 0 5px; padding: 5px 8px; border: 1px solid #e0c9a8; background: #fdf6ec;
        border-radius: 6px; cursor: pointer; font: inherit; color: #1c2a21; }
      .gw-sm-tpl:hover { background: #f6e6cf; }
      .gw-sm-tpl small { float: right; color: #6b4a1c; font-size: 12px; }
      .gw-sm-x { position: absolute; right: 6px; top: 4px; border: 0; background: none; cursor: pointer; font-size: 16px; color: #1c2a21; }
      .gw-signmenu button:focus-visible, .gw-signmenu input:focus-visible { outline: 2px solid #c0392b; outline-offset: 1px; }
      .gw-toggle.float { position: fixed; right: 10px; bottom: 10px; z-index: 2147483000; margin: 0; padding: 4px 12px;
        box-shadow: 0 2px 6px rgba(0,0,0,.25); }
      .gw-odis-guide { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px;
        margin: 0 0 8px; padding: 9px 14px; background: #eef7f0; border: 1.5px solid #2f6f3e; border-radius: 8px;
        font: 13px/1.55 "Microsoft JhengHei", sans-serif; color: #1c2a21; text-align: left; }
      .gw-odis-guide b { color: #14532d; }
      .gw-odis-guide .gw-og-chips { display: inline-flex; flex-wrap: wrap; gap: 6px; margin-left: 4px; }
      .gw-odis-guide .gw-og-chip { background: #fff; border: 1px solid #b7d7be; border-radius: 999px; padding: 1px 8px; font-size: 12px; }
      .gw-odis-guide .gw-og-act { display: inline-flex; gap: 6px; align-items: center; flex: none; }
      .gw-odis-guide .gw-og-btn { font: inherit; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 3px 10px; cursor: pointer;
        border: 1px solid #2f6f3e; background: #fff; color: #2f6f3e; }
      .gw-odis-guide .gw-og-btn.ok { background: #2f6f3e; color: #fff; }
      .gw-odis-guide .gw-og-btn:hover { filter: brightness(1.06); }
      .gw-odis-updated { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px;
        margin: 0 0 8px; padding: 10px 16px; background: #fef9c3; border: 2px solid #eab308; border-radius: 8px;
        font: 13.5px/1.5 "Microsoft JhengHei", sans-serif; color: #422006; text-align: left; }
      .gw-odis-updated button { font: inherit; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 3px 10px; cursor: pointer;
        border: 1px solid #a16207; background: #fff; color: #854d0e; }
      .gw-odis-done { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px;
        margin: 0 0 8px; padding: 9px 14px; background: #dcfce7; border: 2px solid #16a34a; border-radius: 8px;
        font: 13.5px/1.5 "Microsoft JhengHei", sans-serif; color: #14532d; text-align: left; }
      .gw-odis-done.followup { background: #eff6ff; border-color: #2563eb; color: #1e3a8a; }
      .gw-odis-done .gw-done-act { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .gw-odis-done button { font: inherit; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 2px 10px; cursor: pointer;
        border: 1px solid #15803d; background: #fff; color: #15803d; }
      .gw-odis-done.followup button { border-color: #1d4ed8; color: #1d4ed8; padding: 4px 12px; }
      .gw-odis-done.followup button.pri { background: #1d4ed8; color: #fff; }
      .gw-odis-done.followup button:hover { filter: brightness(1.06); }
      .gw-opt-btn { font: 12px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 999px; padding: 2px 9px; margin-left: 6px;
        cursor: pointer; border: 1px solid #8a4b08; background: #fdf6ec; color: #6b4a1c; white-space: nowrap; vertical-align: middle; }
      .gw-opt-btn:hover { background: #f6e6cf; }
      .gw-ver { font: 11px/1.2 "Microsoft JhengHei", sans-serif; color: #4b5563; margin-left: 6px; vertical-align: middle; opacity: .82; }
      html.gw-compact .gw-btns .gw-btn.save, html.gw-compact .gw-btns .gw-btn.email { display: none !important; }
      .gw-btn.more { display: none; background: #475569; border-color: #475569; padding: 1px 7px; font-weight: 700; }
      html.gw-compact .gw-btns .gw-btn.more { display: inline-block; }
      .gw-more-menu { position: absolute; z-index: 2147483040; background: #fff; border: 1.5px solid #475569; border-radius: 8px; box-shadow: 0 8px 22px rgba(0,0,0,.26); padding: 5px; display: grid; gap: 4px; min-width: 118px; }
      .gw-more-menu button { text-align: left; border: 0; background: #f8fafc; color: #0f172a; padding: 6px 10px; border-radius: 6px; font: 13px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-more-menu button:hover { background: #e2e8f0; }
      .gw-compact-btn { font: 12px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 999px; padding: 2px 9px; margin-left: 6px; cursor: pointer; border: 1px solid #475569; background: #fff; color: #334155; white-space: nowrap; vertical-align: middle; }
      .gw-compact-btn[aria-pressed="true"] { background: #475569; color: #fff; }
      .gw-stat-pill { font: 11.5px/1.3 "Microsoft JhengHei", sans-serif; color: #166534; background: #dcfce7; border: 1px solid #86efac; border-radius: 999px; padding: 1px 8px; margin-left: 6px; vertical-align: middle; white-space: nowrap; cursor: pointer; }
      .gw-stat-pill:hover { background: #bbf7d0; }
      .gw-reload-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px; margin: 0 0 8px; padding: 11px 16px; background: #fef3c7; border: 2px solid #d97706; border-radius: 8px; font: 14px/1.5 "Microsoft JhengHei", sans-serif; color: #78350f; text-align: left; }
      .gw-reload-bar button { border: 0; border-radius: 999px; padding: 5px 14px; background: #d97706; color: #fff; font: 700 13.5px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-grp-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 8px; }
      .gw-grp-chip { border: 1px solid #0f766e; background: #f0fdfa; color: #0f766e; border-radius: 999px; padding: 2px 10px; font: 700 12px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-grp-chip:hover { background: #ccfbf1; }
      .gw-top-tools { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; padding: 3px 6px; vertical-align: middle; text-align: left; }
      .gw-top-tools.bar { display: flex; margin: 4px 0 6px; padding: 5px 10px; background: #e8f1fb; border: 1px solid #bfdbfe; border-radius: 6px; }
      .gw-top-tools .gw-toggle { margin-left: 0; }
      .gw-copy-list-btn { font: 12px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 999px; padding: 2px 9px; margin-left: 6px; cursor: pointer; border: 1px solid #0f766e; background: #f0fdfa; color: #0f766e; white-space: nowrap; vertical-align: middle; }
      .gw-copy-list-btn:hover { background: #ccfbf1; }
      .gw-due-pill { display: inline-block; margin-left: 4px; padding: 0 6px; border-radius: 999px; font: 700 11px/1.5 "Microsoft JhengHei", sans-serif; white-space: nowrap; vertical-align: middle; }
      .gw-due-pill.over { background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }
      .gw-due-pill.soon { background: #ffedd5; color: #c2410c; border: 1px solid #fdba74; }
      .gw-due-pill.near { background: #fef9c3; color: #854d0e; border: 1px solid #fde047; }${(AD && AD.extraCss) || ''}`;
    (doc.head || doc.documentElement).appendChild(st);
  }

  function makeButtons(doc, getJob) {
    const wrap = doc.createElement('span');
    wrap.className = 'gw-btns';
    const post = doc.createElement('button');
    post.type = 'button';
    post.className = 'gw-btn post';
    post.textContent = '📤 送校網';
    post.title = (AD && AD.postTitle) || '取得本文與附件，打開校網新增公告並自動帶入';
    const save = doc.createElement('button');
    save.type = 'button';
    save.className = 'gw-btn save';
    save.textContent = '📥 存檔';
    save.title = '把本文與附件存到「下載／公文」資料夾（可在「我的設定」自選發文日期或文號在前）';
    const emailBtn = doc.createElement('button');
    emailBtn.type = 'button';
    emailBtn.className = 'gw-btn email';
    emailBtn.textContent = '✉ 轉寄';
    emailBtn.title = (AD && AD.emailTitle) || '純本機讀取本文與附件（不亂存下載夾），整理成 Email 草稿方便轉寄同仁';
    const moreBtn = doc.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'gw-btn more';
    moreBtn.textContent = '⋯';
    moreBtn.title = '更多功能（存檔、轉寄 Email）';
    moreBtn.setAttribute('aria-label', '更多功能');
    const msg = doc.createElement('span');
    msg.className = 'gw-msg';
    msg.setAttribute('role', 'status');
    wrap.append(post, save, emailBtn, moreBtn, msg);

    const run = async (e, action) => {
      e.preventDefault();
      e.stopPropagation(); // 不要觸發公文清單本身的點選選單
      post.disabled = save.disabled = emailBtn.disabled = true;
      const setMsg = (t) => { msg.textContent = t; };
      try {
        setMsg('讀取中…');
        const { meta, gov, items } = await getJob(setMsg);
        const files = await downloadFiles(gov, items, setMsg);
        if (action === 'email') {
          setMsg('整理轉寄內容…');
          const res = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({ type: 'GW_PREPARE_EMAIL', meta, files }, (r) => {
              if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
              if (!r || !r.ok) return reject(new Error((r && r.error) || '整理轉寄內容失敗'));
              resolve(r);
            });
          });
          setMsg(`✓ 已備妥轉寄（${res.files.length} 份檔案）`);
          openEmailModal(doc, res.draft, res.files, files, emailBtn);
          return;
        }
        setMsg(action === 'post' ? '開啟校網…' : '存檔中…');
        const res = await sendToBackground(action, meta, files);
        // 「送校網」改在真正於校網按下「填入校網表單」成功後才計入省時統計，避免只是點開預覽也誤算 +5 分
        if (action === 'save') bumpStat('save');
        // savedTo：存進自選資料夾時的位置；saveNote：改走 Chrome 下載的原因或小提醒
        const note = res.saveNote ? `（${res.saveNote}）` : '';
        setMsg(action === 'post'
          ? `✓ 已送出 ${files.length} 個檔案${res.saved ? '，並存檔' : ''}${res.saved ? note : ''}`
          : `✓ 已存 ${res.saved} 個檔案到${res.savedTo || '下載／公文'}${note}`);
      } catch (err) {
        if (isCtxInvalid(err)) {
          showReloadCard(doc);
          setMsg('⚠ 外掛剛更新，請按上方「立即重新整理」');
          return;
        }
        console.error('[公文自動填入]', err);
        setMsg('✗ ' + (err && err.message ? err.message : err));
        if (globalThis.GW_DIAG) msg.append(' ', GW_DIAG.button(doc, { place: 'list', err }, 'gw-btn'));
      } finally {
        post.disabled = save.disabled = emailBtn.disabled = false;
      }
    };
    post.addEventListener('click', (e) => run(e, 'post'));
    save.addEventListener('click', (e) => run(e, 'save'));
    emailBtn.addEventListener('click', (e) => run(e, 'email'));
    moreBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const old = doc.querySelector('.gw-more-menu');
      if (old) { old.remove(); if (old._anchor === moreBtn) return; }
      const menu = doc.createElement('div');
      menu.className = 'gw-more-menu';
      menu._anchor = moreBtn;
      const u = globalThis.GW_UI_BUTTONS || {};
      if (u.save !== false) {
        const b1 = doc.createElement('button');
        b1.type = 'button'; b1.textContent = '📥 存檔';
        b1.addEventListener('click', (ev) => { menu.remove(); run(ev, 'save'); });
        menu.appendChild(b1);
      }
      if (u.email !== false) {
        const b2 = doc.createElement('button');
        b2.type = 'button'; b2.textContent = '✉ 轉寄 Email';
        b2.addEventListener('click', (ev) => { menu.remove(); run(ev, 'email'); });
        menu.appendChild(b2);
      }
      const b3 = doc.createElement('button');
      b3.type = 'button'; b3.textContent = '📋 複製文號＋主旨';
      b3.addEventListener('click', async (ev) => {
        ev.preventDefault(); ev.stopPropagation(); menu.remove();
        const tr = moreBtn.closest('tr');
        const mt = tr ? rowMeta(tr) : { docNo: '', subject: '' };
        const txt = [mt.docNo, mt.subject].filter(Boolean).join('｜');
        try { await navigator.clipboard.writeText(txt); msg.textContent = '✓ 已複製文號＋主旨'; }
        catch (err) { msg.textContent = '⚠ 複製失敗'; }
      });
      menu.appendChild(b3);
      if (!menu.children.length) return;
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) menu.addEventListener(ev, (x) => x.stopPropagation());
      doc.body.appendChild(menu);
      const r = moreBtn.getBoundingClientRect();
      const win = doc.defaultView;
      menu.style.left = Math.max(4, Math.min(r.left + win.scrollX, win.scrollX + win.innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = (r.bottom + win.scrollY + 4) + 'px';
    });
    // 擋掉 click/mousedown/mouseup/dblclick 冒泡，避免表格列的選取、開啟公文或選單被誤觸
    for (const ev of ['click', 'mousedown', 'mouseup', 'dblclick']) wrap.addEventListener(ev, (e) => e.stopPropagation());
    return wrap;
  }

  // ---------- 偵測外掛剛自動更新（消滅 Extension context invalidated 英文錯誤） ----------
  function isCtxInvalid(err) {
    try { if (!chrome || !chrome.runtime || !chrome.runtime.id) return true; } catch (e) { return true; }
    return /context invalidated|message port closed/i.test(String((err && err.message) || err || ''));
  }
  function showReloadCard(doc) {
    if (!doc.body || doc.getElementById('gw-reload-bar')) return;
    const bar = doc.createElement('div');
    bar.id = 'gw-reload-bar';
    bar.className = 'gw-reload-bar';
    bar.setAttribute('role', 'alert');
    bar.innerHTML = '<div>🔄 <b>「公文自動填入」剛剛在背景自動更新到最新版囉！</b>按一下重新整理就能繼續順暢使用～</div><button type="button">🔄 立即重新整理</button>';
    bar.querySelector('button').addEventListener('click', () => location.reload());
    doc.body.insertBefore(bar, doc.body.firstChild);
  }

  // ---------- 純本機「本月省時小統計」（不上傳雲端） ----------
  function monthKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  function renderStatPill(doc, st) {
    const pill = doc.querySelector('.gw-stat-pill');
    if (!pill) return;
    const mk = monthKey();
    const s = st && st.month === mk ? st : { sign: 0, archive: 0, post: 0, save: 0, email: 0 };
    const sign = Number(s.sign) || 0;
    const arch = Number(s.archive) || 0;
    const post = Number(s.post) || 0;
    const em = Number(s.email) || 0;
    const sv = Number(s.save) || 0;
    const min = Math.round(sign * 2 + arch * 1.5 + post * 5 + em * 2 + sv * 1);
    if (min > 0) {
      pill.textContent = `本月省 ${min} 分`;
      pill.title = `本月累計：簽辦 ${sign}・歸檔 ${arch}・送校網 ${post}・轉寄 ${em}・存檔 ${sv}\n（點一下到「我的設定」查看明細或歸零）`;
      pill.hidden = false;
    } else {
      pill.hidden = true;
    }
  }
  function bumpStat(kind) {
    try {
      const mk = monthKey();
      chrome.storage.local.get('gwStats', (r) => {
        const cur = (r && r.gwStats && r.gwStats.month === mk) ? { ...r.gwStats } : { month: mk, sign: 0, archive: 0, post: 0, save: 0, email: 0 };
        cur[kind] = (Number(cur[kind]) || 0) + 1;
        chrome.storage.local.set({ gwStats: cur });
        renderStatPill(document, cur);
      });
    } catch (e) { /* ignore */ }
  }

  // ---------- 彈窗焦點鎖定（無障礙與鍵盤操作順暢） ----------
  function trapFocus(modalEl, restoreEl) {
    const getFocusable = () => [...modalEl.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.getClientRects().length);
    const first = getFocusable()[0];
    if (first) setTimeout(() => first.focus(), 20);
    const onKey = (e) => {
      if (e.key !== 'Tab') return;
      const list = getFocusable();
      if (!list.length) return;
      const head = list[0];
      const tail = list[list.length - 1];
      if (e.shiftKey && document.activeElement === head) { e.preventDefault(); tail.focus(); }
      else if (!e.shiftKey && document.activeElement === tail) { e.preventDefault(); head.focus(); }
    };
    modalEl.addEventListener('keydown', onKey);
    return () => {
      modalEl.removeEventListener('keydown', onKey);
      if (restoreEl && restoreEl.focus) { try { restoreEl.focus(); } catch (e) { /* ignore */ } }
    };
  }

  // ---------- 一鍵顯示／隱藏清單上的按鈕 & 窄螢幕精簡模式（記住設定，所有分頁同步） ----------
  const HIDE_KEY = 'odisHidden';
  const COMPACT_KEY = 'odisCompact';
  let hidden = false;
  let compact = false;
  function applyHidden() {
    document.documentElement.classList.toggle('gw-hidden', hidden);
    for (const t of document.querySelectorAll('.gw-toggle')) {
      t.setAttribute('aria-pressed', String(!hidden));
      t.textContent = hidden ? '📤 顯示送校網' : '🙈 隱藏';
      t.title = hidden ? '顯示每列的「送校網／存檔」按鈕' : '先把每列的「送校網／存檔」按鈕收起來，需要時再按一下打開';
    }
  }
  function applyCompact() {
    document.documentElement.classList.toggle('gw-compact', compact);
    for (const c of document.querySelectorAll('.gw-compact-btn')) {
      c.setAttribute('aria-pressed', String(compact));
      c.textContent = compact ? '▦ 展開' : '▤ 精簡';
      c.title = compact ? '展開每列全部按鈕' : '窄螢幕精簡模式：把「存檔／轉寄」收進 ⋯ 選單，表格不撐高';
    }
  }
  function setHidden(v) {
    hidden = v;
    applyHidden();
    try { chrome.storage.local.set({ [HIDE_KEY]: v }); } catch (e) { /* 擴充功能剛更新：本頁照樣切換 */ }
  }
  function setCompact(v) {
    compact = v;
    applyCompact();
    try { chrome.storage.local.set({ [COMPACT_KEY]: v }); } catch (e) { /* ignore */ }
  }
  const EXT_VER = (() => {
    try { return (chrome.runtime && chrome.runtime.getManifest && (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version)) || ''; } catch (e) { return ''; }
  })();
  function findToolbarHost(doc) {
    // 1. 優先找清單上方的「查 詢」按鈕
    const query = [...doc.querySelectorAll('input[type=submit], input[type=button], button')]
      .find((b) => /查\s*詢/.test(b.value || b.textContent || ''));
    if (query) return { kind: 'after', el: query };

    // 2. 會核／受會／決行等沒有「查詢」的頁面：找上方藍底資訊列（「目前資料共 … 筆」「友善列印」）左側空白區
    const infoEl = [...doc.querySelectorAll('td, div, p, span')]
      .filter((e) => /目前資料共\s*\d+\s*筆/.test(e.textContent || '') && !e.querySelector('table'))
      .sort((a, b) => a.textContent.length - b.textContent.length)[0];
    if (infoEl) {
      const tr = infoEl.closest('tr');
      if (tr && tr.cells && tr.cells.length >= 2) {
        const leftCell = tr.cells[0];
        if (leftCell !== infoEl.closest('td') && !leftCell.textContent.trim()) {
          return { kind: 'inside', el: leftCell };
        }
      }
      const box = infoEl.closest('td, div');
      if (box) {
        if (box.tagName === 'TR') return { kind: 'before', el: box.closest('table') || box };
        return { kind: 'prepend', el: box };
      }
    }

    // 3. 次優先：直接放在公文清單表格正上方
    const firstBtn = doc.querySelector('.gw-btns');
    const tbl = firstBtn && firstBtn.closest('table');
    if (tbl && tbl.parentElement) return { kind: 'before', el: tbl };

    // 4. 最後備援：右下角浮動
    return { kind: 'float', el: doc.body };
  }
  function placeToggle(doc) {
    if (doc.querySelector('.gw-toggle') || !doc.querySelector('.gw-btns')) return;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'gw-toggle';
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setHidden(!hidden); });
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) btn.addEventListener(ev, (e) => e.stopPropagation());

    const buildExtras = () => {
      const nodes = [];
      if (!doc.querySelector('.gw-opt-btn')) {
        const opt = doc.createElement('button');
        opt.type = 'button';
        opt.className = 'gw-opt-btn';
        opt.textContent = '⚙ 設定';
        opt.title = '打開「公文自動填入」我的設定（修改範本、檔號與檢查更新）';
        for (const ev of ['mousedown', 'mouseup', 'dblclick']) opt.addEventListener(ev, (e) => e.stopPropagation());
        opt.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { if (isCtxInvalid(err)) showReloadCard(doc); }
        });
        nodes.push(opt);
      }
      if (!doc.querySelector('.gw-compact-btn')) {
        const cmp = doc.createElement('button');
        cmp.type = 'button';
        cmp.className = 'gw-compact-btn';
        for (const ev of ['mousedown', 'mouseup', 'dblclick']) cmp.addEventListener(ev, (e) => e.stopPropagation());
        cmp.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setCompact(!compact); });
        nodes.push(cmp);
      }
      if (!doc.querySelector('.gw-copy-list-btn')) {
        const clb = doc.createElement('button');
        clb.type = 'button';
        clb.className = 'gw-copy-list-btn';
        clb.textContent = '📋 複製清單';
        clb.title = '一鍵複製本頁所有公文的「文號＋限辦日期＋主旨」，方便貼到 LINE 群或週會交辦';
        for (const ev of ['mousedown', 'mouseup', 'dblclick']) clb.addEventListener(ev, (e) => e.stopPropagation());
        clb.addEventListener('click', async (e) => {
          e.preventDefault(); e.stopPropagation();
          const lines = buildPageSummaryLines(doc);
          if (!lines.length) { clb.textContent = '本頁無公文'; setTimeout(() => { clb.textContent = '📋 複製清單'; }, 1800); return; }
          const tabName = activeTabLabel(doc);
          const text = [`【${tabName}｜共 ${lines.length} 件】`, ...lines].join('\n');
          try {
            await navigator.clipboard.writeText(text);
            clb.textContent = `✓ 已複製 ${lines.length} 件`;
          } catch (err) {
            clb.textContent = '⚠ 複製失敗';
          }
          setTimeout(() => { clb.textContent = '📋 複製清單'; }, 2400);
        });
        nodes.push(clb);
      }
      if (EXT_VER && !doc.querySelector('.gw-ver')) {
        const v = doc.createElement('span');
        v.className = 'gw-ver';
        v.textContent = 'v' + EXT_VER;
        nodes.push(v);
      }
      if (!doc.querySelector('.gw-stat-pill')) {
        const sp = doc.createElement('button');
        sp.type = 'button';
        sp.className = 'gw-stat-pill';
        sp.hidden = true;
        for (const ev of ['mousedown', 'mouseup', 'dblclick']) sp.addEventListener(ev, (e) => e.stopPropagation());
        sp.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { if (isCtxInvalid(err)) showReloadCard(doc); }
        });
        nodes.push(sp);
        try { chrome.storage.local.get('gwStats', (r) => renderStatPill(doc, r && r.gwStats)); } catch (e) { /* ignore */ }
      }
      return nodes;
    };

    const host = findToolbarHost(doc);
    if (host.kind === 'after') {
      host.el.insertAdjacentElement('afterend', btn);
      let prev = btn;
      for (const n of buildExtras()) { prev.insertAdjacentElement('afterend', n); prev = n; }
    } else if (host.kind === 'inside' || host.kind === 'prepend' || host.kind === 'before') {
      const bar = doc.createElement('div');
      bar.className = host.kind === 'before' ? 'gw-top-tools bar' : 'gw-top-tools';
      bar.append(btn, ...buildExtras());
      if (host.kind === 'inside') {
        host.el.style.textAlign = 'left';
        host.el.appendChild(bar);
      } else if (host.kind === 'prepend') {
        bar.style.cssFloat = 'left';
        host.el.insertBefore(bar, host.el.firstChild);
      } else {
        host.el.insertAdjacentElement('beforebegin', bar);
      }
    } else {
      btn.classList.add('float');
      doc.body.appendChild(btn);
    }
    applyHidden();
    applyCompact();
  }
  try {
    chrome.storage.local.get([HIDE_KEY, COMPACT_KEY, 'gwStats'], (r) => {
      hidden = !!(r && r[HIDE_KEY]);
      compact = !!(r && r[COMPACT_KEY]);
      applyHidden();
      applyCompact();
      renderStatPill(document, r && r.gwStats);
    });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch[HIDE_KEY]) { hidden = !!ch[HIDE_KEY].newValue; applyHidden(); }
      if (ch[COMPACT_KEY]) { compact = !!ch[COMPACT_KEY].newValue; applyCompact(); }
      if (ch.gwStats) renderStatPill(document, ch.gwStats.newValue);
    });
  } catch (e) { /* ignore */ }

  // ---------- 更新完成後從設定頁自動進來：顯示新版就緒歡迎條 ----------
  function showUpdatedBanner(ver) {
    if (!ver || !document.body || document.getElementById('gw-odis-updated')) return;
    // 只在最外層或主框架顯示一次，避免多個 iframe 重複出現
    if (window.top !== window && !/USER_LIST_WORK|Home/i.test(location.pathname)) return;
    const bar = document.createElement('div');
    bar.id = 'gw-odis-updated';
    bar.className = 'gw-odis-updated';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `<div>🎉 <b>「公文自動填入小幫手」已成功更新至最新版 v${ver}！</b><br><span style="font-size:12.5px">近期亮點：決行「🗄 批次歸檔」支援一鍵展開最大筆數與續批提示（並修正憑證簽章中提前關窗）、存檔資料夾自選日期在前、窄螢幕「▤ 精簡模式」、純本機「✉ 轉寄 Email」。</span></div>
      <button type="button" aria-label="關閉更新通知">知道了 ✕</button>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); bar.remove(); });
    document.body.insertBefore(bar, document.body.firstChild);
    setTimeout(() => { if (bar.isConnected) bar.remove(); }, 15000);
  }
  try {
    chrome.storage.local.get('justUpdatedBannerVer', (r) => {
      const info = r && r.justUpdatedBannerVer;
      if (info && info.ver && Date.now() - (info.ts || 0) < 3 * 60 * 1000) {
        chrome.storage.local.remove('justUpdatedBannerVer', () => {});
        showUpdatedBanner(info.ver);
      }
    });
  } catch (e) { /* ignore */ }

  // ---------- 歸檔／自動傳送重整後保留 8 秒綠色確認提示，讓組長安心 ----------
  function showDoneBanner(info) {
    if (!info || !info.ok || !info.ts || !document.body) return;
    const old = document.getElementById('gw-odis-done');
    if (old && old.classList.contains('followup')) return;
    if (old && !info.warn) return;
    if (old) old.remove();
    if (Date.now() - Number(info.ts) > 25000) return;
    try {
      const seen = sessionStorage.getItem('gwShownDoneTs');
      if (seen === String(info.ts)) return;
      sessionStorage.setItem('gwShownDoneTs', String(info.ts));
    } catch (e) { /* ignore */ }
    const bar = document.createElement('div');
    bar.id = 'gw-odis-done';
    bar.className = 'gw-odis-done';
    bar.setAttribute('role', 'status');
    const txt = document.createElement('div');
    txt.textContent = `${info.warn ? '⚠' : '✓'} ${info.docNo ? '文號 ' + info.docNo + '：' : ''}${String(info.msg || '').replace(/^✓\s*/, '')}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '知道了 ✕';
    btn.addEventListener('click', (e) => { e.stopPropagation(); bar.remove(); });
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.append(txt, btn);
    document.body.insertBefore(bar, document.body.firstChild);
    if (!info.warn) setTimeout(() => { if (bar.isConnected) bar.remove(); }, 8000); // 有要老師確認的內容就留著，按「知道了」才關
  }

  // ---------- 初次使用公文清單頁：頂部溫柔新手小導覽條 ----------
  const ODIS_GUIDE_KEY = 'odisGuideDismissed';
  let odisGuideDismissed = true; // 等讀取 storage 確認為 false 才顯示，避免閃爍
  function placeOdisGuide(doc) {
    if (odisGuideDismissed || !doc.body || doc.getElementById('gw-odis-guide') || !doc.querySelector('.gw-btns')) return;
    const bar = doc.createElement('div');
    bar.id = 'gw-odis-guide';
    bar.className = 'gw-odis-guide';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', '公文自動填入功能介紹');
    const btnPosText = (AD && AD.guideBtnPos) || '每列文號下方按鈕';
    bar.innerHTML = `<div><b>👋 公文自動填入已就緒！</b>${btnPosText}：
      <span class="gw-og-chips">
        <span class="gw-og-chip">📤 送校網（免下載發公告）</span>
        <span class="gw-og-chip">📥 存檔（自動分類進下載）</span>
        <span class="gw-og-chip">✍ 簽辦（一鍵填便簽）</span>
        <span class="gw-og-chip">🗄 歸檔（決行存查一鍵送出）</span>
      </span>
      （想暫時收起每列按鈕可點「🙈 隱藏」）</div>
      <div class="gw-og-act">
        <button type="button" class="gw-og-btn gw-og-opt">⚙ 我的設定</button>
        <a class="gw-og-btn" href="https://cagoooo.github.io/Akai/wish/" target="_blank" rel="noopener noreferrer" style="text-decoration:none">💬 回饋／許願</a>
        <button type="button" class="gw-og-btn ok gw-og-ok">我知道了 ✕</button>
      </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target.closest('.gw-og-opt')) {
        try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { /* ignore */ }
      } else if (e.target.closest('.gw-og-ok')) {
        odisGuideDismissed = true;
        bar.remove();
        try { chrome.storage.local.set({ [ODIS_GUIDE_KEY]: true }); } catch (err) { /* ignore */ }
      }
    });
    doc.body.insertBefore(bar, doc.body.firstChild);
  }
  try {
    chrome.storage.local.get(ODIS_GUIDE_KEY, (r) => {
      odisGuideDismissed = !!(r && r[ODIS_GUIDE_KEY]);
      if (!odisGuideDismissed) placeOdisGuide(document);
    });
  } catch (e) { /* ignore */ }

  // ---------- A. 公文清單（承辦公文匣、查詢結果…） ----------
  function cleanCellText(td) {
    if (!td) return '';
    if (!td.querySelector('.gw-btns, .gw-msg')) return (td.innerText || td.textContent || '').trim();
    const clone = td.cloneNode(true);
    clone.querySelectorAll('.gw-btns, .gw-msg').forEach((n) => n.remove());
    return (clone.textContent || '').trim();
  }
  function rowMeta(tr) {
    if (AD && AD.rowMeta) return AD.rowMeta(tr, cleanCellText);
    const cells = [...tr.children];
    const pop = cells.map((td) => td.getAttribute('onclick') || '').find((s) => /OpenPopMenuUser\(/.test(s)) || '';
    const docNo = (pop.match(/OpenPopMenuUser\(\s*event\s*,\s*'[^']*'\s*,\s*'([^']*)'/) || [])[1] ||
      (tr.innerText.match(/\b\d{10}\b/) || [])[0] || '';
    const popCells = cells.filter((td) => /OpenPopMenuUser\(/.test(td.getAttribute('onclick') || ''));
    const popTexts = popCells.map((td) => cleanCellText(td)).filter(Boolean);
    const subjCands = popTexts.filter((t) => !/^\d{10}\s*(?:檢視|電子檔)?$/.test(t.replace(/\s+/g, '')));
    let subject = (subjCands.length ? subjCands : popTexts).sort((a, b) => b.length - a.length)[0] || '';
    if (!subject || /^\d{10}/.test(subject.replace(/\s+/g, ''))) {
      const si = colIndex(tr, /^主旨$/) >= 0 ? colIndex(tr, /^主旨$/) : colIndex(tr, /主旨/);
      if (si >= 0 && tr.cells[si]) {
        const st = cleanCellText(tr.cells[si]);
        if (st && !/^\d{10}/.test(st.replace(/\s+/g, ''))) subject = st;
      }
    }
    const date = (tr.innerText.match(/\d{3}\/\d{2}\/\d{2}/) || [])[0] || '';
    // 各清單欄位順序不同（承辦公文匣第 2 格是機關；流程清單第 2 格是收文日期），日期、數字、「總收文」不算機關
    const agencyText = popCells[1] ? cleanCellText(popCells[1]) : '';
    let agency = /^[\d/\s]|收文|發文/.test(agencyText) || agencyText.length < 4 ? '' : agencyText;
    if (!agency) {
      const ai = colIndex(tr, /來文機關|發文機關|目前單位|主辦單位/);
      if (ai >= 0 && tr.cells[ai]) {
        const at = cleanCellText(tr.cells[ai]);
        if (at && !/^[\d/\s]|收文|發文/.test(at) && at.length >= 2) agency = at;
      }
    }
    return { docNo, subject: subject.replace(/\s+/g, ''), date, agency };
  }

  // 套用「面板按鈕顯示開關」（從「我的設定」讀取，預設全部開啟）
  function applyUiButtons() {
    const u = globalThis.GW_UI_BUTTONS || {};
    for (const k of ['post', 'save', 'email', 'sign', 'archive']) {
      document.documentElement.classList.toggle('gw-hide-' + k, u[k] === false);
    }
  }
  applyUiButtons();
  (globalThis.GW_CONFIG_READY || Promise.resolve()).then(applyUiButtons);
  globalThis.addEventListener('gw-config-changed', applyUiButtons);

  // ---------- 一鍵轉寄 Email 確認卡片（純本機，不送外部 AI、不加新主機權限） ----------
  function sizeText(n) {
    return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((n || 0) / 1024)) + ' KB';
  }
  async function copyRichEmail(draft) {
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([draft.htmlBody || ''], { type: 'text/html' }),
            'text/plain': new Blob([draft.plainBody || ''], { type: 'text/plain' }),
          }),
        ]);
        return true;
      }
    } catch (e) { /* fallback */ }
    try { await navigator.clipboard.writeText(draft.plainBody || ''); return true; } catch (e) { return false; }
  }
  function openEmailModal(doc, draft, renamedFiles, rawFiles, triggerEl) {
    const prev = doc.getElementById('gw-email-modal');
    if (prev) prev.remove();
    const groups = Array.isArray(globalThis.GW_EMAIL_GROUPS) ? globalThis.GW_EMAIL_GROUPS : [];
    const back = doc.createElement('div');
    back.id = 'gw-email-modal';
    back.className = 'gw-modal-back';
    const selected = renamedFiles.map((f, i) => ({ ...f, idx: i, include: !f.isMain }));
    const spdBadge = draft.speedPrefix ? domEl(doc, 'span', { class: 'gw-spd-badge', text: String(draft.speedPrefix) }) : null;
    const modal = domEl(doc, 'div', { class: 'gw-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '純本機一鍵轉寄 Email' }, [
      domEl(doc, 'div', { class: 'gw-modal-h email' }, [
        domEl(doc, 'span', { text: '✉ 轉寄公文 Email 草稿（純本機・零 AI）' }),
        domEl(doc, 'button', { type: 'button', class: 'gw-modal-x', 'aria-label': '關閉', text: '✕' }),
      ]),
      domEl(doc, 'div', { class: 'gw-modal-b' }, [
        domEl(doc, 'div', { style: 'font-size:13px;color:#0f766e;margin-bottom:6px;' }, [
          spdBadge,
          '附件已於記憶體整理完成，不會自動塞滿下載資料夾（要夾檔時點下方「⬇ 存所選附件」）。',
        ]),
        draft.skipped && draft.skipped.length ? domEl(doc, 'div', {
          style: 'font-size:12.5px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:5px 8px;margin-bottom:8px;',
          text: `已自動略過干擾檔：${draft.skipped.join('、')}`,
        }) : null,
        domEl(doc, 'label', { style: 'font-weight:700;font-size:13px;', text: '收件人（選填，可點群組一鍵帶入）' }),
        domEl(doc, 'input', { type: 'text', class: 'gw-email-field', id: 'gw-em-to', placeholder: '例：a@school.tyc.edu.tw, b@school.tyc.edu.tw' }),
        groups.length ? domEl(doc, 'div', { class: 'gw-grp-chips' }, groups.map((g, gi) =>
          domEl(doc, 'button', { type: 'button', class: 'gw-grp-chip', dataset: { gi: String(gi) }, text: `＋ ${g.name || ''}` })
        )) : null,
        domEl(doc, 'label', { style: 'font-weight:700;font-size:13px;', text: '信件主旨' }),
        domEl(doc, 'input', { type: 'text', class: 'gw-email-field', id: 'gw-em-subj', value: String(draft.subject || '') }),
        domEl(doc, 'label', { style: 'font-weight:700;font-size:13px;', text: '信件內文預覽（已去頭尾整理好）' }),
        domEl(doc, 'div', { class: 'gw-email-preview', text: String(draft.plainBody || '') }),
        domEl(doc, 'div', { style: 'font-weight:700;font-size:13px;margin:10px 0 6px;', text: '隨信附件（勾選後可一鍵存檔拖進信箱）' }),
        domEl(doc, 'div', { id: 'gw-em-atts' }, selected.map((f) =>
          domEl(doc, 'label', { class: 'gw-email-att' }, [
            domEl(doc, 'input', { type: 'checkbox', dataset: { i: String(f.idx) }, checked: !!f.include }),
            domEl(doc, 'span', { style: 'flex:1', text: `${f.name || ''}${f.isMain ? '（本文）' : ''}` }),
            domEl(doc, 'span', { style: 'color:#64748b', text: sizeText(f.size) }),
          ])
        )),
        domEl(doc, 'div', { id: 'gw-em-status', style: 'font-size:12.5px;color:#0f766e;margin-top:6px;' }),
      ]),
      domEl(doc, 'div', { class: 'gw-modal-f' }, [
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-em-save', text: '⬇ 存所選附件' }),
        draft.calendar && draft.calendar.url ? domEl(doc, 'button', {
          type: 'button',
          class: 'gw-mbtn',
          id: 'gw-em-cal',
          title: `加入 Google 日曆（${draft.calendar.dateLabel || ''}）`,
          text: '📅 加入日曆',
        }) : null,
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-em-copyid', title: '複製「文號｜主旨」，方便貼到 Google 表單或核銷單', text: '📋 複製文號＋主旨' }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-em-a11y', title: '複製符合 AA/AAA 無障礙規範的 HTML 原始碼，非 XOOPS 學校也能貼去公告', text: '</> 複製無障礙 HTML' }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-em-copy', text: '📋 複製內文' }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-em-mailto', text: '預設信箱開啟' }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn pri email', id: 'gw-em-gmail', text: '開啟 Gmail 寫信' }),
      ]),
    ]);
    back.appendChild(modal);
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    let releaseFocus = () => {};
    const close = () => { releaseFocus(); back.remove(); };
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    const status = back.querySelector('#gw-em-status');
    const toInput = back.querySelector('#gw-em-to');
    const subjInput = back.querySelector('#gw-em-subj');
    back.querySelectorAll('.gw-grp-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const g = groups[Number(chip.dataset.gi)];
        if (!g) return;
        const cur = toInput.value.trim();
        toInput.value = cur ? `${cur}, ${g.to}` : g.to;
        status.textContent = `✓ 已加入群組「${g.name}」`;
      });
    });
    back.querySelectorAll('#gw-em-atts input[type=checkbox]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const it = selected.find((x) => x.idx === Number(cb.dataset.i));
        if (it) it.include = cb.checked;
      });
    });
    const buildUrls = () => {
      const to = toInput.value.trim();
      const su = subjInput.value.trim() || draft.subject;
      const body = draft.plainBody.length > 1500 ? draft.plainBody.slice(0, 1480) + '\n…（完整內容請點「複製內文」貼上）' : draft.plainBody;
      return {
        gmail: `https://mail.google.com/mail/?view=cm&fs=1${to ? '&to=' + encodeURIComponent(to) : ''}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
        mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
      };
    };
    const calBtn = back.querySelector('#gw-em-cal');
    if (calBtn && draft.calendar && draft.calendar.url) {
      calBtn.addEventListener('click', () => {
        window.open(draft.calendar.url, '_blank', 'noopener');
        status.textContent = `✓ 已開啟 Google 日曆草稿（${draft.calendar.dateLabel}），確認後按「儲存」即可！`;
      });
    }
    back.querySelector('#gw-em-copyid').addEventListener('click', async () => {
      const mNo = (draft.plainBody.match(/發文字號[：:]\s*([^\n]+)/) || [])[1] || '';
      const txt = [mNo.trim(), subjInput.value.trim() || draft.subject].filter(Boolean).join('｜');
      try { await navigator.clipboard.writeText(txt); status.textContent = `✓ 已複製：${txt}`; }
      catch (e) { status.textContent = '⚠ 複製失敗'; }
    });
    back.querySelector('#gw-em-a11y').addEventListener('click', async () => {
      const html = draft.a11yHtml || draft.htmlBody || '';
      try {
        await navigator.clipboard.writeText(html);
        status.textContent = '✓ 已複製 AA/AAA 無障礙 HTML 原始碼，可直接貼到其他公告系統！';
      } catch (e) {
        status.textContent = '⚠ 複製 HTML 失敗';
      }
    });
    let emailStatCounted = false;
    const markEmailUsed = () => {
      if (emailStatCounted) return;
      emailStatCounted = true;
      bumpStat('email');
    };
    back.querySelector('#gw-em-copy').addEventListener('click', async () => {
      const ok = await copyRichEmail(draft);
      if (ok) markEmailUsed();
      status.textContent = ok ? '✓ 已複製乾淨排版內文，可直接貼到 Gmail／Outlook！' : '⚠ 複製失敗，請手動選取預覽文字複製';
    });
    back.querySelector('#gw-em-save').addEventListener('click', async () => {
      const picked = selected.filter((x) => x.include).map((x) => {
        const orig = rawFiles.find((r) => r.name === x.origName);
        return orig ? { name: x.name, type: x.type, b64: orig.b64 } : null;
      }).filter(Boolean);
      if (!picked.length) { status.textContent = '請先勾選至少 1 個附件'; return; }
      status.textContent = '存檔中…';
      chrome.runtime.sendMessage({ type: 'GW_SAVE_EMAIL_FILES', subject: subjInput.value, files: picked }, (r) => {
        if (chrome.runtime.lastError || !r || !r.ok) {
          status.textContent = '✗ 存檔失敗：' + ((r && r.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || '');
          return;
        }
        status.textContent = `✓ 已存 ${r.saved} 份附件到「${r.savedTo || '下載／' + r.folder}」，可直接拖進寫信視窗！${r.saveNote ? '（' + r.saveNote + '）' : ''}`;
      });
    });
    back.querySelector('#gw-em-gmail').addEventListener('click', async () => {
      await copyRichEmail(draft);
      markEmailUsed();
      window.open(buildUrls().gmail, '_blank', 'noopener');
      status.textContent = '✓ 已開啟 Gmail 並預填主旨／內文（完整排版內文也已先複製好！）';
    });
    back.querySelector('#gw-em-mailto').addEventListener('click', async () => {
      await copyRichEmail(draft);
      markEmailUsed();
      location.href = buildUrls().mailto;
    });
    doc.body.appendChild(back);
    releaseFocus = trapFocus(back, triggerEl);
  }

  // ---------- 決行公文：批次一鍵歸檔（含主管批示核對、預設全不勾選、可暫停續送、分頁自動展開與續批提示） ----------
  const BATCH_KEY = 'archiveBatch';
  const BATCH_EXPAND_KEY = 'batchExpandReopen';
  const BATCH_FOLLOWUP_KEY = 'batchFollowup';
  const BATCH_NO_RESULT_MS = 90 * 1000; // 送出後這麼久都沒收到編輯視窗回報，就暫停請老師看（之後才收到成功會自動繼續）
  const BATCH_EXPAND_MAX_AGE = 30 * 1000;
  const BATCH_FOLLOWUP_MAX_AGE = 10 * 60 * 1000;
  let expandingState = null;
  let expandReopenChecking = false;
  let followupChecking = false;
  let followupCheckedOnLoad = false;
  let pendingReloadForFollowup = false;
  let batchReloadTimer = 0;
  function clearBatchReloadTimer() {
    if (batchReloadTimer) { clearTimeout(batchReloadTimer); batchReloadTimer = 0; }
  }
  function refreshCommitList() {
    try {
      // 優先用 GET 重新載入，避免剛切過「每頁顯示」POST 後觸發瀏覽器「確認重新提交表單」
      const u = location.origin + location.pathname + location.search;
      if (u && /^https?:/i.test(u)) location.assign(u);
      else location.reload();
    } catch (e) { /* ignore */ }
  }
  function getPaginationInfo(doc) {
    const ownSel = '#gw-batch-modal, #gw-batch-bar, #gw-odis-done, .gw-top-tools';
    const infoEl = [...doc.querySelectorAll('td, div, p, span')]
      .filter((e) => !e.closest(ownSel) && /目前資料共\s*\d+\s*筆/.test(e.textContent || '') && !e.querySelector('table'))
      .sort((a, b) => a.textContent.length - b.textContent.length)[0];
    const infoText = (infoEl && infoEl.textContent) || '';
    const totalM = infoText.match(/目前資料共\s*(\d+)\s*筆/);
    const pageM = infoText.match(/目前資料位置\s*(\d+)\s*\/\s*(\d+)\s*頁/);
    const total = totalM ? Number(totalM[1]) : 0;
    const curPage = pageM ? Number(pageM[1]) : 0;
    const totalPages = pageM ? Number(pageM[2]) : 0;

    let picked = null;
    let bestLen = Infinity;
    for (const sel of doc.querySelectorAll('select')) {
      if (sel.closest(ownSel)) continue;
      const opts = [...sel.options].map((o, idx) => {
        const txt = (o.textContent || '').trim();
        const val = (o.value || '').trim();
        const num = /^\d+$/.test(txt) ? Number(txt) : (/^\d+$/.test(val) ? Number(val) : 0);
        return { idx, num, val: o.value };
      }).filter((x) => x.num > 0);
      if (opts.length < 2) continue;
      const aria = sel.getAttribute('aria-label') || '';
      const parent = sel.parentElement;
      const grand = parent && parent.parentElement;
      const ctxEl = /每頁/.test(aria) ? sel
        : (parent && /每頁/.test(parent.textContent || '') ? parent
          : (grand && !grand.querySelector('table') && /每頁/.test(grand.textContent || '') ? grand : null));
      if (!ctxEl) continue;
      const len = (ctxEl.textContent || '').length;
      if (len < bestLen) {
        bestLen = len;
        const curOpt = sel.options[sel.selectedIndex];
        const curTxt = curOpt ? (curOpt.textContent || '').trim() : '';
        const curVal = curOpt ? (curOpt.value || '').trim() : (sel.value || '').trim();
        const curSize = /^\d+$/.test(curTxt) ? Number(curTxt) : (/^\d+$/.test(curVal) ? Number(curVal) : 0);
        const maxItem = opts.reduce((a, b) => (b.num > a.num ? b : a), opts[0]);
        picked = { el: sel, curSize, maxSize: maxItem.num, maxIdx: maxItem.idx, maxValue: maxItem.val };
      }
    }

    const hasMorePages = (totalPages > 1) || (total > 0 && picked && picked.curSize > 0 && total > picked.curSize);
    const canExpand = !!(picked && picked.maxSize > picked.curSize && hasMorePages);
    return {
      total,
      curPage,
      totalPages,
      select: picked ? picked.el : null,
      curSize: picked ? picked.curSize : 0,
      maxSize: picked ? picked.maxSize : 0,
      maxIdx: picked ? picked.maxIdx : -1,
      maxValue: picked ? picked.maxValue : '',
      hasMorePages: !!hasMorePages,
      canExpand,
    };
  }
  async function triggerPageSizeExpand(doc, pageInfo, opts = {}) {
    if (!pageInfo || !pageInfo.select || pageInfo.maxIdx < 0) return false;
    const reopen = opts.reopen !== false;
    const cands = getArchiveCandidates(doc);
    const table = cands[0] && cands[0].tr.closest('table');
    if (reopen) {
      expandingState = {
        prevCount: cands.length,
        prevPages: pageInfo.totalPages,
        prevTable: table || null,
        targetSize: pageInfo.maxSize,
        ts: Date.now(),
      };
      try {
        await chrome.storage.local.set({
          [BATCH_EXPAND_KEY]: {
            ts: Date.now(),
            targetSize: pageInfo.maxSize,
            prevCount: cands.length,
            prevPages: pageInfo.totalPages,
          },
        });
      } catch (e) { /* ignore */ }
    }
    const sel = pageInfo.select;
    sel.selectedIndex = pageInfo.maxIdx;
    sel.value = pageInfo.maxValue;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  async function maybeReopenAfterExpand(doc) {
    if (!isCommitList() || expandReopenChecking || doc.getElementById('gw-batch-modal')) return;
    expandReopenChecking = true;
    try {
      const r = await chrome.storage.local.get([BATCH_EXPAND_KEY, BATCH_KEY]);
      if (r && r[BATCH_KEY] && r[BATCH_KEY].active) return;
      const req = r && r[BATCH_EXPAND_KEY];
      if (!req) return;
      if (Date.now() - Number(req.ts || 0) > BATCH_EXPAND_MAX_AGE) {
        expandingState = null;
        await chrome.storage.local.remove(BATCH_EXPAND_KEY);
        return;
      }
      const cands = getArchiveCandidates(doc);
      if (!cands.length) return;
      const pageInfo = getPaginationInfo(doc);
      if (expandingState) {
        // 還在同一次頁面執行環境（例如 ASP.NET UpdatePanel 局部更新或整頁導覽剛送出）：等表格真正換新再重開
        const curTable = cands[0] && cands[0].tr.closest('table');
        const domUpdated = (expandingState.prevTable && !expandingState.prevTable.isConnected)
          || (curTable && expandingState.prevTable && curTable !== expandingState.prevTable)
          || cands.length !== expandingState.prevCount
          || (pageInfo.totalPages > 0 && pageInfo.totalPages !== expandingState.prevPages);
        if (!domUpdated) return;
      }
      expandingState = null;
      await chrome.storage.local.remove(BATCH_EXPAND_KEY);
      openBatchArchiveModal(doc, { expandedTo: pageInfo.curSize || req.targetSize });
    } catch (e) { /* ignore */ } finally { expandReopenChecking = false; }
  }
  function formatBatchTail(unsureList, skippedList) {
    return (unsureList.length ? `，另有 ${unsureList.length} 件請到公文系統確認是否已歸檔：${unsureList.join('、')}` : '')
      + (skippedList.length ? `，略過 ${skippedList.length} 件（清單上找不到，沒有送出）：${skippedList.join('、')}` : '');
  }
  function renderFollowupBanner(doc, bf) {
    if (!bf || !doc.body) return;
    const old = doc.getElementById('gw-odis-done');
    if (old) old.remove();
    const cands = getArchiveCandidates(doc);
    const pageInfo = getPaginationInfo(doc);
    const unsureList = Array.isArray(bf.unsure) ? bf.unsure : [];
    const skippedList = Array.isArray(bf.skipped) ? bf.skipped : [];
    const tail = formatBatchTail(unsureList, skippedList);
    if (!cands.length) {
      showDoneBanner({
        ok: true,
        warn: !!tail,
        docNo: '',
        msg: `${tail ? '批次歸檔結束：' : '批次歸檔完成！'}共送出 ${Number(bf.done) || 0} 件存查公文${tail}，已無其他存查公文！`,
        ts: Date.now(),
      });
      return;
    }
    const bar = doc.createElement('div');
    bar.id = 'gw-odis-done';
    bar.className = 'gw-odis-done followup';
    bar.setAttribute('role', 'status');
    const remDesc = (pageInfo.hasMorePages && pageInfo.total > cands.length)
      ? `本頁 ${cands.length} 件（全部共 ${pageInfo.total} 筆）`
      : `${cands.length} 件`;
    const txt = doc.createElement('div');
    txt.textContent = `✓ 上一批已送出 ${Number(bf.done) || 0} 件存查公文${tail}，清單上還有 ${remDesc}待歸檔！`;
    const act = doc.createElement('div');
    act.className = 'gw-done-act';
    if (pageInfo.canExpand) {
      const expBtn = doc.createElement('button');
      expBtn.type = 'button';
      expBtn.id = 'gw-fu-expand';
      expBtn.className = 'pri';
      expBtn.textContent = `⚡ 展開每頁 ${pageInfo.maxSize} 筆並續批`;
      expBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        expBtn.disabled = true;
        expBtn.textContent = `⏳ 展開每頁 ${pageInfo.maxSize} 筆中…`;
        bar.remove();
        await triggerPageSizeExpand(doc, pageInfo);
      });
      act.appendChild(expBtn);
    }
    const nextBtn = doc.createElement('button');
    nextBtn.type = 'button';
    nextBtn.id = 'gw-fu-next';
    if (!pageInfo.canExpand) nextBtn.className = 'pri';
    nextBtn.textContent = pageInfo.canExpand ? `🗄 續批本頁 (${cands.length})` : `🗄 繼續下一批核對 (${cands.length})`;
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      bar.remove();
      openBatchArchiveModal(doc);
    });
    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'gw-fu-close';
    closeBtn.textContent = '知道了 ✕';
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); bar.remove(); });
    act.append(nextBtn, closeBtn);
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.append(txt, act);
    doc.body.insertBefore(bar, doc.body.firstChild);
  }
  async function checkBatchFollowup(doc) {
    if (!isCommitList() || followupCheckedOnLoad || followupChecking || pendingReloadForFollowup || !isCommitTableLoaded(doc)) return;
    followupChecking = true;
    try {
      const r = await chrome.storage.local.get([BATCH_FOLLOWUP_KEY, BATCH_KEY]);
      followupCheckedOnLoad = true;
      if (r && r[BATCH_KEY] && r[BATCH_KEY].active) return;
      const bf = r && r[BATCH_FOLLOWUP_KEY];
      if (!bf) return;
      if (Date.now() - Number(bf.ts || 0) > BATCH_FOLLOWUP_MAX_AGE) {
        await chrome.storage.local.remove(BATCH_FOLLOWUP_KEY);
        return;
      }
      await chrome.storage.local.remove(BATCH_FOLLOWUP_KEY);
      renderFollowupBanner(doc, bf);
    } catch (e) { /* ignore */ } finally { followupChecking = false; }
  }
  function readSupervisorNote(tr) {
    const table = tr.closest('table');
    const isNoteHead = (h) => /(?:批示|意見|核稿)/.test(h) && !/日期|時間|限辦|收創|收文|發文|單位|長官|人員|層級|方式|狀態/.test(h);
    const head = table && [...table.querySelectorAll('tr')].find((r) => r.closest('table') === table && [...r.cells].some((c) => c.closest('table') === table && isNoteHead(c.textContent.trim())));
    if (head) {
      const idxs = [...head.cells].map((c, i) => (c.closest('table') === table && isNoteHead(c.textContent.trim()) ? i : -1)).filter((i) => i >= 0);
      for (const i of idxs) {
        const txt = tr.cells[i] ? tr.cells[i].textContent.replace(/\s+/g, ' ').trim() : '';
        if (txt && txt.length <= 40 && !/^(決行|存查|發文|\d+)$/.test(txt) && !/^\d{2,3}\/\d{1,2}\/\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.test(txt)) return txt;
      }
    }
    for (const td of tr.cells) {
      const t = td.textContent.replace(/\s+/g, ' ').trim();
      if (/^(如擬|悉|閱|准|可|照辦|依擬|擬辦如擬)$/.test(t)) return t;
    }
    return '';
  }
  // 整句真的是「如擬」才算同意；「請修正後如擬」「不宜如擬」「如擬，惟…」這類帶條件或否定的批示都要人看過（不能只看有沒有這兩個字）
  function isApprovedNote(note) {
    const t = String(note || '')
      .replace(/\d{2,3}\/\d{1,2}\/\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?/g, '')
      .replace(/[\s。．.，,、；;：:！!「」『』"']/g, '');
    return /^(?:擬|擬辦|准)?如擬(?:辦理)?(?:文存|存查|文存查)?$/.test(t);
  }
  function noteBadgeInfo(note) {
    if (isApprovedNote(note)) return { cls: 'good', label: note };
    if (note) return { cls: 'warn', label: note };
    return { cls: 'none', label: '未讀到批示・請人工確認' };
  }
  // ---------- 相容 input／a／img 的公文系統按鈕選取器 ----------
  const SEL_EDMS_OPEN = 'input[onclick*="EDMS_Open_File"], a[onclick*="EDMS_Open_File"], img[onclick*="EDMS_Open_File"]';
  const SEL_GDMS_MSG = 'input[onclick*="GDMS_Message"], a[onclick*="GDMS_Message"], img[onclick*="GDMS_Message"]';

  // ---------- 限辦日期到期紅黃燈提醒（純視覺，零改動公文資料） ----------
  function parseRocDay(txt) {
    const m = String(txt || '').match(/(\d{2,3})\/(\d{1,2})\/(\d{1,2})/);
    if (!m) return null;
    const d = new Date(Number(m[1]) + 1911, Number(m[2]) - 1, Number(m[3]));
    return isNaN(d) ? null : d;
  }
  function markDueDates(doc) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // 只看真正包含 .gw-btns 的「最內層資料列」，絕不掃到包住整張表格的外層排版 <tr>
    for (const w of doc.querySelectorAll('.gw-btns')) {
      const tr = w.closest('tr');
      if (!tr || tr.querySelector('table')) continue;
      const td = (AD && AD.findDueCell) ? AD.findDueCell(tr) : (() => {
        const ci = colIndex(tr, /^限辦日期$/) >= 0 ? colIndex(tr, /^限辦日期$/) : colIndex(tr, /限辦日期|辦理期限/);
        return ci >= 0 ? tr.cells[ci] : null;
      })();
      if (!td) continue;
      if (td.dataset.gwDueDone || td.querySelector('table')) continue;
      const raw = (td.textContent || '').trim();
      // 該格必須真的是單純日期（避免抓到內含多個欄位的排版格）
      if (!/^\d{2,3}\/\d{1,2}\/\d{1,2}$/.test(raw)) continue;
      td.dataset.gwDueDone = '1';
      const due = parseRocDay(raw);
      if (!due) continue;
      const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
      if (diff > 3) continue;
      const pill = doc.createElement('span');
      if (diff < 0) { pill.className = 'gw-due-pill over'; pill.textContent = `逾期${Math.abs(diff)}天`; }
      else if (diff === 0) { pill.className = 'gw-due-pill soon'; pill.textContent = '今天到期'; }
      else if (diff === 1) { pill.className = 'gw-due-pill soon'; pill.textContent = '明天到期'; }
      else { pill.className = 'gw-due-pill near'; pill.textContent = `剩${diff}天`; }
      td.appendChild(pill);
    }
  }
  function activeTabLabel(doc) {
    const tds = [...doc.querySelectorAll('td')].filter((td) => /^(主辦|受會|決行|會核)公文\(\d+\)$/.test(td.textContent.trim()));
    if (tds.length) {
      for (const td of tds) {
        const others = tds.filter((x) => x !== td).map((x) => x.className);
        if (!others.length || !others.includes(td.className)) return td.textContent.trim().replace(/\(\d+\)$/, '');
      }
    }
    if (isCommitList()) return '決行公文';
    return '公文清單';
  }
  function buildPageSummaryLines(doc) {
    const out = [];
    for (const w of doc.querySelectorAll('.gw-btns')) {
      const tr = w.closest('tr');
      if (!tr) continue;
      const mt = rowMeta(tr);
      const dueTd = (AD && AD.findDueCell) ? AD.findDueCell(tr) : (() => {
        const ci = colIndex(tr, /^限辦日期$/) >= 0 ? colIndex(tr, /^限辦日期$/) : colIndex(tr, /限辦日期|辦理期限/);
        return ci >= 0 ? tr.cells[ci] : null;
      })();
      const dueM = dueTd ? ((dueTd.textContent || '').trim().match(/^\d{2,3}\/\d{1,2}\/\d{1,2}/) || [])[0] || '' : '';
      const line = `${out.length + 1}. ${mt.docNo || '無文號'}${dueM ? `（限辦 ${dueM}）` : ''} ${mt.subject || ''}`.trim();
      out.push(line);
    }
    return out;
  }

  function getArchiveCandidates(doc) {
    const out = [];
    for (const tr of doc.querySelectorAll('tr')) {
      const send = tr.querySelector(SEL_GDMS_MSG);
      const ci = colIndex(tr, /^結案方式$/);
      const how = ci >= 0 && tr.cells[ci] ? tr.cells[ci].textContent.trim() : '';
      if (!send || how !== '存查') continue;
      const meta = rowMeta(tr);
      if (!meta.docNo) continue;
      const note = readSupervisorNote(tr);
      const di = colIndex(tr, /^決行日期$/) >= 0 ? colIndex(tr, /^決行日期$/) : colIndex(tr, /決行日期/);
      const commitDate = di >= 0 && tr.cells[di] ? cleanCellText(tr.cells[di]).replace(/\s+/g, ' ').trim() : '';
      out.push({ tr, send, docNo: meta.docNo, subject: meta.subject, date: meta.date, commitDate, agency: meta.agency, note });
    }
    return out;
  }
  function isCommitTableLoaded(doc) {
    if (!isCommitList()) return false;
    if (/目前資料共\s*\d+\s*筆/.test((doc.body && doc.body.textContent) || '')) return true;
    return [...doc.querySelectorAll('th, td')].some((c) => /^結案方式$/.test((c.textContent || '').trim()));
  }
  async function startArchiveItem(docNo, doc) {
    // 執行前再次確認批次仍在進行且尚未實際點出（避免停止後漏送，或頁面重整重複送出）
    let st = null;
    try {
      const r = await chrome.storage.local.get(BATCH_KEY);
      st = r && r[BATCH_KEY];
      if (!st || !st.active || st.paused || st.current !== docNo || st.dispatched) return;
    } catch (e) { return; }
    // 每次點出前重新從最新 DOM 抓取按鈕，避免等待期間公文系統局部更新（UpdatePanel）造成舊按鈕失效
    const item = getArchiveCandidates(doc).find((c) => c.docNo === docNo);
    if (!item || !item.send || !item.send.isConnected) {
      setTimeout(() => tickArchiveBatch(doc), 400);
      return;
    }
    const now = Date.now();
    st.dispatched = true;
    st.dispatchedTs = now;
    st.ts = now;
    await chrome.storage.local.set({
      [BATCH_KEY]: st,
      pendingArchive: { docNo: item.docNo, subject: item.subject || '', ts: now },
    });
    const b = item.tr && item.tr.querySelector('.gw-btn.archive');
    if (b) { b.disabled = true; b.textContent = '🗄 歸檔中…'; }
    const msg = item.tr && item.tr.querySelector('.gw-msg');
    if (msg) msg.textContent = `🗄 ${item.docNo} 批次歸檔中…`;
    item.send.click();
  }
  async function stopArchiveBatch(doc) {
    clearBatchNextTimer();
    stopBatchPoll();
    await chrome.storage.local.remove([BATCH_KEY, 'archiveSubmitted', 'pendingArchive']);
    const bar = doc.getElementById('gw-batch-bar');
    if (bar) bar.remove();
  }
  function formatBatchEta(state) {
    if (!state || !state.active || state.paused) return '';
    const rem = (state.queue || []).length;
    if (rem <= 0) return '';
    const perMs = (Number(state.timedCount) >= 1 && Number(state.avgMs) > 0)
      ? Math.max(5000, Number(state.avgMs) + 2000)
      : 10000;
    const sec = Math.max(5, Math.round((rem * perMs) / 1000));
    if (sec < 60) return `約剩 ${sec} 秒`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m >= 10 || s < 10) return `約剩 ${m} 分鐘`;
    return `約剩 ${m} 分 ${s} 秒`;
  }
  function renderBatchBar(doc, state) {
    let bar = doc.getElementById('gw-batch-bar');
    if (!state || !state.active) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = doc.createElement('div');
      bar.id = 'gw-batch-bar';
      doc.body.insertBefore(bar, doc.body.firstChild);
    }
    if (!bar.dataset.gwStopBound) {
      bar.dataset.gwStopBound = '1';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    }
    bar.className = 'gw-batch-bar' + (state.paused ? ' paused' : '');
    const doneN = (state.done || []).length;
    const unsureN = (state.unsure || []).length;
    const total = doneN + unsureN + (state.queue || []).length;
    const progress = `已完成 ${doneN}/${total} 件${unsureN ? `，待確認 ${unsureN} 件` : ''}`;
    const eta = formatBatchEta(state);
    const msg = state.paused
      ? `⏸ 批次歸檔已暫停（${progress}）${state.reason ? '：' + state.reason : ''}`
      : `🗄 批次歸檔進行中：${progress}${state.current ? '，正在處理 ' + state.current : ''}${eta ? `（${eta}）` : ''}`;
    const retryBtn = state.paused && state.current
      ? domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bb-retry', title: '確認這一件還沒歸檔、讀卡機正常後，重新送出目前這一件', text: '🔁 重試這一件' })
      : null;
    const resumeBtn = domEl(doc, 'button', {
      type: 'button',
      class: 'gw-mbtn pri',
      id: 'gw-bb-resume',
      title: state.paused ? '這一件會列入「待確認」，不會重送' : '重新檢查進度並續送下一件',
      text: state.paused ? '▶ 看過了，繼續下一件' : '▶ 檢查並續送',
    });
    const stopBtn = domEl(doc, 'button', { type: 'button', class: 'gw-mbtn danger', id: 'gw-bb-stop', text: '停止批次' });
    const actionsEl = domEl(doc, 'div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [retryBtn, resumeBtn, stopBtn]);
    if (state.paused && globalThis.GW_DIAG) actionsEl.append(GW_DIAG.button(doc, { place: 'batch', code: state.diag }, 'gw-mbtn'));
    bar.replaceChildren(
      domEl(doc, 'div', null, [domEl(doc, 'b', { text: msg })]),
      actionsEl
    );
    stopBtn.addEventListener('click', async () => {
      clearBatchReloadTimer();
      pendingReloadForFollowup = false;
      try { await chrome.storage.local.remove([BATCH_FOLLOWUP_KEY, BATCH_EXPAND_KEY]); } catch (e) { /* ignore */ }
      stopArchiveBatch(doc);
    });
    const retry = bar.querySelector('#gw-bb-retry');
    if (retry) {
      retry.addEventListener('click', async () => {
        if (!state.paused || !state.current) return;
        const candsNow = getArchiveCandidates(doc);
        const liveHit = candsNow.find((c) => c.docNo === state.current);
        const pageInfoNow = getPaginationInfo(doc);
        if (!liveHit && !pageInfoNow.canExpand && isCommitTableLoaded(doc)) {
          const updated = {
            ...state,
            reason: `文號 ${state.current} 已不在清單上，無法重試（若已歸檔完成，請點「▶ 看過了，繼續下一件」）`,
            ts: Date.now(),
          };
          await chrome.storage.local.set({ [BATCH_KEY]: updated });
          renderBatchBar(doc, updated);
          return;
        }
        clearBatchNextTimer();
        await chrome.storage.local.remove(['archiveSubmitted', 'pendingArchive']);
        const next = {
          ...state,
          paused: false,
          reason: '',
          diag: '',
          letGo: '',
          reloadedFor: '',
          reExpandedFor: '',
          dispatched: false,
          dispatchedTs: 0,
          stepTs: Date.now(),
          ts: Date.now(),
        };
        await chrome.storage.local.set({ [BATCH_KEY]: next });
        tickArchiveBatch(doc);
      });
    }
    const resume = bar.querySelector('#gw-bb-resume');
    if (resume) {
      resume.addEventListener('click', async () => {
        if (state.paused) {
          // 暫停中按繼續：目前這件改列「待確認」，由老師自己到公文系統核對，不重送也不算完成
          const next = { ...state, paused: false, reason: '', letGo: state.current, ts: Date.now() };
          await chrome.storage.local.set({ [BATCH_KEY]: next });
          tickArchiveBatch(doc);
          return;
        }
        await tickArchiveBatch(doc);
        const after = await chrome.storage.local.get(BATCH_KEY);
        const cur = after && after[BATCH_KEY];
        if (!cur || !cur.active || cur.paused || cur.current !== state.current) return;
        const listedNow = getArchiveCandidates(doc).some((c) => c.docNo === cur.current);
        if (!listedNow && isCommitTableLoaded(doc)) {
          stopBatchPoll();
          cur.paused = true;
          cur.diag = globalThis.GW_DIAG ? GW_DIAG.classify('沒收到歸檔結果') : '';
          cur.reason = `文號 ${cur.current} 已不在清單上，但還沒收到編輯視窗的歸檔回報（若已確認歸檔完成，請點「▶ 看過了，繼續下一件」）`;
          cur.ts = Date.now();
          await chrome.storage.local.set({ [BATCH_KEY]: cur });
          renderBatchBar(doc, cur);
        } else {
          resume.textContent = '⏳ 仍在等這件歸檔…';
          setTimeout(() => { if (resume.isConnected) resume.textContent = '▶ 檢查並續送'; }, 1800);
        }
      });
    }
  }
  let batchTicking = false;
  let batchPollTimer = 0;
  let batchNextTimer = 0;
  function clearBatchNextTimer() {
    if (batchNextTimer) { clearTimeout(batchNextTimer); batchNextTimer = 0; }
  }
  function stopBatchPoll() {
    if (batchPollTimer) { clearInterval(batchPollTimer); batchPollTimer = 0; }
  }
  function ensureBatchPoll(doc) {
    if (batchPollTimer) return;
    batchPollTimer = setInterval(() => {
      if (!isCommitList()) { stopBatchPoll(); return; }
      tickArchiveBatch(doc);
    }, 3000);
  }
  async function tickArchiveBatch(doc) {
    if (!isCommitList() || batchTicking) return;
    batchTicking = true;
    try {
      const r = await chrome.storage.local.get([BATCH_KEY, 'lastArchive', 'archiveSubmitted']);
      const st = r && r[BATCH_KEY];
      if (!st || !st.active) { stopBatchPoll(); renderBatchBar(doc, null); return; }
      if (Date.now() - (st.ts || 0) > 30 * 60 * 1000) { stopBatchPoll(); await stopArchiveBatch(doc); return; }
      const cands = getArchiveCandidates(doc);
      const pageInfo = getPaginationInfo(doc);
      // 確認方式有兩種（兩種都不會因清單載入中或換頁誤判）：
      //   1. 編輯視窗直接回報 lastArchive { ok: true }
      //   2. 編輯視窗已按下核對過的歸檔「確定」（archiveSubmitted）、隨後編輯視窗關閉／離開，且決行清單已重新載入並移除該文號
      const last = r && r.lastArchive;
      const result = st.current && last && last.docNo === st.current && Number(last.ts) >= Number(st.stepTs || 0) ? last : null;
      const sub = r && r.archiveSubmitted;
      const subMatched = !!(st.current && sub && sub.docNo === st.current && Number(sub.ts) >= Number(st.stepTs || 0));
      const listed = cands.some((c) => c.docNo === st.current);
      const tableLoaded = isCommitTableLoaded(doc);
      // 若清單重整時被公文系統打回每頁 10 筆，先切回最大筆數再確認文號是否真的已消失，避免把第 2 頁文號誤當完成
      if (subMatched && sub.closed && tableLoaded && !listed && pageInfo.canExpand && st.reExpandedFor !== st.current) {
        st.reExpandedFor = st.current;
        st.ts = Date.now();
        await chrome.storage.local.set({ [BATCH_KEY]: st });
        await triggerPageSizeExpand(doc, pageInfo, { reopen: false });
        return;
      }
      const confirmedByExit = !!(subMatched && sub.closed && tableLoaded && !listed && !pageInfo.canExpand);
      let nextDelay = (st.done || []).length ? 2000 : 1200;
      const settle = async (key) => {
        if (key === 'done') {
          const dur = Date.now() - Number(st.dispatchedTs || st.stepTs || 0);
          if (dur >= 1000 && dur <= 120000) {
            const prevN = Number(st.timedCount) || 0;
            const prevAvg = Number(st.avgMs) || 0;
            st.timedCount = prevN + 1;
            st.avgMs = Math.round((prevAvg * prevN + dur) / st.timedCount);
          }
        }
        st[key] = [...new Set([...(st[key] || []), st.current])];
        st.queue = (st.queue || []).filter((q) => q.docNo !== st.current);
        Object.assign(st, { current: '', dispatched: false, dispatchedTs: 0, paused: false, reason: '', diag: '', letGo: '', reloadedFor: '', reExpandedFor: '', ts: Date.now() });
        await chrome.storage.local.set({ [BATCH_KEY]: st });
      };
      if ((result && result.ok) || confirmedByExit) {
        if (confirmedByExit) {
          bumpStat('archive');
          await chrome.storage.local.remove('archiveSubmitted');
        } else {
          // 剛收到 lastArchive 時，上一個編輯視窗還有 2.2 秒的自動關窗計時，延後開下一件以免誤關新視窗
          const age = Date.now() - Number(result.ts || 0);
          if (age < 2800) nextDelay = Math.max(nextDelay, 2800 - age);
        }
        await settle('done');
      } else if (st.current && st.letGo === st.current) {
        await chrome.storage.local.remove('archiveSubmitted');
        await settle('unsure');
      } else if (st.current && !st.paused && subMatched && sub.closed && listed && Date.now() - Number(sub.closedTs || sub.ts || 0) >= 2500) {
        // 已按歸檔確定且編輯視窗已關閉，但這頁清單還沒更新：重整一次確認伺服器真實狀態
        if (st.reloadedFor !== st.current) {
          st.reloadedFor = st.current;
          st.ts = Date.now();
          await chrome.storage.local.set({ [BATCH_KEY]: st });
          refreshCommitList();
          return;
        }
        stopBatchPoll();
        st.paused = true;
        st.diag = globalThis.GW_DIAG ? GW_DIAG.classify('沒收到歸檔結果') : '';
        st.reason = `文號 ${st.current} 的編輯視窗已關閉，但這份公文還在決行清單上（尚未歸檔）`;
        st.ts = Date.now();
        await chrome.storage.local.set({ [BATCH_KEY]: st });
        renderBatchBar(doc, st);
        return;
      } else if (st.current && !st.paused && (result || Date.now() - Number(st.dispatchedTs || st.stepTs || 0) >= BATCH_NO_RESULT_MS)) {
        stopBatchPoll();
        st.paused = true;
        st.diag = globalThis.GW_DIAG ? GW_DIAG.classify(result ? result.msg : '沒收到歸檔結果') : ''; // 只存代碼
        st.reason = result ? `文號 ${st.current} 未完成（請手動確認憑證視窗或該件狀態）`
          : listed ? `文號 ${st.current} 還沒收到歸檔結果（請看公文製作視窗有沒有開出來、是否在等憑證）`
            : `文號 ${st.current} 已不在清單上，但沒收到歸檔成功的結果（請到公文系統確認是否已歸檔）`;
        st.ts = Date.now();
        await chrome.storage.local.set({ [BATCH_KEY]: st });
        renderBatchBar(doc, st);
        return;
      }
      if (!st.queue || !st.queue.length) {
        const n = (st.done || []).length;
        const skippedList = Array.isArray(st.skipped) ? st.skipped : [];
        const unsureList = Array.isArray(st.unsure) ? st.unsure : [];
        const processed = new Set([...(st.done || []), ...unsureList, ...skippedList]);
        const unselectedCount = cands.filter((c) => !processed.has(c.docNo)).length;
        const hasRemaining = !!(st.hadMorePages || pageInfo.hasMorePages || unselectedCount > 0);
        stopBatchPoll();
        await stopArchiveBatch(doc);
        const tail = formatBatchTail(unsureList, skippedList);
        if (hasRemaining) {
          const followup = { done: n, unsure: unsureList, skipped: skippedList, hadMorePages: !!(st.hadMorePages || pageInfo.hasMorePages), ts: Date.now() };
          pendingReloadForFollowup = true;
          await chrome.storage.local.set({ [BATCH_FOLLOWUP_KEY]: followup });
          showDoneBanner({
            ok: true,
            warn: true,
            docNo: '',
            msg: `${tail ? '批次歸檔結束：' : '批次歸檔完成！'}共送出 ${n} 件存查公文${tail}，還有剩餘公文，正在重新整理清單準備續批…`,
            ts: Date.now(),
          });
          clearBatchReloadTimer();
          batchReloadTimer = setTimeout(() => { batchReloadTimer = 0; refreshCommitList(); }, 1500);
          return;
        }
        showDoneBanner({ ok: true, warn: !!tail, docNo: '', msg: `${tail ? '批次歸檔結束：' : '批次歸檔完成！'}共送出 ${n} 件存查公文${tail}`, ts: Date.now() });
        return;
      }
      renderBatchBar(doc, st);
      if (st.paused) { stopBatchPoll(); return; }
      if (st.current) {
        // 2026-12-26 實機案例：排入延遲計時（dispatched===false）還沒點下去時若公文系統剛好重整清單，
        // 舊頁面的 setTimeout 會消失；新頁面載入後發現尚未實際點出且無計時器，立刻自動補點，不再乾等 90 秒暫停
        if (st.dispatched === false && !batchNextTimer) {
          const liveHit = cands.find((c) => c.docNo === st.current);
          if (liveHit) {
            ensureBatchPoll(doc);
            batchNextTimer = setTimeout(() => { batchNextTimer = 0; startArchiveItem(st.current, doc); }, 800);
            return;
          }
          if (pageInfo.canExpand && st.reExpandedFor !== st.current) {
            st.reExpandedFor = st.current;
            st.ts = Date.now();
            await chrome.storage.local.set({ [BATCH_KEY]: st });
            await triggerPageSizeExpand(doc, pageInfo, { reopen: false });
            return;
          }
          if (tableLoaded) {
            st.skipped = [...new Set([...(st.skipped || []), st.current])];
            st.queue = (st.queue || []).filter((q) => q.docNo !== st.current);
            Object.assign(st, { current: '', dispatched: false, reExpandedFor: '', ts: Date.now() });
            await chrome.storage.local.set({ [BATCH_KEY]: st });
            setTimeout(() => tickArchiveBatch(doc), 300);
            return;
          }
        }
        ensureBatchPoll(doc);
        return;
      }
      // 找下一件；若公文系統中途把「每頁顯示」打回 10 筆導致下一件在第 2 頁，先自動展開回最大筆數，絕不誤略過！
      const next = st.queue[0];
      const hit = cands.find((c) => c.docNo === next.docNo);
      if (!hit) {
        if (pageInfo.canExpand && st.reExpandedFor !== next.docNo) {
          st.reExpandedFor = next.docNo;
          st.ts = Date.now();
          await chrome.storage.local.set({ [BATCH_KEY]: st });
          await triggerPageSizeExpand(doc, pageInfo, { reopen: false });
          return;
        }
        st.skipped = [...new Set([...(st.skipped || []), next.docNo])];
        st.queue = st.queue.slice(1);
        st.reExpandedFor = '';
        st.ts = Date.now();
        await chrome.storage.local.set({ [BATCH_KEY]: st });
        setTimeout(() => tickArchiveBatch(doc), 300);
        return;
      }
      st.current = next.docNo;
      st.dispatched = false;
      st.dispatchedTs = 0;
      st.stepTs = Date.now();
      st.ts = Date.now();
      await chrome.storage.local.remove('archiveSubmitted');
      await chrome.storage.local.set({ [BATCH_KEY]: st });
      renderBatchBar(doc, st);
      ensureBatchPoll(doc);
      clearBatchNextTimer();
      batchNextTimer = setTimeout(() => { batchNextTimer = 0; startArchiveItem(next.docNo, doc); }, nextDelay);
    } catch (e) { /* ignore */ } finally { batchTicking = false; }
  }
  function openBatchArchiveModal(doc, opts = {}) {
    const prev = doc.getElementById('gw-batch-modal');
    if (prev) prev.remove();
    const cands = getArchiveCandidates(doc);
    if (!cands.length) return;
    const pageInfo = getPaginationInfo(doc);
    const back = doc.createElement('div');
    back.id = 'gw-batch-modal';
    back.className = 'gw-modal-back';
    const hasAnyNote = cands.some((c) => !!(c.note || '').trim());
    const hasRuNi = cands.some((c) => isApprovedNote(c.note));
    const introKids = hasAnyNote
      ? [
          '為確保安全，下方名單',
          domEl(doc, 'b', { text: '預設全部不勾選' }),
          '！請核對主管批示（',
          domEl(doc, 'span', { class: 'gw-note-pill good', text: '如擬' }),
          ' 綠標、',
          domEl(doc, 'span', { class: 'gw-note-pill warn', text: '悉／閱／請修正後如擬' }),
          ' 等其他批示黃標）後再勾選要歸檔的公文。系統會逐件依序送出，遇憑證視窗會自動暫停等您確認。',
        ]
      : [
          '為確保安全，下方名單',
          domEl(doc, 'b', { text: '預設全部不勾選' }),
          '！本頁清單未顯示主管批示欄，請直接核對主旨與決行時間後再勾選或按「全選」。系統會逐件依序送出，遇憑證視窗會自動暫停等您確認。',
        ];
    const onlyOkTitle = hasRuNi
      ? '只勾選批示整句就是「如擬」的可見公文（帶條件或否定的批示不會勾）'
      : (hasAnyNote ? '本頁沒有批示整句是「如擬」的公文' : '本頁清單未顯示批示欄，請核對主旨後勾選或按「全選」');
    const pagePosText = pageInfo.totalPages > 1 ? `，第 ${pageInfo.curPage}/${pageInfo.totalPages} 頁` : '';
    let expandBox = null;
    if (opts.expandedTo) {
      const tailKids = pageInfo.hasMorePages
        ? ['（全部共 ', domEl(doc, 'b', { text: String(pageInfo.total) }), ` 筆${pagePosText}，這批跑完後會自動重整並提示續批剩餘公文！）`]
        : ['，本頁已列出全部 ', domEl(doc, 'b', { text: String(cands.length) }), ' 件存查公文，核對後即可一次全選送出！'];
      expandBox = domEl(doc, 'div', { class: 'gw-batch-expand ok', id: 'gw-bm-expand-box' }, [
        domEl(doc, 'div', null, ['✓ 已展開至每頁 ', domEl(doc, 'b', { text: String(opts.expandedTo) }), ' 筆', ...tailKids]),
      ]);
    } else if (pageInfo.canExpand) {
      expandBox = domEl(doc, 'div', { class: 'gw-batch-expand', id: 'gw-bm-expand-box' }, [
        domEl(doc, 'div', null, [
          '📄 本頁只顯示 ',
          domEl(doc, 'b', { text: String(cands.length) }),
          ' 件存查公文（全部共 ',
          domEl(doc, 'b', { text: String(pageInfo.total) }),
          ` 筆${pagePosText}）`,
        ]),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn pri', id: 'gw-bm-expand', text: `⚡ 一鍵展開每頁 ${pageInfo.maxSize} 筆` }),
      ]);
    } else if (pageInfo.hasMorePages) {
      expandBox = domEl(doc, 'div', { class: 'gw-batch-expand info', id: 'gw-bm-expand-box' }, [
        domEl(doc, 'div', null, [
          '📄 已切換至單頁最大 ',
          domEl(doc, 'b', { text: String(pageInfo.curSize || cands.length) }),
          ' 筆（全部共 ',
          domEl(doc, 'b', { text: String(pageInfo.total) }),
          ` 筆${pagePosText}），這批跑完後會自動重整並提示續批剩餘公文！`,
        ]),
      ]);
    }
    const listEl = domEl(doc, 'div', { id: 'gw-bm-list' }, cands.map((c, i) => {
      const b = noteBadgeInfo(c.note);
      const dateLabel = c.commitDate ? `決行 ${c.commitDate}` : (c.date || '');
      const metaText = [c.agency, dateLabel].filter(Boolean).join('｜');
      const hay = [c.docNo, c.subject, c.agency, c.note, c.commitDate || c.date].join(' ').toLowerCase();
      return domEl(doc, 'label', { class: 'gw-batch-row', dataset: { hay } }, [
        domEl(doc, 'input', { type: 'checkbox', dataset: { i: String(i), note: String(c.note || '') } }),
        domEl(doc, 'div', { class: 'gw-batch-info' }, [
          domEl(doc, 'div', { class: 'gw-batch-subj' }, [
            `${c.docNo || ''}　${c.subject || '（無主旨）'}`,
            domEl(doc, 'span', { class: `gw-note-pill ${b.cls}`, text: b.label }),
          ]),
          metaText ? domEl(doc, 'div', { class: 'gw-batch-meta', text: metaText }) : null,
        ]),
      ]);
    }));
    const modal = domEl(doc, 'div', { class: 'gw-modal gw-batch-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '決行存查批次歸檔核對' }, [
      domEl(doc, 'div', { class: 'gw-modal-h' }, [
        domEl(doc, 'span', { text: `🗄 決行存查・批次歸檔核對（共 ${cands.length} 件）` }),
        domEl(doc, 'button', { type: 'button', class: 'gw-modal-x', 'aria-label': '關閉', text: '✕' }),
      ]),
      domEl(doc, 'div', { class: 'gw-modal-b' }, [
        expandBox,
        domEl(doc, 'p', { style: 'margin:0 0 10px;font-size:13px;color:#334155;' }, introKids),
        domEl(doc, 'div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;' }, [
          domEl(doc, 'input', {
            type: 'text',
            id: 'gw-bm-search',
            placeholder: '🔍 篩選文號／主旨／機關／時間…',
            style: 'flex:1;min-width:160px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-size:13px;',
          }),
          domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-all', title: '勾選目前顯示的所有公文', text: '全選' }),
          domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-only-ok', disabled: !hasRuNi, title: onlyOkTitle, text: '只勾「如擬」' }),
          domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-none', title: '取消勾選所有公文', text: '取消全選' }),
        ]),
        listEl,
      ]),
      domEl(doc, 'div', { class: 'gw-modal-f' }, [
        domEl(doc, 'span', { id: 'gw-bm-count', style: 'margin-right:auto;font-size:13px;color:#475569;', text: `已選 0 / ${cands.length} 件` }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-cancel', text: '取消' }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn pri', id: 'gw-bm-go', disabled: true, text: '開始批次歸檔' }),
      ]),
    ]);
    back.appendChild(modal);
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    const close = () => { releaseFocus(); back.remove(); };
    let releaseFocus = () => {};
    const go = back.querySelector('#gw-bm-go');
    const count = back.querySelector('#gw-bm-count');
    const boxes = [...back.querySelectorAll('#gw-bm-list input[type=checkbox]')];
    const searchIn = back.querySelector('#gw-bm-search');
    const refresh = () => {
      const n = boxes.filter((x) => x.checked).length;
      const vis = boxes.filter((x) => { const r = x.closest('.gw-batch-row'); return !r || r.style.display !== 'none'; }).length;
      const visNote = vis < cands.length ? `（篩選顯示 ${vis} 件）` : '';
      count.textContent = `已選 ${n} / ${cands.length} 件${visNote}`;
      go.disabled = n === 0;
    };
    if (searchIn) {
      searchIn.addEventListener('input', () => {
        const q = searchIn.value.trim().toLowerCase();
        back.querySelectorAll('#gw-bm-list .gw-batch-row').forEach((row) => {
          row.style.display = !q || (row.dataset.hay || '').includes(q) ? '' : 'none';
        });
        refresh();
      });
    }
    boxes.forEach((cb) => cb.addEventListener('change', refresh));
    back.querySelector('#gw-bm-all').addEventListener('click', () => {
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (row && row.style.display !== 'none') cb.checked = true;
      });
      refresh();
    });
    back.querySelector('#gw-bm-only-ok').addEventListener('click', () => {
      if (!hasRuNi) return;
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (row && row.style.display !== 'none') cb.checked = isApprovedNote(cb.dataset.note);
      });
      refresh();
    });
    back.querySelector('#gw-bm-none').addEventListener('click', () => {
      boxes.forEach((cb) => { cb.checked = false; });
      refresh();
    });
    const expBtn = back.querySelector('#gw-bm-expand');
    if (expBtn && pageInfo.canExpand) {
      expBtn.addEventListener('click', async () => {
        expBtn.disabled = true;
        expBtn.textContent = `⏳ 展開每頁 ${pageInfo.maxSize} 筆中…`;
        close();
        await triggerPageSizeExpand(doc, pageInfo);
      });
    }
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.querySelector('#gw-bm-cancel').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    go.addEventListener('click', async () => {
      const queue = boxes.filter((cb) => cb.checked).map((cb) => {
        const c = cands[Number(cb.dataset.i)];
        return { docNo: c.docNo, subject: c.subject };
      });
      if (!queue.length) return;
      close();
      clearBatchReloadTimer();
      pendingReloadForFollowup = false;
      const oldDone = doc.getElementById('gw-odis-done');
      if (oldDone) oldDone.remove();
      try { await chrome.storage.local.remove([BATCH_FOLLOWUP_KEY, BATCH_EXPAND_KEY]); } catch (e) { /* ignore */ }
      await chrome.storage.local.set({ [BATCH_KEY]: { active: true, paused: false, hadMorePages: !!pageInfo.hasMorePages, queue, done: [], current: '', dispatched: false, reason: '', ts: Date.now(), stepTs: 0 } });
      tickArchiveBatch(doc);
    });
    doc.body.appendChild(back);
    releaseFocus = trapFocus(back, doc.querySelector('.gw-btn.batch-archive'));
  }
  function placeBatchArchiveBtn(doc) {
    if (AD && AD.placeBatchBtn && AD.placeBatchBtn(doc, { cleanCellText, trapFocus, showDoneBanner })) return;
    if (!isCommitList()) return;
    const cands = getArchiveCandidates(doc);
    let btn = doc.querySelector('.gw-btn.batch-archive');
    if (!cands.length || (globalThis.GW_UI_BUTTONS && globalThis.GW_UI_BUTTONS.archive === false)) {
      if (btn) btn.remove();
      return;
    }
    const anchor = doc.querySelector('.gw-opt-btn') || doc.querySelector('.gw-toggle');
    if (!anchor) return;
    const pageInfo = getPaginationInfo(doc);
    if (!btn) {
      btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'gw-btn batch-archive';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) btn.addEventListener(ev, (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openBatchArchiveModal(doc);
      });
      anchor.insertAdjacentElement('afterend', btn);
    }
    const showTotal = pageInfo.hasMorePages && pageInfo.total > cands.length;
    const nextText = showTotal ? `🗄 批次歸檔 (${cands.length}／共${pageInfo.total})` : `🗄 批次歸檔 (${cands.length})`;
    if (btn.textContent !== nextText) btn.textContent = nextText;
    const nextTitle = pageInfo.canExpand
      ? `目前只顯示本頁 ${cands.length} 件（全部共 ${pageInfo.total} 筆），點開可一鍵展開每頁 ${pageInfo.maxSize} 筆一次核對歸檔`
      : (showTotal
        ? `一次核對並批次歸檔本頁勾選的決行存查公文（全部共 ${pageInfo.total} 筆，跑完會自動提示續批下一頁）`
        : '一次核對並批次歸檔本頁勾選的決行存查公文');
    if (btn.title !== nextTitle) btn.title = nextTitle;
  }

  // ---------- 主辦公文：✍ 簽辦（選範本 → 打開公文製作 → 自動填便簽） ----------
  // 清單上方分頁「主辦公文(2)」是不是目前選取的那一頁（選取中的分頁 class 跟其他分頁不同）
  function isActiveTab(doc, prefixRe) {
    const tds = [...doc.querySelectorAll('td')].filter((td) => /^(主辦|受會|決行|會核)公文\(\d+\)$/.test(td.textContent.trim()));
    const target = tds.find((td) => prefixRe.test(td.textContent.trim()));
    if (!target) return false;
    const others = tds.filter((td) => td !== target).map((td) => td.className);
    return others.length ? !others.includes(target.className) : true;
  }
  const isMainTab = (doc) => isActiveTab(doc, /^主辦/);
  // 受會、會核要分開問：四個分頁都在畫面上，一起問只會查到前面的「受會」，會核就永遠不算（v1.9.49～v1.9.75 會核沒有紫色按鈕）
  const isReviewTab = (doc) => isActiveTab(doc, /^受會/) || isActiveTab(doc, /^會核/);

  let signMenu = null;
  let signAnchor = null;
  function closeSignMenu(restoreFocus = false) {
    if (signMenu) { signMenu.remove(); signMenu = null; }
    const a = signAnchor;
    signAnchor = null;
    if (restoreFocus && a && a.isConnected && a.focus) { try { a.focus(); } catch (e) { /* ignore */ } }
  }
  function openSignMenu(doc, anchor, tr, isReview = false) {
    closeSignMenu();
    const baseT = globalThis.GW_SIGN_TEMPLATES || [];
    // 紫色「✍ 會辦」：設定過「我的會辦／核稿意見」就只顯示那一區，還沒設定的維持原本選單
    const mine = isReview ? globalThis.GW_REVIEW_TEMPLATES : null;
    const defaultReviewT = globalThis.GW_DEFAULT_REVIEW_TEMPLATES || [];
    const C = globalThis.GW_FILE_CLASSES || [];
    const meta = rowMeta(tr);
    const docNo = meta.docNo;
    const adSpec = AD && AD.getSignMenuSpec
      ? AD.getSignMenuSpec({ doc, tr, meta, docNo, isReview, baseT, mine, defaultReviewT, C, isCtxInvalid, showReloadCard, closeSignMenu })
      : null;
    const T = adSpec ? adSpec.templates : (mine ? [...mine.co, ...mine.check] : isReview ? [...defaultReviewT, ...(globalThis.GW_CONFIGURED ? baseT : [])] : baseT);
    // 會辦只填意見，沒設定常用檔號也能用；主辦簽辦一定要有檔號
    const ready = adSpec ? adSpec.ready : (isReview ? T.length > 0 : (!!globalThis.GW_CONFIGURED && baseT.length && C.length));
    const rec = ready && globalThis.GW_RECOMMEND_TEMPLATE ? globalThis.GW_RECOMMEND_TEMPLATE(T, meta.subject) : null;
    const m = doc.createElement('div');
    m.className = 'gw-signmenu';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', `${docNo} ${isReview ? '會辦意見' : '簽辦範本'}`);
    // 會辦對象是個人（有所屬單位）時，選單只顯示單位，不把姓名直接寫在畫面上（2026-11-15 使用者要求）
    const coTag = (t) => (globalThis.GW_CO_SUMMARY ? globalThis.GW_CO_SUMMARY(t) : (t.coUnit ? '＋會辦' + (t.coUnitParent || t.coUnit) : ''));
    const headerText = adSpec ? adSpec.headerText : (isReview ? '會辦／核稿意見' : '簽辦（自動填便簽）');
    const autoText = adSpec ? adSpec.autoText : `填好後自動傳送（陳核／會辦／核稿${globalThis.GW_ALLOW_DECISION_SEND ? '／決行' : ''}）`;
    const hideCls = !!(adSpec && adSpec.hideClassRadios);
    const itemSub = (t) => (adSpec && adSpec.itemSubText ? adSpec.itemSubText(t, coTag) : `${t.level}${coTag(t)}`);
    m.appendChild(domEl(doc, 'div', { class: 'gw-sm-h', text: `✍ ${docNo || ''} ${headerText}` }));
    if (ready) {
      if (rec) {
        m.appendChild(domEl(doc, 'div', { class: 'gw-rec-note' }, [
          '✨ 本機推薦「',
          domEl(doc, 'b', { text: String(rec.label || '') }),
          `」（${rec.reason || ''}）`,
        ]));
      }
      m.appendChild(domEl(doc, 'div', { class: 'gw-sm-casewarn-slot' }));
      if (adSpec && adSpec.hideAutoSend) {
        m.appendChild(domEl(doc, 'p', { class: 'gw-sm-auto', text: autoText }));
      } else {
        m.appendChild(domEl(doc, 'label', { class: 'gw-sm-auto' }, [
          domEl(doc, 'input', { type: 'checkbox', name: 'gw-auto', checked: !isReview }),
          ` ${autoText}`,
        ]));
      }
      m.appendChild(domEl(doc, 'div', { class: 'gw-sm-firstguard-slot' }));
      if (!hideCls && C.length) {
        m.appendChild(domEl(doc, 'div', { class: 'gw-sm-cls' }, C.map((c, i) =>
          domEl(doc, 'label', null, [
            domEl(doc, 'input', { type: 'radio', name: 'gw-cls', value: String(c.cls || ''), checked: i === 0 }),
            ` ${c.cls || ''} ${c.name || ''}`,
          ])
        )));
      }
      T.forEach((t, i) => {
        if (mine && (i === 0 || T[i].kind !== T[i - 1].kind)) {
          m.appendChild(domEl(doc, 'div', { class: 'gw-sm-g', text: T[i].kind === 'co' ? '會辦意見' : '核稿意見' }));
        }
        const isRec = !!(rec && rec.index === i);
        m.appendChild(domEl(doc, 'button', {
          type: 'button',
          class: `gw-sm-tpl${isRec ? ' rec' : ''}`,
          dataset: { i: String(i) },
        }, [
          isRec ? domEl(doc, 'span', { class: 'gw-rec-pill', text: '推薦' }) : null,
          String(t.label || ''),
          domEl(doc, 'small', { text: String(itemSub(t) || '') }),
        ]));
      });
      m.appendChild(domEl(doc, 'button', { type: 'button', class: 'gw-sm-tpl gw-sm-setup' }, [
        domEl(doc, 'small', { text: `⚙ 修改${isReview ? '會辦／核稿意見' : '我的範本'}與檔號（遇 306 未立案點這裡改）${EXT_VER ? '・v' + EXT_VER : ''}` }),
      ]));
    } else {
      m.appendChild(domEl(doc, 'p', { class: 'gw-sm-auto', text: '第一次使用，請先填寫自己的常用擬辦內容和檔號。' }));
      m.appendChild(domEl(doc, 'button', { type: 'button', class: 'gw-sm-tpl gw-sm-setup' }, [
        '⚙ 填寫我的設定',
        domEl(doc, 'small', { text: '只要填一次' }),
      ]));
    }
    m.appendChild(domEl(doc, 'button', { type: 'button', class: 'gw-sm-x', 'aria-label': '關閉', text: '✕' }));
    let firstSignGuardActive = false;
    let autoTouched = false;
    const autoInput = m.querySelector('input[name=gw-auto]');
    if (autoInput) {
      autoInput.addEventListener('change', () => {
        autoTouched = true;
        firstSignGuardActive = false;
        const fgSlot = m.querySelector('.gw-sm-firstguard-slot');
        if (fgSlot) fgSlot.textContent = '';
      });
    }
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) m.addEventListener(ev, (e) => e.stopPropagation());
    m.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (e.target.closest('.gw-sm-x')) return closeSignMenu(true);
      if (e.target.closest('.gw-sm-casewarn')) return;
      if (e.target.closest('.gw-sm-setup')) {
        closeSignMenu();
        try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { /* 擴充功能剛更新 */ }
        return;
      }
      const b = e.target.closest('.gw-sm-tpl');
      if (!b) return;
      const t = T[Number(b.dataset.i)];
      if (!t) return;
      const cls = (m.querySelector('input[name=gw-cls]:checked') || {}).value || (C[0] && C[0].cls) || '';
      const c = C.find((x) => x.cls === cls) || C[0] || { cls: '', caseNo: '01' };
      const autoSend = !!(m.querySelector('input[name=gw-auto]') || {}).checked;
      if (adSpec && adSpec.onPick) {
        await adSpec.onPick({ t, c, autoSend, btn: b });
        return;
      }
      // 設定有問題就不打開公文製作，直接帶到「我的設定」那一格
      const fix = globalThis.GW_CHECK_CO && globalThis.GW_CHECK_CO(t);
      if (fix) {
        closeSignMenu();
        const note = tr.querySelector('.gw-msg');
        if (note) note.textContent = `⚠ ${fix.msg}（已開啟「⚙ 我的設定」並框出那一格）`;
        try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS', fix }); } catch (err) { if (note) note.textContent = `⚠ ${fix.msg}`; }
        return;
      }
      const pencil = tr.querySelector(SEL_EDMS_OPEN);
      if (!pencil) { b.textContent = '找不到這列的「公文製作」按鈕'; return; }
      const shouldSaveAuto = !isReview && (!firstSignGuardActive || autoTouched || autoSend);
      try {
        // 「自動傳送」的記憶只給主辦簽辦用；會辦一律預設不勾；新手試跑安全帶沒手動切換前不鎖死 signAutoSend: false
        await chrome.storage.local.set({ ...(shouldSaveAuto ? { signAutoSend: autoSend } : {}), pendingSign: { docNo, ts: Date.now(), label: t.label, text: t.text, level: t.level, coUnit: t.coUnit || '', coUnitParent: t.coUnitParent || '', coUnits: t.coUnits || [], review: isReview, reviewKind: t.kind || '', fileClass: c.cls, caseNo: c.caseNo, autoSend, allowDecisionSend: !!globalThis.GW_ALLOW_DECISION_SEND } });
      } catch (err) {
        if (isCtxInvalid(err)) { showReloadCard(doc); closeSignMenu(); return; }
        b.textContent = '擴充功能已更新，請重新整理公文系統'; return;
      }
      closeSignMenu();
      const msg = tr.querySelector('.gw-msg');
      if (msg) msg.textContent = `✍ 開啟公文製作，填入「${t.label}」${autoSend ? '後自動傳送' : ''}…`;
      pencil.click(); // 跟手動按「✏ 公文製作」一樣
    });
    doc.body.appendChild(m);
    signMenu = m; // 記下開著的選單，✕／Esc／點外面才關得掉（v1.4.0～v1.8.3 漏寫，✕ 按了沒反應）
    signAnchor = anchor;
    // 主辦公文：老用戶維持「自動傳送」預設打勾；首次使用的新校老師啟用第 1 份試跑安全帶，並檢查貴校案次號格式
    if (!isReview && ready) {
      try {
        chrome.storage.local.get(['signAutoSend', 'gwSignSuccessCount', 'gwStats', 'gwSchoolCaseStyle', 'gwCaseStyleDismissed']).then((r) => {
          if (!m.isConnected) return;
          const st = r || {};
          const cb = m.querySelector('input[name=gw-auto]');
          // 縣市轉接（adSpec）有自己的送出流程與「自動傳送」記憶，不套用首次試跑安全帶，避免第一次就把 signAutoSend 記成 false
          const guard = !adSpec && !!(globalThis.GW_FIRST_SIGN_GUARD && globalThis.GW_FIRST_SIGN_GUARD(st));
          firstSignGuardActive = guard;
          if (cb && !autoTouched) {
            cb.checked = typeof st.signAutoSend === 'boolean' ? st.signAutoSend : !guard;
          }
          const fgSlot = m.querySelector('.gw-sm-firstguard-slot');
          if (fgSlot && guard && !autoTouched) {
            const box = doc.createElement('div');
            box.className = 'gw-sm-firstguard';
            box.textContent = '🔰 首次試跑保護：第 1 份先填好便簽不自動傳送，確認貴校檔號／案次號正確後手動存一次即可（也可自行勾選，成功 1 份後自動恢復勾選）';
            fgSlot.appendChild(box);
          }
          const cs = globalThis.GW_CASE_STYLE;
          const schoolStyle = st.gwSchoolCaseStyle && st.gwSchoolCaseStyle.style;
          const slot = m.querySelector('.gw-sm-casewarn-slot');
          if (slot && cs && schoolStyle && st.gwCaseStyleDismissed !== schoolStyle) {
            const bad = cs.findMismatches(C, schoolStyle);
            if (bad.length) {
              const sample = cs.sampleOf(schoolStyle);
              const warn = doc.createElement('div');
              warn.className = 'gw-sm-casewarn';
              const txt = doc.createElement('div');
              txt.textContent = `💡 偵測到貴校已辦公文案次號為${cs.labelOf(schoolStyle)}，目前設定有 ${bad.length} 組位數不同，簽辦可能遇 306 未立案`;
              const act = doc.createElement('div');
              act.className = 'gw-sm-casewarn-act';
              const fixBtn = doc.createElement('button');
              fixBtn.type = 'button';
              fixBtn.className = 'gw-sm-casebtn';
              fixBtn.textContent = `✨ 一鍵改成貴校格式（${sample}）`;
              fixBtn.addEventListener('click', async (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                try {
                  const cur = await chrome.storage.local.get('gwConfig');
                  const prev = (cur && cur.gwConfig) || {};
                  const src = Array.isArray(prev.classes) && prev.classes.length ? prev.classes : C;
                  const nextClasses = cs.applyToClasses(src, schoolStyle);
                  const nextCfg = {
                    version: 1,
                    ...prev,
                    classes: nextClasses,
                    templates: (Array.isArray(prev.templates) && prev.templates.length) ? prev.templates : baseT.map((x) => ({ ...x })),
                    updatedAt: new Date().toISOString(),
                  };
                  await chrome.storage.local.set({ gwConfig: nextCfg });
                  if (globalThis.GW_APPLY_CONFIG) globalThis.GW_APPLY_CONFIG(nextCfg);
                  warn.textContent = `✓ 已把檔號案次號全部改為貴校格式（${sample}），放心簽辦！`;
                  warn.style.background = '#dcfce7';
                  warn.style.borderColor = '#16a34a';
                  warn.style.color = '#14532d';
                } catch (err) {
                  txt.textContent = '⚠ 更新失敗，請到「⚙ 我的設定」修改案次號後儲存';
                }
              });
              const skipBtn = doc.createElement('button');
              skipBtn.type = 'button';
              skipBtn.className = 'gw-sm-casebtn skip';
              skipBtn.textContent = '先略過';
              skipBtn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                warn.remove();
                try { chrome.storage.local.set({ gwCaseStyleDismissed: schoolStyle }); } catch (err) { /* ignore */ }
              });
              act.append(fixBtn, skipBtn);
              warn.append(txt, act);
              slot.appendChild(warn);
            }
          }
        });
      } catch (e) { /* ignore */ }
    }
    const r = anchor.getBoundingClientRect();
    const win = doc.defaultView;
    m.style.left = Math.max(4, Math.min(r.left + win.scrollX, win.scrollX + win.innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = (r.bottom + win.scrollY + 4) + 'px';
    const first = m.querySelector('.gw-sm-tpl');
    if (first) first.focus();
  }

  function addSignButton(doc, wrap, tr, isReview = false) {
    if (!tr.querySelector(SEL_EDMS_OPEN)) return;
    // 公文系統可能晚一步才標對分頁：已經有同一種按鈕就不動，種類不對（紫色會辦↔簽辦）就換掉
    const had = wrap.querySelector('.gw-btn.sign');
    if (had) {
      if (had.classList.contains('review') === isReview) return;
      had.remove();
    }
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn sign' + (isReview ? ' review' : '');
    b.textContent = isReview ? '✍ 會辦' : '✍ 簽辦';
    b.title = isReview
      ? '受會／會核公文：快速填入「敬悉／本處室無意見／配合辦理」等常用意見'
      : '選簽辦範本，自動打開公文製作並填好便簽（檔號、決行層級、內容）；儲存與傳送由您自己按';
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openSignMenu(doc, b, tr, isReview); });
    wrap.insertBefore(b, wrap.querySelector('.gw-msg'));
  }

  // ---------- 決行公文：🗄 歸檔（存查公文一鍵送檔管人員） ----------
  // 流程（公文系統自己的步驟，擴充功能只是代按）：
  //   傳送至下一關 → 「送下一關(存查歸檔)」確認窗按確定 → 公文製作（決行模式）→ 傳送歸檔 → 線上簽核傳送按確定
  const ARCHIVE_MAX_AGE = 3 * 60 * 1000;
  const isCommitList = () => /USER_LIST_WORK_Commit/i.test(location.pathname);
  function colIndex(tr, re) {
    const table = tr.closest('table');
    if (!table) return -1;
    // 只看「同一個 table」的直屬標題列，絕不誤抓外層或內層巢狀表格的欄位索引
    const head = [...table.querySelectorAll('tr')].find((r) => r.closest('table') === table && [...r.cells].some((c) => c.closest('table') === table && re.test(c.textContent.trim())));
    return head ? [...head.cells].findIndex((c) => re.test(c.textContent.trim())) : -1;
  }
  function addArchiveButton(doc, wrap, tr) {
    if (wrap.querySelector('.gw-btn.archive')) return;
    const send = tr.querySelector(SEL_GDMS_MSG);
    const ci = colIndex(tr, /^結案方式$/);
    const how = ci >= 0 && tr.cells[ci] ? tr.cells[ci].textContent.trim() : '';
    if (!send || how !== '存查') return; // 只處理「存查」；發文等其他結案方式照原本流程
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn archive';
    b.textContent = '🗄 歸檔';
    b.title = '存查歸檔：自動走「傳送至下一關 → 傳送歸檔 → 檔管人員」並用已記住的憑證 PIN 確定';
    b.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (b.disabled) return;
      const docNo = rowMeta(tr).docNo;
      const msg = wrap.querySelector('.gw-msg');
      // 使用者要求一鍵到底（2026-11-06）：按一下就執行，不再要求按第二次確認
      b.disabled = true;
      b.textContent = '🗄 歸檔中…';
      try {
        const meta = rowMeta(tr);
        await chrome.storage.local.set({ pendingArchive: { docNo, subject: (meta && meta.subject) || '', ts: Date.now() } });
      } catch (err) {
        if (isCtxInvalid(err)) { showReloadCard(doc); }
        if (msg) msg.textContent = '✗ 擴充功能已更新，請按上方「立即重新整理」';
        b.disabled = false;
        b.textContent = '🗄 歸檔';
        return;
      }
      if (msg) msg.textContent = `🗄 ${docNo} 存查歸檔中…（公文製作視窗會自動處理；若「確定」出現紅框請自己按）`;
      send.click(); // 跟手動按「傳送至下一關」一樣
    });
    wrap.insertBefore(b, wrap.querySelector('.gw-msg'));
  }

  // 「請設定公文(…)複/傳閱後，將公文送下一關(存查歸檔)並清稿處理!!」確認窗：是擴充功能送來的就代按確定
  async function handleArchiveConfirm() {
    if (!/GDMS_Message/i.test(location.pathname)) return;
    let job = null;
    try { job = (await chrome.storage.local.get('pendingArchive')).pendingArchive; } catch (e) { return; }
    if (!job || Date.now() - job.ts > ARCHIVE_MAX_AGE) return;
    const text = document.body ? document.body.innerText : '';
    if (!text.includes('(' + job.docNo + ')') || !/存查歸檔/.test(text)) return; // 不是這份或不是存查歸檔就不動
    const ok = document.getElementById('btnOK');
    if (ok) ok.click();
  }

  function decorateList(doc) {
    if (AD && AD.decorateList) {
      AD.decorateList(doc, { makeButtons, rowMeta, cleanCellText, markDueDates, placeToggle, placeBatchArchiveBtn, placeOdisGuide, openSignMenu, showDoneBanner, trapFocus });
      return;
    }
    const links = [...doc.querySelectorAll('a[onclick*="EDOCWinOpen"]')];
    // 分頁要「選取完成」才知道是不是主辦公文／受會公文；每次檢查都重新判斷，晚一步選好的也會補上按鈕
    const mainTab = isMainTab(doc);
    const reviewTab = !mainTab && isReviewTab(doc);
    const commitList = isCommitList();
    for (const a of links) {
      const tr = a.closest('tr');
      if (!tr) continue;
      if (!tr.dataset.gwDone) {
        const m = (a.getAttribute('onclick') || '').match(/EDOCWinOpen\('([^']+)'\s*,\s*'([^']+)'\)/);
        if (!m) continue;
        tr.dataset.gwDone = '1';
        const [, gdocPk, govFk] = m;
        // 放在「公文文號」那一格
        const numCell = [...tr.children].find((td) => /^\s*\d{10}\s*$/.test(td.innerText)) || a.closest('td');
        const wrap = makeButtons(doc, async () => {
          const meta = rowMeta(tr);
          const edoc = await fetchEattDoc(gdocPk, govFk);
          const { gov, items } = parseEattDoc(edoc);
          return { meta, gov, items };
        });
        numCell.appendChild(wrap);
      }
      const wrap = tr.querySelector('.gw-btns');
      if (!wrap) continue;
      // 已經處理過的列也再檢查一次（兩個函式都會先看按鈕是不是已經有了，不會重複加）
      if (mainTab) addSignButton(doc, wrap, tr, false);
      if (reviewTab) addSignButton(doc, wrap, tr, true);
      if (commitList) addArchiveButton(doc, wrap, tr);
    }
    markDueDates(doc);
    placeToggle(doc);
    placeBatchArchiveBtn(doc);
    placeOdisGuide(doc);
    if (commitList) {
      maybeReopenAfterExpand(doc);
      checkBatchFollowup(doc);
    }
  }

  // ---------- B. 「電子檔(文號)」視窗 ----------
  function decorateEattPage(doc) {
    if (doc.getElementById('gw-bar')) return;
    const { gov, items } = parseEattDoc(doc);
    if (!items.length) return;
    const bar = doc.createElement('div');
    bar.id = 'gw-bar';
    bar.className = 'gw-bar';
    const label = doc.createElement('strong');
    label.textContent = `公文自動填入：本文＋附件共 ${items.length} 個檔案`;
    bar.appendChild(label);
    const docNo = (doc.title.match(/\((\d+)\)/) || [])[1] || '';
    bar.appendChild(makeButtons(doc, async () => ({ meta: { docNo, subject: '', date: '', agency: '' }, gov, items })));
    doc.body.insertBefore(bar, doc.body.firstChild);
  }

  function init() {
    injectStyle(document);
    document.addEventListener('click', () => {
      closeSignMenu();
      const mm = document.querySelector('.gw-more-menu');
      if (mm) mm.remove();
    });
    // 公文製作視窗填完後，把結果寫回清單那一列
    try {
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area !== 'local') return;
        // 編輯視窗按下核對過的歸檔確定後立刻關閉／跳轉空白頁：主動喚醒批次清單檢查續送
        if (ch.archiveSubmitted && ch.archiveSubmitted.newValue && ch.archiveSubmitted.newValue.closed && isCommitList()) {
          setTimeout(() => tickArchiveBatch(document), 1200);
        }
        const r = (ch.lastSign && ch.lastSign.newValue) || (ch.lastArchive && ch.lastArchive.newValue);
        if (!r) return;
        // 歸檔成功：若正在跑批次歸檔，立刻推進下一件（不苦等 location.reload）；單筆歸檔才自動重整清單
        if (ch.lastArchive && isCommitList()) {
          chrome.storage.local.get(BATCH_KEY, (br) => {
            const batchActive = !!(br && br[BATCH_KEY] && br[BATCH_KEY].active);
            if (batchActive) {
              // 等上一個編輯視窗在 2.2 秒安全關閉完成後再啟動下一件，避免關窗計時器誤關新開視窗
              setTimeout(() => tickArchiveBatch(document), 2800);
            } else if (r.ok) {
              setTimeout(() => refreshCommitList(), 2500);
            }
          });
        }
        // 簽辦已自動傳送：主辦公文清單重新整理，那一列會消失
        if (ch.lastSign && r.ok && r.sent && !isCommitList() && /USER_LIST_WORK\.aspx/i.test(location.pathname)) setTimeout(() => location.reload(), 3500);
        for (const w of document.querySelectorAll('td > .gw-btns')) {
          const tr = w.closest('tr');
          if (tr && rowMeta(tr).docNo === r.docNo) { const m = w.querySelector('.gw-msg'); if (m) m.textContent = r.msg; }
        }
      });
    } catch (e) { /* ignore */ }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSignMenu(true);
        const mm = document.querySelector('.gw-more-menu');
        if (mm) mm.remove();
        // 有自己關閉流程的視窗（data-gw-esc）改按它的 ✕，讓它中止背景讀取並釋放焦點鎖定
        [...document.querySelectorAll('.gw-modal-back[data-gw-esc="1"]')].forEach((el) => {
          const x = el.querySelector('.gw-modal-x');
          if (x) x.click();
          if (el.isConnected) el.remove();
        });
        for (const id of ['gw-email-modal', 'gw-batch-modal']) {
          const el = document.getElementById(id);
          if (!el) continue;
          const x = el.querySelector('.gw-modal-x');
          if (x) x.click(); else el.remove();
        }
      }
    });
    // 點選單以外的地方也關閉（選單自己擋掉 mousedown，所以這裡只會收到外面的點擊）
    document.addEventListener('mousedown', (e) => {
      if (signMenu && !signMenu.contains(e.target)) closeSignMenu();
      const mm = document.querySelector('.gw-more-menu');
      if (mm && !mm.contains(e.target) && !(e.target && e.target.closest && e.target.closest('.gw-btn.more'))) mm.remove();
    });
    if (location.pathname.toUpperCase().includes('USER_SHOW_EATTFILE')) decorateEattPage(document);
    handleArchiveConfirm();
    decorateList(document);
    // 全部常數與函式都已初始化後才檢查剛重整完的歸檔／傳送成功橫幅，避免 TDZ
    try {
      chrome.storage.local.get(['lastArchive', 'lastSign', BATCH_FOLLOWUP_KEY], (r) => {
        if (!r) return;
        const hasFollowup = !!(r[BATCH_FOLLOWUP_KEY] && Date.now() - Number(r[BATCH_FOLLOWUP_KEY].ts || 0) <= BATCH_FOLLOWUP_MAX_AGE);
        if (isCommitList() && (hasFollowup || document.querySelector('#gw-odis-done.followup'))) return;
        if (isCommitList() && r.lastArchive && r.lastArchive.ok) showDoneBanner(r.lastArchive);
        else if (!isCommitList() && r.lastSign && r.lastSign.ok && r.lastSign.sent) showDoneBanner(r.lastSign);
      });
      if (isCommitList()) tickArchiveBatch(document);
      if (AD && AD.onInit) AD.onInit(document, { showDoneBanner, trapFocus, rowMeta, cleanCellText });
    } catch (e) { /* ignore */ }
    // 清單換頁、切換分頁時 ASP.NET 可能只局部更新，持續補上按鈕。
    // 分頁「選取中」只改 class（不增減元素），也要監看，不然晚一步選好主辦分頁時不會補簽辦按鈕（2026-11-09 實際遇到）
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; decorateList(document); }, 60); // 不用 requestAnimationFrame：背景分頁、隱藏框架裡不會執行
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);
})();
