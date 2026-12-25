/*
 * 桃園市 XOOPS 校網「校園公告」頁面常駐小按鈕：
 * 1. 老師平常瀏覽校園公告（非新增公告編輯頁）時，自動偵測並記住貴校完整的「新增公告」網址（含 department_id／page_id），
 *    避免第一次從公文系統按「📤 送校網」時因為尚未設定網址而卡關。
 * 2. 在右下角常駐「📄 公文自動填入」綠色按鈕，點一下直接跳轉到正確的「新增公告」頁面並展開面板。
 */
(function () {
  'use strict';
  if (window.__gongwenNewsFab || document.getElementById('gongwen-autofill-host')) return;
  const q = new URLSearchParams(location.search);
  const op = (q.get('op') || '').toLowerCase();
  const pageType = (q.get('type') || '').toLowerCase();
  // 新增公告頁交給 panel.js；行事曆等非公告頁不干擾
  if (op === 'school_content_create') return;
  if (pageType && pageType !== 'news') return;
  if (/calendar/i.test(op)) return;

  function toAbs(href) {
    try { return new URL(href, location.href).href.split('#')[0]; } catch (e) { return ''; }
  }
  function isFullNewsCreate(url) {
    try {
      const p = new URL(url);
      const t = (p.searchParams.get('type') || '').toLowerCase();
      return /\/modules\/school\//i.test(p.pathname) &&
        /op=school_content_create/i.test(p.search) &&
        !!p.searchParams.get('department_id') &&
        !!p.searchParams.get('page_id') &&
        (!t || t === 'news');
    } catch (e) { return false; }
  }
  function officeMatchScore(label, officeName) {
    const text = String(label || '').replace(/\s+/g, '');
    const office = String(officeName || '').trim().replace(/\s+/g, '');
    if (!text || !office) return 0;
    if (text === office) return 3;
    if (text.includes(office)) return 2;
    const stem = office.replace(/[處室組]$/, '');
    if (stem.length >= 2 && text.includes(stem)) return 1;
    return 0;
  }
  function deptOf(url) {
    try { return new URL(url).searchParams.get('department_id') || ''; } catch (e) { return ''; }
  }
  // preferDept：老師在設定頁指定的處室編號。有指定處室（或正在看某處室頁）卻找不到該處室的編號時，回傳空網址，不猜別的處室
  function findNewsCreateUrl(preferOffice, preferDept) {
    const curDept = q.get('department_id') || '';
    // 1. 畫面上若已登入並直接有「新增公告」連結，優先拿與目前處室或設定處室相符的（最準確）
    const direct = [];
    for (const a of document.querySelectorAll('a[href*="op=school_content_create"]')) {
      const abs = toAbs(a.getAttribute('href'));
      if (isFullNewsCreate(abs)) {
        try {
          const d = new URL(abs).searchParams.get('department_id') || '';
          direct.push({ abs, d });
        } catch (e) { /* ignore */ }
      }
    }
    if (direct.length) {
      const hitDirect = (curDept && direct.find((x) => x.d === curDept))
        || (preferDept ? direct.find((x) => x.d === preferDept) : direct[0]);
      if (hitDirect) return { url: hitDirect.abs, confident: true };
    }
    // 2. 否則若本頁是校園公告相關頁（all_news、type=news、或有公告列表連結），從公告連結抽出 department_id + page_id
    const candidates = [];
    let officeDept = '';
    let bestScore = 0;
    for (const a of document.querySelectorAll('a[href*="modules/school/index.php"], a[href^="index.php?"]')) {
      const abs = toAbs(a.getAttribute('href'));
      if (!abs) continue;
      try {
        const p = new URL(abs);
        if (!/\/modules\/school\//i.test(p.pathname)) continue;
        const label = a.textContent.replace(/\s+/g, '');
        const d = p.searchParams.get('department_id') || '';
        const pg = p.searchParams.get('page_id') || '';
        // 單篇文章（content_id）的標題也可能剛好叫「學務處」，只看選單
        if (preferOffice && d && !p.searchParams.get('content_id')) {
          const sc = officeMatchScore(a.textContent, preferOffice);
          if (sc > bestScore) { bestScore = sc; officeDept = d; }
        }
        // 「業務職掌」頁也會帶 type=news，要排除；「校園公告」選單最準，有的話優先用
        const isMenu = /^(所有)?校園公告$/.test(label);
        const t = (p.searchParams.get('type') || '').toLowerCase();
        if (d && pg && !/業務職掌/.test(label) && (t === 'news' || (!t && isMenu))) {
          candidates[isMenu ? 'unshift' : 'push']({ host: p.host, pathname: p.pathname, d, pg });
        }
      } catch (e) { /* ignore */ }
    }
    const isNewsPage = op === 'all_news' || pageType === 'news' || candidates.length > 0;
    if (!isNewsPage || !candidates.length) return { url: '', confident: false };
    const matched = (curDept && candidates.find((c) => c.d === curDept))
      || (preferDept ? candidates.find((c) => c.d === preferDept) : (officeDept && candidates.find((c) => c.d === officeDept)));
    if (!matched && (curDept || preferDept)) return { url: '', confident: false };
    // 不預設教務處（2 號）：對不上設定的處室就不給按鈕；沒填處室時，全校只有一個公告頁才直接用
    const hit = matched || (!preferOffice && new Set(candidates.map((c) => c.d)).size === 1 ? candidates[0] : null);
    if (!hit) return { url: '', confident: false };
    return {
      url: `https://${hit.host}${hit.pathname}?op=school_content_create&department_id=${hit.d}&page_id=${hit.pg}&type=news`,
      confident: !preferOffice || hit.d === officeDept, // 只是逛到別的處室時不默默記住
    };
  }

  let targetCreateUrl = '';
  const hasStorage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  const PENDING_MAX_AGE = 30 * 60 * 1000;

  // 若 30 分鐘內有從公文系統送來、尚未取走的公文（例如尚未登入校網被導到登入頁／列表頁），顯示溫馨接續引導條
  function showPendingBanner(goUrl) {
    if (document.getElementById('gongwen-pending-banner')) return;
    const bHost = document.createElement('div');
    bHost.id = 'gongwen-pending-banner';
    document.body.appendChild(bHost);
    const bRoot = bHost.attachShadow({ mode: 'open' });
    bRoot.innerHTML = `
      <style>
        :host { all: initial; }
        .card { position: fixed; right: 20px; bottom: 74px; z-index: 2147483001; width: min(350px, calc(100vw - 24px));
          background: #172554; color: #fff; border: 2px solid #60a5fa; border-radius: 14px; padding: 12px 14px;
          box-shadow: 0 12px 28px rgba(15,23,42,.38); font: 13.5px/1.55 "Microsoft JhengHei", "PingFang TC", sans-serif; }
        .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
        .title { font-size: 14px; font-weight: 800; color: #fde047; }
        .x { border: 0; background: transparent; color: rgba(255,255,255,.78); cursor: pointer; font-size: 14px; padding: 2px 4px; }
        .x:hover { color: #fff; }
        p { margin: 0 0 10px; color: #eff6ff; font-size: 12.5px; }
        .go { border: 0; border-radius: 999px; background: #60a5fa; color: #0f172a; font-weight: 800; font-size: 13px; padding: 6px 14px; cursor: pointer; }
        .go:hover { background: #93c5fd; }
        @media (max-width: 600px) { .card { right: 12px; bottom: 68px; } }
      </style>
      <div class="card" role="status" aria-live="polite">
        <div class="head">
          <span class="title">🔐 剛剛送來的公文已幫您暫存</span>
          <button class="x" type="button" aria-label="關閉提示">✕</button>
        </div>
        <p>${goUrl ? '這份檔案會保留 30 分鐘！若還沒登入貴校校網請先登入，完成後按下方按鈕就能直接帶入新增公告～'
    : '這份檔案會保留 30 分鐘！這一頁查不到公告編號，請先登入貴校校網，再點進貴處室的公告列表，這裡就會出現「帶入剛剛的公文」按鈕～'}</p>
        ${goUrl ? '<button class="go" type="button">→ 帶入剛剛的公文</button>' : ''}
      </div>`;
    bRoot.querySelector('.x').addEventListener('click', () => bHost.remove());
    const goBtn = bRoot.querySelector('.go');
    if (goBtn) goBtn.addEventListener('click', () => { location.href = goUrl + '#gongwen-handoff'; });
  }

  window.__gongwenNewsFab = true;
  function start(st) {
    const conf = (st && st.gwConfig) || {};
    const explicitDept = (String(conf.createUrl || '').match(/department_id=(\d+)/i) || [])[1] || '';
    const res = findNewsCreateUrl(conf.office || '', explicitDept);
    targetCreateUrl = res.url;
    const saved = st && st.createUrl && isFullNewsCreate(st.createUrl) ? st.createUrl : '';

    const pendingId = Number(st && st.pendingHandoff) || 0;
    if (pendingId && Date.now() - pendingId < PENDING_MAX_AGE) {
      // 老師指定了處室，就不拿別處室的舊記憶來帶入
      const usable = saved && (!explicitDept || deptOf(saved) === explicitDept) ? saved : '';
      showPendingBanner(targetCreateUrl || usable);
    }
    // 若尚未記住過完整的「新增公告」網址，且能確定對應到老師設定的處室，再默默先記起來（避免未配對時誤把別處室記成預設）
    if (hasStorage && !explicitDept && res.url && res.confident && !saved) {
      chrome.storage.local.set({ createUrl: res.url }).catch(() => {});
    }
    if (targetCreateUrl) mountFab();
  }

  // 右下角常駐綠色按鈕：點一下直接跳轉到該校正確的「新增公告」頁並打開面板
  function mountFab() {
    const host = document.createElement('div');
    host.id = 'gongwen-autofill-fab';
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
    <style>
      :host { all: initial; }
      .launcher { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; border: 0; cursor: pointer;
        background: #2f6f3e; color: #fff; font: 700 16px/1.2 "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif;
        padding: 12px 18px; border-radius: 999px; box-shadow: 0 6px 20px rgba(0,0,0,.25); letter-spacing: .05em; }
      .launcher:hover { background: #255a32; }
      @media (max-width: 600px) { .launcher { right: 12px; bottom: 12px; font-size: 15px; } }
    </style>
    <button class="launcher" type="button" title="前往「新增公告」並開啟公文自動填入">📄 公文自動填入</button>`;
    function isCtxInvalid(err) {
      try { if (typeof chrome !== 'undefined' && (!chrome.runtime || !chrome.runtime.id)) return true; } catch (e) { return true; }
      return /context invalidated|message port closed/i.test(String((err && err.message) || err || ''));
    }
    function showReloadBanner() {
      if (document.getElementById('gongwen-reload-fab-banner')) return;
      const rh = document.createElement('div');
      rh.id = 'gongwen-reload-fab-banner';
      const rr = rh.attachShadow({ mode: 'open' });
      rr.innerHTML = `<style>:host{all:initial}.bar{position:fixed;right:20px;bottom:74px;z-index:2147483002;width:min(340px,calc(100vw - 24px));background:#fef3c7;color:#78350f;border:2px solid #d97706;border-radius:12px;padding:10px 12px;box-shadow:0 10px 24px rgba(0,0,0,.22);font:13px/1.5 "Microsoft JhengHei",sans-serif;display:flex;align-items:center;justify-content:space-between;gap:10px}.bar button{border:0;border-radius:999px;padding:5px 12px;background:#d97706;color:#fff;font-weight:700;cursor:pointer;white-space:nowrap}</style><div class="bar" role="alert"><span>🔄 外掛剛自動更新好囉！</span><button type="button">立即重整</button></div>`;
      rr.querySelector('button').addEventListener('click', () => location.reload());
      document.body.appendChild(rh);
    }
    root.querySelector('.launcher').addEventListener('click', () => {
      try {
        if (isCtxInvalid()) { showReloadBanner(); return; }
        location.href = targetCreateUrl + '#gongwen-open';
      } catch (e) {
        if (isCtxInvalid(e)) showReloadBanner();
      }
    });
  }

  if (hasStorage) chrome.storage.local.get(['pendingHandoff', 'createUrl', 'gwConfig']).then(start, () => start({}));
  else start({});
})();
