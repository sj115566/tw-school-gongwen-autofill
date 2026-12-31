/* 說明站共用：手機版選單開關（沒有 JS 時選單直接展開，不影響閱讀） */
(function () {
  'use strict';
  document.documentElement.classList.add('js');
  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.querySelector('.topbar');
    var btn = bar && bar.querySelector('.nav-toggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var open = bar.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });
})();
