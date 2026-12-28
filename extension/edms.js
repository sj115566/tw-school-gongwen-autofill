/*
 * 文書編輯（edms.tycg.gov.tw/DocEditorHome）：
 *   - 從公文系統清單按「✍ 簽辦」選好範本後，編輯器打開時自動填入便簽
 *   - 左下角也有「✍ 簽辦範本」小面板，可直接在編輯器裡套用
 * 只填入，不按儲存、不按傳送；由使用者檢查後自己按。
 */
(function () {
  'use strict';
  if (window.__gwEdms) return;
  window.__gwEdms = true;

  const T = globalThis.GW_SIGN_TEMPLATES || [];
  const C = globalThis.GW_FILE_CLASSES || [];
  const MAX_AGE = 3 * 60 * 1000;

  // ---------- 畫面：左下角分流高亮引導（簽辦模式 vs 決行歸檔模式）＋訊息 ----------
  const host = document.createElement('div');
  host.id = 'gw-sign-host';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { position: fixed; left: 56px; bottom: 18px; z-index: 2147483000; font: 14px/1.5 "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif; color: #1c2a21; }
      button { font: inherit; cursor: pointer; }
      .mode-sign[hidden], .mode-archive[hidden] { display: none !important; }

      /* 左下角高亮主按鈕（共用骨架） */
      .fab {
        position: relative; display: inline-flex; align-items: center; gap: 7px;
        border: 2px solid rgba(255,255,255,.92);
        color: #fff; border-radius: 999px; padding: 10px 16px;
        font-size: 15px; font-weight: 700; letter-spacing: .03em;
        transition: transform .16s ease, box-shadow .16s ease, background .16s ease;
      }
      .fab:hover { transform: translateY(-2px); animation: none; }
      .fab:active { transform: translateY(0); }
      .fab:disabled { opacity: .78; cursor: wait; transform: none; animation: none; }
      .fab-icon { font-size: 16px; line-height: 1; }
      .fab-badge {
        display: inline-block; padding: 1px 7px; border-radius: 999px;
        font-size: 12px; font-weight: 800; line-height: 1.4;
        box-shadow: 0 1px 2px rgba(0,0,0,.15);
      }
      .fab-arrow { font-size: 11px; opacity: .9; transition: transform .18s ease; }

      /* 簽辦模式：翠綠高亮 */
      .fab-sign {
        background: linear-gradient(135deg, #167942 0%, #24a85a 100%);
        box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, .55);
        animation: gw-fab-pulse 2.4s ease-out infinite;
      }
      .fab-sign:hover {
        background: linear-gradient(135deg, #126637 0%, #1e964f 100%);
        box-shadow: 0 10px 24px rgba(22, 121, 66, .52);
      }
      .fab-sign[aria-expanded="true"] {
        background: #14532d;
        box-shadow: 0 4px 12px rgba(20, 83, 45, .38);
        animation: none;
      }
      .fab-sign[aria-expanded="true"] .fab-arrow { transform: rotate(180deg); }
      .fab-sign .fab-badge { background: #fde047; color: #14532d; }
      .fab-sign .fab-badge.warn { background: #fed7aa; color: #9a3412; }

      @keyframes gw-fab-pulse {
        0%   { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, .62); }
        65%  { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 13px rgba(36, 168, 90, 0); }
        100% { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, 0); }
      }

      /* 決行歸檔模式：寶藍高亮（與簽辦流程視覺明確區隔） */
      .fab-archive {
        background: linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%);
        box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, .55);
        animation: gw-archive-pulse 2.4s ease-out infinite;
      }
      .fab-archive:hover {
        background: linear-gradient(135deg, #1e40af 0%, #1d4ed8 100%);
        box-shadow: 0 10px 24px rgba(29, 78, 216, .52);
      }
      .fab-archive .fab-badge { background: #fde047; color: #1e3a8a; }
      /* 熟手模式降噪：使用 3 次以上後停止呼吸脈衝、尺寸略微精巧，不干擾閱讀 */
      .fab.calm { animation: none; padding: 8px 14px; font-size: 14px; }
      .fab.calm:hover { transform: translateY(-2px); }

      @keyframes gw-archive-pulse {
        0%   { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, .62); }
        65%  { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 13px rgba(59, 130, 246, 0); }
        100% { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, 0); }
      }

      /* 首次／引導提示氣泡（共用結構） */
      .guide {
        display: none; position: absolute; left: 0; bottom: 58px; width: 274px;
        color: #fff; border-radius: 12px;
        padding: 11px 12px 10px;
        animation: gw-guide-float 2.6s ease-in-out infinite;
      }
      .guide.show { display: block; }
      .guide::after {
        content: ""; position: absolute; left: 26px; bottom: -9px;
        width: 14px; height: 14px; transform: rotate(45deg);
      }
      .guide-sign {
        background: #133a22; border: 2px solid #4ade80;
        box-shadow: 0 12px 28px rgba(19, 58, 34, .34);
      }
      .guide-sign::after { background: #133a22; border-right: 2px solid #4ade80; border-bottom: 2px solid #4ade80; }
      .guide-sign .guide-desc { color: #ecfdf5; }
      .guide-sign .guide-open { background: #4ade80; color: #0f321c; }
      .guide-sign .guide-open:hover { background: #86efac; }
      .guide-sign .guide-ok { color: #bbf7d0; }

      .guide-archive {
        background: #172554; border: 2px solid #60a5fa;
        box-shadow: 0 12px 28px rgba(23, 37, 84, .36);
      }
      .guide-archive::after { background: #172554; border-right: 2px solid #60a5fa; border-bottom: 2px solid #60a5fa; }
      .guide-archive .guide-desc { color: #eff6ff; }
      .guide-archive .guide-open { background: #60a5fa; color: #0f172a; }
      .guide-archive .guide-open:hover { background: #93c5fd; }
      .guide-archive .guide-ok { color: #bfdbfe; }

      .guide-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
      .guide-title { font-size: 14px; font-weight: 800; color: #fde047; }
      .guide-x {
        border: 0; background: transparent; color: rgba(255,255,255,.78);
        font-size: 14px; line-height: 1; padding: 2px 4px; border-radius: 4px;
      }
      .guide-x:hover { color: #fff; background: rgba(255,255,255,.14); }
      .guide-desc { margin: 0 0 9px; font-size: 12.5px; line-height: 1.5; }
      .guide-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .guide-open {
        border: 0; font-size: 12.5px; font-weight: 800;
        padding: 5px 11px; border-radius: 999px;
      }
      .guide-ok {
        border: 0; background: transparent; font-size: 12px; padding: 4px 6px;
        text-decoration: underline; text-underline-offset: 2px;
      }
      .guide-ok:hover { color: #fff; }

      @keyframes gw-guide-float {
        0%, 100% { transform: translateY(0); }
        50%      { transform: translateY(-4px); }
      }

      /* 展開後的簽辦範本面板（範本多時固定頭尾、中間清單順暢上下捲動，不超出視窗頂端） */
      .panel { display: none; position: absolute; left: 0; bottom: 58px; width: 324px; max-width: calc(100vw - 72px);
        max-height: min(76vh, calc(100vh - 90px)); box-sizing: border-box;
        background: #fff; border: 2px solid #1e874b;
        border-radius: 12px; box-shadow: 0 12px 30px rgba(0,0,0,.26); padding: 12px; }
      .panel.open { display: flex; flex-direction: column; }
      .panel-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 8px; }
      .panel h2 { font-size: 15px; font-weight: 800; margin: 0; color: #14532d; }
      .panel-x { border: 0; background: #eef5f0; color: #2f553c; border-radius: 6px; padding: 2px 7px; font-size: 13px; }
      .panel-x:hover { background: #dbece0; color: #14532d; }
      .panel-tabs { flex: none; display: flex; gap: 6px; margin: 0 0 8px; }
      .panel-tabs[hidden] { display: none; }
      .ptab { flex: 1; border: 1px solid #c9d8cd; background: #f4f8f5; color: #2f553c; border-radius: 8px; padding: 5px 8px; font-size: 12.5px; font-weight: 700; }
      .ptab:hover { background: #e2eee4; }
      .ptab.active { background: #167942; border-color: #167942; color: #fff; }
      .ptab.review.active { background: #6d28d9; border-color: #6d28d9; color: #fff; }
      .rv-group { font-size: 12px; font-weight: 700; color: #6d28d9; margin: 6px 0 4px; padding-left: 2px; }
      .rv-group:first-child { margin-top: 0; }
      .tpl.rv { background: #f5f3ff; border-color: #ddd6fe; }
      .tpl.rv:hover { background: #ede9fe; border-color: #7c3aed; }
      .cls { flex: none; display: flex; gap: 10px; flex-wrap: wrap; margin: 0 0 8px; font-size: 13px; }
      .list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding-right: 4px;
        scrollbar-width: thin; scrollbar-color: #86b898 #edf4ef; }
      .list::-webkit-scrollbar { width: 7px; }
      .list::-webkit-scrollbar-track { background: #edf4ef; border-radius: 999px; }
      .list::-webkit-scrollbar-thumb { background: #86b898; border-radius: 999px; }
      .list::-webkit-scrollbar-thumb:hover { background: #1e874b; }
      .tpl { display: block; width: 100%; box-sizing: border-box; text-align: left; margin: 0 0 6px; padding: 7px 9px; border: 1px solid #c9d8cd; background: #f4f8f5; border-radius: 8px; transition: background .12s ease, border-color .12s ease; }
      .tpl:hover { background: #e2eee4; border-color: #24a85a; }
      .tpl.rec { border: 2px solid #eab308; background: #fefce8; }
      .tpl.rec:hover { background: #fef9c3; }
      .rec-pill { display: inline-block; margin-right: 4px; padding: 0 6px; border-radius: 999px; background: #f59e0b; color: #fff; font-size: 11px; font-weight: 700; }
      .rec-note { font-size: 12px; color: #92400e; background: #fef9c3; border: 1px solid #fde047; border-radius: 6px; padding: 4px 8px; margin: 0 0 7px; }
      .case-banner { flex: none; margin: 0 0 8px; padding: 7px 9px; border-radius: 8px; background: #fffbeb; border: 1.5px solid #d97706; color: #78350f; font-size: 12px; line-height: 1.5; display: grid; gap: 6px; }
      .case-banner[hidden] { display: none; }
      .case-banner-act { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .case-banner-btn { border: 0; border-radius: 999px; padding: 3px 10px; background: #167942; color: #fff; font: 700 12px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .case-banner-btn.skip { background: transparent; color: #78350f; border: 1px solid #d97706; font-weight: 600; }
      .first-guard { flex: none; margin: 4px 0 0; padding: 5px 8px; border-radius: 7px; background: #eff6ff; border: 1px solid #93c5fd; color: #1e3a8a; font-size: 11.5px; line-height: 1.45; }
      .first-guard[hidden] { display: none; }
      .email-back { position: fixed; inset: 0; z-index: 2147483050; background: rgba(15,23,42,.5); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .email-card { width: min(620px, 100%); max-height: 86vh; display: flex; flex-direction: column; background: #fff; color: #1e293b; border-radius: 12px; overflow: hidden; box-shadow: 0 18px 46px rgba(0,0,0,.35); }
      .email-h { display: flex; align-items: center; justify-content: space-between; padding: 11px 15px; background: #0f766e; color: #fff; font-weight: 700; font-size: 15px; }
      .email-h button { border: 0; background: rgba(255,255,255,.18); color: #fff; border-radius: 6px; padding: 2px 8px; }
      .email-b { padding: 12px 15px; overflow-y: auto; font-size: 13.5px; }
      .email-b input { width: 100%; box-sizing: border-box; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; margin: 4px 0 10px; font: inherit; }
      .email-prev { white-space: pre-wrap; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 9px 11px; max-height: 220px; overflow-y: auto; font-size: 13px; line-height: 1.55; }
      .email-f { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; padding: 10px 15px; border-top: 1px solid #e2e8f0; background: #f8fafc; }
      .em-btn { border: 1px solid #cbd5e1; background: #fff; color: #1e293b; border-radius: 8px; padding: 6px 12px; font-weight: 700; font-size: 13px; }
      .em-btn.pri { background: #0f766e; border-color: #0f766e; color: #fff; }
      .tpl small { display: block; color: #3d4f43; font-size: 12px; }
      .note { flex: none; display: block; font-size: 12px; color: #3d4f43; margin: 6px 0 0; padding-top: 6px; border-top: 1px solid #e2eee4; }
      .toast { position: fixed; left: 50%; top: 56px; transform: translateX(-50%); width: min(640px, calc(100vw - 32px)); padding: 11px 14px; border-radius: 10px;
        background: #1c2a21; color: #fff; box-shadow: 0 10px 28px rgba(0,0,0,.32); display: none; z-index: 2147483001; }
      .toast.show { display: flex; align-items: flex-start; gap: 10px; }
      .toast.err { background: #8e1f14; border: 2px solid #fca5a5; }
      .toast-body { flex: 1; min-width: 0; font-size: 13.5px; line-height: 1.55; white-space: pre-line; }
      .toast-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .toast-btn { border: 0; border-radius: 999px; padding: 4px 11px; font-size: 12.5px; font-weight: 700; cursor: pointer; background: #fde047; color: #1c2a21; }
      .toast-btn:hover { filter: brightness(1.06); }
      .toast-x { border: 0; background: rgba(255,255,255,.16); color: #fff; border-radius: 6px; padding: 2px 8px; font-size: 13px; flex: none; }
      .toast-x:hover { background: rgba(255,255,255,.28); }
      button:focus-visible, input:focus-visible { outline: 3px solid #c0392b; outline-offset: 2px; }

      @media (prefers-reduced-motion: reduce) {
        .fab, .guide { animation: none; transition: none; }
      }
    </style>
    <div class="wrap">
      <!-- 簽辦流程專用 UI（主辦公文） -->
      <div class="mode-sign">
        <div class="guide guide-sign" role="region" aria-label="快速簽辦功能引導">
          <div class="guide-head">
            <span class="guide-title">✨ 點這裡一鍵自動簽辦</span>
            <button class="guide-x" type="button" aria-label="關閉簽辦提示">✕</button>
          </div>
          <p class="guide-desc">不用重複手打便簽！點開選範本，自動填好檔號、決行層級與擬辦內容。</p>
          <div class="guide-actions">
            <button class="guide-open" type="button">立即打開範本 →</button>
            <button class="guide-ok" type="button">我知道了</button>
          </div>
        </div>
        <div class="panel" role="dialog" aria-label="簽辦範本">
          <div class="panel-head">
            <h2>✍ 簽辦範本（自動填便簽）</h2>
            <button class="panel-x" type="button" aria-label="關閉簽辦範本">✕</button>
          </div>
          <div class="panel-tabs" role="tablist" hidden>
            <button class="ptab active" type="button" role="tab" data-tab="sign" aria-selected="true">✍ 擬辦範本</button>
            <button class="ptab review" type="button" role="tab" data-tab="review" aria-selected="false">🟣 會辦／核稿意見</button>
          </div>
          <div class="case-banner" hidden role="status"></div>
          <div class="cls" role="radiogroup" aria-label="檔號"></div>
          <div class="list"></div>
          <label class="note"><input type="checkbox" class="auto"> <span class="auto-label">填好後自動傳送（陳核／會辦／核稿，系統會先儲存）</span></label>
          <div class="first-guard" hidden role="status"></div>
        </div>
        <button class="fab fab-sign" type="button" aria-expanded="false" title="點這裡開啟一鍵簽辦範本，自動填好檔號、決行層級與便簽內容">
          <span class="fab-icon" aria-hidden="true">⚡</span>
          <span class="fab-text">一鍵簽辦範本</span>
          <span class="fab-badge">快速</span>
          <span class="fab-arrow" aria-hidden="true">▲</span>
        </button>
      </div>

      <!-- 決行歸檔專用 UI（決行公文） -->
      <div class="mode-archive" hidden>
        <div class="guide guide-archive" role="region" aria-label="一鍵歸檔功能引導">
          <div class="guide-head">
            <span class="guide-title">🗄 決行公文可直接一鍵歸檔</span>
            <button class="guide-x" type="button" aria-label="關閉歸檔提示">✕</button>
          </div>
          <p class="guide-desc">這份公文已進入決行階段，點下方按鈕就能自動「傳送歸檔 → 檔管人員」。</p>
          <div class="guide-actions">
            <button class="guide-open" type="button">立即一鍵歸檔 →</button>
            <button class="guide-ok" type="button">我知道了</button>
          </div>
        </div>
        <button class="fab fab-archive" type="button" title="存查歸檔：自動執行「傳送歸檔 → 檔管人員」並完成確定">
          <span class="fab-icon" aria-hidden="true">🗄</span>
          <span class="fab-text">一鍵歸檔</span>
          <span class="fab-badge">決行存查</span>
        </button>
      </div>
    </div>
    <div class="toast" role="status" aria-live="polite">
      <div class="toast-body">
        <div class="toast-msg"></div>
        <div class="toast-actions" hidden></div>
      </div>
      <button class="toast-x" type="button" aria-label="關閉提示">✕</button>
    </div>`;
  const $ = (s) => shadow.querySelector(s);
  const modeSign = $('.mode-sign');
  const modeArchive = $('.mode-archive');
  const panel = $('.panel');
  const fab = $('.fab-sign');
  const fabBadge = $('.fab-sign .fab-badge');
  const guide = $('.guide-sign');
  const archiveBtn = $('.fab-archive');
  const archiveText = $('.fab-archive .fab-text');
  const archiveGuide = $('.guide-archive');
  const toast = $('.toast');
  const toastMsg = $('.toast-msg');
  const toastActions = $('.toast-actions');
  let toastTimer = 0;
  let guideDismissed = false;
  let fabUsedCount = 0;
  let archiveGuideDismissed = false;
  let archiveUsedCount = 0;
  let storageLoaded = false;
  let isArchiveMode = false;
  let running = false;
  let archiving = false;
  $('.toast-x').addEventListener('click', () => toast.classList.remove('show'));
  function say(msg, err, ms, actions) {
    toastMsg.textContent = msg;
    toast.classList.toggle('err', !!err);
    toastActions.textContent = '';
    if (Array.isArray(actions) && actions.length) {
      for (const act of actions) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'toast-btn';
        b.textContent = act.label;
        if (act.title) b.title = act.title;
        b.addEventListener('click', act.onClick);
        toastActions.appendChild(b);
      }
      toastActions.hidden = false;
    } else {
      toastActions.hidden = true;
    }
    toast.classList.add('show');
    clearTimeout(toastTimer);
    if (ms !== 0) toastTimer = setTimeout(() => toast.classList.remove('show'), ms || 8000);
  }
  const WISH_ACTION = { label: '💬 回報／許願', onClick: () => window.open('https://cagoooo.github.io/Akai/wish/', '_blank', 'noopener,noreferrer') };
  // 出錯時的「📋 複製問題資訊」：只帶版本、步驟、錯誤代碼（見 diag.js）
  function diagActions(info) {
    const D = globalThis.GW_DIAG;
    return D ? [{ label: D.LABEL, title: D.TITLE, onClick: (e) => D.copy(info, e.currentTarget) }] : [];
  }
  function hideGuide(persist) {
    guide.classList.remove('show');
    if (persist) {
      guideDismissed = true;
      try { chrome.storage.local.set({ edmsGuideDismissed: true }); } catch (e) { /* ignore */ }
    }
  }
  function hideArchiveGuide(persist) {
    archiveGuide.classList.remove('show');
    if (persist) {
      archiveGuideDismissed = true;
      try { chrome.storage.local.set({ edmsArchiveGuideDismissed: true }); } catch (e) { /* ignore */ }
    }
  }
  function setPanelOpen(open) {
    if (isArchiveMode && open) return;
    panel.classList.toggle('open', open);
    fab.setAttribute('aria-expanded', String(open));
    if (open) {
      fabUsedCount += 1;
      applyCalmMode();
      const shouldPersist = fabUsedCount >= 2;
      hideGuide(shouldPersist);
      try { chrome.storage.local.set({ edmsFabUsedCount: fabUsedCount }); } catch (e) { /* ignore */ }
    }
  }
  function showActiveGuideIfNeeded() {
    if (!storageLoaded || running || archiving) return;
    if (isArchiveMode) {
      guide.classList.remove('show');
      if (!archiveGuideDismissed) archiveGuide.classList.add('show');
    } else {
      archiveGuide.classList.remove('show');
      if (!guideDismissed && !panel.classList.contains('open')) guide.classList.add('show');
    }
  }
  function allSameOriginDocs() {
    const docs = [document];
    for (let i = 0; i < window.frames.length; i++) {
      try {
        if (window.frames[i].document) docs.push(window.frames[i].document);
      } catch (e) { /* 跨網域略過 */ }
    }
    return docs;
  }
  function ensureHostMounted() {
    if (document.body && !host.isConnected) document.body.appendChild(host);
  }
  let lastSubjectHint = '';
  // 依頁面是否出現「傳送歸檔」切換左下角模式：決行歸檔頁只顯示「一鍵歸檔」，主辦公文頁顯示「一鍵簽辦範本」
  function syncMode() {
    ensureHostMounted();
    const nextArchive = hasArchiveMenu();
    if (nextArchive !== isArchiveMode) {
      isArchiveMode = nextArchive;
      modeSign.hidden = isArchiveMode;
      modeArchive.hidden = !isArchiveMode;
      if (isArchiveMode) {
        panel.classList.remove('open');
        fab.setAttribute('aria-expanded', 'false');
        guide.classList.remove('show');
      } else {
        archiveGuide.classList.remove('show');
      }
      showActiveGuideIfNeeded();
    }
    // 垂直／水平分割切換或在文稿總管換份公文時，若來文主旨更新且面板沒開著，自動刷新本機推薦範本
    if (!isArchiveMode && !panel.classList.contains('open')) {
      const subj = readSubjectHint();
      if (subj !== lastSubjectHint) {
        lastSubjectHint = subj;
        renderLists();
      }
    }
  }
  // 熟手模式：用過 3 次以上自動降噪（關閉脈衝動畫、略微縮小）
  function applyCalmMode() {
    fab.classList.toggle('calm', fabUsedCount >= 3);
    archiveBtn.classList.toggle('calm', archiveUsedCount >= 3);
  }
  // 還沒看過引導的組長，進入頁面稍等選單就緒後自動浮出對應引導氣泡；按過「我知道了」或使用 2 次後不再干擾
  try {
    chrome.storage.local.get(['edmsGuideDismissed', 'edmsFabUsedCount', 'edmsArchiveGuideDismissed', 'edmsArchiveUsedCount']).then((r) => {
      guideDismissed = !!r.edmsGuideDismissed;
      fabUsedCount = Number(r.edmsFabUsedCount) || 0;
      archiveGuideDismissed = !!r.edmsArchiveGuideDismissed;
      archiveUsedCount = Number(r.edmsArchiveUsedCount) || 0;
      storageLoaded = true;
      applyCalmMode();
      setTimeout(() => { syncMode(); showActiveGuideIfNeeded(); }, 350);
    });
  } catch (e) {
    storageLoaded = true;
    setTimeout(() => { syncMode(); showActiveGuideIfNeeded(); }, 350);
  }

  // 範本、檔號來自每位組長自己的設定（讀完設定才畫；設定頁改了會即時更新）
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  let panelTab = 'sign'; // 'sign' 擬辦範本 | 'review' 我的會辦／核稿意見
  let savedSignAutoSend = true;
  let firstSignGuardActive = false;
  let autoUserToggled = false;
  let schoolCaseStyle = null; // { style: 'unpadded'|'padded', sample: '1'|'01' }
  let caseStyleDismissed = '';
  let reviewItems = [];
  function syncAutoCheckbox() {
    const cb = $('.auto');
    const lbl = $('.auto-label');
    const fg = $('.first-guard');
    if (lbl) lbl.textContent = `填好後自動傳送（陳核／會辦／核稿${globalThis.GW_ALLOW_DECISION_SEND ? '／決行' : ''}，系統會先儲存）`;
    if (cb) cb.checked = panelTab === 'review' ? false : (firstSignGuardActive && !autoUserToggled ? false : savedSignAutoSend);
    if (fg) {
      const show = panelTab === 'sign' && firstSignGuardActive && !autoUserToggled;
      fg.hidden = !show;
      if (show) fg.textContent = '🔰 首次試跑保護：第 1 份先幫您填好便簽不自動傳送，確認貴校檔號／案次號正確後手動存一次即可（也可自行勾選，成功 1 份後自動恢復勾選）';
    }
  }
  function renderCaseStyleBanner() {
    const box = $('.case-banner');
    if (!box) return;
    const cs = globalThis.GW_CASE_STYLE;
    const st = schoolCaseStyle && schoolCaseStyle.style;
    if (panelTab !== 'sign' || !cs || !st || caseStyleDismissed === st || !C.length) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    const bad = cs.findMismatches(C, st);
    if (!bad.length) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    const sample = cs.sampleOf(st);
    const label = cs.labelOf(st);
    box.textContent = '';
    const msg = document.createElement('div');
    msg.textContent = `💡 偵測到貴校已辦公文案次號為${label}，目前設定有 ${bad.length} 組檔號位數不同，簽辦可能遇 306 未立案`;
    const act = document.createElement('div');
    act.className = 'case-banner-act';
    const fixBtn = document.createElement('button');
    fixBtn.type = 'button';
    fixBtn.className = 'case-banner-btn';
    fixBtn.textContent = `✨ 一鍵改成貴校格式（${sample}）`;
    fixBtn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      try {
        const r = await chrome.storage.local.get('gwConfig');
        const prev = (r && r.gwConfig) || {};
        const src = Array.isArray(prev.classes) && prev.classes.length ? prev.classes : C;
        const nextClasses = cs.applyToClasses(src, st);
        const nextCfg = {
          version: 1,
          ...prev,
          classes: nextClasses,
          templates: (Array.isArray(prev.templates) && prev.templates.length) ? prev.templates : T.map((x) => ({ ...x })),
          updatedAt: new Date().toISOString(),
        };
        await chrome.storage.local.set({ gwConfig: nextCfg });
        if (globalThis.GW_APPLY_CONFIG) globalThis.GW_APPLY_CONFIG(nextCfg);
        renderLists();
        say(`✓ 已把檔號案次號全部改為貴校格式（${sample}），放心簽辦！`, false, 6000);
      } catch (e) {
        say('⚠ 更新失敗，請到「⚙ 我的設定」修改案次號後儲存。', true, 6000);
      }
    });
    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'case-banner-btn skip';
    skipBtn.textContent = '先略過';
    skipBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      caseStyleDismissed = st;
      try { chrome.storage.local.set({ gwCaseStyleDismissed: st }); } catch (e) { /* ignore */ }
      renderCaseStyleBanner();
    });
    act.append(fixBtn, skipBtn);
    box.append(msg, act);
    box.hidden = false;
  }
  function renderLists() {
    const mine = globalThis.GW_REVIEW_TEMPLATES || null;
    const hasReview = !!(mine && ((mine.co && mine.co.length) || (mine.check && mine.check.length)));
    if (!hasReview && panelTab === 'review') panelTab = 'sign';
    const tabsEl = $('.panel-tabs');
    if (tabsEl) {
      tabsEl.hidden = !hasReview;
      for (const b of tabsEl.querySelectorAll('.ptab')) {
        const on = b.dataset.tab === panelTab;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', String(on));
      }
    }
    syncAutoCheckbox();
    renderCaseStyleBanner();
    if (!globalThis.GW_CONFIGURED && !hasReview) {
      fabBadge.textContent = '待設定';
      fabBadge.classList.add('warn');
      $('.cls').innerHTML = '';
      $('.list').innerHTML = '<p class="note">還沒設定自己的擬辦範本和檔號。</p><button class="tpl gw-setup" type="button">⚙ 第一次使用：填寫我的設定</button><button class="tpl gw-email-here" type="button"><small>✉ 轉寄此件 Email（Alt+Shift+E）</small></button>';
      return;
    }
    fabBadge.textContent = '快速';
    fabBadge.classList.remove('warn');
    $('.cls').innerHTML = C.map((c, i) => `<label><input type="radio" name="cls" value="${esc(c.cls)}" ${i === 0 ? 'checked' : ''}> ${esc(c.cls)} ${esc(c.name)}</label>`).join('');
    if (panelTab === 'review' && hasReview) {
      reviewItems = [...(mine.co || []), ...(mine.check || [])];
      const groupHead = (i) => (i === 0 || reviewItems[i].kind !== reviewItems[i - 1].kind
        ? `<div class="rv-group">${reviewItems[i].kind === 'co' ? '會辦意見' : '核稿意見'}</div>` : '');
      $('.list').innerHTML = reviewItems.map((t, i) =>
        `${groupHead(i)}<button class="tpl rv" type="button" data-rv-i="${i}">${esc(t.label)}<small>內容：${esc(t.text.split('\n').join(' '))}｜${esc(t.level)}</small></button>`).join('') +
        '<button class="tpl gw-email-here" type="button"><small>✉ 轉寄此件 Email（純本機・Alt+Shift+E）</small></button>' +
        '<button class="tpl gw-setup" type="button"><small>⚙ 修改會辦／核稿意見與檔號</small></button>';
      return;
    }
    const subj = readSubjectHint();
    const rec = globalThis.GW_RECOMMEND_TEMPLATE ? globalThis.GW_RECOMMEND_TEMPLATE(T, subj) : null;
    const coTag = (t) => (globalThis.GW_CO_SUMMARY ? globalThis.GW_CO_SUMMARY(t) : (t.coUnit ? '＋會辦' + (t.coUnitParent || t.coUnit) : ''));
    $('.list').innerHTML = (rec ? `<div class="rec-note">✨ 本機推薦「<b>${esc(rec.label)}</b>」（${esc(rec.reason)}）</div>` : '') +
      T.map((t, i) => `<button class="tpl${rec && rec.index === i ? ' rec' : ''}" type="button" data-i="${i}">${rec && rec.index === i ? '<span class="rec-pill">推薦</span>' : ''}${esc(t.label)}<small>內容：${esc(t.text.split('\n').join(' '))}｜${esc(t.level)}${esc(coTag(t))}</small></button>`).join('') +
      '<button class="tpl gw-email-here" type="button"><small>✉ 轉寄此件 Email（純本機・Alt+Shift+E）</small></button>' +
      '<button class="tpl gw-setup" type="button"><small>⚙ 修改我的範本與檔號</small></button>';
  }
  renderLists();
  (globalThis.GW_CONFIG_READY || Promise.resolve()).then(renderLists);
  globalThis.addEventListener('gw-config-changed', renderLists);
  fab.addEventListener('click', () => setPanelOpen(!panel.classList.contains('open')));
  $('.panel-x').addEventListener('click', () => setPanelOpen(false));
  $('.guide-sign .guide-x').addEventListener('click', () => hideGuide(true));
  $('.guide-sign .guide-ok').addEventListener('click', () => hideGuide(true));
  $('.guide-sign .guide-open').addEventListener('click', () => {
    hideGuide(true);
    setPanelOpen(true);
  });
  $('.guide-archive .guide-x').addEventListener('click', () => hideArchiveGuide(true));
  $('.guide-archive .guide-ok').addEventListener('click', () => hideArchiveGuide(true));
  $('.guide-archive .guide-open').addEventListener('click', () => {
    hideArchiveGuide(true);
    triggerArchiveNow();
  });
  archiveBtn.addEventListener('click', () => {
    archiveUsedCount += 1;
    applyCalmMode();
    hideArchiveGuide(archiveUsedCount >= 2);
    try { chrome.storage.local.set({ edmsArchiveUsedCount: archiveUsedCount }); } catch (e) { /* ignore */ }
    triggerArchiveNow();
  });
  document.addEventListener('click', (e) => {
    if (panel.classList.contains('open') && !e.composedPath().includes(host)) setPanelOpen(false);
  });
  function readSubjectHint() {
    try {
      for (const d of allSameOriginDocs()) {
        const m = ((d.body && (d.body.innerText || d.body.textContent)) || '').match(/主\s*旨\s*[：:]\s*([^\n]{2,120})/);
        if (m) return m[1].trim();
      }
      return '';
    } catch (e) { return ''; }
  }
  let emailWaiter = null;
  function requestEmailFromEdms() {
    if (emailWaiter) return;
    panel.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    say('正在整理目前公文的 Email 轉寄草稿…', false, 0);
    window.postMessage({ type: 'GW_EXTRACT_EMAIL_INFO' }, '*');
    emailWaiter = setTimeout(() => { emailWaiter = null; say('⚠ 讀不到目前公文內容，請先確認公文已載入完成。', true, 6000); }, 4000);
  }
  function bumpStat(kind) {
    try {
      const d = new Date();
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      chrome.storage.local.get('gwStats', (r) => {
        const cur = (r && r.gwStats && r.gwStats.month === mk) ? { ...r.gwStats } : { month: mk, sign: 0, archive: 0, post: 0, save: 0, email: 0 };
        cur[kind] = (Number(cur[kind]) || 0) + 1;
        chrome.storage.local.set({ gwStats: cur });
      });
    } catch (e) { /* ignore */ }
  }
  function isCtxInvalid(err) {
    try { if (!chrome || !chrome.runtime || !chrome.runtime.id) return true; } catch (e) { return true; }
    return /context invalidated|message port closed/i.test(String((err && err.message) || err || ''));
  }
  function sayReloadNeeded() {
    say('🔄 「公文自動填入」剛剛在背景自動更新到最新版囉！按下方按鈕重新整理這頁就能繼續使用～', true, 0, [
      { label: '🔄 立即重新整理', onClick: () => location.reload() },
    ]);
  }
  function openEdmsEmailModal(draft) {
    const old = shadow.querySelector('.email-back');
    if (old) old.remove();
    const groups = Array.isArray(globalThis.GW_EMAIL_GROUPS) ? globalThis.GW_EMAIL_GROUPS : [];
    const back = document.createElement('div');
    back.className = 'email-back';
    back.innerHTML = `<div class="email-card" role="dialog" aria-modal="true" aria-label="轉寄公文 Email 草稿">
      <div class="email-h"><span>✉ 轉寄公文 Email 草稿（純本機・零 AI）</span><button type="button" class="em-x" aria-label="關閉">✕</button></div>
      <div class="email-b">
        <div style="font-size:12.5px;color:#0f766e;margin-bottom:6px;">${draft.speedPrefix ? '<b>' + esc(draft.speedPrefix) + '</b> ' : ''}已從目前編輯畫面整理好主旨與說明（若需夾帶完整附件 PDF，也可回公文清單點「✉ 轉寄」）。</div>
        ${draft.skipped && draft.skipped.length ? `<div style="font-size:12px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:4px 8px;margin-bottom:8px;">已略過干擾檔：${esc(draft.skipped.join('、'))}</div>` : ''}
        <label><b>收件人（選填，可點群組帶入）</b><input type="text" class="em-to" placeholder="例：a@school.tyc.edu.tw, b@school.tyc.edu.tw"></label>
        ${groups.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 8px;">${groups.map((g, gi) => `<button type="button" class="em-btn em-grp" data-gi="${gi}" style="border-color:#0f766e;color:#0f766e;background:#f0fdfa;padding:2px 9px;border-radius:999px;font-size:12px;">＋ ${esc(g.name)}</button>`).join('')}</div>` : ''}
        <label><b>信件主旨</b><input type="text" class="em-subj" value="${esc(draft.subject)}"></label>
        <b>信件內文預覽</b>
        <div class="email-prev">${esc(draft.plainBody)}</div>
        <div class="em-st" style="font-size:12.5px;color:#0f766e;margin-top:6px;"></div>
      </div>
      <div class="email-f">
        ${draft.calendar && draft.calendar.url ? `<button type="button" class="em-btn em-cal" title="加入 Google 日曆（${esc(draft.calendar.dateLabel || '')}）">📅 加入日曆</button>` : ''}
        <button type="button" class="em-btn em-copyid" title="複製「文號｜主旨」">📋 複製文號＋主旨</button>
        <button type="button" class="em-btn em-a11y" title="複製 AA/AAA 無障礙 HTML 原始碼">&lt;/&gt; 複製無障礙 HTML</button>
        <button type="button" class="em-btn em-copy">📋 複製內文</button>
        <button type="button" class="em-btn em-mailto">預設信箱開啟</button>
        <button type="button" class="em-btn pri em-gmail">開啟 Gmail 寫信</button>
      </div>
    </div>`;
    const prevActive = shadow.activeElement || document.activeElement;
    const close = () => {
      back.remove();
      if (prevActive && prevActive.focus) { try { prevActive.focus(); } catch (e) { /* ignore */ } }
    };
    back.querySelector('.em-x').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const list = [...back.querySelectorAll('button:not([disabled]), input:not([disabled])')].filter((x) => x.getClientRects().length);
      if (!list.length) return;
      const head = list[0];
      const tail = list[list.length - 1];
      if (e.shiftKey && shadow.activeElement === head) { e.preventDefault(); tail.focus(); }
      else if (!e.shiftKey && shadow.activeElement === tail) { e.preventDefault(); head.focus(); }
    });
    const st = back.querySelector('.em-st');
    const toIn = back.querySelector('.em-to');
    back.querySelectorAll('.em-grp').forEach((chip) => {
      chip.addEventListener('click', () => {
        const g = groups[Number(chip.dataset.gi)];
        if (!g) return;
        const cur = toIn.value.trim();
        toIn.value = cur ? `${cur}, ${g.to}` : g.to;
        st.textContent = `✓ 已加入群組「${g.name}」`;
      });
    });
    const copyIt = async () => {
      try {
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
          await navigator.clipboard.write([new ClipboardItem({
            'text/html': new Blob([draft.htmlBody || ''], { type: 'text/html' }),
            'text/plain': new Blob([draft.plainBody || ''], { type: 'text/plain' }),
          })]);
          return true;
        }
      } catch (e) { /* fallback */ }
      try { await navigator.clipboard.writeText(draft.plainBody || ''); return true; } catch (e) { return false; }
    };
    const buildUrls = () => {
      const to = toIn.value.trim();
      const su = back.querySelector('.em-subj').value.trim() || draft.subject;
      const body = draft.plainBody.length > 1500 ? draft.plainBody.slice(0, 1480) + '\n…（完整內容請按「複製內文」貼上）' : draft.plainBody;
      return {
        gmail: `https://mail.google.com/mail/?view=cm&fs=1${to ? '&to=' + encodeURIComponent(to) : ''}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
        mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
      };
    };
    const calBtn = back.querySelector('.em-cal');
    if (calBtn && draft.calendar && draft.calendar.url) {
      calBtn.addEventListener('click', () => {
        window.open(draft.calendar.url, '_blank', 'noopener');
        st.textContent = `✓ 已開啟 Google 日曆草稿（${draft.calendar.dateLabel}），確認後按「儲存」即可！`;
      });
    }
    back.querySelector('.em-copyid').addEventListener('click', async () => {
      const mNo = (draft.plainBody.match(/發文字號[：:]\s*([^\n]+)/) || [])[1] || pageDocNo();
      const txt = [mNo.trim(), back.querySelector('.em-subj').value.trim() || draft.subject].filter(Boolean).join('｜');
      try { await navigator.clipboard.writeText(txt); st.textContent = `✓ 已複製：${txt}`; }
      catch (e) { st.textContent = '⚠ 複製失敗'; }
    });
    back.querySelector('.em-a11y').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(draft.a11yHtml || draft.htmlBody || '');
        st.textContent = '✓ 已複製 AA/AAA 無障礙 HTML 原始碼！';
      } catch (e) { st.textContent = '⚠ 複製 HTML 失敗'; }
    });
    let emailStatCounted = false;
    const markEmailUsed = () => {
      if (emailStatCounted) return;
      emailStatCounted = true;
      bumpStat('email');
    };
    back.querySelector('.em-copy').addEventListener('click', async () => {
      const ok = await copyIt();
      if (ok) markEmailUsed();
      st.textContent = ok ? '✓ 已複製乾淨排版內文！' : '⚠ 複製失敗，請手動選取文字複製';
    });
    back.querySelector('.em-gmail').addEventListener('click', async () => {
      await copyIt();
      markEmailUsed();
      window.open(buildUrls().gmail, '_blank', 'noopener');
      st.textContent = '✓ 已開啟 Gmail 並預填主旨／內文（完整排版內文已複製）';
    });
    back.querySelector('.em-mailto').addEventListener('click', async () => {
      await copyIt();
      markEmailUsed();
      location.href = buildUrls().mailto;
    });
    shadow.appendChild(back);
    setTimeout(() => toIn.focus(), 20);
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_EMAIL_INFO_RESULT') return;
    if (emailWaiter) { clearTimeout(emailWaiter); emailWaiter = null; }
    const info = ev.data.info || {};
    toast.classList.remove('show');
    try {
      chrome.runtime.sendMessage({
        type: 'GW_EMAIL_FROM_TEXT',
        meta: { docNo: pageDocNo(), agency: info.agency || '', date: info.date || '', speed: info.speed || '', subject: info.subject || readSubjectHint() },
        bodyText: info.bodyText || '',
        attachmentNames: info.attachmentNames || [],
      }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          if (isCtxInvalid(chrome.runtime.lastError)) sayReloadNeeded();
          else say('⚠ 整理轉寄草稿失敗，請稍後再試', true, 0, diagActions({ place: 'email', msg: '整理轉寄' }));
          return;
        }
        openEdmsEmailModal(res.draft);
      });
    } catch (e) {
      if (isCtxInvalid(e)) sayReloadNeeded();
      else say('⚠ 整理轉寄草稿失敗，請稍後再試', true, 0, diagActions({ place: 'email', msg: '整理轉寄' }));
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (panel.classList.contains('open')) setPanelOpen(false);
      const eb = shadow.querySelector('.email-back');
      if (eb) {
        const x = eb.querySelector('.em-x');
        if (x) x.click(); else eb.remove();
      }
    } else if (e.altKey && e.shiftKey && (e.key === 'E' || e.key === 'e')) {
      e.preventDefault();
      requestEmailFromEdms();
    }
  });
  shadow.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('.ptab');
    if (tabBtn && tabBtn.dataset.tab) {
      panelTab = tabBtn.dataset.tab;
      renderLists();
      return;
    }
    if (e.target.closest('.gw-email-here')) {
      requestEmailFromEdms();
      return;
    }
    if (e.target.closest('.gw-setup')) {
      try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { sayReloadNeeded(); }
      return;
    }
    const b = e.target.closest('.tpl');
    if (!b) return;
    const isRv = b.dataset.rvI !== undefined;
    const t = isRv ? reviewItems[Number(b.dataset.rvI)] : T[Number(b.dataset.i)];
    if (!t) return;
    if (!C.length && !isRv) { // 會辦／核稿只填意見，沒設定常用檔號也能用
      panel.classList.remove('open');
      fab.setAttribute('aria-expanded', 'false');
      openFix({ field: 'cls', msg: '還沒設定檔號，請先到「⚙ 我的設定」填寫常用分類號' });
      say('⚠ 還沒設定檔號（已開啟「⚙ 我的設定」並框出檔號欄位）', true, 0);
      return;
    }
    const cls = (shadow.querySelector('input[name=cls]:checked') || {}).value || (C[0] && C[0].cls) || '';
    const c = C.find((x) => x.cls === cls) || C[0] || { cls: '', caseNo: '01' };
    panel.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    // 設定有問題就不開始填，直接帶到「我的設定」那一格
    const fix = globalThis.GW_CHECK_CO && globalThis.GW_CHECK_CO(t);
    if (fix) {
      openFix(fix);
      say(`⚠ ${fix.msg}（已開啟「⚙ 我的設定」並框出那一格）`, true, 0);
      return;
    }
    const autoSend = $('.auto').checked;
    // 「自動傳送」的記憶只給擬辦範本用；會辦／核稿意見預設不勾，不改動主辦設定；
    // 若新手試跑安全帶自動幫她取消勾選且她沒手動切換，不把 signAutoSend: false 永久鎖死（第 1 份成功後自動恢復）
    if (!isRv && (!firstSignGuardActive || autoUserToggled || autoSend)) {
      savedSignAutoSend = autoSend;
      firstSignGuardActive = false;
      try { chrome.storage.local.set({ signAutoSend: autoSend }); } catch (err) { /* ignore */ }
    }
    run({ text: t.text, level: t.level, coUnit: t.coUnit || '', coUnitParent: t.coUnitParent || '', coUnits: t.coUnits || [], review: isRv, reviewKind: isRv ? (t.kind || '') : '', label: t.label, fileClass: c.cls, caseNo: c.caseNo, autoSend, allowDecisionSend: !!globalThis.GW_ALLOW_DECISION_SEND });
  });
  const autoCb = $('.auto');
  if (autoCb) {
    autoCb.addEventListener('change', () => {
      if (panelTab === 'sign') {
        autoUserToggled = true;
        savedSignAutoSend = autoCb.checked;
        firstSignGuardActive = false;
        syncAutoCheckbox();
      }
    });
  }
  // 讀取自動傳送記憶、新手安全帶狀態與偵測到的貴校案次號格式
  try {
    chrome.storage.local.get(['signAutoSend', 'gwSignSuccessCount', 'gwStats', 'gwSchoolCaseStyle', 'gwCaseStyleDismissed']).then((r) => {
      const st = r || {};
      firstSignGuardActive = !!(globalThis.GW_FIRST_SIGN_GUARD && globalThis.GW_FIRST_SIGN_GUARD(st));
      savedSignAutoSend = typeof st.signAutoSend === 'boolean' ? st.signAutoSend : !firstSignGuardActive;
      if (st.gwSchoolCaseStyle && st.gwSchoolCaseStyle.style) schoolCaseStyle = st.gwSchoolCaseStyle;
      if (typeof st.gwCaseStyleDismissed === 'string') caseStyleDismissed = st.gwCaseStyleDismissed;
      syncAutoCheckbox();
      renderCaseStyleBanner();
    });
  } catch (e) { savedSignAutoSend = true; syncAutoCheckbox(); }

  // 純本機從已辦過公文的便簽掃描貴校案次號格式（只存 style='unpadded'|'padded'，絕不存文號／檔號／公文內容）
  let justFilledSelf = false;
  function scanSchoolCaseStyle() {
    if (running || justFilledSelf || !globalThis.GW_CASE_STYLE) return;
    try {
      const hit = globalThis.GW_CASE_STYLE.extractFromDocs(allSameOriginDocs());
      if (!hit || !hit.style) return;
      if (schoolCaseStyle && schoolCaseStyle.style === hit.style) return;
      schoolCaseStyle = { ...hit, ts: Date.now() };
      chrome.storage.local.set({ gwSchoolCaseStyle: schoolCaseStyle }).catch(() => {});
      renderCaseStyleBanner();
    } catch (e) { /* ignore */ }
  }
  setTimeout(scanSchoolCaseStyle, 2000);
  setInterval(scanSchoolCaseStyle, 6000);

  // 監聽「檔號設定」視窗一鍵存入的請求
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_GRAB_CLASS') return;
    const cls = String(ev.data.cls || '').trim();
    const name = String(ev.data.name || '').trim();
    const caseNo = String(ev.data.caseNo || '01').trim() || '01';
    if (!/^\d{1,6}$/.test(cls)) {
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: false, msg: `分類號「${cls}」格式不正確` }, '*');
      return;
    }
    try {
      const r = await chrome.storage.local.get('gwConfig');
      const prev = r && r.gwConfig;
      const baseClasses = (prev && Array.isArray(prev.classes) ? prev.classes : []).map((c) => ({ ...c }));
      const idx = baseClasses.findIndex((c) => String(c.cls || '').trim() === cls);
      const isUpdate = idx >= 0;
      if (isUpdate) baseClasses[idx] = { cls, name: name || baseClasses[idx].name || '', caseNo };
      else baseClasses.push({ cls, name, caseNo });
      const defTpls = (globalThis.GW_SUGGESTED_TEMPLATES || globalThis.GW_SIGN_TEMPLATES || []).map((t) => ({ ...t }));
      const nextCfg = {
        version: 1,
        office: (prev && prev.office) || '',
        title: (prev && prev.title) || '',
        createUrl: (prev && prev.createUrl) || '',
        appendFileType: !!(prev && prev.appendFileType),
        includeDocNoInMain: !!(prev && prev.includeDocNoInMain),
        saveFolderFormat: (prev && prev.saveFolderFormat) || 'docno_title',
        uiButtons: prev && prev.uiButtons ? prev.uiButtons : undefined,
        emailGroups: prev && Array.isArray(prev.emailGroups) ? prev.emailGroups : undefined,
        allowDecisionSend: !!(prev && prev.allowDecisionSend),
        reviewTemplates: (prev && prev.reviewTemplates) || undefined,
        classes: baseClasses,
        templates: (prev && Array.isArray(prev.templates) && prev.templates.length) ? prev.templates : defTpls,
        updatedAt: new Date().toISOString(),
      };
      await chrome.storage.local.set({ gwConfig: nextCfg });
      const label = `${cls}${name ? ' ' + name : ''}（案次 ${caseNo}）`;
      const msg = isUpdate ? `已更新「${label}」到我的設定！` : `已新增「${label}」到我的設定！`;
      say(`✓ ${msg}`, false, 6000);
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: true, msg }, '*');
    } catch (e) {
      const msg = '儲存失敗，請重新整理頁面再試';
      say(`⚠ ${msg}`, true, 6000);
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: false, msg }, '*');
    }
  });

  // 頁面要求「真人點擊」確定時才用：只在擴充功能自己啟動的歸檔／自動傳送工作中、每次工作只准一次
  let clickAllowed = false;

  // ---------- 叫頁面世界的 edms-main.js 動手 ----------
  let signSending = false; // 這次簽辦要自動傳送：允許代按一次「確定」
  let jobDocNo = ''; // 送出後畫面會變成空白首頁、讀不到文號，所以開工時先記下來
  let jobLabel = ''; // 出錯時要告訴設定頁是哪一個範本
  function openFix(fix) {
    try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS', fix }); } catch (e) { /* 擴充功能剛更新 */ }
  }
  function run(job) {
    if (running) return;
    running = true;
    hideGuide(false);
    jobLabel = job.label || '';
    jobDocNo = job.docNo || pageDocNo();
    signSending = !!job.autoSend;
    if (signSending) {
      clickAllowed = true;
    }
    // 安全護欄：不再寫入重載後盲目自動補存的 pendingSendOnly（避免存檔異常重載時連撞公文系統後端）
    try { chrome.storage.local.remove('pendingSendOnly'); } catch (e) { /* ignore */ }
    say(job.sendOnly ? '便簽已存檔，接著自動傳送…' : `填入中：${job.label}（${job.fileClass ? `檔號 ${job.fileClass}/${job.caseNo}、` : ''}${job.level}）${job.autoSend ? '，填好後自動傳送' : ''}…`, false, 0);
    window.postMessage({ type: 'GW_SIGN_FILL', job }, '*');
  }
  // 針對不同卡關點給各校組長聽得懂的「原因＋下一步怎麼做」指引與快速救援按鈕
  function buildHelpHint(rawMsg, steps) {
    const m = String(rawMsg || '');
    if (/分類號未立案|306/.test(m)) {
      return '\n👉 怎麼解決：1. 點下方按鈕打開「我的設定」，若只是案次號位數不同（01 與 1），直接點紅框裡的「✨ 一鍵把案次號改為 … 並儲存」就修好了；或照貴校以前辦過公文右上角的「分類號／案次號」修改後儲存　2. 回這份公文先關掉 306 提示窗，點左側「檔號」重選正確號碼後按「儲存」即可（外掛已安全暫停，絕不重複強制存檔）';
    }
    if (/404|檔案不存在/.test(m)) {
      return '\n👉 怎麼解決：這份公文在公文系統後端的簽稿檔索引遺失，可先試點右側「文稿總管」切回原文，若仍空白請報文號與「狀態碼 404」請公文系統客服重建';
    }
    if (/Token|憑證已過期/i.test(m)) {
      return '\n👉 怎麼解決：請直接把這個文書編輯視窗關掉，回到公文清單頁按 F5 重新整理後再點開這份公文即可';
    }
    if (/編輯畫面整個空白|畫面整個空白/.test(m)) {
      return '\n👉 怎麼處理（不是外掛故障，公文也不會不見）：1. 先點畫面最右側直排「文稿總管」或最左側「主辦公文／草稿」看能不能把這份公文點出來　2. 若都空白，請關掉此視窗回公文清單按 F5，點文號左邊小圖示手動重開並看「簽核流程」　3. 若手動重開仍全白，代表公文系統後端暫存草稿卡住，報這份文號給桃園公文系統客服重建即可';
    }
    if (/便簽沒有開出來|找不到右下角的「簽」/.test(m)) {
      return '\n👉 怎麼確認：1. 確認這份在「主辦公文」分頁（受會／決行公文不走簽辦）　2. 可先手動點一下右下角「簽」或按「切換到簽辦面板」再試一次';
    }
    if (/沒有出現「傳送」/.test(m)) {
      return '\n👉 接下來：便簽檔號與內容都已幫您填好！請點開左側或下方「便簽」畫面看有無系統提示窗（常見為該校檔號未立案），或直接按上方「儲存」→「傳送」即可完成';
    }
    if (/PIN 碼/.test(m)) {
      return '\n👉 安全提醒：外掛不讀取也不會儲存密碼，請直接在視窗裡輸入自然人憑證 PIN 碼再按「確定」就完成了';
    }
    if (steps && steps.length >= 4) {
      return '\n👉 便簽內容已經先幫您填好，確認無誤後可手動完成最後傳送';
    }
    return '';
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_SIGN_DONE') return;
    const wantedSend = signSending;
    running = false;
    signSending = false;
    clickAllowed = false;
    try { chrome.storage.local.remove('pendingSendOnly'); } catch (e) { /* ignore */ }
    if (ev.data.cancelled) { // 老師在「要不要換掉原本內容」按了取消：不是出錯，也沒有送出
      const note = `↩ ${ev.data.msg}`;
      say(note, false, 12000, [{ label: '✍ 重新選範本', onClick: () => { toast.classList.remove('show'); setPanelOpen(true); } }]);
      try { chrome.storage.local.set({ lastSign: { docNo: jobDocNo || pageDocNo(), ok: false, sent: false, msg: note, ts: Date.now() } }); } catch (e) { /* ignore */ }
      return;
    }
    const stoppedAt = ev.data.steps.includes('內容') ? '傳送' : ['便簽', '檔號', '決行層級', '內容', '會辦單位'][ev.data.steps.length] || '';
    const noFileNo = ev.data.steps.includes('檔號未填');
    const ownFileNo = !noFileNo && !ev.data.steps.includes('檔號未更動'); // 檔號是照老師的設定填的
    const filled = ev.data.steps.filter((x) => !/^(便簽|傳送|檔號未填|檔號未更動)$/.test(x)).join('、');
    const msg = ev.data.ok && !ownFileNo && !ev.data.steps.includes('傳送')
      ? `✓ 已填好便簽：${filled}。${noFileNo ? `檔號還沒填${wantedSend ? '，所以沒有自動傳送' : ''}，請按左側「檔號」選好，` : '檔號沒有更動，請檢查後'}再自己按「儲存」與「傳送」。`
      : ev.data.ok
      ? ev.data.steps.includes('傳送')
        ? `✓ 已填好便簽並送出（${ev.data.msg}）。`
        : (ev.data.steps.includes('會辦單位')
        ? '✓ 已填好便簽：檔號、決行層級、內容、會辦單位（設定會辦時公文系統已自動存成草稿，尚未傳送）。請檢查內容，有改再按「儲存」，最後自己按「傳送」。'
        : '✓ 已填好便簽：檔號、決行層級、內容。請檢查後自己按「儲存」與「傳送」。')
      : `✗ 自動${ev.data.steps.includes('內容') ? '傳送' : '填入'}停在「${stoppedAt}」：${ev.data.msg}（已完成：${ev.data.steps.join('、') || '無'}）`;
    // 是設定填錯造成的：直接打開「我的設定」停在那一格
    const fix = !ev.data.ok && ev.data.fix;
    if (fix) openFix({ ...fix, tpl: jobLabel });
    const help = ev.data.ok ? '' : buildHelpHint(ev.data.msg, ev.data.steps);
    const actions = ev.data.ok ? null : [
      { label: '⚙ 修改我的檔號／範本', onClick: () => openFix(fix ? { ...fix, tpl: jobLabel } : { field: 'cls', msg: '請核對貴校已立案的分類號與案次號' }) },
      { label: '✍ 重開簽辦面板', onClick: () => { toast.classList.remove('show'); setPanelOpen(true); } },
      ...diagActions({ place: 'sign', msg: ev.data.msg, step: stoppedAt, done: ev.data.steps }),
      WISH_ACTION,
    ];
    say(fix ? `${msg}（已自動打開「⚙ 我的設定」）${help}` : `${msg}${help}`, !ev.data.ok, ev.data.ok ? 12000 : 0, actions); // 失敗訊息留著，按 ✕ 才關
    // 清單那一列也顯示結果（公文系統視窗切回來就看得到）
    const sent = !!(ev.data.ok && ev.data.steps.includes('傳送'));
    if (ev.data.ok) {
      justFilledSelf = true;
      // 沒用到老師設定的檔號，就不能證明檔號是對的：不算進「第一份簽辦成功」，新手試跑保護要留著
      if (ownFileNo) {
        bumpStat('sign');
        firstSignGuardActive = false;
        try {
          chrome.storage.local.get('gwSignSuccessCount').then((r) => {
            const n = (Number(r && r.gwSignSuccessCount) || 0) + 1;
            chrome.storage.local.set({ gwSignSuccessCount: n }).catch(() => {});
          }).catch(() => {});
        } catch (e) { /* ignore */ }
      }
    }
    try { chrome.storage.local.set({ lastSign: { docNo: jobDocNo || pageDocNo(), ok: !!ev.data.ok, sent, msg, ts: Date.now() } }); } catch (e) { /* ignore */ }
    if (sent) closeEditorSoon();
  });

  // ---------- 從公文系統清單送來的工作 ----------
  // 左上角「文號1150007509」；決行模式有時不在主頁可見文字，改多層掃描主頁＋同源 iframe＋隱藏欄位
  const pageDocNo = () => {
    for (const el of document.querySelectorAll('span, div, td, a, label')) {
      if (el.children.length) continue;
      const m = (el.textContent || '').trim().match(/^文號\s*[：:]?\s*(\d{10})/);
      if (m && el.getClientRects().length) return m[1];
    }
    for (const d of allSameOriginDocs()) {
      const txt = (d.body && (d.body.textContent || d.body.innerText)) || '';
      const m = txt.match(/文號\s*[：:]?\s*(\d{10})/);
      if (m) return m[1];
      for (const inp of d.querySelectorAll('input[value]')) {
        const nm = (inp.id || '') + ' ' + (inp.name || '');
        const v = String(inp.value || '').trim();
        if (/(?:DOC|GDOC|FILE)/i.test(nm) && /^\d{10}$/.test(v)) return v;
      }
    }
    const um = (location.href + ' ' + (document.title || '')).match(/(?:docno|gdoc|doc_no|文號)[=：\s]*(\d{10})/i);
    return um ? um[1] : '';
  };
  const pageContainsText = (needle) => {
    if (!needle) return false;
    const norm = (s) => String(s || '').replace(/\s+/g, '');
    const want = norm(needle);
    if (!want) return false;
    if (norm(location.href + ' ' + (document.title || '')).includes(want)) return true;
    for (const d of allSameOriginDocs()) {
      const txt = norm((d.body && (d.body.textContent || d.body.innerText)) || '');
      if (txt.includes(want)) return true;
      for (const inp of d.querySelectorAll('input[value]')) {
        if (norm(inp.value).includes(want)) return true;
      }
    }
    return false;
  };
  let archiveReadySince = 0;
  function archiveJobMatchesPage(job) {
    if (!job || !job.docNo) return false;
    const no = pageDocNo();
    if (no) return no === job.docNo;
    if (pageContainsText(job.docNo)) return true;
    const subj = String(job.subject || '').replace(/\s+/g, '').replace(/^(?:轉知|檢送|函轉|有關|關於|為)+/, '');
    if (subj.length >= 8 && pageContainsText(subj.slice(0, 12))) return true;
    // 決行存查頁面常只顯示來文本文（無收文文號且主旨可能在下捲區）：在無任何衝突文號且「傳送歸檔」已就緒穩定 1.8 秒後放行
    if (Date.now() - (job.ts || 0) <= 25000) {
      if (!archiveReadySince) archiveReadySince = Date.now();
      if (Date.now() - archiveReadySince >= 1800) return true;
    }
    return false;
  }
  let checking = false;
  async function tryPending() {
    if (checking || running) return;
    checking = true;
    try {
      const { pendingSign: job, pendingSendOnly: so } = await chrome.storage.local.get(['pendingSign', 'pendingSendOnly']);
      if (so) { await chrome.storage.local.remove('pendingSendOnly'); }
      if (!job) return;
      if (Date.now() - job.ts > MAX_AGE) { await chrome.storage.local.remove('pendingSign'); return; }
      const no = pageDocNo();
      if (!no || no !== job.docNo) return; // 還在載入別份公文
      await chrome.storage.local.remove('pendingSign');
      run(job);
    } catch (e) { /* 擴充功能剛更新 */ } finally { checking = false; }
  }
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.pendingSign && ch.pendingSign.newValue) tryPending(); }); } catch (e) { /* ignore */ }
  setInterval(tryPending, 1000);

  // ---------- 決行公文「🗄 歸檔」：公文製作在決行模式（有「傳送歸檔」）才切換成一鍵歸檔流程 ----------
  function hasArchiveMenu() {
    for (const d of allSameOriginDocs()) {
      const hit = [...d.querySelectorAll('a, span, div, li')]
        .some((e) => e.children.length <= 1 && e.textContent.trim() === '傳送歸檔' && e.getClientRects().length);
      if (hit) return true;
    }
    return false;
  }
  let closeEditorTimer = 0;
  let archiveSubmitting = false;
  let activeBatchDocNo = '';
  let lastArchiveDoneTs = 0;
  function syncBatchDocHint(st) {
    activeBatchDocNo = (st && st.active && st.current) ? String(st.current) : '';
  }
  try {
    chrome.storage.local.get('archiveBatch', (r) => syncBatchDocHint(r && r.archiveBatch));
  } catch (e) { /* ignore */ }
  function cancelCloseEditor() {
    if (closeEditorTimer) { clearTimeout(closeEditorTimer); closeEditorTimer = 0; }
  }
  function triggerArchiveNow(docNoOverride) {
    if (archiving) return;
    cancelCloseEditor();
    if (!hasArchiveMenu()) {
      say('目前頁面沒有「傳送歸檔」功能，請確認這份公文是否已在決行模式。', true, 8000);
      return;
    }
    archiving = true;
    archiveSubmitting = false;
    archiveReadySince = 0;
    hideGuide(false);
    hideArchiveGuide(false);
    archiveBtn.disabled = true;
    archiveText.textContent = '歸檔中…';
    const docNo = docNoOverride || pageDocNo() || activeBatchDocNo;
    jobDocNo = docNo;
    say(`歸檔中${docNo ? '：' + docNo : ''}（存查歸檔 → 檔管人員）…`, false, 0);
    clickAllowed = true;
    window.postMessage({ type: 'GW_ARCHIVE', docNo }, '*');
  }
  let archiveChecking = false;
  async function tryArchive() {
    syncMode();
    if (archiving || archiveChecking) return;
    archiveChecking = true;
    try {
      const { pendingArchive: job } = await chrome.storage.local.get('pendingArchive');
      if (!job) { archiveReadySince = 0; return; }
      if (Date.now() - job.ts > MAX_AGE) { archiveReadySince = 0; await chrome.storage.local.remove('pendingArchive'); return; }
      if (!hasArchiveMenu()) { archiveReadySince = 0; return; }
      if (!archiveJobMatchesPage(job)) return;
      cancelCloseEditor();
      await chrome.storage.local.remove('pendingArchive');
      triggerArchiveNow(job.docNo);
    } catch (e) { /* 擴充功能剛更新 */ } finally { archiveChecking = false; }
  }
  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch.archiveBatch) syncBatchDocHint(ch.archiveBatch.newValue);
      if (ch.pendingArchive && ch.pendingArchive.newValue) {
        archiveReadySince = 0;
        cancelCloseEditor();
        tryArchive();
      }
    });
  } catch (e) { /* ignore */ }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data) return;
    if (ev.data.type === 'GW_ARCHIVE_ASK') say(ev.data.msg, false, 0);
    else if (ev.data.type === 'GW_ARCHIVE_SUBMITTING') {
      archiveSubmitting = true;
      const docNo = jobDocNo || pageDocNo() || activeBatchDocNo;
      if (docNo) {
        try { chrome.runtime.sendMessage({ type: 'GW_ARCHIVE_SUBMITTING', docNo }); } catch (e) { /* ignore */ }
      }
    } else if (ev.data.type === 'GW_ARCHIVE_CANCELLED') {
      archiveSubmitting = false;
      try { chrome.runtime.sendMessage({ type: 'GW_ARCHIVE_CLEAR_SUBMITTED' }); } catch (e) { /* ignore */ }
    }
  });
  window.addEventListener('pagehide', () => {
    if (!archiveSubmitting) return;
    const docNo = jobDocNo || pageDocNo() || activeBatchDocNo;
    if (docNo) {
      try { chrome.runtime.sendMessage({ type: 'GW_ARCHIVE_EDITOR_LEFT', docNo }); } catch (e) { /* ignore */ }
    }
  });
  // 頁面要求「真人點擊」確定：只在擴充功能自己啟動的歸檔工作進行中、且每次工作只准一次
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_TRUSTED_CLICK') return;
    let res;
    if (!(archiving || signSending) || !clickAllowed) res = { ok: false, error: '不是擴充功能啟動的歸檔或傳送，不代按' };
    else {
      clickAllowed = false;
      try { res = await chrome.runtime.sendMessage({ type: 'GW_TRUSTED_CLICK', x: ev.data.x, y: ev.data.y }); }
      catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
    }
    window.postMessage({ type: 'GW_TRUSTED_CLICK_RESULT', ok: !!(res && res.ok), error: res && res.error || '' }, '*');
  });
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_ARCHIVE_DONE') return;
    archiving = false;
    archiveSubmitting = false;
    lastArchiveDoneTs = Date.now();
    archiveBtn.disabled = false;
    archiveText.textContent = '一鍵歸檔';
    const msg = ev.data.ok
      ? '✓ 已送出存查歸檔（檔管人員）。公文系統清單重新整理後，這份會從決行公文消失。'
      : `✗ 歸檔沒有完成：${ev.data.msg}`;
    say(msg, !ev.data.ok, ev.data.ok ? 12000 : 0, ev.data.ok ? null : [...diagActions({ place: 'archive', msg: ev.data.msg }), WISH_ACTION]);
    try { chrome.runtime.sendMessage({ type: 'GW_ARCHIVE_CLEAR_SUBMITTED' }); } catch (e) { /* ignore */ }
    try { chrome.storage.local.set({ lastArchive: { docNo: jobDocNo || pageDocNo() || activeBatchDocNo, ok: !!ev.data.ok, msg, ts: lastArchiveDoneTs } }); } catch (e) { /* ignore */ }
    if (ev.data.ok) { bumpStat('archive'); closeEditorSoon('archive'); }
  });
  setInterval(tryArchive, 1000);

  // 自動送出成功後關掉公文製作視窗（使用者 2026-11-06 要求）：只關公文系統開出來的彈出視窗（名稱 EDMS_Frame），
  // 自己在分頁開的不關；等 2.2 秒讓結果訊息看得到、清單那一列先收到結果；若已有下一筆批次歸檔啟動、或「傳送歸檔」選單仍在（可能還在簽章）則絕不誤關
  function closeEditorSoon(kind = '') {
    if (window.name !== 'EDMS_Frame' && !window.opener) return;
    cancelCloseEditor();
    const doneTs = lastArchiveDoneTs;
    let tries = 0;
    const attempt = async () => {
      closeEditorTimer = 0;
      if (archiving || running) return;
      try {
        const r = await chrome.storage.local.get('pendingArchive');
        if (r && r.pendingArchive && Number(r.pendingArchive.ts) > doneTs) return;
      } catch (e) { /* ignore */ }
      if (kind === 'archive' && hasArchiveMenu()) {
        if (++tries < 20) closeEditorTimer = setTimeout(attempt, 1000);
        return;
      }
      try { chrome.runtime.sendMessage({ type: 'GW_CLOSE_EDITOR' }); } catch (e) { try { window.close(); } catch (e2) { /* ignore */ } }
    };
    closeEditorTimer = setTimeout(attempt, 2200);
  }

  // 若剛按完歸檔確定後公文系統把本視窗導回空白首頁（無「傳送歸檔」按鈕），通知背景這份已離開編輯頁
  function notifyIfBlankAfterSubmit() {
    setTimeout(async () => {
      if (archiving || running || hasArchiveMenu()) return;
      try {
        const r = await chrome.storage.local.get('archiveSubmitted');
        const sub = r && r.archiveSubmitted;
        if (sub && sub.docNo && !sub.closed && Date.now() - Number(sub.ts || 0) < MAX_AGE) {
          chrome.runtime.sendMessage({ type: 'GW_ARCHIVE_EDITOR_LEFT', docNo: sub.docNo });
        }
      } catch (e) { /* ignore */ }
    }, 1500);
  }

  let modeObs = null;
  function mount() {
    ensureHostMounted();
    lastSubjectHint = readSubjectHint();
    syncMode();
    if (!modeObs && document.body) {
      let obsTimer = 0;
      modeObs = new MutationObserver(() => {
        ensureHostMounted();
        if (obsTimer) return;
        obsTimer = setTimeout(() => { obsTimer = 0; syncMode(); }, 120);
      });
      modeObs.observe(document.body, { childList: true, subtree: true });
    }
    tryPending();
    tryArchive();
    notifyIfBlankAfterSubmit();
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
