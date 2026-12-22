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
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const p = chrome.storage.local.set({ gwCounty: 'kcg' });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch (e) { /* ignore */ }

  const MAX_AGE = 3 * 60 * 1000;
  const doSno = new URLSearchParams(location.search || '').get('doSno') || '';
  const REVIEW_QUICK_TPLS = [
    { label: '如擬', text: '如擬。' },
    { label: '陳 鈞長 核示', text: '陳 鈞長 核示。' },
    { label: '敬悉', text: '敬悉。' },
    { label: '本處室無意見', text: '本處室無意見，敬悉。' },
    { label: '配合辦理', text: '敬悉，配合辦理。' },
    { label: '同意會辦', text: '同意會辦。' },
  ];

  function detectReviewMode() {
    try {
      const parentId = new URLSearchParams((window.parent && window.parent.location && window.parent.location.search) || '').get('id') || '';
      if (parentId === '1453' || parentId === '1456') return true;
    } catch (e) { /* 跨網域略過 */ }
    const ta = document.querySelector('#suggestionText textarea[name="fieldNote"], textarea[name="fieldNote"]');
    const hasHistory = document.querySelectorAll('#listSuggest .x-list-item').length > 0;
    return !!(ta && !ta.disabled && hasHistory);
  }

  // ---------- 接收 MAIN world 準備跳轉送陳/會的通知 ----------
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_PREPARE_ROUTE') return;
    const hint = Object.assign({}, e.data.hint || {}, { docNo: (e.data.hint && e.data.hint.docNo) || doSno, ts: Date.now() });
    const ack = () => window.postMessage({ type: 'GW_KCG_ROUTE_READY' }, location.origin);
    try {
      chrome.storage.local.set({ kcgRoutingHint: hint }).then(ack, ack);
    } catch (err) {
      ack();
    }
  });

  // ---------- 轉發單次真實點擊／輸入請求給 background（使用既有 debugger 權限） ----------
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_TRUSTED_REQ') return;
    const reqId = e.data.reqId;
    const payload = Object.assign({ type: 'GW_KCG_TRUSTED_INPUT' }, e.data.payload || {});
    const reply = (res) => window.postMessage({
      type: 'GW_KCG_TRUSTED_RES',
      reqId,
      ok: !!(res && res.ok),
      error: (res && res.error) || '',
    }, location.origin);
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

  function renderPanel() {
    const isReview = detectReviewMode();
    const baseT = globalThis.GW_SIGN_TEMPLATES || [];
    const T = isReview ? [...REVIEW_QUICK_TPLS, ...baseT] : baseT;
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
        btn.addEventListener('click', () => {
          const picked = (!isReview && clsBox && clsBox.querySelector('input[name=kcg-cls]:checked'));
          const cls = picked ? picked.value : ((C[0] && C[0].cls) || '');
          const cObj = C.find((x) => x.cls === cls) || C[0] || { cls: '', caseNo: '1' };
          if (panelEl) panelEl.classList.remove('open');
          runKcgSign(isReview
            ? { docNo: doSno, label: t.label, text: t.text, autoSend: !!(autoCb && autoCb.checked), mode: 'review' }
            : { docNo: doSno, label: t.label, text: t.text, level: t.level, fileClass: cObj.cls, caseNo: cObj.caseNo || '1', autoSend: !!(autoCb && autoCb.checked), mode: 'sign' });
        });
        tplBox.append(btn);
      });
    }
  }

  function runKcgSign(job) {
    return new Promise((resolve) => {
      showToast(`✍ 正在填入「${job.label || '範本'}」…`, false);
      const timer = setTimeout(() => {
        window.removeEventListener('message', onDone);
        const msg = '✗ 編輯器逾時未回應，請確認畫面已載入完成後再試';
        showToast(msg, true);
        resolve({ ok: false, sent: false, msg });
      }, 30000);
      function onDone(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_SIGN_DONE') return;
        clearTimeout(timer);
        window.removeEventListener('message', onDone);
        const res = { docNo: job.docNo || doSno, ok: !!e.data.ok, sent: !!e.data.sent, msg: e.data.msg || '', ts: Date.now() };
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
        if (!job.ts || Date.now() - job.ts > MAX_AGE) return;
        if (job.docNo && doSno && job.docNo !== doSno) return;
        chrome.storage.local.remove('pendingSign').catch(() => {});
        const safeJob = (job.mode === 'review' || detectReviewMode())
          ? Object.assign({}, job, { mode: 'review' })
          : job;
        runKcgSign(safeJob);
      });
    } catch (err) { /* ignore */ }
  });
})();
