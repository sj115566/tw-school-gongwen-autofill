// 在網頁本身的環境執行：只有這裡摸得到校網的 CKEditor 與日期選擇器
(function () {
  'use strict';
  if (window.__gongwenBridge) return;
  window.__gongwenBridge = true;

  const SAFE_TAGS = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'OL', 'UL', 'LI', 'A', 'DIV', 'SPAN']);
  const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH']);
  const SAFE_STYLE_PROPS = new Set(['list-style', 'padding-left', 'margin', 'margin-bottom', 'margin-top']);
  function sanitizeStyle(rawStyle) {
    const out = [];
    for (const part of String(rawStyle || '').split(';')) {
      const idx = part.indexOf(':');
      if (idx <= 0) continue;
      const prop = part.slice(0, idx).trim().toLowerCase();
      const val = part.slice(idx + 1).trim();
      if (!SAFE_STYLE_PROPS.has(prop)) continue;
      if (!val || /url\s*\(|expression\s*\(|javascript:/i.test(val) || !/^[a-zA-Z0-9\s.,%-]+$/.test(val)) continue;
      out.push(`${prop}: ${val}`);
    }
    return out.join('; ');
  }
  function sanitizeHttpHref(rawHref) {
    try {
      const u = new URL(String(rawHref || '').trim());
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '';
    } catch (e) {
      return '';
    }
  }
  function buildSafeFragment(targetDoc, html) {
    const parsed = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const cloneNode = (src) => {
      if (src.nodeType === 3) return targetDoc.createTextNode(src.nodeValue || '');
      if (src.nodeType !== 1) return null;
      const tag = String(src.tagName || '').toUpperCase();
      if (DROP_TAGS.has(tag)) return null;
      if (!SAFE_TAGS.has(tag)) {
        const frag = targetDoc.createDocumentFragment();
        for (const ch of src.childNodes) {
          const built = cloneNode(ch);
          if (built) frag.appendChild(built);
        }
        return frag;
      }
      if (tag === 'A') {
        const safeHref = sanitizeHttpHref(src.getAttribute('href'));
        const el = targetDoc.createElement(safeHref ? 'a' : 'span');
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
      const el = targetDoc.createElement(tag.toLowerCase());
      const cls = String(src.getAttribute('class') || '')
        .split(/\s+/)
        .filter((tok) => /^[a-zA-Z0-9_-]+$/.test(tok))
        .join(' ');
      if (cls) el.className = cls;
      const safeStyle = sanitizeStyle(src.getAttribute('style'));
      if (safeStyle) el.setAttribute('style', safeStyle);
      for (const ch of src.childNodes) {
        const built = cloneNode(ch);
        if (built) el.appendChild(built);
      }
      return el;
    };
    const rootFrag = targetDoc.createDocumentFragment();
    for (const ch of parsed.body.childNodes) {
      const built = cloneNode(ch);
      if (built) rootFrag.appendChild(built);
    }
    return rootFrag;
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GONGWEN_FILL') return;
    const { html, disableTime } = e.data;
    const done = (ok, msg) => window.postMessage({ type: 'GONGWEN_FILL_DONE', ok, msg }, location.origin);
    try {
      const dt = document.getElementById('floatingDisableTime');
      if (dt && disableTime) {
        if (dt._flatpickr) dt._flatpickr.setDate(disableTime, true);
        dt.value = disableTime;
        dt.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const ed = window.CKEDITOR && window.CKEDITOR.instances && window.CKEDITOR.instances.editor_content;
      if (ed) {
        ed.setData(html, { callback: () => { ed.updateElement(); done(true); } });
      } else {
        const tm = window.tinyMCE && typeof window.tinyMCE.get === 'function' && window.tinyMCE.get('Content');
        if (tm) {
          tm.setContent(html);
          if (typeof window.tinyMCE.triggerSave === 'function') window.tinyMCE.triggerSave();
          return done(true);
        }
        const ifr = document.getElementById('Content_ifr');
        if (ifr && ifr.contentDocument && ifr.contentDocument.body) {
          ifr.contentDocument.body.replaceChildren(buildSafeFragment(ifr.contentDocument, html));
          return done(true);
        }
        const ta = document.getElementById('editor_content');
        if (!ta) return done(false, '找不到公告內容編輯器');
        ta.value = html;
        done(true);
      }
    } catch (err) {
      done(false, String(err && err.message || err));
    }
  });

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GONGWEN_QUERY') return;
    const tm = window.tinyMCE && typeof window.tinyMCE.get === 'function' && window.tinyMCE.get('Content');
    if (tm) {
      const text = tm.getContent({ format: 'text' }) || '';
      window.postMessage({ type: 'GONGWEN_QUERY_RESULT', contentLength: String(text).trim().length }, location.origin);
      return;
    }
    const ifr = document.getElementById('Content_ifr');
    if (ifr && ifr.contentDocument && ifr.contentDocument.body) {
      const text = ifr.contentDocument.body.textContent || '';
      window.postMessage({ type: 'GONGWEN_QUERY_RESULT', contentLength: String(text).trim().length }, location.origin);
      return;
    }
    const ed = window.CKEDITOR && window.CKEDITOR.instances && window.CKEDITOR.instances.editor_content;
    const text = ed ? ed.document && ed.document.getBody().getText() : (document.getElementById('editor_content') || {}).value;
    window.postMessage({ type: 'GONGWEN_QUERY_RESULT', contentLength: String(text || '').trim().length }, location.origin);
  });

  // NSS（CKEditor 5）：MAIN world 才摸得到 editable 上的 editor instance
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.type !== 'GONGWEN_FILL_NSS') return;
    const done = (ok, msg) => window.postMessage({ type: 'GONGWEN_FILL_NSS_DONE', ok, msg }, location.origin);
    try {
      const edEl = document.querySelector('.ck-editor__editable');
      const inst = edEl && (edEl.ckeditorInstance || edEl.__ckeditorInstance);
      if (inst && typeof inst.setData === 'function') { inst.setData(e.data.html || ''); return done(true); }
      const editors = window.CKEDITOR && window.CKEDITOR.instances;
      if (editors) {
        for (const k of Object.keys(editors)) {
          const ed = editors[k];
          if (ed && typeof ed.setData === 'function' && ed.editing) { ed.setData(e.data.html || ''); return done(true); }
        }
      }
      done(false, '找不到 CKEditor 5 instance，改用 DOM 寫入');
    } catch (err) { done(false, String(err && err.message || err)); }
  });

  // NSS 整包填表（MAIN world 執行）：SPA 只認頁面環境建立的事件／DataTransfer／File，
  // 由這裡呼叫 GongwenNSS.fillForm 確保附件注入與下拉選單完整生效。
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data.type === 'GONGWEN_NSS_PING') {
      window.postMessage({ type: 'GONGWEN_NSS_PING_DONE', id: e.data.id, ok: !!window.GongwenNSS }, location.origin);
      return;
    }
    if (e.data.type !== 'GONGWEN_NSS_FILL_FORM') return;
    const done = (ok, extra) => window.postMessage(
      Object.assign({ type: 'GONGWEN_NSS_FILL_FORM_DONE', id: e.data.id, ok }, extra || {}), location.origin);
    try {
      if (!window.GongwenNSS) return done(false, { msg: 'NSS 對接層未載入，請重新整理校網頁面' });
      const files = (e.data.files || []).map((f) => ({
        name: f.name,
        file: new File([f.buffer], f.name, { type: f.type || 'application/octet-stream', lastModified: f.lastModified || Date.now() }),
      }));
      const report = await window.GongwenNSS.fillForm(document, {
        title: e.data.title, publisher: e.data.publisher, html: e.data.html,
        category: e.data.category, disableTime: e.data.disableTime, files,
      });
      done(true, { report });
    } catch (err) { done(false, { msg: String(err && err.message || err) }); }
  });
})();
