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
    let cx = 0;
    let cy = 0;
    try {
      const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
      if (r) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
    } catch (e) { /* ignore */ }
    const init = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy };
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const Ev = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ev(type, init));
    }
    return true;
  }
  function tapExtButton(btnEl) {
    if (!btnEl) return false;
    const label = btnEl.querySelector && btnEl.querySelector('.x-button-label');
    realClick(label || btnEl);
    return true;
  }
  function fireExtTap(btnEl) {
    if (!btnEl || !btnEl.id || !window.Ext || typeof window.Ext.getCmp !== 'function') return false;
    try {
      const cmp = window.Ext.getCmp(btnEl.id);
      if (cmp && typeof cmp.fireEvent === 'function') {
        cmp.fireEvent('tap', cmp);
        return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  }
  async function waitNoLoadingMask(timeout = 6000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const mask = [...document.querySelectorAll('.x-mask')].find((m) => !m.classList.contains('x-item-hidden') && isVisible(m));
      if (!mask) return true;
      await sleep(160);
    }
    return false;
  }
  // 目前執行中的工作與已被 ISOLATED world 取消（逾時）的工作
  let runningJobId = null;
  const cancelledJobs = new Set();
  function assertNotCancelled(job) {
    if (job && job.jobId && cancelledJobs.has(job.jobId)) {
      throw new Error('已逾時中止，未自動送出');
    }
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_CANCEL' || !e.data.jobId) return;
    cancelledJobs.add(e.data.jobId);
  });

  let _trustedSeq = 0;
  function trustedAction(targetKind, action) {
    return new Promise((resolve) => {
      const reqId = 'kcg_' + (++_trustedSeq) + '_' + Date.now();
      // 擬辦多行要逐段按 Enter、調階層，最多 120 步約 25 秒：等久一點；真的逾時就請背景程式停手，不再改用其他方式重打
      const timer = setTimeout(() => {
        window.removeEventListener('message', onRes);
        window.postMessage({ type: 'GW_KCG_TRUSTED_ABORT', jobId: runningJobId || '' }, location.origin);
        resolve({ ok: false, error: 'timeout', timeout: true });
      }, targetKind === 'draftCanvas' ? 60000 : 4000);
      function onRes(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_TRUSTED_RES' || e.data.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onRes);
        resolve({ ok: !!e.data.ok, error: e.data.error || '', fatal: !!e.data.fatal, notStarted: !!e.data.notStarted });
      }
      window.addEventListener('message', onRes);
      window.postMessage({ type: 'GW_KCG_TRUSTED_REQ', reqId, targetKind, action, jobId: runningJobId || '' }, location.origin);
    });
  }
  async function smartClick(el, targetKind) {
    if (!el) return false;
    if (targetKind) {
      const res = await trustedAction(targetKind, 'click');
      if (res && res.ok) return true;
    }
    return realClick(el);
  }
  // 模擬真實點擊回報成功不代表真的點中（例如視窗還在滑入），按完一定要確認結果；
  // 沒達成就改用一般點擊再按一次。換範本時這裡沒確認，曾導致決行層級視窗卡住、檔號也沒改。
  async function clickUntil(el, targetKind, doneFn, ms = 1500) {
    if (!el) return false;
    await smartClick(el, targetKind);
    if (await waitFor(doneFn, ms)) return true;
    if (el.isConnected) {
      realClick(el);
      if (await waitFor(doneFn, ms)) return true;
    }
    return false;
  }
  // 失敗時把視窗收起來（等同取消，不套用），避免畫面卡在對話框
  function dismissExtModal(modal) {
    if (!modal || !modal.isConnected) return;
    try {
      const cmp = window.Ext && typeof window.Ext.getCmp === 'function' && modal.id ? window.Ext.getCmp(modal.id) : null;
      if (cmp && typeof cmp.hide === 'function') cmp.hide();
    } catch (e) { /* ignore */ }
  }
  function canvasHasLevel(level) {
    const el = document.getElementById('決行層級_title');
    return !!el && String(el.textContent || '').trim().includes(level);
  }
  function textMatchesFull(actual, expected) {
    const expLines = String(expected || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, '')).filter(Boolean);
    if (!expLines.length) return true;
    const actClean = String(actual || '').replace(/\s+/g, '');
    return expLines.every((line) => actClean.includes(line));
  }
  // 擬辦段落＝「擬辦：」冒號後面的本段（KDRichTextBlock_2）＋按 Enter 長出的「一、」「二、」…（KDRichTextBlock-2001…）；
  // 範本自己的編號由系統產生、單獨一行的「擬：」標題不會輸入，比對時都忽略
  const LEAD_NUM_RE = /^(?:\d+\s*[.、．)）]|[（(]\s*\d+\s*[)）]|[一二三四五六七八九十]+、|[（(][一二三四五六七八九十]+[)）])\s*/;
  function draftSectionText(node) {
    // 第二層以下的 id 是 -2001.1、-2001.1.1…；這裡只檢查每一段文字都在，不在乎順序
    const items = [...document.querySelectorAll('[id^="KDRichTextBlock-2"]')].filter((e) => /^KDRichTextBlock-2\d{3}(?:\.\d+)*_context$/.test(e.id || ''));
    return [node ? node.textContent : '', ...items.map((e) => e.textContent)].join('\n');
  }
  // 畫布上的擬辦依序排好：本段（冒號後）＋各項（依 2001、2001.1、2002… 排序），空白的不算
  const ITEM_ID_RE = /^KDRichTextBlock-2(\d{3}(?:\.\d+)*)_context$/;
  function canvasBlocks(node) {
    const pathOf = (e) => e.id.match(ITEM_ID_RE)[1].split('.').map(Number);
    const cmp = (a, b) => {
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if (a[i] === undefined) return -1;
        if (b[i] === undefined) return 1;
        if (a[i] !== b[i]) return a[i] - b[i];
      }
      return 0;
    };
    const items = [...document.querySelectorAll('[id^="KDRichTextBlock-2"]')].filter((e) => ITEM_ID_RE.test(e.id || ''))
      .sort((a, b) => cmp(pathOf(a), pathOf(b)));
    const norm = (t) => String(t || '').replace(/[\s\u200b\ufeff]+/g, '').replace(LEAD_NUM_RE, '');
    return [node ? node.textContent : '', ...items.map((e) => e.textContent)].map(norm).filter(Boolean);
  }
  // expectBlocks：kcg-editor.js 用 kcg-draft-lines.js 算好的各段文字（略過單獨的「擬：」標題行、去掉範本自己的編號）。
  // 畫面上的段數要剛好相同、順序一致：舊的項目沒刪乾淨、多出或少了一項都算失敗（不能只看「每一行都出現在某處」）
  function canvasHasText(node, text, expectBlocks) {
    const exp = (Array.isArray(expectBlocks)
      ? expectBlocks
      : String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => !/^(?:擬辦|擬)\s*[:：]?$/.test(l)).map((l) => l.replace(LEAD_NUM_RE, '')))
      .map((t) => String(t || '').replace(/[\s\u200b\ufeff]+/g, '')).filter(Boolean);
    if (!exp.length) return true;
    const act = canvasBlocks(node);
    return act.length === exp.length && exp.every((t, i) => act[i].includes(t));
  }
  function existingDraftText() {
    return canvasBlocks(document.getElementById('KDRichTextBlock_2_context')).join('\n');
  }
  function findVisibleSendError() {
    for (const box of document.querySelectorAll('.x-msgbox')) {
      if (!isVisible(box) || box.classList.contains('x-item-hidden')) continue;
      const txt = (box.textContent || '').replace(/\s+/g, ' ').trim();
      if (/空白|必填|錯誤|請輸入|尚未/.test(txt)) return txt;
    }
    return '';
  }
  function canvasHasClass(cls) {
    const el = document.getElementById('檔號');
    const txt = el ? String(el.textContent || '').trim() : '';
    return new RegExp('(^|/)' + cls + '(/|$)').test(txt);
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
      window.postMessage({ type: 'GW_KCG_PREPARE_ROUTE', hint, jobId: runningJobId || '' }, location.origin);
    });
  }

  async function ensureDraft() {
    await waitNoLoadingMask(6000);
    // 先等待任一就緒狀態：已存草稿的「擬辦」畫布、底部的「簽(N)」切換鈕、或「新增文稿」按鈕
    const ready = await waitFor(() => {
      if (document.getElementById('KDRichTextBlock_2_context')) return { kind: 'draft' };
      const seg = findTextEl(document.getElementById('segDocSelector'), '.x-button-label, .x-button', /^簽\s*\(/);
      if (seg) return { kind: 'seg', el: seg };
      const add = findTextEl(document.getElementById('toolEdit'), '.x-button-label', /^新增文稿$/)
        || (document.querySelector('#toolEdit .fa-file-o') && document.querySelector('#toolEdit .fa-file-o').closest('.x-button'));
      if (add) return { kind: 'add', el: add };
      return null;
    }, 15000);
    if (!ready) throw new Error('等待公文編輯器載入逾時，請確認畫面已出現「擬辦」或「新增文稿」後再試');
    await waitNoLoadingMask(4000);
    await sleep(250);
    if (document.getElementById('KDRichTextBlock_2_context') || ready.kind === 'draft') return true;

    if (ready.kind === 'seg') {
      realClick(ready.el);
      if (await waitFor(() => document.getElementById('KDRichTextBlock_2_context'), 6000)) return true;
      // 切換後若仍未出現，改再找新增文稿
    }

    const newDocBtn = findTextEl(document.getElementById('toolEdit'), '.x-button-label', /^新增文稿$/)
      || (document.querySelector('#toolEdit .fa-file-o') && document.querySelector('#toolEdit .fa-file-o').closest('.x-button'));
    if (!newDocBtn) {
      if (await waitFor(() => document.getElementById('KDRichTextBlock_2_context'), 4000)) return true;
      throw new Error('找不到「新增文稿」按鈕，請先手動切換到「擬辦」畫面');
    }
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

  async function fillDraftText(text, expectBlocks) {
    const val = String(text || '').trim();
    if (!val) return true;
    const canvasNode = () => document.getElementById('KDRichTextBlock_2_context');
    const node = canvasNode();
    if (!node) throw new Error('找不到畫布上的「擬辦」編輯區');
    // 編輯器重新繪製時會換掉 SVG 文字元素，而且會延遲一下才畫好：每次都重新抓元素、最多等幾秒再判斷
    const written = (ms) => waitFor(() => canvasHasText(canvasNode(), val, expectBlocks), ms, 200);

    // 1. 優先走 Chrome debugger 真實滑鼠點擊＋全選清除＋Input.insertText（與人類打字等價）
    const typed = await trustedAction('draftCanvas', 'type');
    if (typed && typed.fatal) throw new Error(typed.error);
    if (typed && typed.ok) {
      if (await written(4000)) return true;
      throw new Error('擬辦打完了，但畫面上的項目跟範本不一致（可能有舊的項目沒刪乾淨），已停下來、沒有送出，請手動核對擬辦');
    }
    // 背景程式已經開始打字（逾時或中途出錯）：不能再用別的方式重打，否則兩邊交錯會讓內容重複或錯亂
    if (!typed || !typed.notStarted) {
      throw new Error('擬辦自動輸入沒有完成（' + ((typed && typed.error) || '沒有回應') + '），已停下來、沒有送出，請檢查擬辦內容');
    }
    if (await written(600)) return true;
    // 多項擬辦（一、二、或分層）一般輸入排不出編號，直接停手請使用者處理，不要把全部文字塞進同一格
    if (Array.isArray(expectBlocks) && expectBlocks.filter(Boolean).length > 1) {
      throw new Error('沒辦法用模擬鍵盤輸入多項擬辦（' + (typed.error || '未知原因') + '），已停下來、沒有送出，請手動輸入');
    }

    // 2. 備援（只限單行、背景程式完全沒動過）：DOM 點擊＋execCommand / textarea
    realClick(canvasNode() || node);
    await sleep(150);
    try {
      if (typeof document.execCommand === 'function') {
        document.execCommand('selectAll', false, null);
        document.execCommand('insertText', false, val);
      }
    } catch (e) { /* ignore */ }
    const active = document.activeElement;
    if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) {
      active.value = val;
      active.dispatchEvent(new Event('input', { bubbles: true }));
      active.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // 嚴格驗證畫布文字是否確實寫入，避免送陳/會跳「內容不可空白！」
    if (!(await written(2500))) {
      throw new Error('擬辦文字未能寫入畫布，請手動點一下「擬辦：」確認後再按「送陳/會」');
    }
    return true;
  }

  async function selectDecisionLevel(level) {
    if (!level) return true;
    if (canvasHasLevel(level)) return true;
    const trigger = document.getElementById('決行層級_title');
    if (!trigger) throw new Error('找不到畫布上的「決行層級」欄位');
    realClick(trigger);

    let modal = await waitFor(() => {
      const m = document.getElementById('ext-FormDraftTopMark-1');
      if (m) return m;
      const inp = document.querySelector('input[name="決行層級_title"]');
      return inp ? (inp.closest('.x-floating') || document.body) : null;
    }, 1000);
    if (!modal) {
      await smartClick(trigger, 'decisionTrigger');
      modal = await waitFor(() => {
        const m = document.getElementById('ext-FormDraftTopMark-1');
        if (m) return m;
        const inp = document.querySelector('input[name="決行層級_title"]');
        return inp ? (inp.closest('.x-floating') || document.body) : null;
      }, 7000);
    }
    if (!modal) throw new Error('「決行層級」視窗沒有開啟');

    // 先嘗試 ExtJS selectfield API 直設
    const inpEl = modal.querySelector('input[name="決行層級_title"]');
    try {
      const sf = modal.querySelector('#ext-selectfield-1') || (inpEl && inpEl.closest('.x-field'));
      if (sf && sf.id && window.Ext && typeof window.Ext.getCmp === 'function') {
        const cmp = window.Ext.getCmp(sf.id);
        if (cmp && typeof cmp.setValue === 'function') {
          cmp.setValue(level);
          if (typeof cmp.fireEvent === 'function') cmp.fireEvent('change', cmp, level);
        }
      }
    } catch (e) { /* fallback to dropdown */ }

    if (!inpEl || String(inpEl.value || '').trim() !== level) {
      const mask = modal.querySelector('#ext-selectfield-1 .x-field-mask, .x-field-mask') || inpEl;
      if (!mask) throw new Error('找不到「決行層級」下拉選單');
      realClick(mask);
      let opt = await waitFor(() => findTextEl(document, '#ext-list-2 .x-list-item .x-innerhtml, .x-panel.x-floating .x-list-item .x-innerhtml', new RegExp('^' + level + '$')), 900);
      if (!opt) {
        await smartClick(mask, 'decisionMask');
        opt = await waitFor(() => findTextEl(document, '#ext-list-2 .x-list-item .x-innerhtml, .x-panel.x-floating .x-list-item .x-innerhtml', new RegExp('^' + level + '$')), 5000);
      }
      if (!opt) {
        dismissExtModal(modal);
        throw new Error(`「決行層級」清單找不到「${level}」`);
      }
      await clickUntil(opt, 'decisionOpt', () => (inpEl ? String(inpEl.value || '').trim() === level : !opt.isConnected), 1000);
      await sleep(150);
    }

    const okLabel = findTextEl(modal, '.x-button-label', /^確定$/) || findTextEl(modal, '.x-button', /^確定$/);
    await sleep(250);
    const closedWithLevel = () => canvasHasLevel(level) && !isVisible(modal);
    if (!okLabel || !(await clickUntil(okLabel, 'decisionOk', closedWithLevel))) {
      dismissExtModal(modal);
      throw new Error(`決行層級未更新為「${level}」，請手動確認後再按「送陳/會」`);
    }
    return true;
  }

  function setExtFieldValue(inputEl, val) {
    if (!inputEl) return;
    const str = String(val == null ? '' : val);
    try {
      if (window.Ext && typeof window.Ext.getCmp === 'function') {
        const field = inputEl.closest('.x-field') || inputEl.closest('#txtKindno');
        const cmp = field && field.id ? window.Ext.getCmp(field.id) : null;
        if (cmp) {
          if (typeof cmp.setValue === 'function') cmp.setValue(str);
          if (typeof cmp.fireEvent === 'function') {
            cmp.fireEvent('keyup', cmp);
            cmp.fireEvent('change', cmp, str);
            cmp.fireEvent('blur', cmp);
          }
        }
      }
    } catch (e) { /* fallback to DOM */ }
    try { if (typeof inputEl.focus === 'function') inputEl.focus(); } catch (e) { /* ignore */ }
    inputEl.value = str;
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new Event('keyup', { bubbles: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    inputEl.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function findKindnoDropBtn(modal) {
    if (!modal) return null;
    const kindBox = modal.querySelector('#txtKindno') || modal.querySelector('input[name="分類號"]');
    const row = kindBox && (kindBox.closest('.x-layout-box, .x-inner, tr, .x-container') || modal);
    const inRow = row ? [...row.querySelectorAll('.x-button, button')].find((b) => (b.getAttribute('aria-label') || '').trim() === '▼' || (b.textContent || '').trim() === '▼') : null;
    if (inRow) return inRow;
    const all = [...modal.querySelectorAll('.x-button, button')];
    return all.find((b) => (b.getAttribute('aria-label') || '').trim() === '▼' || (b.textContent || '').trim() === '▼') || null;
  }

  async function pickFromCaseNoModal(modal, cls, caseNo) {
    const dropBtn = findKindnoDropBtn(modal);
    if (!dropBtn) throw new Error('找不到「分類號」下拉按鈕');
    await smartClick(dropBtn.querySelector('.x-button-label') || dropBtn, 'fileDropBtn');
    let picker = await waitFor(() => document.getElementById('FormCaseNo'), 900);
    if (!picker && fireExtTap(dropBtn)) {
      picker = await waitFor(() => document.getElementById('FormCaseNo'), 5000);
    }
    if (!picker) throw new Error('「檔號分類號/查詢視窗」沒有開啟（可直接檢查分類號與保存年限後按確定）');

    const searchInput = picker.querySelector('#txtCaseNo input.x-input-el, input.x-input-el');
    const searchBtn = (picker.querySelector('.fa-search') && picker.querySelector('.fa-search').closest('.x-button'))
      || picker.querySelector('.x-button .fa-search');
    if (searchInput && searchBtn) {
      setExtFieldValue(searchInput, cls);
      await smartClick(searchBtn.querySelector('.x-button-label') || searchBtn, 'fileSearchBtn');
      await sleep(250);
    }

    const codeRe = new RegExp('^' + cls + '(?:\\D|$)');
    let item = await waitFor(() => findTextEl(picker, '.x-list-item .x-innerhtml', codeRe), 2500);
    if (!item) {
      const grpMask = picker.querySelector('#selectCaseNo .x-field-mask');
      if (grpMask) {
        await smartClick(grpMask, 'fileGroupMask');
        const grpOpt = await waitFor(() => findTextEl(document, '.x-panel.x-floating .x-list-item .x-innerhtml', new RegExp('^' + cls[0] + '\\D')), 4000);
        if (grpOpt) {
          await smartClick(grpOpt, 'fileGroupOpt');
          item = await waitFor(() => findTextEl(picker, '.x-list-item .x-innerhtml', codeRe), 4000);
        }
      }
    }
    if (!item) throw new Error(`檔號分類表找不到「${cls}」`);
    await smartClick(item, 'fileItem');
    await sleep(200);

    const caseInput = modal.querySelector('input[name="案次號"]');
    if (caseNo && caseInput && !caseInput.readOnly) {
      setExtFieldValue(caseInput, String(caseNo).trim());
    }
  }

  async function smartType(inputEl, val, targetKind) {
    if (!inputEl) return false;
    const str = String(val == null ? '' : val);
    if (targetKind) {
      await trustedAction(targetKind, 'type');
      await sleep(150);
    }
    if (String(inputEl.value || '').trim() !== str) {
      setExtFieldValue(inputEl, str);
    }
    return true;
  }

  async function selectFileClass(fileClass, caseNo) {
    const cls = String(fileClass || '').trim();
    if (!cls) return true;
    if (!document.getElementById('FormFileYear') && canvasHasClass(cls)) return true;

    const ensureModal = async () => {
      let m = document.getElementById('FormFileYear');
      if (m) return m;
      const trigger = document.getElementById('檔號');
      if (!trigger) throw new Error('找不到畫布上的「檔號」欄位');
      realClick(trigger);
      m = await waitFor(() => document.getElementById('FormFileYear'), 1000);
      if (!m) {
        await smartClick(trigger, 'fileTrigger');
        m = await waitFor(() => document.getElementById('FormFileYear'), 7000);
      }
      if (!m) throw new Error('「檔號及年限視窗」沒有開啟');
      return m;
    };

    let modal = await ensureModal();
    const kindInput = modal.querySelector('#txtKindno input[name="分類號"], input[name="分類號"]');
    const caseInput = modal.querySelector('input[name="案次號"]');
    const yearsInput = modal.querySelector('input[name="保存年限"]');

    if (kindInput) {
      // 直接以真實鍵盤輸入分類號，並切換焦點至案次號讓系統自動帶出保存年限
      await smartType(kindInput, cls, 'kindnoInput');
      if (caseNo && caseInput && !caseInput.readOnly) {
        await smartType(caseInput, String(caseNo).trim(), 'caseNoInput');
      } else if (caseInput || yearsInput) {
        await smartClick(caseInput || yearsInput, 'caseNoInput');
      }
      try {
        kindInput.dispatchEvent(new Event('change', { bubbles: true }));
        kindInput.dispatchEvent(new Event('blur', { bubbles: true }));
      } catch (e) { /* ignore */ }
      await sleep(350);
      if (yearsInput && !String(yearsInput.value || '').trim()) {
        await waitFor(() => String(yearsInput.value || '').trim().length > 0, 800);
      }
      const hasYears = !yearsInput || !!String(yearsInput.value || '').trim();
      if (hasYears) {
        const okLabel = findTextEl(modal, '.x-button-label', /^確定$/) || findTextEl(modal, '.x-button', /^確定$/);
        if (okLabel && await clickUntil(okLabel, 'fileOk', () => canvasHasClass(cls), 1400)) return true;
        modal = await ensureModal();
      }
    }

    await pickFromCaseNoModal(modal, cls, caseNo);
    const okLabel = findTextEl(modal, '.x-button-label', /^確定$/) || findTextEl(modal, '.x-button', /^確定$/);
    if (!okLabel || !(await clickUntil(okLabel, 'fileOk', () => canvasHasClass(cls), 1800))) {
      dismissExtModal(document.getElementById('FormCaseNo'));
      dismissExtModal(modal);
      throw new Error(`已嘗試填入檔號「${cls}」，但畫布尚未更新，請確認檔號視窗後再按「確定」`);
    }
    return true;
  }

  // 從公文清單交接過來的簽辦（pendingSign）：畫面上已有不一樣的擬辦就先問，比照編輯器內範本面板的覆蓋確認
  const OVERWRITE_MARGIN_MS = 5000;
  function confirmOverwrite(job, existing, next) {
    if (!job.confirmOverwrite) return;
    const a = String(existing || '').replace(/\s+/g, '');
    const b = String(next || '').replace(/\s+/g, '');
    if (!a || a === b) return;
    if (!window.confirm('這份公文已經有寫好的' + (job.mode === 'review' ? '「我的意見」' : '擬辦') + '，確定要用範本「' + (job.label || '範本') + '」覆蓋嗎？\n\n按「取消」不會改動任何內容。')) {
      throw new Error('已取消：原本的內容沒有改動，也沒有送出');
    }
    // 視窗停留太久才按「確定」：當作不要覆蓋。要留幾秒給後面的填入，所以提早一點截止
    if (job.deadline && Date.now() > job.deadline - OVERWRITE_MARGIN_MS) {
      throw new Error('確認視窗停留太久，當作不要覆蓋：原本的內容沒有改動，也沒有送出。要覆蓋請重新選一次範本');
    }
  }

  async function runSign(job) {
    await ensureDraft();
    assertNotCancelled(job);
    confirmOverwrite(job, existingDraftText(), (job.expectBlocks || []).join('\n'));
    const textOk = await fillDraftText(job.text || '', job.expectBlocks);
    assertNotCancelled(job);
    await selectDecisionLevel(job.level || '');
    assertNotCancelled(job);
    await selectFileClass(job.fileClass || '', job.caseNo || '');
    assertNotCancelled(job);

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
      assertNotCancelled(job);
      realClick(sendBtn);
      await sleep(350);
      const sendErr = findVisibleSendError();
      if (sendErr) throw new Error('送陳/會失敗：' + sendErr);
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

  function detectReviewModeMain() {
    try {
      const parentId = new URLSearchParams((window.parent && window.parent.location && window.parent.location.search) || '').get('id') || '';
      if (parentId === '1453' || parentId === '1456') return true;
      if (parentId === '1442' || parentId === '1459' || parentId === '1452') return false;
    } catch (e) { /* 跨網域略過 */ }
    const ta = document.querySelector('#suggestionText textarea[name="fieldNote"], textarea[name="fieldNote"]');
    const hasHistory = document.querySelectorAll('#listSuggest .x-list-item').length > 0;
    return !!(ta && !ta.disabled && hasHistory);
  }

  // 主管核稿／受會意見模式：只填入右上角「我的意見」（fieldNote），絕不碰組長擬辦 SVG 畫布，也絕不自動按「決行」
  async function runReview(job) {
    await waitNoLoadingMask(6000);
    const ta = await waitFor(() => {
      const el = document.querySelector('#suggestionText textarea[name="fieldNote"], textarea[name="fieldNote"]');
      return (el && !el.disabled) ? el : null;
    }, 15000);
    if (!ta) throw new Error('找不到可輸入的右上角「我的意見」欄位（可能尚未輪到您簽核或欄位為唯讀）');

    const val = String(job.text || '').trim();
    confirmOverwrite(job, ta.value, val);
    if (val) {
      await smartType(ta, val, 'fieldNote');
      await sleep(150);
      if (!textMatchesFull(ta.value, val)) {
        setExtFieldValue(ta, val);
        await sleep(120);
      }
      if (!textMatchesFull(ta.value, val)) {
        throw new Error('「我的意見」欄位未能寫入文字，請手動輸入後再送出');
      }
    }

    const canvasLevel = ((document.getElementById('決行層級_title') || {}).textContent || '').trim();
    const decisionBtn = document.querySelector('#toolActions1 [aria-label="決行"]');
    const hasDecisionBtn = !!(decisionBtn && !decisionBtn.classList.contains('x-item-hidden') && (!decisionBtn.style || (decisionBtn.style.display !== 'none' && decisionBtn.style.visibility !== 'hidden')));

    // 受會案件的編輯器有「會畢」：會辦完要按的是「會畢」，不是「送陳/會」，所以一律不自動按任何送出鍵
    // 按鈕名稱可能在 aria-label，也可能只在按鈕文字上：兩種都認
    const meetDoneBtn = [...document.querySelectorAll('[aria-label="會畢"], #toolActions1 .x-button-label, #toolActions1 .x-button, #toolActions1 button')]
      .find((el) => String(el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, '') === '會畢');
    if (meetDoneBtn) {
      return {
        ok: true,
        sent: false,
        msg: `✓ 已於「我的意見」填入「${job.label || '意見'}」。這是受會案件，請看完擬辦後自己按「會畢」（不會自動按「送陳/會」或「會畢」）`,
      };
    }

    if (job.autoSend && job.reviewKind !== 'co') {
      // 安全底線：第二層決行絕不自動按「決行」或誤送，交由主管親自確認
      if (/第二層決行/.test(canvasLevel) && hasDecisionBtn) {
        return {
          ok: true,
          sent: false,
          msg: `✓ 已於「我的意見」填入「${job.label || '意見'}」。本件為「${canvasLevel}」，為避免誤決行不自動送出，請確認後自行按右側「決行」或「送陳/會」`,
        };
      }
      await waitForRouteReady({
        docNo: job.docNo || '',
        label: job.label || '',
        level: canvasLevel,
        fileClass: '',
      });
      const sendBtn = document.querySelector('#toolActions1 [aria-label="送陳/會"] .x-button-label')
        || document.querySelector('#toolActions1 [aria-label="送陳/會"]')
        || document.querySelector('[aria-label="送陳/會"]');
      if (!sendBtn) {
        return {
          ok: true,
          sent: false,
          msg: `✓ 已於「我的意見」填入「${job.label || '意見'}」（找不到「送陳/會」，請自行確認送出）`,
        };
      }
      assertNotCancelled(job);
      realClick(sendBtn);
      await sleep(350);
      const sendErr = findVisibleSendError();
      if (sendErr) throw new Error('送陳/會失敗：' + sendErr);
      return {
        ok: true,
        sent: true,
        msg: `✓ 已於「我的意見」填入「${job.label || '意見'}」並前往「送陳/會」（未更動組長擬辦，停在流程頁由您確認送出）`,
      };
    }

    return {
      ok: true,
      sent: false,
      msg: `✓ 已於「我的意見」填入「${job.label || '意見'}」（${canvasLevel ? '本件為 ' + canvasLevel + '，' : ''}未更動組長擬辦；請確認後自行按右側「送陳/會」或「決行」）`,
    };
  }

  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_SIGN') return;
    const job = e.data.job || {};
    const jobId = job.jobId || '';
    // 只接受擴充功能發出、帶隨機工作編號的工作（沒有編號的一律不處理，也就不會自動按送陳/會）
    if (!/^kcgjob_[0-9a-f]{16,}$/.test(jobId)) return;
    // 防重入：已有工作在跑就直接拒絕，避免兩個流程同時操作同一組視窗
    if (runningJobId) {
      window.postMessage({
        type: 'GW_KCG_SIGN_DONE', jobId, ok: false, sent: false, msg: '✗ 上一個範本還在填入中，請等它完成後再試',
      }, location.origin);
      return;
    }
    runningJobId = jobId;
    try {
      const isReview = job.mode === 'review' || (job.mode !== 'sign' && detectReviewModeMain());
      const res = isReview ? await runReview(job) : await runSign(job);
      window.postMessage({ type: 'GW_KCG_SIGN_DONE', jobId, ...res }, location.origin);
    } catch (err) {
      window.postMessage({
        type: 'GW_KCG_SIGN_DONE',
        jobId,
        ok: false,
        sent: false,
        msg: '✗ ' + String((err && err.message) || err),
      }, location.origin);
    } finally {
      runningJobId = null;
      if (jobId) cancelledJobs.delete(jobId);
    }
  });
})();
