/*
 * 高雄市第三代公文編輯器（dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor）MAIN world 腳本：
 *   1. 若尚未建立「擬辦」文稿：點「新增文稿」→「簽」→「擬辦」→「確定」
 *   2. 填入擬辦內容（SVG text#KDRichTextBlock_2_context）
 *   3. 選決行層級（text#決行層級_title → #ext-FormDraftTopMark-1）
 *   4. 選檔號（text#檔號 → #FormFileYear → #FormCaseNo）
 *   5. 方案 A（勾選時）：先通知 kcg-editor.js 寫入 kcgRoutingHint，再按「送陳/會」跳到 AOSDA062F_s08.jsp
 * 絕不自動按最終的「送出（#updateSubmit）」，絕不碰憑證 PIN 碼。
 */
(function () {
  'use strict';
  if (window.__gwKcgEditorMain) return;
  if (!/app=editor/i.test(location.search || '')) return;
  window.__gwKcgEditorMain = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const isVisible = (el) => {
    if (!el) return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    } catch (e) { /* jsdom fallback */ }
    if (typeof el.getClientRects === 'function') {
      const rects = el.getClientRects();
      if (rects && rects.length === 0 && !el.dataset.gwVisibleMock) return false;
    }
    return true;
  };
  async function waitFor(fn, timeout = 15000, step = 180) {
    const end = Date.now() + timeout;
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(step);
    }
  }
  function realClick(el) {
    if (!el) return false;
    for (const type of ['mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    return true;
  }
  function findTextEl(root, sel, re) {
    return [...(root || document).querySelectorAll(sel)].find((e) => re.test((e.textContent || '').trim()));
  }
  function waitForRouteReady(hint) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { window.removeEventListener('message', onMsg); resolve(); }, 1500);
      function onMsg(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_ROUTE_READY') return;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve();
      }
      window.addEventListener('message', onMsg);
      window.postMessage({ type: 'GW_KCG_PREPARE_ROUTE', hint }, location.origin);
    });
  }

  async function ensureDraft() {
    if (document.getElementById('KDRichTextBlock_2_context')) return true;
    // 先看底部是否已經有「簽(1)」可切換
    const segBtn = findTextEl(document.getElementById('segDocSelector'), '.x-button-label, .x-button', /^簽\s*\(/);
    if (segBtn) {
      realClick(segBtn);
      if (await waitFor(() => document.getElementById('KDRichTextBlock_2_context'), 5000)) return true;
    }
    // 否則走「新增文稿 → 簽 → 擬辦 → 確定」
    const newDocBtn = findTextEl(document.getElementById('toolEdit'), '.x-button-label', /^新增文稿$/)
      || (document.querySelector('#toolEdit .fa-file-o') && document.querySelector('#toolEdit .fa-file-o').closest('.x-button'));
    if (!newDocBtn) throw new Error('找不到「新增文稿」按鈕，請先手動切換到「擬辦」畫面');
    realClick(newDocBtn);

    const dlg = await waitFor(() => document.getElementById('FormNewDoc'), 8000);
    if (!dlg) throw new Error('「新增文稿」視窗沒有開啟');

    const signItem = await waitFor(() => findTextEl(dlg, '#selectDoc .x-list-item .x-innerhtml, .x-list-item .x-innerhtml', /^簽$/), 6000);
    if (!signItem) throw new Error('在「新增文稿」視窗找不到「簽」');
    realClick(signItem);

    const draftItem = await waitFor(() => findTextEl(dlg, '#selectDoc .x-list-item .x-innerhtml, .x-list-item .x-innerhtml', /^擬辦/), 6000);
    if (!draftItem) throw new Error('在「簽」分類下找不到「擬辦」');
    realClick(draftItem);

    const okBtn = await waitFor(() => document.getElementById('newPaper') || findTextEl(dlg, '.x-button-label', /^確定$/), 5000);
    if (!okBtn) throw new Error('找不到「新增文稿」視窗的「確定」按鈕');
    realClick(okBtn);

    const target = await waitFor(() => document.getElementById('KDRichTextBlock_2_context'), 12000);
    if (!target) throw new Error('等待「擬辦」編輯區逾時');
    await sleep(300);
    return true;
  }

  async function fillDraftText(text) {
    const val = String(text || '');
    if (!val) return true;
    const node = document.getElementById('KDRichTextBlock_2_context');
    if (!node) return false;
    realClick(node);
    await sleep(150);
    let applied = false;
    try {
      if (typeof document.execCommand === 'function') {
        document.execCommand('selectAll', false, null);
        applied = document.execCommand('insertText', false, val);
      }
    } catch (e) { applied = false; }
    const active = document.activeElement;
    if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) {
      active.value = val;
      active.dispatchEvent(new Event('input', { bubbles: true }));
      active.dispatchEvent(new Event('change', { bubbles: true }));
      applied = true;
    }
    await sleep(120);
    return applied || (node.textContent || '').includes(val.slice(0, 2));
  }

  async function selectDecisionLevel(level) {
    if (!level) return true;
    const trigger = document.getElementById('決行層級_title');
    if (!trigger) throw new Error('找不到畫布上的「決行層級」欄位');
    realClick(trigger);

    const modal = await waitFor(() => {
      const m = document.getElementById('ext-FormDraftTopMark-1');
      if (m) return m;
      const inp = document.querySelector('input[name="決行層級_title"]');
      return inp ? (inp.closest('.x-floating') || document.body) : null;
    }, 8000);
    if (!modal) throw new Error('「決行層級」視窗沒有開啟');

    const mask = modal.querySelector('#ext-selectfield-1 .x-field-mask, .x-field-mask')
      || modal.querySelector('input[name="決行層級_title"]');
    if (!mask) throw new Error('找不到「決行層級」下拉選單');
    realClick(mask);

    const opt = await waitFor(() => findTextEl(document, '#ext-list-2 .x-list-item .x-innerhtml, .x-panel.x-floating .x-list-item .x-innerhtml', new RegExp('^' + level + '$')), 6000);
    if (!opt) throw new Error(`「決行層級」清單找不到「${level}」`);
    realClick(opt);
    await sleep(120);

    const okLabel = findTextEl(modal, '.x-button-label', /^確定$/) || findTextEl(modal, '.x-button', /^確定$/);
    if (okLabel) realClick(okLabel);
    await sleep(250);
    return true;
  }

  async function selectFileClass(fileClass, caseNo) {
    const cls = String(fileClass || '').trim();
    if (!cls) return true;
    const trigger = document.getElementById('檔號');
    if (!trigger) throw new Error('找不到畫布上的「檔號」欄位');
    realClick(trigger);

    const modal = await waitFor(() => document.getElementById('FormFileYear'), 8000);
    if (!modal) throw new Error('「檔號及年限視窗」沒有開啟');

    const dropBtn = (document.getElementById('ext-button-133') && (document.getElementById('ext-button-133').querySelector('.x-button-label') || document.getElementById('ext-button-133')))
      || modal.querySelector('[aria-label="▼"] .x-button-label, [aria-label="▼"]');
    if (!dropBtn) throw new Error('找不到「分類號」下拉按鈕');
    realClick(dropBtn);

    const picker = await waitFor(() => document.getElementById('FormCaseNo'), 8000);
    if (!picker) throw new Error('「檔號分類號/查詢視窗」沒有開啟');

    const searchInput = picker.querySelector('#txtCaseNo input.x-input-el, input.x-input-el');
    const searchBtn = (picker.querySelector('.fa-search') && picker.querySelector('.fa-search').closest('.x-button'))
      || document.getElementById('ext-button-141');
    if (searchInput && searchBtn) {
      searchInput.value = cls;
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      realClick(searchBtn);
      await sleep(250);
    }

    const codeRe = new RegExp('^' + cls + '(?:\\D|$)');
    let item = await waitFor(() => findTextEl(picker, '.x-list-item .x-innerhtml', codeRe), 2500);
    if (!item) {
      // 備援：先選大類（檔號第 1 碼）
      const grpMask = picker.querySelector('#selectCaseNo .x-field-mask');
      if (grpMask) {
        realClick(grpMask);
        const grpOpt = await waitFor(() => findTextEl(document, '.x-panel.x-floating .x-list-item .x-innerhtml', new RegExp('^' + cls[0] + '\\D')), 4000);
        if (grpOpt) {
          realClick(grpOpt);
          item = await waitFor(() => findTextEl(picker, '.x-list-item .x-innerhtml', codeRe), 4000);
        }
      }
    }
    if (!item) throw new Error(`檔號分類表找不到「${cls}」`);
    realClick(item);
    await sleep(200);

    if (caseNo) {
      const cnEl = modal.querySelector('input[name="案次號"]');
      if (cnEl && !cnEl.readOnly) {
        cnEl.value = String(caseNo).trim();
        cnEl.dispatchEvent(new Event('input', { bubbles: true }));
        cnEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }

    const okLabel = findTextEl(modal, '.x-button-label', /^確定$/) || findTextEl(modal, '.x-button', /^確定$/);
    if (okLabel) realClick(okLabel);
    await sleep(250);
    return true;
  }

  async function runSign(job) {
    await ensureDraft();
    const textOk = await fillDraftText(job.text || '');
    await selectDecisionLevel(job.level || '');
    await selectFileClass(job.fileClass || '', job.caseNo || '');

    let sent = false;
    if (job.autoSend) {
      await waitForRouteReady({
        docNo: job.docNo || '',
        label: job.label || '',
        level: job.level || '',
        fileClass: job.fileClass || '',
      });
      const sendBtn = document.querySelector('#toolActions1 [aria-label="送陳/會"] .x-button-label')
        || document.querySelector('#toolActions1 [aria-label="送陳/會"]')
        || document.querySelector('[aria-label="送陳/會"]');
      if (!sendBtn) throw new Error('已填好欄位，但找不到「送陳/會」按鈕');
      realClick(sendBtn);
      sent = true;
    }

    const parts = [
      `擬辦「${job.label || '範本'}」${textOk ? '' : '（請手動確認文字）'}`,
      job.level || '',
      job.fileClass ? `檔號 ${job.fileClass}` : '',
    ].filter(Boolean).join('、');
    return {
      ok: true,
      sent,
      msg: sent
        ? `✓ 已填入 ${parts} 並前往「送陳/會」（停在流程頁由您確認送出）`
        : `✓ 已填入 ${parts}（請確認後再按「送陳/會」）`,
    };
  }

  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_SIGN') return;
    const job = e.data.job || {};
    try {
      const res = await runSign(job);
      window.postMessage({ type: 'GW_KCG_SIGN_DONE', ...res }, location.origin);
    } catch (err) {
      window.postMessage({
        type: 'GW_KCG_SIGN_DONE',
        ok: false,
        sent: false,
        msg: '✗ ' + String((err && err.message) || err),
      }, location.origin);
    }
  });
})();
