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
  const isKaohsiung = () => /(^|\.)kcg\.gov\.tw$/i.test(location.hostname || '');
  const KCG_QUERY = '/tdym/rest/tbkn/aosda006fs07/query';
  const KCG_DOWNLOAD = '/tdym/rest/downloadFileSimple';

  function parseKcgRowObj(tr) {
    try {
      const inp = tr && tr.querySelector('input[name="gbDocflowObj"]');
      if (!inp || !inp.value) return null;
      return JSON.parse(inp.value);
    } catch (e) {
      return null;
    }
  }

  async function fetchKcgAttachments(obj) {
    const qs = `?gbDocFlowId=${encodeURIComponent(obj.id || '')}&doDeptno=${encodeURIComponent(obj.doDeptno || '')}&doSno=${encodeURIComponent(obj.doSno || '')}&odef01Id=&isClosed=&meetNo=&defaultTab=12`;
    const r = await fetch(KCG_QUERY + qs, {
      credentials: 'include',
      headers: {
        accept: 'application/json, text/javascript, */*; q=0.01',
        'x-requested-with': 'XMLHttpRequest',
      },
    });
    if (!r.ok) throw new Error('公文系統回應 ' + r.status + '（可能已登出）');
    const json = await r.json();
    if (!json || json.success === false) throw new Error((json && json.message) || '公文詳情讀取失敗');
    const data = json.data || {};
    const atts = Array.isArray(data.attachments) ? data.attachments : [];
    const items = atts
      .filter((a) => a && a.fileNo)
      .map((a) => ({
        fileNo: a.fileNo,
        serverId: a.serverId || '',
        name: String(a.attchName || a.fileName || '公文檔案.pdf').trim(),
        isMain: /本文/.test(String(a.fileName || '')) || (!a.attchNo && /\.pdf$/i.test(String(a.attchName || ''))),
      }));
    if (!items.length && data.pdfPath) {
      return [{ fileNo: data.pdfPath, serverId: '', name: `${obj.doSno || 'gongwen'}.pdf`, isMain: true }];
    }
    return items;
  }

  async function downloadKcgFiles(items, onProgress) {
    if (!items.length) throw new Error('這份公文沒有電子檔（可能是紙本公文）');
    const files = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      onProgress && onProgress(`下載 ${i + 1}/${items.length}`);
      const url = `${KCG_DOWNLOAD}?fileNo=${encodeURIComponent(it.fileNo)}${it.serverId ? '&serverId=' + encodeURIComponent(it.serverId) : ''}`;
      const r = await fetch(url, { credentials: 'include' });
      if (!r.ok) throw new Error(`下載「${it.name}」失敗（${r.status}）`);
      const buf = await r.arrayBuffer();
      if (!buf.byteLength) throw new Error(`「${it.name}」是空檔案`);
      files.push({ name: it.name, type: mimeOf(it.name), size: buf.byteLength, b64: toBase64(buf), isMain: !!it.isMain });
    }
    return files;
  }

  // ---------- 小工具 ----------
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
    if (gov === '__KCG__') return downloadKcgFiles(items, onProgress);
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
      .gw-modal-back { position: fixed; inset: 0; z-index: 2147483050; background: rgba(15, 23, 42, .48); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .gw-modal { width: min(680px, 100%); max-height: 88vh; overflow: hidden; display: flex; flex-direction: column; background: #fff; color: #1e293b; border-radius: 12px; box-shadow: 0 18px 46px rgba(0,0,0,.35); font: 14px/1.55 "Microsoft JhengHei", sans-serif; text-align: left; }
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
      .gw-btn.kcg-note-btn { background: #fff; color: #1d4ed8; border-color: #1d4ed8; }
      .gw-btn.kcg-note-btn:hover { background: #eff6ff; }
      .gw-kcg-close-warn { margin: 0 0 10px; padding: 10px 14px; background: #fef3c7; border: 2px solid #d97706; border-radius: 8px;
        font: 13.5px/1.5 "Microsoft JhengHei", sans-serif; color: #78350f; text-align: left; }
      .gw-signmenu { position: absolute; z-index: 2147483000; width: 290px; max-height: min(78vh, calc(100vh - 28px)); overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box;
        background: #fff; border: 2px solid #8a4b08; border-radius: 8px;
        box-shadow: 0 6px 20px rgba(0,0,0,.3); padding: 8px; font: 14px/1.5 "Microsoft JhengHei", sans-serif; color: #1c2a21; text-align: left; }
      .gw-sm-h { font-weight: bold; margin: 0 22px 6px 0; }
      .gw-sm-auto { display: block; font-size: 13px; margin: 0 0 6px; color: #8e1f14; font-weight: bold; }
      .gw-sm-cls { display: flex; gap: 10px; flex-wrap: wrap; font-size: 13px; margin: 0 0 6px; }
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
      .gw-odis-done button { font: inherit; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 2px 10px; cursor: pointer;
        border: 1px solid #15803d; background: #fff; color: #15803d; }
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
      .gw-due-pill.near { background: #fef9c3; color: #854d0e; border: 1px solid #fde047; }`;
    (doc.head || doc.documentElement).appendChild(st);
  }

  function makeButtons(doc, getJob) {
    const wrap = doc.createElement('span');
    wrap.className = 'gw-btns';
    const post = doc.createElement('button');
    post.type = 'button';
    post.className = 'gw-btn post';
    post.textContent = '📤 送校網';
    post.title = isKaohsiung()
      ? '取得本文與附件，打開高雄市 SWeb 校網管理系統並自動帶入新增公告'
      : '取得本文與附件，打開校網新增公告並自動帶入';
    const save = doc.createElement('button');
    save.type = 'button';
    save.className = 'gw-btn save';
    save.textContent = '📥 存檔';
    save.title = '把本文與附件存到「下載／公文」資料夾，依年月與文號整理';
    const emailBtn = doc.createElement('button');
    emailBtn.type = 'button';
    emailBtn.className = 'gw-btn email';
    emailBtn.textContent = '✉ 轉寄';
    emailBtn.title = isKaohsiung()
      ? '純本機讀取本文與附件：複製無障礙校網 HTML、轉寄 Email、加入 Google 日曆'
      : '純本機讀取本文與附件（不亂存下載夾），整理成 Email 草稿方便轉寄同仁';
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
        setMsg(action === 'post'
          ? `✓ 已送出 ${files.length} 個檔案${res.saved ? '，並存檔' : ''}`
          : `✓ 已存 ${res.saved} 個檔案到下載／公文`);
      } catch (err) {
        if (isCtxInvalid(err)) {
          showReloadCard(doc);
          setMsg('⚠ 外掛剛更新，請按上方「立即重新整理」');
          return;
        }
        console.error('[公文自動填入]', err);
        setMsg('✗ ' + (err && err.message ? err.message : err));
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
    // 擋掉 mousedown/mouseup 冒泡，避免表格列的選取或選單被觸發
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) wrap.addEventListener(ev, (e) => e.stopPropagation());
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
    try { return (chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || ''; } catch (e) { return ''; }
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
    bar.innerHTML = `<div>🎉 <b>「公文自動填入小幫手」已成功更新至最新版 v${ver}！</b><br><span style="font-size:12.5px">近期亮點：窄螢幕「▤ 精簡模式」、決行「🗄 批次歸檔核對」、純本機「✉ 轉寄 Email」（含常用群組＆複製無障礙 HTML）、本月省時小統計。</span></div>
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
    if (!info || !info.ok || !info.ts || !document.body || document.getElementById('gw-odis-done')) return;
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
    txt.textContent = `✓ ${info.docNo ? '文號 ' + info.docNo + '：' : ''}${String(info.msg || '').replace(/^✓\s*/, '')}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '知道了 ✕';
    btn.addEventListener('click', (e) => { e.stopPropagation(); bar.remove(); });
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.append(txt, btn);
    document.body.insertBefore(bar, document.body.firstChild);
    setTimeout(() => { if (bar.isConnected) bar.remove(); }, 8000);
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
    bar.innerHTML = `<div><b>👋 公文自動填入已就緒！</b>每列文號下方按鈕：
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
    if (isKaohsiung()) {
      const obj = parseKcgRowObj(tr) || {};
      const docNo = cleanCellText(tr.querySelector('td[data-th="公文文號"]')) || String(obj.doSno || '');
      const subjP = tr.querySelector('td[data-th="主旨摘要"] p[title]');
      const subject = (subjP && subjP.getAttribute('title')) || cleanCellText(tr.querySelector('td[data-th="主旨摘要"]')) || '';
      const dateRaw = cleanCellText(tr.querySelector('td[data-th="收文時間"]')) || cleanCellText(tr.querySelector('td[data-th="送件時間"]')) || tr.innerText || '';
      const date = (dateRaw.match(/\d{2,3}\/\d{1,2}\/\d{1,2}/) || [])[0] || '';
      const agency = cleanCellText(tr.querySelector('td[data-th="來文機關"]')) || '';
      return { docNo: docNo.trim(), subject: subject.replace(/\s+/g, ''), date, agency: agency.trim(), source: 'kcg' };
    }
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
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const groups = Array.isArray(globalThis.GW_EMAIL_GROUPS) ? globalThis.GW_EMAIL_GROUPS : [];
    const back = doc.createElement('div');
    back.id = 'gw-email-modal';
    back.className = 'gw-modal-back';
    const selected = renamedFiles.map((f, i) => ({ ...f, idx: i, include: !f.isMain }));
    const spdBadge = draft.speedPrefix ? `<span class="gw-spd-badge">${esc(draft.speedPrefix)}</span>` : '';
    back.innerHTML = `<div class="gw-modal" role="dialog" aria-modal="true" aria-label="純本機一鍵轉寄 Email">
      <div class="gw-modal-h email"><span>✉ 轉寄公文 Email 草稿（純本機・零 AI）</span><button type="button" class="gw-modal-x" aria-label="關閉">✕</button></div>
      <div class="gw-modal-b">
        <div style="font-size:13px;color:#0f766e;margin-bottom:6px;">${spdBadge}附件已於記憶體整理完成，不會自動塞滿下載資料夾（要夾檔時點下方「⬇ 存所選附件」）。</div>
        ${draft.skipped && draft.skipped.length ? `<div style="font-size:12.5px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:5px 8px;margin-bottom:8px;">已自動略過干擾檔：${esc(draft.skipped.join('、'))}</div>` : ''}
        <label style="font-weight:700;font-size:13px;">收件人（選填，可點群組一鍵帶入）</label>
        <input type="text" class="gw-email-field" id="gw-em-to" placeholder="例：a@school.tyc.edu.tw, b@school.tyc.edu.tw">
        ${groups.length ? `<div class="gw-grp-chips">${groups.map((g, gi) => `<button type="button" class="gw-grp-chip" data-gi="${gi}">＋ ${esc(g.name)}</button>`).join('')}</div>` : ''}
        <label style="font-weight:700;font-size:13px;">信件主旨</label>
        <input type="text" class="gw-email-field" id="gw-em-subj" value="${esc(draft.subject)}">
        <label style="font-weight:700;font-size:13px;">信件內文預覽（已去頭尾整理好）</label>
        <div class="gw-email-preview">${esc(draft.plainBody)}</div>
        <div style="font-weight:700;font-size:13px;margin:10px 0 6px;">隨信附件（勾選後可一鍵存檔拖進信箱）</div>
        <div id="gw-em-atts">${selected.map((f) => `<label class="gw-email-att"><input type="checkbox" data-i="${f.idx}" ${f.include ? 'checked' : ''}><span style="flex:1">${esc(f.name)}${f.isMain ? '（本文）' : ''}</span><span style="color:#64748b">${sizeText(f.size)}</span></label>`).join('')}</div>
        <div id="gw-em-status" style="font-size:12.5px;color:#0f766e;margin-top:6px;"></div>
      </div>
      <div class="gw-modal-f">
        <button type="button" class="gw-mbtn" id="gw-em-save">⬇ 存所選附件</button>
        ${draft.calendar && draft.calendar.url ? `<button type="button" class="gw-mbtn" id="gw-em-cal" title="加入 Google 日曆（${esc(draft.calendar.dateLabel || '')}）">📅 加入日曆</button>` : ''}
        <button type="button" class="gw-mbtn" id="gw-em-copyid" title="複製「文號｜主旨」，方便貼到 Google 表單或核銷單">📋 複製文號＋主旨</button>
        <button type="button" class="gw-mbtn" id="gw-em-a11y" title="複製符合 AA/AAA 無障礙規範的 HTML 原始碼，非 XOOPS 學校也能貼去公告">&lt;/&gt; 複製無障礙 HTML</button>
        <button type="button" class="gw-mbtn" id="gw-em-copy">📋 複製內文</button>
        <button type="button" class="gw-mbtn" id="gw-em-mailto">預設信箱開啟</button>
        <button type="button" class="gw-mbtn pri email" id="gw-em-gmail">開啟 Gmail 寫信</button>
      </div>
    </div>`;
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
        status.textContent = `✓ 已存 ${r.saved} 份附件到「下載／${r.folder}」，可直接拖進寫信視窗！`;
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

  // ---------- 決行公文：批次一鍵歸檔（含主管批示核對、預設全不勾選、可暫停續送） ----------
  const BATCH_KEY = 'archiveBatch';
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
  function noteBadgeInfo(note) {
    if (/如擬/.test(note)) return { cls: 'good', label: note };
    if (/^(悉|閱|准|可|照辦|依擬)/.test(note)) return { cls: 'warn', label: note };
    if (note) return { cls: 'warn', label: note.slice(0, 16) };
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
      const ci = isKaohsiung() ? -1 : (colIndex(tr, /^限辦日期$/) >= 0 ? colIndex(tr, /^限辦日期$/) : colIndex(tr, /限辦日期|辦理期限/));
      const td = isKaohsiung() ? tr.querySelector('td[data-th="限辦日期"]') : (ci >= 0 ? tr.cells[ci] : null);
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
      const ci = isKaohsiung() ? -1 : (colIndex(tr, /^限辦日期$/) >= 0 ? colIndex(tr, /^限辦日期$/) : colIndex(tr, /限辦日期|辦理期限/));
      const dueTd = isKaohsiung() ? tr.querySelector('td[data-th="限辦日期"]') : (ci >= 0 ? tr.cells[ci] : null);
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
  async function startArchiveItem(item, doc) {
    const b = item.tr && item.tr.querySelector('.gw-btn.archive');
    if (b) { b.disabled = true; b.textContent = '🗄 歸檔中…'; }
    const msg = item.tr && item.tr.querySelector('.gw-msg');
    if (msg) msg.textContent = `🗄 ${item.docNo} 批次歸檔中…`;
    await chrome.storage.local.set({ pendingArchive: { docNo: item.docNo, ts: Date.now() } });
    item.send.click();
  }
  async function stopArchiveBatch(doc) {
    await chrome.storage.local.remove(BATCH_KEY);
    const bar = doc.getElementById('gw-batch-bar');
    if (bar) bar.remove();
  }
  function renderBatchBar(doc, state) {
    let bar = doc.getElementById('gw-batch-bar');
    if (!state || !state.active) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = doc.createElement('div');
      bar.id = 'gw-batch-bar';
      doc.body.insertBefore(bar, doc.body.firstChild);
    }
    bar.className = 'gw-batch-bar' + (state.paused ? ' paused' : '');
    const doneN = (state.done || []).length;
    const total = doneN + (state.queue || []).length;
    const msg = state.paused
      ? `⏸ 批次歸檔已暫停（已完成 ${doneN}/${total} 件）${state.reason ? '：' + state.reason : ''}`
      : `🗄 批次歸檔進行中：已完成 ${doneN}/${total} 件${state.current ? '，正在處理 ' + state.current : ''}`;
    bar.innerHTML = `<div><b>${msg}</b></div><div style="display:flex;gap:6px;">
      <button type="button" class="gw-mbtn pri" id="gw-bb-resume">${state.paused ? '已完成，檢查並續送' : '▶ 檢查並續送'}</button>
      <button type="button" class="gw-mbtn danger" id="gw-bb-stop">停止批次</button>
    </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.querySelector('#gw-bb-stop').addEventListener('click', () => stopArchiveBatch(doc));
    const resume = bar.querySelector('#gw-bb-resume');
    if (resume) {
      resume.addEventListener('click', async () => {
        const next = { ...state, paused: false, reason: '', ts: Date.now() };
        await chrome.storage.local.set({ [BATCH_KEY]: next });
        tickArchiveBatch(doc);
      });
    }
  }
  let batchTicking = false;
  let batchPollTimer = 0;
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
      const r = await chrome.storage.local.get([BATCH_KEY, 'lastArchive']);
      const st = r && r[BATCH_KEY];
      if (!st || !st.active) { stopBatchPoll(); renderBatchBar(doc, null); return; }
      if (Date.now() - (st.ts || 0) > 30 * 60 * 1000) { stopBatchPoll(); await stopArchiveBatch(doc); return; }
      const cands = getArchiveCandidates(doc);
      // 若剛剛完成 current 那件（收到 lastArchive，或該筆已從決行清單消失超過 3.5 秒），更新進度並續送下一件
      const last = r && r.lastArchive;
      const lastMatched = !!(st.current && last && last.docNo === st.current && Number(last.ts) >= Number(st.stepTs || 0));
      const goneFromList = !!(st.current && !cands.some((c) => c.docNo === st.current) && (
        (last && last.ok && Number(last.ts) >= Number(st.stepTs || 0)) ||
        (Date.now() - Number(st.stepTs || 0) >= 3500)
      ));
      if (lastMatched || goneFromList) {
        if ((lastMatched && last.ok) || (!lastMatched && goneFromList)) {
          st.done = [...new Set([...(st.done || []), st.current])];
          st.queue = (st.queue || []).filter((q) => q.docNo !== st.current);
          st.current = '';
          st.paused = false;
          st.reason = '';
          st.ts = Date.now();
          await chrome.storage.local.set({ [BATCH_KEY]: st });
        } else {
          stopBatchPoll();
          st.paused = true;
          st.reason = `文號 ${st.current} 未完成（請手動確認憑證視窗或該件狀態）`;
          st.ts = Date.now();
          await chrome.storage.local.set({ [BATCH_KEY]: st });
          renderBatchBar(doc, st);
          return;
        }
      }
      if (!st.queue || !st.queue.length) {
        const n = (st.done || []).length;
        const skippedList = Array.isArray(st.skipped) ? st.skipped : [];
        stopBatchPoll();
        await stopArchiveBatch(doc);
        const tail = skippedList.length ? `（另略過／未完成 ${skippedList.length} 件：${skippedList.join('、')}）` : '';
        showDoneBanner({ ok: true, docNo: '', msg: `批次歸檔完成！共送出 ${n} 件存查公文${tail}`, ts: Date.now() });
        return;
      }
      renderBatchBar(doc, st);
      if (st.paused) { stopBatchPoll(); return; }
      if (st.current) { ensureBatchPoll(doc); return; }
      // 找下一件；若已不在畫面上（可能已手動送出）就自動標記略過繼續
      const next = st.queue[0];
      const hit = cands.find((c) => c.docNo === next.docNo);
      if (!hit) {
        st.skipped = [...new Set([...(st.skipped || []), next.docNo])];
        st.queue = st.queue.slice(1);
        st.ts = Date.now();
        await chrome.storage.local.set({ [BATCH_KEY]: st });
        setTimeout(() => tickArchiveBatch(doc), 300);
        return;
      }
      st.current = next.docNo;
      st.stepTs = Date.now();
      st.ts = Date.now();
      await chrome.storage.local.set({ [BATCH_KEY]: st });
      renderBatchBar(doc, st);
      ensureBatchPoll(doc);
      setTimeout(() => startArchiveItem(hit, doc), 1200);
    } catch (e) { /* ignore */ } finally { batchTicking = false; }
  }
  function openBatchArchiveModal(doc) {
    const prev = doc.getElementById('gw-batch-modal');
    if (prev) prev.remove();
    const cands = getArchiveCandidates(doc);
    if (!cands.length) return;
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const back = doc.createElement('div');
    back.id = 'gw-batch-modal';
    back.className = 'gw-modal-back';
    const hasAnyNote = cands.some((c) => !!(c.note || '').trim());
    const hasRuNi = cands.some((c) => /如擬/.test(c.note || ''));
    const introHtml = hasAnyNote
      ? `為確保安全，下方名單<b>預設全部不勾選</b>！請核對主管批示（<span class="gw-note-pill good">如擬</span> 綠標、<span class="gw-note-pill warn">悉／閱</span> 黃標）後再勾選要歸檔的公文。系統會逐件依序送出，遇憑證視窗會自動暫停等您確認。`
      : `為確保安全，下方名單<b>預設全部不勾選</b>！本頁清單未顯示主管批示欄，請直接核對主旨與決行時間後再勾選或按「全選」。系統會逐件依序送出，遇憑證視窗會自動暫停等您確認。`;
    const onlyOkTitle = hasRuNi
      ? '只勾選批示含「如擬」的可見公文'
      : (hasAnyNote ? '本頁沒有批示含「如擬」的公文' : '本頁清單未顯示批示欄，請核對主旨後勾選或按「全選」');
    back.innerHTML = `<div class="gw-modal" role="dialog" aria-modal="true" aria-label="決行存查批次歸檔核對">
      <div class="gw-modal-h"><span>🗄 決行存查・批次歸檔核對（共 ${cands.length} 件）</span><button type="button" class="gw-modal-x" aria-label="關閉">✕</button></div>
      <div class="gw-modal-b">
        <p style="margin:0 0 10px;font-size:13px;color:#334155;">${introHtml}</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">
          <input type="text" id="gw-bm-search" placeholder="🔍 篩選文號／主旨／機關／時間…" style="flex:1;min-width:160px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-size:13px;">
          <button type="button" class="gw-mbtn" id="gw-bm-all" title="勾選目前顯示的所有公文">全選</button>
          <button type="button" class="gw-mbtn" id="gw-bm-only-ok" ${hasRuNi ? '' : 'disabled'} title="${esc(onlyOkTitle)}">只勾「如擬」</button>
          <button type="button" class="gw-mbtn" id="gw-bm-none" title="取消勾選所有公文">取消全選</button>
        </div>
        <div id="gw-bm-list">${cands.map((c, i) => {
          const b = noteBadgeInfo(c.note);
          const dateLabel = c.commitDate ? `決行 ${c.commitDate}` : (c.date || '');
          const metaText = [c.agency, dateLabel].filter(Boolean).join('｜');
          const hay = [c.docNo, c.subject, c.agency, c.note, c.commitDate || c.date].join(' ').toLowerCase();
          return `<label class="gw-batch-row" data-hay="${esc(hay)}">
            <input type="checkbox" data-i="${i}" data-note="${esc(c.note)}">
            <div class="gw-batch-info">
              <div class="gw-batch-subj">${esc(c.docNo)}　${esc(c.subject || '（無主旨）')}<span class="gw-note-pill ${b.cls}">${esc(b.label)}</span></div>
              ${metaText ? `<div class="gw-batch-meta">${esc(metaText)}</div>` : ''}
            </div>
          </label>`;
        }).join('')}</div>
      </div>
      <div class="gw-modal-f">
        <span id="gw-bm-count" style="margin-right:auto;font-size:13px;color:#475569;">已選 0 / ${cands.length} 件</span>
        <button type="button" class="gw-mbtn" id="gw-bm-cancel">取消</button>
        <button type="button" class="gw-mbtn pri" id="gw-bm-go" disabled>開始批次歸檔</button>
      </div>
    </div>`;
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
        if (row && row.style.display !== 'none') cb.checked = /如擬/.test(cb.dataset.note || '');
      });
      refresh();
    });
    back.querySelector('#gw-bm-none').addEventListener('click', () => {
      boxes.forEach((cb) => { cb.checked = false; });
      refresh();
    });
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
      await chrome.storage.local.set({ [BATCH_KEY]: { active: true, paused: false, queue, done: [], current: '', reason: '', ts: Date.now(), stepTs: 0 } });
      tickArchiveBatch(doc);
    });
    doc.body.appendChild(back);
    releaseFocus = trapFocus(back, doc.querySelector('.gw-btn.batch-archive'));
  }
  // ---------- 高雄市「待歸檔」清單：單筆兩段式歸檔與批次歸檔核對（預設全不勾選） ----------
  function findKcgArchiveSubmitBtn(doc) {
    return [...doc.querySelectorAll('button, input[type="button"], input[type="submit"]')].find((el) => {
      const oc = el.getAttribute('onclick') || '';
      const label = (el.textContent || el.value || '').trim();
      return /AOSDA062F_s69|subActionName["']?\s*:\s*["']?送歸檔/.test(oc) || label === '送歸檔';
    }) || null;
  }

  function setKcgRowChecked(tr, want) {
    const cb = tr && tr.querySelector('input[type="checkbox"][name="ids"]');
    if (!cb) return false;
    const target = !!want;
    if (!!cb.checked === target) return true;
    const helper = tr.querySelector('.iCheck-helper');
    if (helper) helper.click();
    if (!!cb.checked !== target) {
      cb.checked = target;
      const box = cb.closest('.icheckbox_minimal-orange');
      if (box) box.classList.toggle('checked', target);
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return !!cb.checked === target;
  }

  function getKcgArchiveCandidates(doc) {
    const out = [];
    for (const inp of doc.querySelectorAll('input[name="gbDocflowObj"]')) {
      const tr = inp.closest('tr');
      if (!tr || !tr.querySelector('input[type="checkbox"][name="ids"]')) continue;
      const mt = rowMeta(tr);
      const statusTd = tr.querySelector('td[data-th="狀態"]');
      const warnEl = statusTd && statusTd.querySelector('.unsignTooltip-text');
      const doSnoSpan = tr.querySelector('#doSnoSpan');
      const doSnoTitle = (doSnoSpan && doSnoSpan.getAttribute('title')) || '';
      const warn = (warnEl && warnEl.textContent.trim()) || (/未補簽/.test(doSnoTitle) ? doSnoTitle.trim() : '');
      let statusText = '待歸檔';
      if (statusTd) {
        const clone = statusTd.cloneNode(true);
        clone.querySelectorAll('.unsignTooltip-text').forEach((n) => n.remove());
        const t = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) statusText = t;
      }
      const sendTime = cleanCellText(tr.querySelector('td[data-th="送件時間"]'));
      out.push({
        tr,
        docNo: mt.docNo,
        subject: mt.subject,
        agency: mt.agency,
        date: mt.date,
        commitDate: sendTime || mt.date,
        statusText,
        warn,
      });
    }
    return out;
  }

  function submitKcgArchiveSelection(doc, selectedTrs) {
    const submitBtn = findKcgArchiveSubmitBtn(doc);
    if (!submitBtn) return false;
    const picked = new Set(selectedTrs);
    for (const cb of doc.querySelectorAll('input[type="checkbox"][name="ids"]')) {
      const tr = cb.closest('tr');
      if (tr) setKcgRowChecked(tr, picked.has(tr));
    }
    submitBtn.click();
    return true;
  }

  function addKcgArchiveButton(doc, wrap, tr) {
    if (wrap.querySelector('.gw-btn.archive') || !tr.querySelector('input[type="checkbox"][name="ids"]')) return;
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn archive';
    b.textContent = '🗄 歸檔';
    b.title = '安全兩段式：點兩下才會勾選這件並按高雄公文系統的「送歸檔」';
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) b.addEventListener(ev, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const msg = wrap.querySelector('.gw-msg');
      const armedAt = Number(b.dataset.armed || 0);
      if (!armedAt || Date.now() - armedAt > 6000) {
        b.dataset.armed = String(Date.now());
        const statusTd = tr.querySelector('td[data-th="狀態"]');
        const warnEl = statusTd && statusTd.querySelector('.unsignTooltip-text');
        const doSnoSpan = tr.querySelector('#doSnoSpan');
        const doSnoTitle = (doSnoSpan && doSnoSpan.getAttribute('title')) || '';
        const warn = (warnEl && warnEl.textContent.trim()) || (/未補簽/.test(doSnoTitle) ? doSnoTitle.trim() : '');
        if (msg) msg.textContent = `再按一次確認送歸檔${warn ? `（⚠ ${warn}）` : ''}`;
        return;
      }
      delete b.dataset.armed;
      const ok = submitKcgArchiveSelection(doc, [tr]);
      if (msg) msg.textContent = ok ? '✓ 已勾選並觸發「送歸檔」' : '✗ 找不到系統的「送歸檔」按鈕';
    });
    wrap.insertBefore(b, wrap.querySelector('.gw-msg'));
  }

  function openKcgBatchArchiveModal(doc) {
    const cands = getKcgArchiveCandidates(doc);
    const submitBtn = findKcgArchiveSubmitBtn(doc);
    if (!cands.length || !submitBtn) return;
    const old = doc.getElementById('gw-batch-modal');
    if (old) old.remove();
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const back = doc.createElement('div');
    back.id = 'gw-batch-modal';
    back.className = 'gw-modal-back';
    const hasWarn = cands.some((c) => !!c.warn);
    back.innerHTML = `<div class="gw-modal" role="dialog" aria-modal="true" aria-label="待歸檔公文批次歸檔核對">
      <div class="gw-modal-h"><span>🗄 待歸檔・批次歸檔核對（共 ${cands.length} 件）</span><button type="button" class="gw-modal-x" aria-label="關閉">✕</button></div>
      <div class="gw-modal-b">
        <div class="gw-batch-tip">為確保安全，下方名單<b>預設全部不勾選</b>！請核對主旨、送件時間${hasWarn ? '與<b>未補簽提示</b>' : ''}後再勾選，按下「送歸檔」會幫您同步勾選系統核取方塊並點擊高雄公文系統的「送歸檔」。</div>
        <div class="gw-batch-tools">
          <input type="search" id="gw-bm-search" class="gw-batch-search" placeholder="篩選文號、主旨、機關或狀態…" aria-label="篩選待歸檔清單">
          <button type="button" class="gw-mbtn" id="gw-bm-all">全選（可見）</button>
          <button type="button" class="gw-mbtn" id="gw-bm-none">取消全選</button>
        </div>
        <div id="gw-bm-list">${cands.map((c, i) => {
          const pillCls = c.warn ? 'warn' : 'good';
          const pillLabel = c.warn ? `⚠ ${c.warn}` : c.statusText;
          const metaText = [c.agency, c.commitDate ? `送件 ${c.commitDate}` : ''].filter(Boolean).join('｜');
          const hay = [c.docNo, c.subject, c.agency, c.statusText, c.warn, c.commitDate].join(' ').toLowerCase();
          return `<label class="gw-batch-row" data-hay="${esc(hay)}">
            <input type="checkbox" data-i="${i}">
            <div class="gw-batch-info">
              <div class="gw-batch-subj">${esc(c.docNo)}　${esc(c.subject || '（無主旨）')}<span class="gw-note-pill ${pillCls}">${esc(pillLabel)}</span></div>
              ${metaText ? `<div class="gw-batch-meta">${esc(metaText)}</div>` : ''}
            </div>
          </label>`;
        }).join('')}</div>
      </div>
      <div class="gw-modal-f">
        <span id="gw-bm-count" style="margin-right:auto;font-size:13px;color:#475569;">已選 0 / ${cands.length} 件</span>
        <button type="button" class="gw-mbtn" id="gw-bm-cancel">取消</button>
        <button type="button" class="gw-mbtn pri" id="gw-bm-go" disabled>送歸檔</button>
      </div>
    </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    let releaseFocus = () => {};
    const close = () => { releaseFocus(); back.remove(); };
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
    const applyFilter = () => {
      const q = (searchIn.value || '').trim().toLowerCase();
      back.querySelectorAll('#gw-bm-list .gw-batch-row').forEach((row) => {
        row.style.display = (!q || (row.dataset.hay || '').includes(q)) ? '' : 'none';
      });
      refresh();
    };
    searchIn.addEventListener('input', applyFilter);
    boxes.forEach((cb) => cb.addEventListener('change', refresh));
    back.querySelector('#gw-bm-all').addEventListener('click', () => {
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (!row || row.style.display !== 'none') cb.checked = true;
      });
      refresh();
    });
    back.querySelector('#gw-bm-none').addEventListener('click', () => {
      boxes.forEach((cb) => { cb.checked = false; });
      refresh();
    });
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.querySelector('#gw-bm-cancel').addEventListener('click', close);
    go.addEventListener('click', () => {
      const selectedTrs = boxes.filter((cb) => cb.checked).map((cb) => cands[Number(cb.dataset.i)].tr);
      if (!selectedTrs.length) return;
      close();
      submitKcgArchiveSelection(doc, selectedTrs);
    });
    doc.body.appendChild(back);
    releaseFocus = trapFocus(back, doc.querySelector('.gw-btn.batch-archive'));
  }

  // ---------- 高雄市「待結案」清單：👁 主管批核意見檢視 ＋ 單筆／批次逐件存查（預設全不勾選、遇異常即暫停） ----------
  const KCG_CLOSE_BATCH_KEY = 'kcgCloseBatch';
  const KCG_CLOSE_MAX_AGE = 15 * 60 * 1000;
  const kcgApprovalCache = new Map();

  function findKcgCloseSubmitBtn(doc) {
    return [...doc.querySelectorAll('button, input[type="button"], input[type="submit"]')].find((el) => {
      const oc = el.getAttribute('onclick') || '';
      const label = (el.textContent || el.value || '').trim();
      return /AOSDA062F_s18|subActionName["']?\s*:\s*["']?存查/.test(oc) || label === '存查';
    }) || null;
  }

  function isKcgCloseList(doc) {
    return isKaohsiung() && !!findKcgCloseSubmitBtn(doc);
  }

  function getKcgCloseCandidates(doc) {
    const out = [];
    for (const inp of doc.querySelectorAll('input[name="gbDocflowObj"]')) {
      const tr = inp.closest('tr');
      if (!tr || !tr.querySelector('input[type="checkbox"][name="ids"]')) continue;
      const obj = parseKcgRowObj(tr);
      if (!obj || !obj.id) continue;
      const mt = rowMeta(tr);
      const statusTd = tr.querySelector('td[data-th="狀態"]');
      const warnEl = statusTd && statusTd.querySelector('.unsignTooltip-text');
      const doSnoSpan = tr.querySelector('#doSnoSpan');
      const doSnoTitle = (doSnoSpan && doSnoSpan.getAttribute('title')) || '';
      const warn = (warnEl && warnEl.textContent.trim()) || (/未補簽/.test(doSnoTitle) ? doSnoTitle.trim() : '');
      let statusText = '待結案';
      if (statusTd) {
        const clone = statusTd.cloneNode(true);
        clone.querySelectorAll('.unsignTooltip-text').forEach((n) => n.remove());
        const t = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) statusText = t;
      }
      const sendTime = cleanCellText(tr.querySelector('td[data-th="送件時間"]'));
      out.push({
        tr,
        obj,
        docNo: mt.docNo || obj.doSno || '',
        subject: mt.subject,
        agency: mt.agency,
        date: mt.date,
        commitDate: sendTime || mt.date,
        statusText,
        warn,
      });
    }
    return out;
  }

  function submitKcgCloseSelection(doc, selectedTrs) {
    const submitBtn = findKcgCloseSubmitBtn(doc);
    if (!submitBtn) return false;
    const picked = new Set(selectedTrs);
    for (const cb of doc.querySelectorAll('input[type="checkbox"][name="ids"]')) {
      const tr = cb.closest('tr');
      if (tr) setKcgRowChecked(tr, picked.has(tr));
    }
    submitBtn.click();
    return true;
  }

  function classifyKcgOpinion(opinion, decisionMeta) {
    const op = String(opinion || '').trim();
    if (op) {
      if (/如擬|同意|照辦|准|可/.test(op)) return { cls: 'good', label: op, isOk: true };
      return { cls: 'warn', label: op, isOk: false };
    }
    if (decisionMeta && /決行/.test(String(decisionMeta.actionName || ''))) {
      return { cls: 'none', label: '已決行（無批註字）', isOk: false };
    }
    return { cls: 'none', label: '無批核意見', isOk: false };
  }

  function extractKcgOpinionsFromDoc(idoc) {
    const items = [...idoc.querySelectorAll('#listSuggest .x-innerhtml')];
    const populated = items.filter((el) => !!el.querySelector('.version-user, .version-card') || (el.textContent || '').trim().length > 0);
    if (!populated.length) return { found: false, opinions: [] };
    const opinions = [];
    for (const el of populated) {
      const blueDivs = [...el.querySelectorAll('div')].filter((div) => {
        const st = (div.getAttribute('style') || '').toLowerCase().replace(/\s+/g, '');
        return st.includes('color:blue') || st.includes('color:#00f') || st.includes('color:#0000ff') || st.includes('color:rgb(0,0,255)');
      });
      let pickedAny = false;
      for (const bd of blueDivs) {
        const txt = (bd.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) { opinions.push(txt); pickedAny = true; }
      }
      if (!pickedAny) {
        const fallbackDivs = [...el.children].filter((child) => child.tagName === 'DIV' && !child.querySelector('.version-user, .version-card'));
        for (const fd of fallbackDivs) {
          const txt = (fd.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt) opinions.push(txt);
        }
      }
    }
    return { found: true, opinions };
  }

  async function fetchKcgViewerOpinion(doc, obj) {
    if (!obj || !obj.doSno) return { opinions: [], found: false };
    const win = doc.defaultView || window;
    const iframe = doc.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.cssText = 'position:fixed;left:-9999px;top:0;width:960px;height:700px;opacity:0;pointer-events:none;border:0;';
    iframe.src = `/tdym/oa/index.html?app=check&doSno=${encodeURIComponent(obj.doSno || '')}&doDeptno=${encodeURIComponent(obj.doDeptno || '')}&dialogType=3&reload=N&epaper=Y`;
    doc.body.appendChild(iframe);
    try {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        try {
          const idoc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
          if (idoc && idoc.getElementById('listSuggest')) {
            const parsed = extractKcgOpinionsFromDoc(idoc);
            if (parsed.found) return parsed;
          }
        } catch (e) { /* 尚未載入完成 */ }
        await new Promise((r) => win.setTimeout(r, 150));
      }
      return { opinions: [], found: false };
    } finally {
      iframe.remove();
    }
  }

  async function fetchKcgApprovalInfo(obj, doc) {
    const key = String((obj && (obj.id || obj.doSno)) || '');
    if (key && kcgApprovalCache.has(key)) return kcgApprovalCache.get(key);
    const qs = `?gbDocFlowId=${encodeURIComponent((obj && obj.id) || '')}&doDeptno=${encodeURIComponent((obj && obj.doDeptno) || '')}&doSno=${encodeURIComponent((obj && obj.doSno) || '')}&odef01Id=&isClosed=&meetNo=&defaultTab=6`;
    const r = await fetch(KCG_QUERY + qs, {
      credentials: 'include',
      headers: {
        accept: 'application/json, text/javascript, */*; q=0.01',
        'x-requested-with': 'XMLHttpRequest',
      },
    });
    if (!r.ok) throw new Error('批核流程回應 ' + r.status);
    const json = await r.json();
    if (!json || json.success === false) throw new Error((json && json.message) || '批核流程讀取失敗');
    const flows = Array.isArray(json.data && json.data.gbOdflows) ? json.data.gbOdflows : [];
    let decisionMeta = null;
    for (let i = flows.length - 1; i >= 0; i--) {
      if (/決行/.test(String((flows[i] && flows[i].actionName) || ''))) {
        decisionMeta = flows[i];
        break;
      }
    }
    if (!decisionMeta && flows.length) decisionMeta = flows[flows.length - 1];
    let opinions = [];
    let viewerFound = false;
    let viewerError = '';
    try {
      const vp = await fetchKcgViewerOpinion(doc, obj);
      viewerFound = !!vp.found;
      opinions = vp.opinions || [];
    } catch (err) {
      viewerError = (err && err.message) || '意見欄讀取失敗';
    }
    const latestOpinion = opinions.length ? opinions[0] : '';
    const info = {
      docNo: (obj && obj.doSno) || '',
      opinions,
      opinion: latestOpinion,
      decisionMeta,
      flows,
      badge: classifyKcgOpinion(latestOpinion, decisionMeta),
      viewerError,
    };
    if (key && viewerFound) kcgApprovalCache.set(key, info);
    return info;
  }

  function openKcgApprovalModal(doc, meta, info, anchor) {
    const old = doc.getElementById('gw-kcg-approval-modal');
    if (old) old.remove();
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const back = doc.createElement('div');
    back.id = 'gw-kcg-approval-modal';
    back.className = 'gw-modal-back';
    const dm = info.decisionMeta;
    const opinionHtml = info.opinions && info.opinions.length
      ? info.opinions.map((op) => `<div style="padding:6px 10px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:8px;color:#1d4ed8;font-weight:700;margin-bottom:6px;">${esc(op)}</div>`).join('')
      : `<div style="color:#475569;font-size:13px;">${esc(info.viewerError || '（檢視頁未填寫文字批註）')}</div>`;
    const dmText = dm
      ? [dm.actionName, [dm.procDate, dm.procTime].filter(Boolean).join(' '), dm.jobName || dm.roleName, dm.empName].filter(Boolean).join('｜')
      : '';
    const flowsHtml = (info.flows || []).length
      ? info.flows.map((f) => {
          const line = [[f.procDate, f.procTime].filter(Boolean).join(' '), f.depName, f.jobName || f.roleName, f.empName, f.actionName].filter(Boolean).join('・');
          return `<div style="padding:4px 0;border-bottom:1px dashed #e2e8f0;font-size:12.5px;color:#334155;">${esc(line)}${f.remark ? `<div style="color:#64748b;margin-top:2px;">${esc(f.remark)}</div>` : ''}</div>`;
        }).join('')
      : '<div style="color:#64748b;font-size:12.5px;">（無流程明細）</div>';
    back.innerHTML = `<div class="gw-modal" role="dialog" aria-modal="true" aria-label="主管批核內容">
      <div class="gw-modal-h"><span>👁 批核內容・${esc(meta.docNo || info.docNo)}</span><button type="button" class="gw-modal-x" aria-label="關閉">✕</button></div>
      <div class="gw-modal-b">
        <div style="font-weight:700;margin-bottom:8px;color:#0f172a;">${esc(meta.subject || '（無主旨）')}<span class="gw-note-pill ${esc(info.badge.cls)}">${esc(info.badge.label)}</span></div>
        <div style="margin-bottom:10px;">
          <div style="font-size:13px;font-weight:700;color:#1e3a8a;margin-bottom:4px;">主管批核意見</div>
          ${opinionHtml}
        </div>
        ${dm ? `<div style="margin-bottom:10px;padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;">
          <div style="font-weight:700;color:#0f172a;">決行紀錄：${esc(dmText)}</div>
          ${dm.remark ? `<div style="color:#475569;margin-top:2px;">${esc(dm.remark)}</div>` : ''}
        </div>` : ''}
        <div>
          <div style="font-size:13px;font-weight:700;color:#334155;margin-bottom:4px;">簽核流程（共 ${(info.flows || []).length} 筆）</div>
          ${flowsHtml}
        </div>
      </div>
      <div class="gw-modal-f">
        <button type="button" class="gw-mbtn pri" id="gw-am-close">關閉</button>
      </div>
    </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    let releaseFocus = () => {};
    const close = () => { releaseFocus(); back.remove(); };
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.querySelector('#gw-am-close').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    doc.body.appendChild(back);
    releaseFocus = trapFocus(back, anchor);
  }

  function addKcgCloseButtons(doc, wrap, tr, obj) {
    if (!tr.querySelector('input[type="checkbox"][name="ids"]')) return;
    if (!wrap.querySelector('.gw-btn.kcg-note-btn')) {
      const nb = doc.createElement('button');
      nb.type = 'button';
      nb.className = 'gw-btn kcg-note-btn';
      nb.textContent = '👁 批核';
      nb.title = '讀取這件公文的主管批核意見與決行紀錄（純本機讀取，不改變公文狀態）';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) nb.addEventListener(ev, (e) => e.stopPropagation());
      nb.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const msg = wrap.querySelector('.gw-msg');
        nb.disabled = true;
        if (msg) msg.textContent = '讀取批核中…';
        try {
          const info = await fetchKcgApprovalInfo(obj, doc);
          if (msg) msg.textContent = `批核：${info.badge.label}`;
          openKcgApprovalModal(doc, rowMeta(tr), info, nb);
        } catch (err) {
          if (msg) msg.textContent = `✗ ${(err && err.message) || '讀取批核失敗'}`;
        } finally {
          nb.disabled = false;
        }
      });
      wrap.insertBefore(nb, wrap.querySelector('.gw-msg'));
    }
    if (!wrap.querySelector('.gw-btn.archive')) {
      const cb = doc.createElement('button');
      cb.type = 'button';
      cb.className = 'gw-btn archive';
      cb.textContent = '🗄 存查';
      cb.title = '安全兩段式：點兩下才會勾選這件並進入存查確認頁（單筆不自動送出）';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) cb.addEventListener(ev, (e) => e.stopPropagation());
      cb.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const msg = wrap.querySelector('.gw-msg');
        const armedAt = Number(cb.dataset.armed || 0);
        if (!armedAt || Date.now() - armedAt > 6000) {
          cb.dataset.armed = String(Date.now());
          const statusTd = tr.querySelector('td[data-th="狀態"]');
          const warnEl = statusTd && statusTd.querySelector('.unsignTooltip-text');
          const doSnoSpan = tr.querySelector('#doSnoSpan');
          const doSnoTitle = (doSnoSpan && doSnoSpan.getAttribute('title')) || '';
          const warn = (warnEl && warnEl.textContent.trim()) || (/未補簽/.test(doSnoTitle) ? doSnoTitle.trim() : '');
          if (msg) msg.textContent = `再按一次確認存查${warn ? `（⚠ ${warn}）` : ''}`;
          return;
        }
        delete cb.dataset.armed;
        const ok = submitKcgCloseSelection(doc, [tr]);
        if (msg) msg.textContent = ok ? '✓ 已勾選並前往「存查」確認頁' : '✗ 找不到系統的「存查」按鈕';
      });
      wrap.insertBefore(cb, wrap.querySelector('.gw-msg'));
    }
  }

  async function stopKcgCloseBatch(doc) {
    try { await chrome.storage.local.remove(KCG_CLOSE_BATCH_KEY); } catch (e) { /* ignore */ }
    const bar = doc.getElementById('gw-kcg-close-bar');
    if (bar) bar.remove();
  }

  function renderKcgCloseBar(doc, state) {
    let bar = doc.getElementById('gw-kcg-close-bar');
    if (!state || !state.active) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = doc.createElement('div');
      bar.id = 'gw-kcg-close-bar';
      const btnLine = doc.getElementById('toDoBtnLine') || doc.querySelector('.btnLine');
      const mainEl = doc.querySelector('main#content, main');
      if (btnLine && btnLine.parentNode) btnLine.parentNode.insertBefore(bar, btnLine);
      else if (mainEl) mainEl.insertBefore(bar, mainEl.firstChild);
      else doc.body.insertBefore(bar, doc.body.firstChild);
    }
    bar.className = 'gw-batch-bar' + (state.paused ? ' paused' : '');
    const doneN = (state.done || []).length;
    const total = doneN + (state.queue || []).length + (state.skipped || []).length;
    const msg = state.paused
      ? `⏸ 批次存查已暫停（已完成 ${doneN}/${total} 件）${state.reason ? '：' + state.reason : ''}`
      : `🗄 批次存查進行中：已完成 ${doneN}/${total} 件${state.current ? '，正在處理 ' + state.current : ''}`;
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    bar.innerHTML = `<div><b>${esc(msg)}</b></div><div style="display:flex;gap:6px;">
      ${state.paused
        ? '<button type="button" class="gw-mbtn pri" id="gw-kcb-resume">▶ 繼續</button>'
        : '<button type="button" class="gw-mbtn" id="gw-kcb-pause">⏸ 暫停</button>'}
      <button type="button" class="gw-mbtn danger" id="gw-kcb-stop">停止批次</button>
    </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.querySelector('#gw-kcb-stop').addEventListener('click', () => stopKcgCloseBatch(doc));
    const pauseBtn = bar.querySelector('#gw-kcb-pause');
    if (pauseBtn) {
      pauseBtn.addEventListener('click', async () => {
        const next = { ...state, paused: true, pausedByUser: true, reason: '已由使用者手動暫停', ts: Date.now() };
        await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: next });
        renderKcgCloseBar(doc, next);
      });
    }
    const resumeBtn = bar.querySelector('#gw-kcb-resume');
    if (resumeBtn) {
      resumeBtn.addEventListener('click', async () => {
        const next = { ...state, paused: false, pausedByUser: false, reason: '', current: '', submitted: '', ts: Date.now() };
        await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: next });
        tickKcgCloseBatch(doc);
      });
    }
  }

  let kcgCloseTicking = false;
  async function tickKcgCloseBatch(doc) {
    if (!isKaohsiung() || !isKcgCloseList(doc) || kcgCloseTicking) return;
    kcgCloseTicking = true;
    try {
      const r = await chrome.storage.local.get(KCG_CLOSE_BATCH_KEY);
      const st = r && r[KCG_CLOSE_BATCH_KEY];
      if (!st || !st.active) { renderKcgCloseBar(doc, null); return; }
      if (Date.now() - (st.ts || 0) > KCG_CLOSE_MAX_AGE) {
        await stopKcgCloseBatch(doc);
        return;
      }
      const cands = getKcgCloseCandidates(doc);
      if (st.submitted) {
        const stillThere = cands.some((c) => c.docNo === st.submitted);
        if (!stillThere) {
          st.done = [...new Set([...(st.done || []), st.submitted])];
          st.queue = (st.queue || []).filter((q) => q.docNo !== st.submitted);
          st.current = '';
          st.submitted = '';
          st.reason = '';
          if (!st.pausedByUser) st.paused = false;
          st.ts = Date.now();
          await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
        } else {
          st.paused = true;
          st.reason = `文號 ${st.submitted} 仍在待結案清單中，請手動確認存查狀態`;
          st.ts = Date.now();
          await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
          renderKcgCloseBar(doc, st);
          return;
        }
      }
      if (!st.queue || !st.queue.length) {
        const n = (st.done || []).length;
        const skippedList = Array.isArray(st.skipped) ? st.skipped : [];
        await stopKcgCloseBatch(doc);
        const tail = skippedList.length ? `（另略過 ${skippedList.length} 件：${skippedList.join('、')}）` : '';
        showDoneBanner({ ok: true, docNo: '', msg: `批次存查完成！共處理 ${n} 件待結案公文${tail}`, ts: Date.now() });
        return;
      }
      renderKcgCloseBar(doc, st);
      if (st.paused) return;
      if (st.current) {
        if (Date.now() - Number(st.stepTs || 0) > 15 * 1000) {
          st.paused = true;
          st.reason = `文號 ${st.current} 等待存查確認頁逾時，已暫停`;
          st.ts = Date.now();
          await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
          renderKcgCloseBar(doc, st);
        }
        return;
      }
      const next = st.queue[0];
      const hit = cands.find((c) => c.docNo === next.docNo);
      if (!hit) {
        st.skipped = [...new Set([...(st.skipped || []), next.docNo])];
        st.queue = st.queue.slice(1);
        st.ts = Date.now();
        await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
        kcgCloseTicking = false;
        setTimeout(() => tickKcgCloseBatch(doc), 100);
        return;
      }
      st.current = next.docNo;
      st.submitted = '';
      st.stepTs = Date.now();
      st.ts = Date.now();
      await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
      renderKcgCloseBar(doc, st);
      const win = doc.defaultView || window;
      if (doc.readyState !== 'complete') {
        await new Promise((resolve) => {
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          win.addEventListener('load', finish, { once: true });
          win.setTimeout(finish, 1500);
        });
      }
      win.setTimeout(async () => {
        try {
          const latestR = await chrome.storage.local.get(KCG_CLOSE_BATCH_KEY);
          const latest = latestR && latestR[KCG_CLOSE_BATCH_KEY];
          if (!latest || !latest.active || latest.paused || latest.current !== next.docNo) return;
          const freshHit = getKcgCloseCandidates(doc).find((c) => c.docNo === next.docNo);
          if (freshHit) submitKcgCloseSelection(doc, [freshHit.tr]);
        } catch (e) { /* ignore */ }
      }, 600);
    } catch (e) { /* ignore */ } finally { kcgCloseTicking = false; }
  }

  function openKcgBatchCloseModal(doc) {
    const cands = getKcgCloseCandidates(doc);
    const submitBtn = findKcgCloseSubmitBtn(doc);
    if (!cands.length || !submitBtn) return;
    const old = doc.getElementById('gw-batch-modal');
    if (old) old.remove();
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const back = doc.createElement('div');
    back.id = 'gw-batch-modal';
    back.className = 'gw-modal-back';
    back.innerHTML = `<div class="gw-modal" role="dialog" aria-modal="true" aria-label="待結案批次存查核對">
      <div class="gw-modal-h"><span>🗄 待結案・批次存查核對（共 ${cands.length} 件）</span><button type="button" class="gw-modal-x" aria-label="關閉">✕</button></div>
      <div class="gw-modal-b">
        <p style="margin:0 0 10px;font-size:13px;color:#334155;">為確保安全，下方名單<b>預設全部不勾選</b>！系統會自動讀取每件主管批核意見（<span class="gw-note-pill good">如擬</span> 綠標、其他意見黃標）。開始後會<b>逐件依序</b>前往存查確認頁，自動檢查文號與四個必填檔號欄位皆已填妥才按確定存檔；若任一欄空白或異常會立即暫停。</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">
          <input type="search" id="gw-bm-search" placeholder="🔍 篩選文號、主旨、機關或批核意見…" aria-label="篩選待結案清單" style="flex:1;min-width:160px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-size:13px;">
          <button type="button" class="gw-mbtn" id="gw-bm-all">全選（可見）</button>
          <button type="button" class="gw-mbtn" id="gw-bm-only-ok" disabled>只勾「如擬」</button>
          <button type="button" class="gw-mbtn" id="gw-bm-none">取消全選</button>
        </div>
        <div id="gw-bm-list">${cands.map((c, i) => {
          const metaText = [c.agency, c.commitDate ? `送件 ${c.commitDate}` : '', c.warn ? `⚠ ${c.warn}` : ''].filter(Boolean).join('｜');
          const hay = [c.docNo, c.subject, c.agency, c.statusText, c.warn, c.commitDate].join(' ').toLowerCase();
          return `<label class="gw-batch-row" data-hay="${esc(hay)}" data-i="${i}">
            <input type="checkbox" data-i="${i}" data-ok="0">
            <div class="gw-batch-info">
              <div class="gw-batch-subj">${esc(c.docNo)}　${esc(c.subject || '（無主旨）')}<span class="gw-note-pill none" data-pill="${i}">讀取批核中…</span></div>
              ${metaText ? `<div class="gw-batch-meta">${esc(metaText)}</div>` : ''}
              <div class="gw-batch-meta" data-dm="${i}" style="display:none;"></div>
            </div>
          </label>`;
        }).join('')}</div>
      </div>
      <div class="gw-modal-f">
        <span id="gw-bm-count" style="margin-right:auto;font-size:13px;color:#475569;">已選 0 / ${cands.length} 件</span>
        <button type="button" class="gw-mbtn" id="gw-bm-cancel">取消</button>
        <button type="button" class="gw-mbtn pri" id="gw-bm-go" disabled>開始逐件存查</button>
      </div>
    </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    let closed = false;
    let releaseFocus = () => {};
    const close = () => { closed = true; releaseFocus(); back.remove(); };
    const go = back.querySelector('#gw-bm-go');
    const count = back.querySelector('#gw-bm-count');
    const onlyOkBtn = back.querySelector('#gw-bm-only-ok');
    const boxes = [...back.querySelectorAll('#gw-bm-list input[type=checkbox]')];
    const searchIn = back.querySelector('#gw-bm-search');
    const refresh = () => {
      const n = boxes.filter((x) => x.checked).length;
      const vis = boxes.filter((x) => { const r = x.closest('.gw-batch-row'); return !r || r.style.display !== 'none'; }).length;
      const visNote = vis < cands.length ? `（篩選顯示 ${vis} 件）` : '';
      count.textContent = `已選 ${n} / ${cands.length} 件${visNote}`;
      go.disabled = n === 0;
    };
    const applyFilter = () => {
      const q = (searchIn.value || '').trim().toLowerCase();
      back.querySelectorAll('#gw-bm-list .gw-batch-row').forEach((row) => {
        row.style.display = (!q || (row.dataset.hay || '').includes(q)) ? '' : 'none';
      });
      refresh();
    };
    searchIn.addEventListener('input', applyFilter);
    boxes.forEach((cb) => cb.addEventListener('change', refresh));
    back.querySelector('#gw-bm-all').addEventListener('click', () => {
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (!row || row.style.display !== 'none') cb.checked = true;
      });
      refresh();
    });
    onlyOkBtn.addEventListener('click', () => {
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (!row || row.style.display !== 'none') cb.checked = cb.dataset.ok === '1';
      });
      refresh();
    });
    back.querySelector('#gw-bm-none').addEventListener('click', () => {
      boxes.forEach((cb) => { cb.checked = false; });
      refresh();
    });
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.querySelector('#gw-bm-cancel').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    go.addEventListener('click', async () => {
      const queue = boxes.filter((cb) => cb.checked).map((cb) => {
        const c = cands[Number(cb.dataset.i)];
        return { id: c.obj.id, docNo: c.docNo, subject: c.subject };
      });
      if (!queue.length) return;
      close();
      await chrome.storage.local.set({
        [KCG_CLOSE_BATCH_KEY]: { active: true, paused: false, pausedByUser: false, queue, done: [], skipped: [], current: '', submitted: '', reason: '', ts: Date.now(), stepTs: 0 },
      });
      tickKcgCloseBatch(doc);
    });
    doc.body.appendChild(back);
    releaseFocus = trapFocus(back, doc.querySelector('.gw-btn.batch-archive'));

    // 依序背景讀取每件批核意見（關窗即中止）
    (async () => {
      let hasOk = false;
      for (let i = 0; i < cands.length; i++) {
        if (closed) break;
        const c = cands[i];
        const pill = back.querySelector(`[data-pill="${i}"]`);
        const dmEl = back.querySelector(`[data-dm="${i}"]`);
        const cb = boxes[i];
        const row = cb && cb.closest('.gw-batch-row');
        try {
          const info = await fetchKcgApprovalInfo(c.obj, doc);
          if (closed) break;
          if (pill) {
            pill.className = `gw-note-pill ${info.badge.cls}`;
            pill.textContent = info.badge.label;
          }
          if (cb) cb.dataset.ok = info.badge.isOk ? '1' : '0';
          if (info.badge.isOk) {
            hasOk = true;
            onlyOkBtn.disabled = false;
          }
          const dm = info.decisionMeta;
          if (dm && dmEl) {
            const txt = [dm.actionName, [dm.procDate, dm.procTime].filter(Boolean).join(' '), dm.remark].filter(Boolean).join('｜');
            if (txt) {
              dmEl.textContent = txt;
              dmEl.style.display = '';
            }
          }
          if (row) {
            const extra = [info.badge.label, ...(info.opinions || []), dm && dm.remark].filter(Boolean).join(' ').toLowerCase();
            row.dataset.hay = `${row.dataset.hay || ''} ${extra}`;
            if ((searchIn.value || '').trim()) applyFilter();
          }
        } catch (err) {
          if (closed) break;
          if (pill) {
            pill.className = 'gw-note-pill none';
            pill.textContent = '讀取批核失敗';
          }
        }
      }
      if (!closed && !hasOk) onlyOkBtn.disabled = true;
    })();
  }

  async function handleKcgCloseConfirmPage(doc) {
    if (!isKaohsiung() || !/AOSDA062F_s18\.jsp/i.test(location.pathname || '')) return;
    let st = null;
    try {
      const r = await chrome.storage.local.get(KCG_CLOSE_BATCH_KEY);
      st = r && r[KCG_CLOSE_BATCH_KEY];
    } catch (e) { return; }
    if (!st || !st.active || st.paused || !st.current) return;
    if (st.submitted && st.submitted === st.current) return;
    if (Date.now() - (st.ts || 0) > KCG_CLOSE_MAX_AGE) return;

    const pauseWithWarn = async (reason) => {
      st.paused = true;
      st.reason = reason;
      st.ts = Date.now();
      try { await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st }); } catch (e) { /* ignore */ }
      if (doc.getElementById('gw-kcg-close-warn')) return;
      const bar = doc.createElement('div');
      bar.id = 'gw-kcg-close-warn';
      bar.className = 'gw-kcg-close-warn';
      bar.setAttribute('role', 'alert');
      bar.textContent = `⏸ 批次存查已暫停：${reason}。請確認欄位後手動按「確定存檔」，或返回待結案清單繼續。`;
      const target = doc.querySelector('main') || doc.body;
      if (target) target.insertBefore(bar, target.firstChild);
    };

    const bodyText = (doc.body && (doc.body.textContent || '')) || '';
    const hasDocNo = bodyText.includes(st.current) || [...doc.querySelectorAll('input[value]')].some((i) => String(i.value || '').includes(st.current));
    if (!hasDocNo) {
      await pauseWithWarn(`此確認頁文號與批次目標 ${st.current} 不符`);
      return;
    }
    const reqFields = [
      { sel: 'input[name="q_fsYear"]', label: '年度' },
      { sel: 'select[name="q_fsKindno"]', label: '分類號' },
      { sel: 'select[name="q_caseno"]', label: '案次號' },
      { sel: 'input[name="q_fsYrlimit"]', label: '保存年限' },
    ];
    const findMissingField = () => reqFields.find((f) => {
      const el = doc.querySelector(f.sel);
      return !el || !String(el.value || '').trim();
    });
    let missing = findMissingField();
    if (missing) {
      const win = doc.defaultView || window;
      const deadline = Date.now() + 1500;
      while (missing && Date.now() < deadline) {
        await new Promise((r) => win.setTimeout(r, 150));
        missing = findMissingField();
      }
    }
    if (missing) {
      await pauseWithWarn(`文號 ${st.current} 的必填欄位「${missing.label}」空白或不存在`);
      return;
    }
    const submitBtn = doc.getElementById('updateSubmit');
    if (!submitBtn) {
      await pauseWithWarn(`找不到文號 ${st.current} 的「確定存檔」按鈕`);
      return;
    }
    st.submitted = st.current;
    st.stepTs = Date.now();
    st.ts = Date.now();
    try { await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st }); } catch (e) { /* ignore */ }
    submitBtn.click();
  }

  // ---------- 高雄市「承辦中」與「陳核／受會」清單：✍ 一鍵簽辦／主管核稿會辦 ＋ 會辦流程清單提示（絕不自動按決行或最終送出） ----------
  const KCG_DIRECTOR_TPLS = [
    { label: '如擬', text: '如擬。', level: '' },
    { label: '陳 鈞長 核示', text: '陳 鈞長 核示。', level: '' },
  ];

  function isKcgReviewList(doc) {
    if (!isKaohsiung()) return false;
    const id = new URLSearchParams(location.search || '').get('id') || '';
    if (id === '1452' || findKcgCloseSubmitBtn(doc)) return false;
    if (id === '1453' || id === '1456') return true;
    if (id === '1442' || id === '1459' || id === '1439') return false;
    if (findKcgArchiveSubmitBtn(doc)) return false;
    const btns = [...doc.querySelectorAll('button, input[type="button"], input[type="submit"]')];
    if (btns.some((el) => /subFolderId["']?\s*:\s*["']?02["']?/.test(el.getAttribute('onclick') || ''))) return false;
    if (btns.some((el) => /^(決行|會畢|核稿)$/.test((el.textContent || el.value || '').trim()))) return true;
    return [...doc.querySelectorAll('td[data-th="狀態"]')].some((td) => /陳核|受會|核稿|會辦/.test(td.textContent || ''));
  }

  function isKcgSignList(doc) {
    if (!isKaohsiung()) return false;
    const id = new URLSearchParams(location.search || '').get('id') || '';
    if (id === '1452' || findKcgCloseSubmitBtn(doc)) return false;
    if (isKcgReviewList(doc) || findKcgArchiveSubmitBtn(doc)) return false;
    if (id === '1442') return true;
    return [...doc.querySelectorAll('button, input[type="button"], input[type="submit"]')].some((el) => {
      const oc = el.getAttribute('onclick') || '';
      const label = (el.textContent || el.value || '').trim();
      return /subFolderId["']?\s*:\s*["']?02["']?|subActionName["']?\s*:\s*["']?開啟公文|AOSDA062F_s08/.test(oc) || label === '開啟公文' || label === '送陳/會';
    });
  }

  function addKcgSignButton(doc, wrap, tr, isReview = false) {
    if (wrap.querySelector('.gw-btn.sign') || !tr.querySelector('#mainSpan')) return;
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn sign' + (isReview ? ' review' : '');
    b.textContent = isReview ? '✍ 核稿／會辦' : '✍ 簽辦';
    b.title = isReview
      ? '主管核稿／受會模式：只填入右上角「我的意見」，絕不修改組長擬辦，也絕不自動按「決行」'
      : '選擬辦範本與檔號，自動開啟高雄公文編輯器填入（可選自動進送陳/會，絕不自動送出）';
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) b.addEventListener(ev, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openSignMenu(doc, b, tr, isReview); });
    wrap.insertBefore(b, wrap.querySelector('.gw-msg'));
  }

  function handleKcgRoutingPage(doc) {
    if (!isKaohsiung() || !/AOSDA062F_s08\.jsp/i.test(location.pathname || '')) return;
    try {
      chrome.storage.local.get('kcgRoutingHint', (r) => {
        const hint = r && r.kcgRoutingHint;
        if (!hint || !hint.ts || Date.now() - hint.ts > 3 * 60 * 1000) return;
        chrome.storage.local.remove('kcgRoutingHint').catch(() => {});
        const sel = doc.querySelector('select[name="oddf09Id"]');
        const levelVal = hint.level === '第一層決行' ? '-1' : hint.level === '第二層決行' ? '-2' : '';
        if (sel && levelVal && sel.value !== levelVal) {
          sel.value = levelVal;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (doc.getElementById('gw-kcg-routing-banner')) return;
        const bar = doc.createElement('div');
        bar.id = 'gw-kcg-routing-banner';
        bar.className = 'gw-odis-guide';
        bar.setAttribute('role', 'status');
        const detail = [hint.level, hint.fileClass ? `檔號 ${hint.fileClass}` : ''].filter(Boolean).join('、');
        const strong = doc.createElement('b');
        strong.textContent = `✓ 已自動填好擬辦「${hint.label || '範本'}」${detail ? `（${detail}）` : ''}並進入會辦流程清單！`;
        const span = doc.createElement('span');
        span.textContent = ' 請核對流程（可點「流程變更」調整）後，親自按下「送出」。';
        bar.append(strong, span);
        const target = doc.querySelector('main') || doc.body;
        if (target) target.insertBefore(bar, target.firstChild);
      });
    } catch (e) { /* ignore */ }
  }

  function placeBatchArchiveBtn(doc) {
    const kcg = isKaohsiung();
    const kcgClose = kcg && isKcgCloseList(doc);
    if (kcg ? (!kcgClose && !findKcgArchiveSubmitBtn(doc)) : !isCommitList()) return;
    const cands = kcg ? (kcgClose ? getKcgCloseCandidates(doc) : getKcgArchiveCandidates(doc)) : getArchiveCandidates(doc);
    let btn = doc.querySelector('.gw-btn.batch-archive');
    if (!cands.length || (globalThis.GW_UI_BUTTONS && globalThis.GW_UI_BUTTONS.archive === false)) {
      if (btn) btn.remove();
      return;
    }
    const anchor = doc.querySelector('.gw-opt-btn') || doc.querySelector('.gw-toggle');
    if (!anchor) return;
    if (!btn) {
      btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'gw-btn batch-archive';
      btn.title = kcgClose
        ? '讀取主管批核意見並核對勾選，逐件依序執行存查（預設全不勾選）'
        : (kcg ? '一次核對並批次歸檔本頁勾選的待歸檔公文' : '一次核對並批次歸檔本頁勾選的決行存查公文');
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) btn.addEventListener(ev, (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (kcgClose) openKcgBatchCloseModal(doc);
        else if (kcg) openKcgBatchArchiveModal(doc);
        else openBatchArchiveModal(doc);
      });
      anchor.insertAdjacentElement('afterend', btn);
    }
    btn.textContent = kcgClose ? `🗄 批次存查 (${cands.length})` : `🗄 批次歸檔 (${cands.length})`;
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
  const isReviewTab = (doc) => isActiveTab(doc, /^(受會|會核)/);
  const QUICK_REVIEW_TPLS = [
    { label: '敬悉', text: '敬悉。', level: '第二層決行' },
    { label: '本處室無意見', text: '本處室無意見，敬悉。', level: '第二層決行' },
    { label: '配合辦理', text: '敬悉，配合辦理。', level: '第二層決行' },
    { label: '同意會辦', text: '同意會辦。', level: '第二層決行' },
  ];

  let signMenu = null;
  function closeSignMenu() { if (signMenu) { signMenu.remove(); signMenu = null; } }
  function openSignMenu(doc, anchor, tr, isReview = false) {
    closeSignMenu();
    const baseT = globalThis.GW_SIGN_TEMPLATES || [];
    const kcgReviewMode = isKaohsiung() && isReview;
    const T = kcgReviewMode ? [...KCG_DIRECTOR_TPLS, ...QUICK_REVIEW_TPLS, ...baseT] : (isReview ? [...QUICK_REVIEW_TPLS, ...baseT] : baseT);
    const C = globalThis.GW_FILE_CLASSES || [];
    const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const meta = rowMeta(tr);
    const docNo = meta.docNo;
    const ready = isReview ? (kcgReviewMode || C.length > 0 || !!(globalThis.GW_CONFIGURED)) : (!!globalThis.GW_CONFIGURED && baseT.length && C.length);
    const rec = ready && globalThis.GW_RECOMMEND_TEMPLATE ? globalThis.GW_RECOMMEND_TEMPLATE(T, meta.subject) : null;
    const m = doc.createElement('div');
    m.className = 'gw-signmenu';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', `${docNo} ${isReview ? '會辦意見' : '簽辦範本'}`);
    // 會辦對象是個人（有所屬單位）時，選單只顯示單位，不把姓名直接寫在畫面上（2026-11-15 使用者要求）
    const coTag = (t) => (globalThis.GW_CO_SUMMARY ? globalThis.GW_CO_SUMMARY(t) : (t.coUnit ? '＋會辦' + (t.coUnitParent || t.coUnit) : ''));
    const headerText = kcgReviewMode
      ? `主管核稿／會辦意見（只填「我的意見」）`
      : (isReview ? '會辦／會核意見（處室主管常用）' : (isKaohsiung() ? '簽辦（自動填擬辦）' : '簽辦（自動填便簽）'));
    const autoText = kcgReviewMode
      ? '填好意見後自動按「送陳/會」（第二層決行絕不自動按「決行」）'
      : (isKaohsiung() ? '填好後自動按「送陳/會」（停在流程頁由您確認送出）' : `填好後自動傳送（陳核／會辦／核稿${globalThis.GW_ALLOW_DECISION_SEND ? '／決行' : ''}）`);
    m.innerHTML = `<div class="gw-sm-h">✍ ${docNo} ${headerText}</div>
      ${ready ? `${rec ? `<div class="gw-rec-note">✨ 本機推薦「<b>${esc(rec.label)}</b>」（${esc(rec.reason)}）</div>` : ''}
      <label class="gw-sm-auto"><input type="checkbox" name="gw-auto" ${isReview ? '' : 'checked'}> ${autoText}</label>
      ${(!kcgReviewMode && C.length) ? `<div class="gw-sm-cls">${C.map((c, i) => `<label><input type="radio" name="gw-cls" value="${esc(c.cls)}" ${i === 0 ? 'checked' : ''}> ${esc(c.cls)} ${esc(c.name)}</label>`).join('')}</div>` : ''}
      ${T.map((t, i) => `<button type="button" class="gw-sm-tpl${rec && rec.index === i ? ' rec' : ''}" data-i="${i}">${rec && rec.index === i ? '<span class="gw-rec-pill">推薦</span>' : ''}${esc(t.label)}<small>${esc(kcgReviewMode ? '我的意見' : t.level)}${esc(kcgReviewMode ? '' : coTag(t))}</small></button>`).join('')}
      <button type="button" class="gw-sm-tpl gw-sm-setup"><small>⚙ 修改我的範本與檔號（遇 306 未立案點這裡改）${EXT_VER ? '・v' + EXT_VER : ''}</small></button>`
    : `<p class="gw-sm-auto">第一次使用，請先填寫自己的常用擬辦內容和檔號。</p>
      <button type="button" class="gw-sm-tpl gw-sm-setup">⚙ 填寫我的設定<small>只要填一次</small></button>`}
      <button type="button" class="gw-sm-x" aria-label="關閉">✕</button>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) m.addEventListener(ev, (e) => e.stopPropagation());
    m.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (e.target.closest('.gw-sm-x')) return closeSignMenu();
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
      if (isKaohsiung()) {
        const opener = tr.querySelector('#mainSpan') || tr.querySelector('#mainSpan p');
        if (!opener) { b.textContent = '找不到這列的開啟公文連結'; return; }
        const pending = kcgReviewMode
          ? { docNo, ts: Date.now(), label: t.label, text: t.text, autoSend, source: 'kcg', mode: 'review' }
          : { docNo, ts: Date.now(), label: t.label, text: t.text, level: t.level, fileClass: c.cls, caseNo: c.caseNo || '1', autoSend, source: 'kcg', mode: 'sign' };
        try {
          await chrome.storage.local.set(kcgReviewMode ? { pendingSign: pending } : { signAutoSend: autoSend, pendingSign: pending });
        } catch (err) {
          if (isCtxInvalid(err)) { showReloadCard(doc); closeSignMenu(); return; }
          b.textContent = '擴充功能已更新，請重新整理公文系統'; return;
        }
        closeSignMenu();
        const msg = tr.querySelector('.gw-msg');
        if (msg) msg.textContent = kcgReviewMode
          ? `✍ 開啟公文，於「我的意見」填入「${t.label}」…`
          : `✍ 開啟公文編輯器，填入「${t.label}」${autoSend ? '並進送陳/會' : ''}…`;
        opener.click();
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
      try {
        await chrome.storage.local.set({ signAutoSend: autoSend, pendingSign: { docNo, ts: Date.now(), label: t.label, text: t.text, level: t.level, coUnit: t.coUnit || '', coUnitParent: t.coUnitParent || '', coUnits: t.coUnits || [], fileClass: c.cls, caseNo: c.caseNo, autoSend, allowDecisionSend: !!globalThis.GW_ALLOW_DECISION_SEND } });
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
    // 主辦公文「自動傳送」預設打勾（使用者 2026-11-06 要求一次到位），會辦／會核預設不勾讓主任先看過
    if (!isReview) {
      try { chrome.storage.local.get('signAutoSend').then((r) => { const cb = m.querySelector('input[name=gw-auto]'); if (cb) cb.checked = r.signAutoSend !== false; }); } catch (e) { /* ignore */ }
    }
    const r = anchor.getBoundingClientRect();
    const win = doc.defaultView;
    m.style.left = Math.max(4, Math.min(r.left + win.scrollX, win.scrollX + win.innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = (r.bottom + win.scrollY + 4) + 'px';
    const first = m.querySelector('.gw-sm-tpl');
    if (first) first.focus();
  }

  function addSignButton(doc, wrap, tr, isReview = false) {
    if (wrap.querySelector('.gw-btn.sign') || !tr.querySelector(SEL_EDMS_OPEN)) return;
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
        await chrome.storage.local.set({ pendingArchive: { docNo, ts: Date.now() } });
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
    if (isKaohsiung()) {
      const kcgArchive = !!findKcgArchiveSubmitBtn(doc);
      const kcgClose = isKcgCloseList(doc);
      const kcgReview = !kcgClose && isKcgReviewList(doc);
      const kcgSign = !kcgClose && !kcgReview && isKcgSignList(doc);
      const inputs = [...doc.querySelectorAll('input[name="gbDocflowObj"]')];
      for (const inp of inputs) {
        const tr = inp.closest('tr');
        if (!tr) continue;
        const obj = parseKcgRowObj(tr);
        if (!tr.dataset.gwDone) {
          if (!obj || !obj.id) continue;
          tr.dataset.gwDone = '1';
          const numCell = tr.querySelector('td[data-th="公文文號"]') || tr.querySelector('td[data-th="主旨摘要"]') || inp.closest('td');
          if (!numCell) continue;
          const wrap = makeButtons(doc, async () => {
            const meta = rowMeta(tr);
            const items = await fetchKcgAttachments(obj);
            return { meta, gov: '__KCG__', items };
          });
          numCell.appendChild(wrap);
        }
        const wrap = tr.querySelector('.gw-btns');
        if (kcgSign && wrap) addKcgSignButton(doc, wrap, tr, false);
        if (kcgReview && wrap) addKcgSignButton(doc, wrap, tr, true);
        if (kcgArchive && wrap) addKcgArchiveButton(doc, wrap, tr);
        if (kcgClose && wrap && obj) addKcgCloseButtons(doc, wrap, tr, obj);
      }
      markDueDates(doc);
      placeToggle(doc);
      placeBatchArchiveBtn(doc);
      placeOdisGuide(doc);
      if (kcgClose && inputs.length && !doc.getElementById('gw-kcg-close-bar')) tickKcgCloseBatch(doc);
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
        if (area === 'local' && ch[KCG_CLOSE_BATCH_KEY] && isKaohsiung() && isKcgCloseList(document)) {
          setTimeout(() => tickKcgCloseBatch(document), 250);
        }
        const r = area === 'local' && ((ch.lastSign && ch.lastSign.newValue) || (ch.lastArchive && ch.lastArchive.newValue));
        if (!r) return;
        // 歸檔成功：若正在跑批次歸檔，立刻推進下一件（不苦等 location.reload）；單筆歸檔才自動重整清單
        if (ch.lastArchive && isCommitList()) {
          chrome.storage.local.get(BATCH_KEY, (br) => {
            const batchActive = !!(br && br[BATCH_KEY] && br[BATCH_KEY].active);
            if (batchActive) {
              setTimeout(() => tickArchiveBatch(document), 600);
            } else if (r.ok) {
              setTimeout(() => location.reload(), 2500);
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
        closeSignMenu();
        const em = document.getElementById('gw-email-modal');
        if (em) em.remove();
        const bm = document.getElementById('gw-batch-modal');
        if (bm) bm.remove();
        const am = document.getElementById('gw-kcg-approval-modal');
        if (am) am.remove();
      }
    });
    // 點選單以外的地方也關閉（選單自己擋掉 mousedown，所以這裡只會收到外面的點擊）
    document.addEventListener('mousedown', (e) => { if (signMenu && !signMenu.contains(e.target)) closeSignMenu(); });
    if (location.pathname.toUpperCase().includes('USER_SHOW_EATTFILE')) decorateEattPage(document);
    handleArchiveConfirm();
    handleKcgRoutingPage(document);
    handleKcgCloseConfirmPage(document);
    decorateList(document);
    // 全部常數與函式都已初始化後才檢查剛重整完的歸檔／傳送成功橫幅，避免 TDZ
    try {
      chrome.storage.local.get(['lastArchive', 'lastSign'], (r) => {
        if (!r) return;
        if (isCommitList() && r.lastArchive && r.lastArchive.ok) showDoneBanner(r.lastArchive);
        else if (!isCommitList() && r.lastSign && r.lastSign.ok && r.lastSign.sent) showDoneBanner(r.lastSign);
      });
      if (isCommitList()) tickArchiveBatch(document);
      if (isKaohsiung()) {
        const tryKcgCloseTick = () => { if (isKcgCloseList(document)) tickKcgCloseBatch(document); };
        tryKcgCloseTick();
        window.addEventListener('pageshow', tryKcgCloseTick);
        window.addEventListener('load', tryKcgCloseTick, { once: true });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) tryKcgCloseTick(); });
        setTimeout(tryKcgCloseTick, 450);
      }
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
