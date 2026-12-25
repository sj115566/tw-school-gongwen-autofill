/*
 * NSS（New SiteServer）校網公告表單對接層（感謝桃園市立自強國中資訊組實機調校與開源貢獻）
 * 原始 DOM id/name 依學校與版本可能不同，一律以 placeholder／標籤文字／aria／可見文字穩健查詢。
 * 原則與 XOOPS 版相同：只填表單，永遠不按「發布」或「存為草稿」，由使用者確認後自行發布。
 */
(function (root) {
  'use strict';

  // 桃園各校 NSS 常見「同步顯示至」分類預設清單（面板亦會動態合併頁面現有分類並支援手動輸入各校自訂分類）
  // 榮譽榜僅供手動選取，永遠不會自動猜選。
  const DEFAULT_CATEGORIES = [
    '最新消息', '研習公告', '轉知訊息', '榮譽榜',
    '教務處', '學務處', '總務處', '輔導室',
    '教學組', '註冊組', '設備組', '資訊組',
    '生教組', '衛生組', '體育組', '訓育組',
    '事務組', '文書組', '幹事',
  ];
  const CATEGORIES = DEFAULT_CATEGORIES;

  const norm = (s) => String(s || '').replace(/\s+/g, '').trim();
  const visibleText = (el) => norm(el && (el.innerText || el.textContent || el.value || (el.getAttribute && el.getAttribute('aria-label')) || ''));

  function isNssPath(pathname) {
    return /\/nss\//i.test(String(pathname || ''));
  }

  // 依關鍵字猜分類候選（優先序）：研習→研習公告，轉知→轉知訊息，其餘→最新消息。
  // 榮譽榜永遠不自動選（得獎公告由使用者自行確認）。
  function guessCategoryCandidates(title, subject) {
    const s = String(title || '') + ' ' + String(subject || '');
    if (/研習|工作坊|講座|增能|培訓|座談|研討/.test(s)) return ['研習公告', '最新消息'];
    if (/轉知|函轉|周知|宣導/.test(s)) return ['轉知訊息', '最新消息'];
    return ['最新消息'];
  }
  function pickCategory(candidates, available) {
    const avail = (available || []).map(norm);
    for (const c of candidates || []) {
      const nc = norm(c);
      if (!nc || nc === '榮譽榜') continue;
      const i = avail.indexOf(nc);
      if (i >= 0) return available[i];
    }
    return '';
  }

  // 下架時間字串（YYYY-MM-DD HH:MM:SS）→ 依欄位現有格式輸出
  function formatDisableDate(disableTime, sampleValue, inputType) {
    const m = String(disableTime || '').match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!m) return null;
    const [, y, mo, d, hh = '23', mm = '59'] = m;
    if (inputType === 'date') return { date: `${y}-${mo}-${d}`, time: `${hh}:${mm}` };
    if (inputType === 'datetime-local') return { date: `${y}-${mo}-${d}T${hh}:${mm}`, time: `${hh}:${mm}` };
    const sample = String(sampleValue || '');
    if (/^\d{4}\/\d{1,2}\/\d{1,2}/.test(sample)) return { date: `${y}/${mo}/${d}`, time: `${hh}:${mm}` };
    if (/^\d{4}-\d{1,2}-\d{1,2}/.test(sample)) return { date: `${y}-${mo}-${d}`, time: `${hh}:${mm}` };
    return { date: `${y}/${mo}/${d}`, time: `${hh}:${mm}` }; // NSS 畫面預設 YYYY/MM/DD
  }

  // ---------- DOM 查詢（doc 可注入，方便測試） ----------
  const all = (doc, sel) => [...doc.querySelectorAll(sel)];

  // 全文件（含 portal/overlay 與 shadow DOM）查詢：下拉選單常被框架掛到 body 尾端或 shadow root，
  // 只查表單容器會找不到選項／真正的 file input。
  function deepAll(doc, sel) {
    const out = [];
    const seen = new Set();
    const walk = (rootNode) => {
      if (!rootNode || !rootNode.querySelectorAll) return;
      for (const el of rootNode.querySelectorAll(sel)) if (!seen.has(el)) { seen.add(el); out.push(el); }
      for (const el of rootNode.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(doc);
    return out;
  }

  // 診斷用元素描述（面板失敗時顯示，方便截圖回報；不含欄位內容值以外的個資）
  function describeEl(el) {
    if (!el) return '（無）';
    const cls = String(el.className || '').trim().split(/\s+/).slice(0, 3).join('.');
    const bits = [String(el.tagName || '?').toLowerCase()];
    if (el.type) bits.push('type=' + el.type);
    if (el.placeholder) bits.push('placeholder=「' + el.placeholder + '」');
    if (el.getAttribute && el.getAttribute('role')) bits.push('role=' + el.getAttribute('role'));
    if (cls) bits.push('class=' + cls);
    bits.push(isVisible(el) ? '可見' : '隱藏');
    return bits.join(' ');
  }

  function findTitleInput(doc) {
    const byPh = all(doc, 'input').find((el) => /請輸入公告標題|公告標題/.test(el.placeholder || ''));
    if (byPh) return byPh;
    // 標籤「標題」附近的文字框（排除關鍵字欄）
    for (const lab of all(doc, 'label, div, span')) {
      if (visibleText(lab) !== '標題') continue;
      const box = lab.parentElement;
      const input = box && box.querySelector('input[type="text"], input:not([type])');
      if (input && !/關鍵字/.test(input.placeholder || '')) return input;
    }
    return null;
  }

  function findEditable(doc) {
    return doc.querySelector('.ck-editor__editable') ||
      all(doc, '[contenteditable="true"]').find((el) => el.getAttribute('role') === 'textbox') ||
      doc.querySelector('[contenteditable="true"]') || null;
  }

  function isNssFormPage(doc, pathname) {
    return isNssPath(pathname) && !!findTitleInput(doc) && !!findEditable(doc);
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const view = el.ownerDocument && el.ownerDocument.defaultView;
    if (view && view.getComputedStyle) {
      const cs = view.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    }
    return true;
  }

  function inNavOrPanel(el) {
    return !!(el.closest && (el.closest('#gongwen-autofill-host') || el.closest('nav, aside, header')));
  }

  // 動態偵測 NSS 頁面已渲染的分類項目（如「訊息公告-最新消息」取尾段），再合併通用預設清單
  function discoverCategories(doc) {
    const found = [];
    const pushClean = (raw) => {
      let t = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 24) return;
      if (/^(分類|全部|請選擇|新增|刪除|確定|取消|儲存|發布|草稿)$/.test(t)) return;
      if (t.includes('-')) t = t.split('-').pop().trim();
      if (t && t.length >= 2 && t.length <= 16 && !found.includes(t)) found.push(t);
    };
    try {
      const trigger = findButtonByText(doc, ['分類']);
      if (trigger) {
        const box = trigger.closest('div, section, li, form') || trigger.parentElement;
        if (box) {
          for (const el of box.querySelectorAll('[role="menuitem"], [role="option"], li, option')) {
            if (inNavOrPanel(el)) continue;
            if (el.querySelectorAll('*').length > 2) continue;
            pushClean(el.textContent);
          }
        }
      }
    } catch (e) { /* ignore */ }
    const out = [...found];
    for (const c of DEFAULT_CATEGORIES) if (!out.includes(c)) out.push(c);
    return out;
  }

  // 依標籤文字找輸入框：標籤本身文字要夠短（避免外層容器整段文字誤判），
  // 只取 DOM 順序在標籤之後、且在同一小區塊內的欄位（避免誤抓發布日期）。
  function findInputByLabel(doc, labelTexts, predicate) {
    const wanted = (Array.isArray(labelTexts) ? labelTexts : [labelTexts]).map(norm);
    const labels = all(doc, 'label, div, span, p, td, th').filter((el) => {
      const t = visibleText(el);
      return wanted.some((w) => t === w || (t.startsWith(w) && t.length <= w.length + 4));
    });
    labels.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
    for (const lab of labels) {
      let box = lab.parentElement;
      for (let i = 0; i < 4 && box; i++, box = box.parentElement) {
        const inputs = [...box.querySelectorAll('input, textarea')].filter((el) =>
          el.type !== 'hidden' && el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'file' &&
          (!predicate || predicate(el)) &&
          (lab.compareDocumentPosition(el) & 4 /* DOCUMENT_POSITION_FOLLOWING */));
        if (inputs.length) return inputs[0];
      }
    }
    return null;
  }

  // 文字型欄位判定：發布者絕不能誤抓 date/time/number 等
  function isTextLikeInput(el) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName !== 'INPUT') return false;
    const t = String(el.type || 'text').toLowerCase();
    return ['', 'text', 'search', 'tel', 'url', 'email'].includes(t);
  }
  function findPublisherInput(doc) {
    const byPh = all(doc, 'input').find((el) => isTextLikeInput(el) && /發布者/.test(el.placeholder || ''));
    if (byPh) return byPh;
    // label 後第一個文字型 input，且必須在「發布日期」標籤之前（跨區誤抓防線）
    const dateLabel = all(doc, 'label, div, span, p').filter((el) => visibleText(el) === '發布日期')
      .sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length)[0];
    return findInputByLabel(doc, ['發布者'], (el) =>
      isTextLikeInput(el) && !el.readOnly &&
      !/標題|關鍵字|檔案名稱|請選擇|日期/.test(el.placeholder || '') &&
      !/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(String(el.value || '')) &&
      (!dateLabel || (el.compareDocumentPosition(dateLabel) & 4)));
  }

  // 發布者可能是文字框、<select>、或 autocomplete/combobox
  function findPublisherField(doc) {
    const byPh = all(doc, 'input').find((el) => isTextLikeInput(el) && /發布者/.test(el.placeholder || ''));
    if (byPh) return byPh;
    const labels = all(doc, 'label, div, span').filter((el) => visibleText(el) === '發布者')
      .sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
    for (const lab of labels) {
      let box = lab.parentElement;
      for (let i = 0; i < 4 && box; i++, box = box.parentElement) {
        const els = [...box.querySelectorAll('select, [role="combobox"], [contenteditable="true"]')]
          .filter((el) => (lab.compareDocumentPosition(el) & 4) && !el.closest('.ck-editor'));
        if (els.length) return els[0];
      }
    }
    return findPublisherInput(doc);
  }

  // SPA（Vue/React）填值：用原生 setter 繞過框架 value 追蹤，依序觸發 focus → beforeinput → input → change
  function setNativeValue(el, value) {
    if (!el) return false;
    const view = el.ownerDocument && el.ownerDocument.defaultView;
    const proto = (view && view.HTMLInputElement && el instanceof view.HTMLInputElement)
      ? view.HTMLInputElement.prototype
      : (el.constructor && el.constructor.prototype);
    const desc = proto && Object.getOwnPropertyDescriptor(proto, 'value');
    try { el.focus && el.focus(); } catch (e) { /* ignore */ }
    if (desc && desc.set) desc.set.call(el, value); else el.value = value;
    const Ev = (view && view.Event) || Event;
    const InputEv = (view && view.InputEvent) || Ev;
    try { el.dispatchEvent(new InputEv('beforeinput', { bubbles: true, inputType: 'insertText', data: String(value) })); } catch (e) { /* ignore */ }
    try { el.dispatchEvent(new InputEv('input', { bubbles: true, inputType: 'insertText', data: String(value) })); }
    catch (e) { el.dispatchEvent(new Ev('input', { bubbles: true })); }
    el.dispatchEvent(new Ev('change', { bubbles: true }));
    return el.value === value;
  }

  function blurEl(el) {
    if (!el) return;
    const view = el.ownerDocument && el.ownerDocument.defaultView;
    const Ev = (view && view.Event) || Event;
    try { el.dispatchEvent(new Ev('blur', { bubbles: false })); } catch (e) { /* ignore */ }
    try { el.dispatchEvent(new Ev('focusout', { bubbles: true })); } catch (e) { /* ignore */ }
    try { el.blur && el.blur(); } catch (e) { /* ignore */ }
  }

  // 完整滑鼠事件序列（含 pointerdown）：相容 MUI／Ant／Vuetify 等 SPA 下拉選單
  function realClick(el) {
    if (!el) return false;
    try { el.scrollIntoView && el.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
    const view = el.ownerDocument && el.ownerDocument.defaultView;
    const MouseEv = (view && view.MouseEvent) || MouseEvent;
    const PointerEv = (view && view.PointerEvent) || MouseEv;
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const Ctor = type.startsWith('pointer') ? PointerEv : MouseEv;
      try { el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, view, pointerId: 1, pointerType: 'mouse', isPrimary: true })); } catch (e) { /* ignore */ }
    }
    return true;
  }

  function overlayScore(el) {
    let n = 0;
    let cur = el;
    for (let i = 0; i < 6 && cur; i++, cur = cur.parentElement) {
      const role = cur.getAttribute && cur.getAttribute('role');
      if (role === 'menu' || role === 'listbox' || role === 'menuitem' || role === 'option') n -= 60;
      if (/dropdown|menu|overlay|popover|select|autocomplete|listbox/i.test(String(cur.className || ''))) n -= 40;
      const view = cur.ownerDocument && cur.ownerDocument.defaultView;
      if (view && view.getComputedStyle) {
        const pos = view.getComputedStyle(cur).position;
        if (pos === 'fixed' || pos === 'absolute') n -= 30;
      }
    }
    return n;
  }

  // 找「看得見」的選單項目：opts { loose: 結尾符合（如「訊息公告-最新消息」）, near: 欄位錨點 }
  function findVisibleMenuItem(doc, text, opts) {
    const w = norm(text);
    const loose = !!(opts && opts.loose);
    const nearRect = opts && opts.near && opts.near.getBoundingClientRect ? opts.near.getBoundingClientRect() : null;
    const cands = deepAll(doc, '[role="menuitem"], [role="option"], li, [class*="dropdown"] *, [class*="menu"] *, div, span, button, a, label')
      .filter((el) => {
        const t = visibleText(el);
        const match = loose ? (t === w || t.endsWith(w)) : t === w;
        return match && isVisible(el) && !inNavOrPanel(el);
      });
    const score = (el) => {
      let n = el.querySelectorAll('*').length * 10 + overlayScore(el);
      const role = el.getAttribute && el.getAttribute('role');
      if (role === 'menuitem' || role === 'option') n -= 100;
      if (el.tagName === 'LI') n -= 50;
      if (visibleText(el) === w) n -= 80;
      if (nearRect && el.getBoundingClientRect) {
        const r = el.getBoundingClientRect();
        n += Math.min(200, Math.abs(r.left - nearRect.left) / 4 + Math.max(0, nearRect.top - r.bottom) / 2);
        if (r.right < nearRect.left - 40) n += 500;
      }
      return n;
    };
    cands.sort((a, b) => score(a) - score(b));
    return cands[0] || null;
  }

  function visibleMenuTexts(doc) {
    const texts = [];
    for (const el of deepAll(doc, '[role="menuitem"], [role="option"], li')) {
      if (!isVisible(el) || inNavOrPanel(el)) continue;
      const t = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t && t.length <= 30 && !texts.includes(t)) texts.push(t);
      if (texts.length >= 12) break;
    }
    return texts;
  }

  function findButtonByText(doc, texts) {
    const wanted = (Array.isArray(texts) ? texts : [texts]).map(norm);
    const els = all(doc, 'button, [role="button"], [role="menuitem"], a, li, div, span')
      .filter((el) => wanted.includes(visibleText(el)) && !el.closest('#gongwen-autofill-host'));
    const vis = els.filter(isVisible);
    if (vis.length) els.splice(0, els.length, ...vis);
    els.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
    return els[0] || null;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, timeoutMs = 3000, stepMs = 120) {
    const t0 = Date.now();
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() - t0 > timeoutMs) return null;
      await sleep(stepMs);
    }
  }

  // 內文清單攤平：parser 產生的 <ol class="list-unstyled"> 在 XOOPS 靠 Bootstrap 隱藏編號，
  // 但 NSS 的 CKEditor 5 不認 list-unstyled，會自動補上 1. 2. 3. 與公文原本的「一、二、三」重複。
  // 填入 NSS 前一律把 ol/ul/li 轉為一般段落 <p>（巢狀層級以 margin-left 縮排），保留文字與無障礙超連結。
  function flattenListsToParagraphs(html, doc) {
    const src = String(html || '');
    if (!/<(ol|ul|li)\b/i.test(src)) return src;
    const Parser = (doc && doc.defaultView && doc.defaultView.DOMParser) ||
      (typeof DOMParser !== 'undefined' ? DOMParser : null);
    if (Parser) {
      try {
        const parsed = new Parser().parseFromString(src, 'text/html');
        const body = parsed.body;
        const BLOCK = /^(P|DIV|H[3-6]|BLOCKQUOTE|TABLE|FIGURE)$/;
        const makeP = (depth, li) => {
          const p = parsed.createElement('p');
          if (li && li.getAttribute && li.getAttribute('style')) p.setAttribute('style', li.getAttribute('style'));
          if (depth > 1) p.style.marginLeft = ((depth - 1) * 2) + 'em';
          return p;
        };
        const hasContent = (nodes) => nodes.some((n) =>
          (n.textContent || '').trim() || (n.querySelector && n.querySelector('a, img, br')));
        const listToPs = (list, depth) => {
          const out = [];
          for (const li of [...list.children]) {
            if (li.tagName !== 'LI') {
              const p = makeP(depth, null);
              p.appendChild(li);
              if (hasContent([p])) out.push(p);
              continue;
            }
            let inline = [];
            let first = true;
            const flush = () => {
              if (hasContent(inline)) {
                const p = makeP(depth, first ? li : null);
                inline.forEach((n) => p.appendChild(n));
                out.push(p);
                first = false;
              }
              inline = [];
            };
            for (const child of [...li.childNodes]) {
              if (child.nodeType === 1 && (child.tagName === 'OL' || child.tagName === 'UL')) {
                flush();
                out.push(...listToPs(child, depth + 1));
              } else if (child.nodeType === 1 && BLOCK.test(child.tagName)) {
                flush();
                convertInPlace(child, depth);
                if (child.tagName === 'P' || child.tagName === 'DIV') {
                  const p = makeP(depth, first ? li : null);
                  while (child.firstChild) p.appendChild(child.firstChild);
                  if (hasContent([p])) { out.push(p); first = false; }
                } else if (hasContent([child])) {
                  out.push(child);
                  first = false;
                }
              } else {
                inline.push(child);
              }
            }
            flush();
          }
          return out;
        };
        function convertInPlace(parent, depth) {
          for (const child of [...parent.childNodes]) {
            if (child.nodeType !== 1) continue;
            if (child.tagName === 'OL' || child.tagName === 'UL') {
              const ps = listToPs(child, depth);
              ps.forEach((p) => parent.insertBefore(p, child));
              parent.removeChild(child);
            } else {
              convertInPlace(child, depth);
            }
          }
        }
        convertInPlace(body, 1);
        for (const li of [...body.querySelectorAll('li')]) {
          const p = makeP(1, li);
          while (li.firstChild) p.appendChild(li.firstChild);
          li.replaceWith(p);
        }
        return body.innerHTML;
      } catch (e) { /* DOM 解析失敗退回字串攤平 */ }
    }
    // 無 DOMParser（純 Node 單元測試）字串攤平
    const tokens = src.split(/(<[^>]+>)/g);
    const stack = [];
    const out = [];
    const nearestItem = () => [...stack].reverse().find((f) => f.kind === 'item');
    for (const tok of tokens) {
      const m = tok.match(/^<(\/?)(ol|ul|li)\b[^>]*>$/i);
      if (!m) {
        const item = nearestItem();
        if (item && !item.pOpen && tok.trim() && !/^<\//.test(tok)) { out.push('<p>'); item.pOpen = true; }
        out.push(tok);
        continue;
      }
      const closing = m[1] === '/';
      const tag = m[2].toLowerCase();
      if (tag === 'ol' || tag === 'ul') {
        if (closing) { const i = stack.map((f) => f.kind).lastIndexOf('list'); if (i >= 0) stack.splice(i, 1); }
        else stack.push({ kind: 'list', pOpen: false });
      } else if (!closing) {
        const parent = nearestItem();
        if (parent && parent.pOpen) { out.push('</p>'); parent.pOpen = false; }
        const depth = stack.filter((f) => f.kind === 'list').length;
        out.push(depth > 1 ? '<p style="margin-left: ' + ((depth - 1) * 2) + 'em;">' : '<p>');
        stack.push({ kind: 'item', pOpen: true });
      } else {
        const i = stack.map((f) => f.kind).lastIndexOf('item');
        if (i >= 0) { if (stack[i].pOpen) out.push('</p>'); stack.splice(i, 1); }
      }
    }
    return out.join('').replace(/<p>(?:\s|&nbsp;)*<\/p>/gi, '');
  }

  // CKEditor 5 內文：先請 MAIN world bridge 用 editor instance setData，失敗再退回 editable DOM
  function fillEditorViaBridge(html, timeoutMs = 900) {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.postMessage) return resolve(false);
      const timer = setTimeout(() => { window.removeEventListener('message', on); resolve(false); }, timeoutMs);
      function on(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GONGWEN_FILL_NSS_DONE') return;
        clearTimeout(timer);
        window.removeEventListener('message', on);
        resolve(!!e.data.ok);
      }
      window.addEventListener('message', on);
      window.postMessage({ type: 'GONGWEN_FILL_NSS', html }, window.location.origin);
    });
  }

  async function fillEditor(doc, rawHtml) {
    const html = flattenListsToParagraphs(rawHtml, doc);
    if (await fillEditorViaBridge(html)) return 'bridge';
    const ed = findEditable(doc);
    if (!ed) throw new Error('找不到 CKEditor 編輯區');
    ed.focus();
    let ok = false;
    try {
      const sel = doc.getSelection && doc.getSelection();
      if (sel) {
        const range = doc.createRange();
        range.selectNodeContents(ed);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      ok = doc.execCommand && doc.execCommand('insertHTML', false, html);
    } catch (e) { ok = false; }
    if (!ok) ed.innerHTML = html;
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    return 'dom';
  }

  function editorTextLength(doc) {
    const ed = findEditable(doc);
    return ed ? String(ed.innerText || ed.textContent || '').trim().length : 0;
  }

  // 發布者：依序嘗試 <select> → 點欄位開 autocomplete 清單點選 → 打字後點選 → 純文字填值
  async function fillPublisher(doc, publisher, diag) {
    const name = String(publisher || '').trim();
    const note = (m) => { if (diag) diag.push('發布者：' + m); };
    if (!name) return false;
    const field = findPublisherField(doc);
    if (!field) { note('找不到發布者欄位'); return false; }
    note('欄位 ' + describeEl(field));
    const cur = String(field.value != null ? field.value : field.textContent || '').trim();
    if (cur && norm(cur) !== norm(name) && field.tagName !== 'SELECT') { note('已有值「' + cur + '」，保留不覆蓋'); return true; }
    const okNow = () => norm(field.value != null ? field.value : field.textContent || '') === norm(name) ||
      norm(field.value || '').includes(norm(name));
    if (field.tagName === 'SELECT') {
      const opt = [...field.options].find((o) => norm(o.text) === norm(name) || norm(o.text).endsWith(norm(name)));
      if (!opt) { note('下拉無「' + name + '」選項（現有：' + [...field.options].map((o) => o.text).slice(0, 8).join('/') + '）'); return false; }
      field.value = opt.value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(200);
      note(okNow() ? '下拉選取成功' : '下拉選取後值為「' + field.value + '」');
      return okNow();
    }
    realClick(field);
    await sleep(450);
    let item = findVisibleMenuItem(doc, name, { loose: true, near: field });
    if (item) {
      note('清單項目 ' + describeEl(item) + '「' + visibleText(item) + '」');
      realClick(item);
      await sleep(350);
      if (okNow()) { note('點選清單成功'); return true; }
    } else {
      note('點欄位後未見「' + name + '」清單（可見選單：' + (visibleMenuTexts(doc).join('/') || '無') + '）');
    }
    if (isTextLikeInput(field) || field.tagName === 'TEXTAREA') setNativeValue(field, name);
    const view = doc.defaultView;
    const KbEv = (view && view.KeyboardEvent) || KeyboardEvent;
    for (const k of ['keydown', 'keyup']) {
      try { field.dispatchEvent(new KbEv(k, { bubbles: true, key: name.slice(-1) })); } catch (e) { /* ignore */ }
    }
    item = await waitFor(() => findVisibleMenuItem(doc, name, { loose: true, near: field }), 1800);
    if (item) {
      realClick(item);
      await sleep(350);
      if (okNow()) { note('打字後點選成功'); return true; }
      note('打字後點選了清單但欄位值為「' + (field.value || '') + '」');
    }
    for (let i = 0; i < 2 && !okNow() && isTextLikeInput(field); i++) {
      setNativeValue(field, name);
      blurEl(field);
      await sleep(250);
    }
    note(okNow() ? '文字填值成功' : '填值後被清除（欄位現值「' + (field.value || '') + '」，可見選單：' + (visibleMenuTexts(doc).join('/') || '無') + '）');
    return okNow();
  }

  // 下架日期：以「下架日期」標籤定位，填不進去時開日曆面板點日期格
  // 讀取彈出日曆目前顯示的西元年與月份（支援 2027年1月、2027/01、2027-01、116年1月、January 2027）
  function readPickerYearMonth(doc) {
    const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const headers = deepAll(doc, '[class*="picker"] *, [class*="calendar"] *, [class*="date-table"] *, [role="dialog"] *')
      .filter((el) => isVisible(el) && !inNavOrPanel(el) && el.querySelectorAll('*').length <= 3);
    for (const el of headers) {
      const t = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 32) continue;
      let m = t.match(/(20\d{2}|1\d{2})\s*[年/\-]\s*(\d{1,2})\s*月?/);
      if (m) {
        let y = Number(m[1]);
        if (y < 1911) y += 1911;
        const mo = Number(m[2]);
        if (mo >= 1 && mo <= 12) return { year: y, month: mo };
      }
      m = t.match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(20\d{2})/i);
      if (m) return { year: Number(m[2]), month: MONTHS[m[1].slice(0, 3).toLowerCase()] };
    }
    return null;
  }
  function findPickerNavBtn(doc, forward) {
    const sel = '[class*="picker"] button, [class*="calendar"] button, [role="dialog"] button, [class*="picker"] [role="button"], [class*="calendar"] [role="button"]';
    const btns = deepAll(doc, sel).filter((el) => isVisible(el) && !inNavOrPanel(el));
    const reLabel = forward ? /next|下個?月|後一?月|›|＞|>/i : /prev|上個?月|前一?月|‹|＜|</i;
    const reSkip = /year|年|»|«|>>|<</i;
    return btns.find((el) => {
      const info = [el.getAttribute && el.getAttribute('aria-label'), el.title, el.className, el.textContent].filter(Boolean).join(' ');
      return reLabel.test(info) && !reSkip.test(info);
    }) || null;
  }

  async function fillDisable(doc, disableTime) {
    if (!disableTime) return false;
    const dateLike = (el) => el.type === 'date' || el.type === 'datetime-local' ||
      /^\d{4}[/-]\d{1,2}[/-]\d{1,2}/.test(el.value || '') || /日期/.test(el.placeholder || '');
    let dateInput = findInputByLabel(doc, ['下架日期'], dateLike);
    if (!dateInput) {
      const inputs = all(doc, 'input').filter(dateLike);
      dateInput = inputs[1] || null;
    }
    if (!dateInput) return false;
    const fmt = formatDisableDate(disableTime, dateInput.value, dateInput.type);
    if (!fmt) return false;
    const want = fmt.date.replace(/\//g, '-');
    const okNow = () => String(dateInput.value || '').replace(/\//g, '-').startsWith(want);
    for (let i = 0; i < 2 && !okNow(); i++) {
      setNativeValue(dateInput, fmt.date);
      const view = doc.defaultView;
      const KbEv = (view && view.KeyboardEvent) || KeyboardEvent;
      try { dateInput.dispatchEvent(new KbEv('keydown', { bubbles: true, key: 'Enter', code: 'Enter', keyCode: 13 })); } catch (e) { /* ignore */ }
      blurEl(dateInput);
      await sleep(250);
    }
    if (!okNow()) {
      const targetYear = Number(want.slice(0, 4));
      const targetMonth = Number(want.slice(5, 7));
      const day = String(Number(want.slice(8, 10)));
      const now = new Date();
      realClick(dateInput);
      await sleep(250);
      // 跨月／跨年防錯：先核對日曆目前年月，切不到目標年月絕不盲點（避免把明年 1/15 點成本月 12/15）
      let ym = readPickerYearMonth(doc);
      for (let step = 0; ym && (ym.year !== targetYear || ym.month !== targetMonth) && step < 18; step++) {
        const diff = (targetYear - ym.year) * 12 + (targetMonth - ym.month);
        const nav = findPickerNavBtn(doc, diff > 0);
        if (!nav) break;
        realClick(nav);
        await sleep(180);
        ym = readPickerYearMonth(doc);
      }
      const monthMatched = ym
        ? (ym.year === targetYear && ym.month === targetMonth)
        : (now.getFullYear() === targetYear && (now.getMonth() + 1) === targetMonth);
      if (monthMatched) {
        const cell = await waitFor(() => {
          const cells = all(doc, 'td, [role="gridcell"], [class*="date-table"] *, [class*="picker"] *, [class*="calendar"] *')
            .filter((el) => visibleText(el) === day && isVisible(el) &&
              !/prev|next|disabled|other|outside/i.test(String(el.className || '')));
          cells.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
          return cells[0] || null;
        }, 2500);
        if (cell) { realClick(cell); await sleep(350); }
      }
      if (!okNow()) { try { doc.body && doc.body.click(); } catch (e) { /* ignore */ } }
    }
    let box = dateInput.parentElement;
    for (let i = 0; i < 4 && box; i++, box = box.parentElement) {
      const timeInput = box.querySelector('input[type="time"]');
      if (timeInput) { setNativeValue(timeInput, fmt.time); break; }
    }
    return okNow();
  }

  // 分類：點「分類」下拉 → 等選項顯示 → 完整事件點選 → 驗證同步列出現（榮譽榜永不自動勾）
  async function fillCategory(doc, category, diag) {
    const note = (m) => { if (diag) diag.push('分類：' + m); };
    if (!category) return false;
    const inDropdown = (el) => !!(el.closest && el.closest('[role="menu"], [role="listbox"], li, ul, [class*="dropdown"], [class*="menu"]'));
    const rowCount = () => {
      const trs = deepAll(doc, 'tr').filter((el) => isVisible(el) && !inNavOrPanel(el) &&
        visibleText(el).includes(norm(category)) && !inDropdown(el)).length;
      const leaves = deepAll(doc, 'td, div, span').filter((el) =>
        visibleText(el) === norm(category) && isVisible(el) && !inNavOrPanel(el) &&
        !inDropdown(el) && el.querySelectorAll('*').length === 0).length;
      return trs * 10 + leaves;
    };
    const before = rowCount();
    const rowExists = () => rowCount() > before;
    note('同步列計數（選前）=' + before);
    for (let attempt = 0; attempt < 3; attempt++) {
      if (rowExists()) { note('同步列已新增（計數=' + rowCount() + '）'); return true; }
      const alreadyOpen = findVisibleMenuItem(doc, category, { loose: true });
      const trigger = findButtonByText(doc, ['分類']) ||
        deepAll(doc, 'button, [role="button"], div, span').find((el) =>
          isVisible(el) && !inNavOrPanel(el) && /^分類/.test(visibleText(el)) && visibleText(el).length <= 6);
      if (!trigger) { note('找不到「分類」按鈕'); return false; }
      if (attempt === 0) note('按鈕 ' + describeEl(trigger));
      if (!alreadyOpen) realClick(trigger);
      const item = await waitFor(() => findVisibleMenuItem(doc, category, { loose: true, near: trigger }), 3000);
      if (!item) {
        note('第' + (attempt + 1) + '次下拉未見「' + category + '」（可見選單：' + (visibleMenuTexts(doc).join('/') || '無') + '）');
        try {
          trigger.focus && trigger.focus();
          const KbEv = (doc.defaultView && doc.defaultView.KeyboardEvent) || KeyboardEvent;
          for (const key of ['ArrowDown', 'Enter']) {
            trigger.dispatchEvent(new KbEv('keydown', { bubbles: true, key }));
            await sleep(300);
          }
        } catch (e) { /* ignore */ }
        if (rowExists()) { note('鍵盤選取成功'); return true; }
      } else {
        note('選項 ' + describeEl(item) + '「' + visibleText(item) + '」');
        const inner = item.querySelector && item.querySelector('a, button, span, [role="menuitem"], [role="option"]');
        const parent = item.closest && item.closest('li, label, button, [role="menuitem"], [role="option"]');
        const targets = [inner, item, parent].filter((el, i, arr) => el && arr.indexOf(el) === i);
        for (const t of targets) {
          note('點擊 ' + describeEl(t));
          realClick(t);
          if (await waitFor(rowExists, 1600)) { note('同步列已新增（計數=' + rowCount() + '）'); return true; }
        }
        note('點了選項但同步列未出現（計數=' + rowCount() + '）');
      }
      try { doc.body && doc.body.click(); } catch (e) { /* ignore */ }
      await sleep(300);
      if (rowExists()) return true;
    }
    return rowExists();
  }

  // 附件：逐列「附件 → 新增檔案 → 注入 file input 或模擬拖放 → 填入並驗證檔案名稱」
  async function fillAttachments(doc, files, onProgress, diag) {
    const done = [];
    const failed = [];
    const note = (m) => { if (diag) diag.push('附件：' + m); };
    for (const f of files || []) {
      const displayName = f.name || (f.file && f.file.name) || '';
      try {
        const beforeInputs = new Set(deepAll(doc, 'input[type="file"]'));
        const beforeDisplays = new Set(deepAll(doc, 'input').filter((el) => /請選擇欲上傳的檔案/.test(el.placeholder || '')));
        const attBtn = findButtonByText(doc, ['附件']) ||
          deepAll(doc, 'button, [role="button"]').find((el) => isVisible(el) && visibleText(el).startsWith('附件'));
        if (!attBtn) throw new Error('找不到「附件」按鈕');
        realClick(attBtn);
        const addItem = await waitFor(() => findVisibleMenuItem(doc, '新增檔案', { loose: true, near: attBtn }), 3000);
        if (!addItem) throw new Error('附件下拉沒有顯示「新增檔案」（可見選單：' + (visibleMenuTexts(doc).join('/') || '無') + '）');
        note('附件按鈕 ' + describeEl(attBtn) + '；新增檔案項目 ' + describeEl(addItem) + '「' + visibleText(addItem) + '」');
        realClick(addItem);
        await sleep(350);
        const display = await waitFor(() =>
          deepAll(doc, 'input').find((el) => /請選擇欲上傳的檔案/.test(el.placeholder || '') && !beforeDisplays.has(el)) ||
          deepAll(doc, 'input').find((el) => /請選擇欲上傳的檔案/.test(el.placeholder || '') && !String(el.value || '').trim()) || null, 3000);
        const usable = (el) => !el.closest('.ck-editor') && !/^image\//.test(el.accept || '');
        let candidates = [];
        if (display) {
          let box = display.parentElement;
          for (let i = 0; i < 6 && box && !candidates.length; i++, box = box.parentElement) {
            candidates = deepAll(box.ownerDocument || doc, 'input[type="file"]').filter((el) => box.contains(el) && usable(el));
          }
        }
        if (!candidates.length) candidates = deepAll(doc, 'input[type="file"]').filter((el) => !beforeInputs.has(el) && usable(el));
        if (!candidates.length) candidates = deepAll(doc, 'input[type="file"]').filter((el) => usable(el) && !(el.files && el.files.length));
        note('「' + displayName + '」顯示欄 ' + describeEl(display) + '；file input 候選 ' + candidates.length +
          ' 個（全文件共 ' + deepAll(doc, 'input[type="file"]').length + ' 個）' +
          (candidates[0] ? '，首選 ' + describeEl(candidates[0]) : ''));
        const view = doc.defaultView || (typeof window !== 'undefined' ? window : null);
        const DT = (view && view.DataTransfer) || DataTransfer;
        const Ev = (view && view.Event) || Event;
        const accepted = () => {
          if (display && norm(display.value || '').includes(norm(displayName.replace(/\.[^.]+$/, '')))) return true;
          let box = display && display.parentElement;
          for (let i = 0; i < 5 && box; i++, box = box.parentElement) {
            if (norm(box.innerText || box.textContent || '').includes(norm(displayName))) return true;
          }
          return candidates.some((el) => el.files && el.files.length);
        };
        let injected = false;
        for (const input of candidates) {
          for (let i = 0; i < 2 && !injected; i++) {
            try {
              const dt = new DT();
              dt.items.add(f.file);
              input.files = dt.files;
            } catch (e) { note('注入例外：' + (e && e.message || e)); break; }
            input.dispatchEvent(new Ev('change', { bubbles: true }));
            input.dispatchEvent(new Ev('input', { bubbles: true }));
            await sleep(500);
            injected = accepted();
          }
          if (injected) { note('file input 注入成功'); break; }
        }
        if (!injected && display) {
          const targets = [display];
          let box = display.parentElement;
          for (let i = 0; i < 4 && box; i++, box = box.parentElement) targets.push(box);
          for (const t of targets) {
            try {
              const dt = new DT();
              dt.items.add(f.file);
              for (const type of ['dragenter', 'dragover', 'drop']) {
                const ev = new Ev(type, { bubbles: true, cancelable: true });
                Object.defineProperty(ev, 'dataTransfer', { value: dt });
                t.dispatchEvent(ev);
              }
            } catch (e) { note('拖放例外：' + (e && e.message || e)); }
            await sleep(500);
            if (accepted()) { injected = true; note('拖放 drop 成功（目標 ' + describeEl(t) + '）'); break; }
          }
        }
        const stem = displayName.replace(/\.[^.]+$/, '');
        const rowBox = () => {
          let box = display && display.parentElement;
          for (let i = 0; i < 6 && box; i++, box = box.parentElement) {
            const texts = [...box.querySelectorAll('input')].filter((el) => isTextLikeInput(el));
            if (texts.length >= 2) return box;
          }
          return display && display.parentElement;
        };
        const nameCandidates = () => {
          const box = rowBox();
          const inRow = box ? [...box.querySelectorAll('input')].filter((el) =>
            isTextLikeInput(el) && el !== display &&
            !/請選擇|關鍵字|公告標題/.test(el.placeholder || '')) : [];
          const byPh = deepAll(doc, 'input').filter((el) =>
            isTextLikeInput(el) && /檔案名稱/.test(el.placeholder || '') && !/請選擇/.test(el.placeholder || ''));
          const byLabel = findInputByLabel(doc, ['檔案名稱', '輸入檔案名稱'], (el) => isTextLikeInput(el));
          const allC = [...inRow, ...byPh, ...(byLabel ? [byLabel] : [])]
            .filter((el, i, arr) => arr.indexOf(el) === i);
          const score = (el) => (/檔案名稱/.test(el.placeholder || '') ? 0 : 2) +
            (norm(el.value || '').includes(norm(stem)) ? 0 : 1);
          return allC.sort((a, b) => score(a) - score(b));
        };
        const findNameInput = () => nameCandidates()[0] || null;
        const nameValueOk = () => nameCandidates().some((el) => {
          const v = norm(el.value || '');
          return !!v && (v.includes(norm(stem)) || (norm(stem).includes(v) && v.length >= 4));
        });
        let nameOk = false;
        if (displayName) {
          await sleep(700);
          if (nameValueOk()) { nameOk = true; note('檔案名稱欄已有值「' + (findNameInput() && findNameInput().value || '') + '」'); }
          const attempts = [
            { value: displayName, blur: false },
            { value: displayName, blur: true },
            { value: stem, blur: true },
            { value: stem, blur: false },
          ];
          for (let i = 0; i < attempts.length && !nameOk; i++) {
            const nameInput = findNameInput();
            if (!nameInput) {
              const box = rowBox();
              note('找不到「輸入檔案名稱」欄（同列欄位：' + (box ? [...box.querySelectorAll('input')].map(describeEl).join('；') : '無') + '）');
              break;
            }
            setNativeValue(nameInput, attempts[i].value);
            if (attempts[i].blur) blurEl(nameInput);
            await sleep(400);
            nameOk = nameValueOk();
            const now = findNameInput();
            note('檔案名稱第' + (i + 1) + '次填「' + attempts[i].value + '」' + (attempts[i].blur ? '＋blur' : '') +
              ' → 欄位 ' + describeEl(now) + ' 值「' + (now && now.value || '') + '」' + (nameOk ? ' ✓' : ''));
          }
        }
        if (!injected) throw new Error('檔案注入與拖放都被表單拒絕（顯示欄仍為「請選擇欲上傳的檔案」），請點該欄手動選檔' + (nameOk ? '（檔名已先填好）' : ''));
        if (displayName && !nameOk) throw new Error('檔案已注入但「檔案名稱」填不進去，請手動補上檔名');
        done.push(displayName);
        if (onProgress) onProgress(done.length, files.length);
      } catch (e) {
        failed.push({ name: displayName, error: String(e && e.message || e) });
      }
    }
    return { done, failed };
  }

  // 主入口：填發布者、標題、內文、分類、下架、附件，逐項驗證回報。永遠不按發布／草稿。
  async function fillForm(doc, opts) {
    const report = { title: false, publisher: false, editor: '', category: false, disable: false, attachments: { done: [], failed: [] }, details: [] };
    const titleInput = findTitleInput(doc);
    if (!titleInput) throw new Error('找不到公告標題欄位（NSS 表單可能尚未載入完成）');
    report.publisher = await fillPublisher(doc, opts.publisher || '', report.details);
    setNativeValue(titleInput, opts.title || '');
    blurEl(titleInput);
    await sleep(150);
    report.title = norm(titleInput.value) === norm(opts.title || '');
    report.editor = await fillEditor(doc, opts.html || '');
    report.category = await fillCategory(doc, opts.category || '', report.details);
    report.disable = await fillDisable(doc, opts.disableTime || '');
    report.attachments = await fillAttachments(doc, opts.files || [], opts.onProgress, report.details);
    return report;
  }

  function bridgeCall(type, payload, timeoutMs) {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.postMessage) return resolve(null);
      const id = 'gw-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      const timer = setTimeout(() => { window.removeEventListener('message', on); resolve(null); }, timeoutMs);
      function on(e) {
        if (e.source !== window || !e.data || e.data.type !== type + '_DONE' || e.data.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('message', on);
        resolve(e.data);
      }
      window.addEventListener('message', on);
      window.postMessage(Object.assign({ type, id }, payload || {}), window.location.origin);
    });
  }

  async function fillFormViaBridge(opts) {
    const pong = await bridgeCall('GONGWEN_NSS_PING', {}, 1200);
    if (!pong || !pong.ok) return null;
    const res = await bridgeCall('GONGWEN_NSS_FILL_FORM', {
      title: opts.title || '', publisher: opts.publisher || '', html: opts.html || '',
      category: opts.category || '', disableTime: opts.disableTime || '',
      files: (opts.files || []).map((f) => ({
        name: f.name || (f.file && f.file.name) || '',
        type: (f.file && f.file.type) || 'application/octet-stream',
        lastModified: (f.file && f.file.lastModified) || Date.now(),
        buffer: f.buffer,
      })),
    }, 60000);
    if (!res) throw new Error('校網表單填入逾時，請檢查表單現況後再決定是否重試（避免重複新增附件列）');
    if (!res.ok) throw new Error(res.msg || '填入 NSS 表單失敗');
    return res.report;
  }

  const api = {
    CATEGORIES, DEFAULT_CATEGORIES, isNssPath, discoverCategories,
    guessCategoryCandidates, pickCategory, formatDisableDate,
    findTitleInput, findPublisherInput, findPublisherField, isTextLikeInput, findInputByLabel, findEditable, isNssFormPage,
    deepAll, describeEl, visibleMenuTexts,
    isVisible, setNativeValue, findButtonByText, findVisibleMenuItem, realClick,
    fillPublisher, fillEditor, flattenListsToParagraphs, editorTextLength, fillDisable, fillCategory, fillAttachments,
    fillForm, fillFormViaBridge,
  };
  root.GongwenNSS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
