/*
 * 高雄市第三代公文編輯器（dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor）ISOLATED world 腳本：
 *   - 接收公文清單「✍ 簽辦」交接的 pendingSign（限定文號相符＋3 分鐘內有效＋用完即刪）
 *   - 提供左下角浮動「✍ 簽辦範本」按鈕，手動開編輯器也能一鍵套用範本
 *   - 轉發 GW_KCG_SIGN 給 kcg-editor-main.js，並在按「送陳/會」前寫入一次性 kcgRoutingHint
 * 絕不自動按最終的「送出（#updateSubmit）」，絕不碰憑證 PIN 碼。
 */
(function () {
  'use strict';
  if (window.__gwKcgEditor) return;
  if (!/app=editor/i.test(location.search || '')) return;
  window.__gwKcgEditor = true;
  // 同一個 Chrome 裝了兩份（例如 dist/kcg 與 extension 資料夾各載入一次）時，各自的 ISOLATED world 都會跑一次，
  // 畫面出現兩個「✍ 簽辦範本」、兩份都回應模擬點擊請求，填字與點擊就會重複兩次。
  // DOM 是所有 world 共用的：已有別份建立面板，這份就只顯示提醒、不掛任何監聽。
  if (document.getElementById('gw-kcg-sign-host')) {
    if (!document.getElementById('gw-kcg-dup-warn')) {
      const warn = document.createElement('div');
      warn.id = 'gw-kcg-dup-warn';
      warn.setAttribute('role', 'alert');
      warn.textContent = '⚠ 偵測到重複安裝兩份公文小幫手：請到 chrome://extensions 移除其中一份，再重新整理公文系統。';
      warn.style.cssText = 'position:fixed;left:16px;bottom:64px;z-index:2147483000;max-width:340px;padding:8px 12px;'
        + 'background:#991b1b;color:#fff;border-radius:8px;font:13px/1.5 "Microsoft JhengHei",sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.25);';
      (document.body || document.documentElement).appendChild(warn);
    }
    return;
  }
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const p = chrome.storage.local.set({ gwCounty: 'kcg' });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch (e) { /* ignore */ }

  const MAX_AGE = 3 * 60 * 1000;
  const JOB_TIMEOUT_MS = 30 * 1000;
  const MAX_TRUSTED_PER_JOB = 16;
  const FORBIDDEN_TARGET_RE = /^(決行|送出|退回|撤回|刪除|送陳\/會)$/;
  const doSno = new URLSearchParams(location.search || '').get('doSno') || '';
  let activeJob = null;
  const REVIEW_QUICK_TPLS = [
    { label: '如擬', text: '如擬。' },
    { label: '陳 鈞長 核示', text: '陳 鈞長 核示。' },
    { label: '敬悉', text: '敬悉。' },
    { label: '本處室無意見', text: '本處室無意見，敬悉。' },
    { label: '配合辦理', text: '敬悉，配合辦理。' },
    { label: '同意會辦', text: '同意會辦。' },
  ];

  function escapeRe(s) {
    return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function findTextEl(root, sel, re) {
    return [...(root || document).querySelectorAll(sel)].find((e) => re.test((e.textContent || '').trim())) || null;
  }
  function isForbiddenTarget(el) {
    if (!el) return true;
    const nodes = [el];
    if (typeof el.closest === 'function') {
      const btn = el.closest('.x-button');
      if (btn && btn !== el) nodes.push(btn);
    }
    for (const n of nodes) {
      const txt = String(n.textContent || '').replace(/\s+/g, '').trim();
      const aria = String((n.getAttribute && n.getAttribute('aria-label')) || '').replace(/\s+/g, '').trim();
      if (FORBIDDEN_TARGET_RE.test(txt) || FORBIDDEN_TARGET_RE.test(aria)) return true;
    }
    return false;
  }
  // 真實點擊會落在座標上最上層的元素：先確認那個元素就是目標（或目標內部、或目標所屬的按鈕），
  // 且本身不是禁止按的按鈕；被遮住或在可視範圍外就拒絕，改走一般 DOM 點擊備援。
  function isTopmostAtCenter(el) {
    if (typeof document.elementFromPoint !== 'function' || typeof el.getBoundingClientRect !== 'function') return false;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit) return false;
    const btn = typeof el.closest === 'function' ? el.closest('.x-button') : null;
    const ok = hit === el || (typeof el.contains === 'function' && el.contains(hit)) || (btn && (hit === btn || btn.contains(hit)));
    return !!ok && !isForbiddenTarget(hit);
  }
  function topCoordsOfEl(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0 && r.left === 0 && r.top === 0) return null;
    let x = r.left + r.width / 2;
    let y = r.top + r.height / 2;
    let curWin = window;
    for (let depth = 0; curWin && depth < 8; depth++) {
      try {
        const fe = curWin.frameElement;
        if (!fe || typeof fe.getBoundingClientRect !== 'function') break;
        const fr = fe.getBoundingClientRect();
        x += fr.left;
        y += fr.top;
        curWin = curWin.parent;
      } catch (e) {
        break;
      }
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return null;
    return { x: Math.round(x), y: Math.round(y) };
  }
  // 擬辦多行：編輯器的輸入框是單行的，換行字元會被吃掉。系統的分段方式是在段尾按 Enter，
  // 自動長出「一、」「二、」子項（KDRichTextBlock-2001、-2002…）。所以第一行寫進「擬辦：」本段，
  // 其餘各行逐一按 Enter 成為子項，並去掉範本自己的「1.」「2.」編號（系統會自動編一、二、）。
  // 覆蓋舊內容時，先從最後一個子項開始：全選→刪字→再刪一次（移除空子項並回到上一段尾），最後清空本段。
  const DRAFT_ITEM_RE = /^KDRichTextBlock-2\d{3}_context$/;
  const LEAD_NUM_RE = /^(?:\d+\s*[.、．)）]|[（(]\s*\d+\s*[)）]|[一二三四五六七八九十]+、|[（(][一二三四五六七八九十]+[)）])\s*/;
  function draftItemEls() {
    return [...document.querySelectorAll('[id^="KDRichTextBlock-2"]')].filter((e) => DRAFT_ITEM_RE.test(e.id || ''));
  }
  function splitDraftLines(text) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length <= 1) return { lead: lines[0] || '', items: [] };
    const startsNumbered = LEAD_NUM_RE.test(lines[0]);
    const lead = startsNumbered ? '' : lines[0];
    const items = (startsNumbered ? lines : lines.slice(1)).map((l) => l.replace(LEAD_NUM_RE, '').trim()).filter(Boolean);
    return { lead, items };
  }
  function buildDraftSteps(text, existingItems) {
    const steps = [];
    for (let i = 0; i < existingItems; i++) steps.push({ k: 'selectAll' }, { k: 'backspace' }, { k: 'backspace' });
    steps.push({ k: 'selectAll' }, { k: 'backspace' });
    const { lead, items } = splitDraftLines(text);
    if (lead) steps.push({ t: lead });
    for (const it of items) steps.push({ k: 'enter' }, { t: it });
    return steps;
  }

  function resolveTrustedTarget(targetKind, action, job) {
    const isReview = job.mode === 'review';
    let el = null;
    let text = '';
    let draftSteps = null;
    switch (targetKind) {
      case 'draftCanvas': {
        if (isReview || action !== 'type') return null;
        const items = draftItemEls();
        // 有舊子項時點最後一個子項，從尾端往回刪；沒有就點「擬辦：」本段
        el = items.length ? items[items.length - 1] : document.getElementById('KDRichTextBlock_2_context');
        text = String(job.text || '').trim();
        if (text && (items.length || /\n/.test(text))) draftSteps = buildDraftSteps(text, items.length);
        break;
      }
      case 'fieldNote':
        if (!isReview || action !== 'type') return null;
        el = document.querySelector('#suggestionText textarea[name="fieldNote"], textarea[name="fieldNote"]');
        text = String(job.text || '').trim();
        break;
      case 'decisionTrigger':
        if (isReview || action !== 'click') return null;
        el = document.getElementById('決行層級_title');
        break;
      case 'decisionMask': {
        if (isReview || action !== 'click') return null;
        const inp = document.querySelector('input[name="決行層級_title"]');
        const modal = document.getElementById('ext-FormDraftTopMark-1')
          || (inp ? (inp.closest('.x-floating') || document.body) : null);
        if (!modal) return null;
        el = modal.querySelector('#ext-selectfield-1 .x-field-mask, .x-field-mask')
          || modal.querySelector('input[name="決行層級_title"]');
        break;
      }
      case 'decisionOpt': {
        if (isReview || action !== 'click') return null;
        const lv = String(job.level || '').trim();
        if (!lv) return null;
        el = findTextEl(document, '#ext-list-2 .x-list-item .x-innerhtml, .x-panel.x-floating .x-list-item .x-innerhtml', new RegExp('^' + escapeRe(lv) + '$'));
        break;
      }
      case 'decisionOk': {
        if (isReview || action !== 'click') return null;
        const inp = document.querySelector('input[name="決行層級_title"]');
        const modal = document.getElementById('ext-FormDraftTopMark-1')
          || (inp ? (inp.closest('.x-floating') || document.body) : null);
        if (!modal) return null;
        el = findTextEl(modal, '.x-button-label', /^確定$/) || findTextEl(modal, '.x-button', /^確定$/);
        break;
      }
      case 'fileTrigger':
        if (isReview || action !== 'click') return null;
        el = document.getElementById('檔號');
        break;
      case 'kindnoInput':
        if (isReview || action !== 'type') return null;
        el = document.querySelector('#FormFileYear #txtKindno input[name="分類號"], #FormFileYear input[name="分類號"]');
        text = String(job.fileClass || '').trim();
        break;
      case 'caseNoInput':
        if (isReview || (action !== 'type' && action !== 'click')) return null;
        el = document.querySelector('#FormFileYear input[name="案次號"]');
        if (!el && action === 'click') el = document.querySelector('#FormFileYear input[name="保存年限"]');
        if (action === 'type') text = String(job.caseNo || '').trim();
        break;
      case 'fileDropBtn': {
        if (isReview || action !== 'click') return null;
        const modal = document.getElementById('FormFileYear');
        if (!modal) return null;
        const kindBox = modal.querySelector('#txtKindno') || modal.querySelector('input[name="分類號"]');
        const row = kindBox && (kindBox.closest('.x-layout-box, .x-inner, tr, .x-container') || modal);
        const isDrop = (b) => (b.getAttribute('aria-label') || '').trim() === '▼' || (b.textContent || '').trim() === '▼';
        const btn = (row && [...row.querySelectorAll('.x-button, button')].find(isDrop))
          || [...modal.querySelectorAll('.x-button, button')].find(isDrop)
          || null;
        el = btn ? ((btn.querySelector && btn.querySelector('.x-button-label')) || btn) : null;
        break;
      }
      case 'fileSearchBtn': {
        if (isReview || action !== 'click') return null;
        const picker = document.getElementById('FormCaseNo');
        if (!picker) return null;
        const fa = picker.querySelector('.fa-search');
        const btn = (fa && fa.closest('.x-button')) || picker.querySelector('.x-button .fa-search') || fa;
        el = btn ? ((btn.querySelector && btn.querySelector('.x-button-label')) || btn) : null;
        break;
      }
      case 'fileGroupMask':
        if (isReview || action !== 'click') return null;
        el = document.querySelector('#FormCaseNo #selectCaseNo .x-field-mask');
        break;
      case 'fileGroupOpt': {
        if (isReview || action !== 'click') return null;
        const cls = String(job.fileClass || '').trim();
        if (!cls) return null;
        el = findTextEl(document, '.x-panel.x-floating .x-list-item .x-innerhtml', new RegExp('^' + escapeRe(cls[0]) + '\\D'));
        break;
      }
      case 'fileItem': {
        if (isReview || action !== 'click') return null;
        const cls = String(job.fileClass || '').trim();
        if (!cls) return null;
        el = findTextEl(document, '#FormCaseNo .x-list-item .x-innerhtml', new RegExp('^' + escapeRe(cls) + '(?:\\D|$)'));
        break;
      }
      case 'fileOk': {
        if (isReview || action !== 'click') return null;
        const modal = document.getElementById('FormFileYear');
        if (!modal) return null;
        el = findTextEl(modal, '.x-button-label', /^確定$/) || findTextEl(modal, '.x-button', /^確定$/);
        break;
      }
      default:
        return null;
    }
    if (!el || isForbiddenTarget(el)) return null;
    if (action === 'type' && !text) return null;
    if (!isTopmostAtCenter(el)) return null;
    const pt = topCoordsOfEl(el);
    if (!pt) return null;
    const out = { type: 'GW_KCG_TRUSTED_INPUT', action, x: pt.x, y: pt.y, selectAll: true };
    if (action === 'type') out.text = text;
    if (draftSteps) {
      out.steps = draftSteps;
      out.selectAll = false;
      delete out.text;
    }
    return out;
  }

  // ---------- 範本變數 {活動}{時間}：從編輯器「來文」PDF 文字層解析，退而求其次用清單列的完整主旨 ----------
  function parentRowSubject() {
    try {
      const pw = window.parent;
      if (!pw || pw === window || !doSno) return '';
      for (const no of pw.document.querySelectorAll('td[data-th="公文文號"]')) {
        if (String(no.textContent || '').trim() !== doSno) continue;
        const tr = no.closest('tr');
        const p = tr && (tr.querySelector('#mainSpan p') || tr.querySelector('#mainSpan'));
        return p ? String(p.getAttribute('title') || p.textContent || '').trim() : '';
      }
    } catch (e) { /* 跨網域略過 */ }
    return '';
  }
  function incomingInfo() {
    const I = globalThis.GW_KCG_INCOMING;
    if (!I) return null;
    const txt = I.readIncomingText(document);
    if (txt) return I.parse(txt);
    const subj = parentRowSubject();
    return subj ? I.parse('主旨：' + subj + '\n說明：\n') : null;
  }
  // 抓不到活動名稱時保留 {活動}，讓「尚有未替換變數」的保護（不自動送陳/會）生效
  function resolveTemplateVars(raw, info) {
    const I = globalThis.GW_KCG_INCOMING;
    const text = String(raw || '');
    if (!I || !I.hasVars(text) || !info) return text;
    return I.fill(text, { name: info.name || '{活動}', time: info.time || '' });
  }
  // 畫面停在「簽」時，來文 PDF 檢視器是空的（about:blank）：暫時切到底部「來文」讀完文字層，再切回原本的分頁。
  // 只是切換檢視，不會改動公文內容；讀到的文字依文號暫存，同一件不再重切。
  const incomingCache = { docNo: '', text: '' };
  function segButtons() {
    const seg = document.getElementById('segDocSelector');
    return seg ? [...seg.querySelectorAll('.x-button')] : [];
  }
  function tapEl(el) {
    if (!el) return;
    const t = (el.querySelector && el.querySelector('.x-button-label')) || el;
    const r = typeof t.getBoundingClientRect === 'function' ? t.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    const init = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const Ev = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
      t.dispatchEvent(new Ev(type, init));
    }
  }
  async function pollIncomingText(timeoutMs) {
    const I = globalThis.GW_KCG_INCOMING;
    const end = Date.now() + timeoutMs;
    for (;;) {
      const txt = I.readIncomingText(document);
      if (txt) return txt;
      if (Date.now() > end) return '';
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  async function getIncomingInfo(timeoutMs) {
    const I = globalThis.GW_KCG_INCOMING;
    if (!I) return null;
    if (incomingCache.docNo === doSno && incomingCache.text) return I.parse(incomingCache.text);
    let txt = I.readIncomingText(document);
    if (!txt) {
      const btns = segButtons();
      const incomingBtn = btns.find((b) => /^來文/.test(String(b.textContent || '').trim()));
      const pressed = btns.find((b) => /x-button-pressed/.test(b.className || ''));
      if (incomingBtn && pressed !== incomingBtn) {
        tapEl(incomingBtn);
        txt = await pollIncomingText(timeoutMs);
        if (pressed) {
          tapEl(pressed);
          await new Promise((r) => setTimeout(r, 400));
        }
      } else {
        txt = await pollIncomingText(Math.min(timeoutMs, 3000));
      }
    }
    if (txt) {
      incomingCache.docNo = doSno;
      incomingCache.text = txt;
      return I.parse(txt);
    }
    return incomingInfo();
  }

  function detectReviewMode() {
    try {
      const parentId = new URLSearchParams((window.parent && window.parent.location && window.parent.location.search) || '').get('id') || '';
      if (parentId === '1453' || parentId === '1456') return true;
      if (parentId === '1442' || parentId === '1459' || parentId === '1452') return false;
    } catch (e) { /* 跨網域略過 */ }
    const ta = document.querySelector('#suggestionText textarea[name="fieldNote"], textarea[name="fieldNote"]');
    const hasHistory = document.querySelectorAll('#listSuggest .x-list-item').length > 0;
    return !!(ta && !ta.disabled && hasHistory);
  }

  // ---------- 接收 MAIN world 準備跳轉送陳/會的通知 ----------
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_PREPARE_ROUTE') return;
    if (!activeJob || !activeJob.autoSend || activeJob.routePrepared) return;
    if (e.data.jobId && activeJob.jobId !== e.data.jobId) return;
    if (Date.now() - activeJob.startedAt > JOB_TIMEOUT_MS) {
      activeJob = null;
      return;
    }
    activeJob.routePrepared = true;
    const pageLevel = ((document.getElementById('決行層級_title') || {}).textContent || '').trim();
    const hint = {
      docNo: activeJob.docNo || doSno,
      label: activeJob.label || '',
      level: activeJob.mode === 'review' ? (pageLevel || activeJob.level || '') : (activeJob.level || ''),
      fileClass: activeJob.mode === 'review' ? '' : (activeJob.fileClass || ''),
      coUnits: Array.isArray(activeJob.coUnits) ? activeJob.coUnits : [],
      mode: activeJob.mode === 'review' ? 'review' : 'sign',
      ts: Date.now(),
    };
    const ack = () => window.postMessage({ type: 'GW_KCG_ROUTE_READY' }, location.origin);
    try {
      chrome.storage.local.set({ kcgRoutingHint: hint }).then(ack, ack);
    } catch (err) {
      ack();
    }
  });

  // ---------- 轉發單次真實點擊／輸入請求給 background（使用既有 debugger 權限，僅限白名單元素） ----------
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_TRUSTED_REQ') return;
    const { reqId, targetKind, action, jobId } = e.data;
    // 別份擴充功能（或別件工作）的請求不回應，避免兩份都回覆、同一動作被執行兩次
    if (jobId && (!activeJob || activeJob.jobId !== jobId)) return;
    const reply = (res) => window.postMessage({
      type: 'GW_KCG_TRUSTED_RES',
      reqId,
      ok: !!(res && res.ok),
      error: (res && res.error) || '',
    }, location.origin);
    if (!activeJob || Date.now() - activeJob.startedAt > JOB_TIMEOUT_MS || activeJob.trustedCount >= MAX_TRUSTED_PER_JOB) {
      if (activeJob && Date.now() - activeJob.startedAt > JOB_TIMEOUT_MS) activeJob = null;
      reply({ ok: false, error: '非擴充功能執行中的簽辦工作，拒絕模擬輸入' });
      return;
    }
    const payload = resolveTrustedTarget(targetKind, action, activeJob);
    if (!payload) {
      reply({ ok: false, error: '非白名單目標或找不到指定元件，拒絕模擬輸入' });
      return;
    }
    activeJob.trustedCount++;
    try {
      chrome.runtime.sendMessage(payload, (res) => {
        if (chrome.runtime.lastError) return reply({ ok: false, error: chrome.runtime.lastError.message });
        reply(res || { ok: false });
      });
    } catch (err) {
      reply({ ok: false, error: String((err && err.message) || err) });
    }
  });

  // ---------- 左下角浮動「✍ 簽辦範本」面板（Shadow DOM） ----------
  const host = document.createElement('div');
  host.id = 'gw-kcg-sign-host';
  const shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { position: fixed; left: 16px; bottom: 16px; z-index: 2147483000; font: 14px/1.5 "Microsoft JhengHei", sans-serif; color: #1c2a21; }
      .fab { border: 2px solid #fff; background: #167942; color: #fff; border-radius: 999px; padding: 8px 14px; font-weight: 700; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,.28); }
      .panel { display: none; position: absolute; left: 0; bottom: 48px; width: 290px; background: #fff; border: 2px solid #167942; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.28); padding: 10px; }
      .panel.open { display: block; }
      .cls { display: flex; flex-wrap: wrap; gap: 6px 10px; font-size: 12.5px; margin: 6px 0; }
      .auto { display: block; font-size: 12.5px; color: #8e1f14; font-weight: 700; margin: 4px 0 6px; }
      .tpl { display: block; width: 100%; text-align: left; margin: 0 0 5px; padding: 6px 9px; border: 1px solid #d1e7d7; background: #f2faf4; border-radius: 6px; cursor: pointer; font: inherit; }
      .tpl:hover { background: #e1f4e6; }
      .tpl small { float: right; color: #2f6f3e; font-size: 11.5px; }
      .fab.review { background: #6d28d9; }
      .panel.review { border-color: #6d28d9; }
      .panel.review .tpl { border-color: #ddd6fe; background: #f5f3ff; }
      .panel.review .tpl:hover { background: #ede9fe; }
      .panel.review .tpl small { color: #5b21b6; }
      .toast { display: none; margin-top: 8px; padding: 6px 10px; border-radius: 8px; background: #14532d; color: #fff; font-size: 13px; max-width: 340px; box-shadow: 0 4px 12px rgba(0,0,0,.25); }
      .toast.show { display: block; }
      .toast.err { background: #991b1b; }
    </style>
    <div class="wrap">
      <div class="panel" id="panel" role="dialog" aria-label="高雄市簽辦範本">
        <div id="panel-title" style="font-weight:700;margin-bottom:4px;">✍ 簽辦範本</div>
        <label class="auto" id="auto-label"><input type="checkbox" id="auto-send" checked> 填好後自動按「送陳/會」</label>
        <div class="cls" id="cls-box"></div>
        <div id="tpl-box"></div>
      </div>
      <button type="button" class="fab" id="fab">✍ 簽辦範本</button>
      <div class="toast" id="toast" role="status"></div>
    </div>`;
  (document.body || document.documentElement).appendChild(host);

  const $ = (id) => (shadow.getElementById ? shadow.getElementById(id) : shadow.querySelector('#' + id));
  const toastEl = $('toast');
  const panelEl = $('panel');
  const fabBtn = $('fab');
  const autoCb = $('auto-send');
  const clsBox = $('cls-box');
  const tplBox = $('tpl-box');

  let toastTimer = null;
  function showToast(msg, isErr) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, 6000);
  }

  function isReviewEligibleTpl(t) {
    if (!t || !t.label) return false;
    if (/\{[^}]+\}/.test(String(t.text || ''))) return false;
    if (Array.isArray(t.coUnits) && t.coUnits.some((x) => x && String(x.unit || '').trim())) return false;
    if (String(t.coUnit || '').trim()) return false;
    return true;
  }

  function renderPanel() {
    const isReview = detectReviewMode();
    const baseT = globalThis.GW_SIGN_TEMPLATES || [];
    const seenLabels = new Set();
    const T = [];
    const pushUnique = (list) => {
      for (const item of list) {
        if (!item || !item.label || seenLabels.has(item.label)) continue;
        seenLabels.add(item.label);
        T.push(item);
      }
    };
    if (isReview) {
      pushUnique(REVIEW_QUICK_TPLS);
      pushUnique(baseT.filter(isReviewEligibleTpl));
    } else {
      pushUnique(baseT);
    }
    const C = globalThis.GW_FILE_CLASSES || [];
    const titleEl = $('panel-title');
    const autoLabel = $('auto-label');
    if (fabBtn) {
      fabBtn.classList.toggle('review', isReview);
      fabBtn.textContent = isReview ? '✍ 主管意見' : '✍ 簽辦範本';
    }
    if (panelEl) panelEl.classList.toggle('review', isReview);
    if (titleEl) titleEl.textContent = isReview ? '✍ 主管核稿／會辦（只填「我的意見」）' : '✍ 簽辦範本';
    if (autoLabel && autoCb) {
      const checked = isReview ? false : autoCb.checked;
      autoLabel.textContent = '';
      autoCb.checked = checked;
      autoLabel.append(autoCb, document.createTextNode(isReview ? ' 填好意見後自動按「送陳/會」（絕不自動按「決行」）' : ' 填好後自動按「送陳/會」'));
    }
    if (clsBox) {
      clsBox.textContent = '';
      clsBox.style.display = isReview ? 'none' : '';
      if (!isReview) {
        C.forEach((c, i) => {
          const lbl = document.createElement('label');
          const inp = document.createElement('input');
          inp.type = 'radio';
          inp.name = 'kcg-cls';
          inp.value = c.cls;
          if (i === 0) inp.checked = true;
          lbl.append(inp, document.createTextNode(` ${c.cls} ${c.name}`));
          clsBox.append(lbl);
        });
      }
    }
    if (tplBox) {
      tplBox.textContent = '';
      T.forEach((t) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tpl';
        const sm = document.createElement('small');
        sm.textContent = isReview ? '我的意見' : (t.level || '第二層決行');
        btn.append(document.createTextNode(t.label || '範本'), sm);
        btn.addEventListener('click', async () => {
          if (panelEl) panelEl.classList.remove('open');
          let tplText = String(t.text || '');
          if (!isReview && globalThis.GW_KCG_INCOMING && globalThis.GW_KCG_INCOMING.hasVars(tplText)) {
            showToast('✍ 正在讀取來文的活動名稱與時間…', false);
            tplText = resolveTemplateVars(tplText, await getIncomingInfo(8000));
          }
          const existingEl = isReview
            ? document.querySelector('#suggestionText textarea[name="fieldNote"], textarea[name="fieldNote"]')
            : document.getElementById('KDRichTextBlock_2_context');
          const existingText = existingEl
            ? String((isReview ? existingEl.value : existingEl.textContent) || '').trim()
            : '';
          const nextText = tplText.trim();
          if (existingText && existingText !== nextText) {
            if (!window.confirm('畫面上已有擬辦／意見內容，確定要用所選範本覆蓋嗎？')) return;
          }
          const picked = (!isReview && clsBox && clsBox.querySelector('input[name=kcg-cls]:checked'));
          const cls = picked ? picked.value : ((C[0] && C[0].cls) || '');
          const cObj = C.find((x) => x.cls === cls) || C[0] || { cls: '', caseNo: '1' };
          const hasUnresolvedPlaceholder = /\{[^}]+\}/.test(tplText);
          const autoSend = hasUnresolvedPlaceholder ? false : !!(autoCb && autoCb.checked);
          const coUnits = Array.isArray(t.coUnits) ? t.coUnits : (t.coUnit ? [{ unit: t.coUnit, parent: t.coUnitParent || '' }] : []);
          runKcgSign(isReview
            ? { docNo: doSno, label: t.label, text: t.text, autoSend, mode: 'review' }
            : { docNo: doSno, label: t.label, text: tplText, level: t.level, fileClass: cObj.cls, caseNo: cObj.caseNo || '1', coUnits, autoSend, hasUnresolvedPlaceholder, mode: 'sign' });
        });
        tplBox.append(btn);
      });
    }
  }

  let jobSeq = 0;
  function runKcgSign(job) {
    return new Promise((resolve) => {
      // 防重入：上一件還在填就不再開第二件，避免兩個流程同時操作同一組視窗
      if (activeJob && Date.now() - activeJob.startedAt <= JOB_TIMEOUT_MS) {
        const msg = '✗ 上一個範本還在填入中，請等它完成後再試';
        showToast(msg, true);
        resolve({ ok: false, sent: false, msg });
        return;
      }
      const jobId = 'kcgjob_' + (++jobSeq) + '_' + Date.now();
      job = Object.assign({}, job, { jobId });
      activeJob = Object.assign({}, job, { routePrepared: false, trustedCount: 0, startedAt: Date.now() });
      showToast(`✍ 正在填入「${job.label || '範本'}」…`, false);
      const timer = setTimeout(() => {
        window.removeEventListener('message', onDone);
        activeJob = null;
        // 通知 MAIN world 中止這件工作，避免回報逾時後頁面又自己按「送陳/會」
        window.postMessage({ type: 'GW_KCG_CANCEL', jobId }, location.origin);
        const msg = '✗ 編輯器逾時未回應，已中止自動填入，請確認畫面已載入完成後再試';
        showToast(msg, true);
        resolve({ ok: false, sent: false, msg });
      }, JOB_TIMEOUT_MS);
      function onDone(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_SIGN_DONE') return;
        if (e.data.jobId && e.data.jobId !== jobId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onDone);
        activeJob = null;
        let doneMsg = e.data.msg || '';
        if (e.data.ok && job.hasUnresolvedPlaceholder) {
          doneMsg += '（尚有未替換變數，已取消自動按「送陳/會」，請手動補填）';
        }
        const res = { docNo: job.docNo || doSno, ok: !!e.data.ok, sent: !!e.data.sent, msg: doneMsg, ts: Date.now() };
        showToast(res.msg, !res.ok);
        try { chrome.storage.local.set({ lastSign: res }).catch(() => {}); } catch (err) { /* ignore */ }
        resolve(res);
      }
      window.addEventListener('message', onDone);
      window.postMessage({ type: 'GW_KCG_SIGN', job }, location.origin);
    });
  }

  if (fabBtn && panelEl) {
    fabBtn.addEventListener('click', () => {
      renderPanel();
      panelEl.classList.toggle('open');
    });
  }

  (globalThis.GW_CONFIG_READY || Promise.resolve()).then(() => {
    renderPanel();
    try {
      chrome.storage.local.get(['pendingSign', 'signAutoSend'], (r) => {
        if (autoCb && r && typeof r.signAutoSend === 'boolean') autoCb.checked = r.signAutoSend;
        const job = r && r.pendingSign;
        if (!job || job.source !== 'kcg') return;
        if (!job.ts || Date.now() - job.ts > MAX_AGE || !job.docNo) {
          chrome.storage.local.remove('pendingSign').catch(() => {});
          return;
        }
        if (!doSno || String(job.docNo).trim() !== String(doSno).trim()) return;
        chrome.storage.local.remove('pendingSign').catch(() => {});
        const resolvedMode = job.mode === 'sign' ? 'sign'
          : job.mode === 'review' ? 'review'
            : (detectReviewMode() ? 'review' : 'sign');
        const safeJob = Object.assign({}, job, { mode: resolvedMode });
        // 清單頁只看得到主旨；編輯器裡有完整來文，可以把 {時間} 等變數補得更準
        const I = globalThis.GW_KCG_INCOMING;
        if (resolvedMode === 'sign' && I && I.hasVars(job.rawText)) {
          getIncomingInfo(8000).then((info) => {
            if (info) {
              safeJob.text = resolveTemplateVars(job.rawText, info);
              safeJob.hasUnresolvedPlaceholder = /\{[^}]+\}/.test(safeJob.text);
              safeJob.autoSend = safeJob.hasUnresolvedPlaceholder ? false : (job.wantAutoSend !== undefined ? !!job.wantAutoSend : !!job.autoSend);
            }
            runKcgSign(safeJob);
          });
          return;
        }
        runKcgSign(safeJob);
      });
    } catch (err) { /* ignore */ }
  });
})();
