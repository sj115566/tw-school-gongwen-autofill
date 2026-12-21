// 在網頁本身的環境執行：只有這裡摸得到校網的 CKEditor 與日期選擇器
(function () {
  'use strict';
  if (window.__gongwenBridge) return;
  window.__gongwenBridge = true;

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
          ifr.contentDocument.body.innerHTML = html;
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
})();
