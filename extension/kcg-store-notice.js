/*
 * 高雄離線版專用「Chrome 商店上架換裝通知」（kcg-store-notice.js）
 * - 純離線版啟用：--store 打包時整個檔案與引用會被移除，且執行期亦檢查 storeEdition 與 manifest.key 雙重防護。
 * - 零追蹤、純靜態 JSON：僅抓取固定 GitHub Pages HTTPS 網址（credentials: 'omit'），每天最多 fetch 一次並快取於本機。
 * - 嚴格驗證：僅在 enabled === true 且 storeUrl 經 new URL() 驗證為 https://chromewebstore.google.com/... 或 https://chrome.google.com/webstore/... 時顯示。
 * - 全部採純 DOM API（createElement + textContent），嚴禁使用 innerHTML；任何失敗皆靜默略過，絕不干擾正常公文作業。
 */
(function (root) {
  'use strict';

  const NOTICE_URL = 'https://sj115566.github.io/tw-school-gongwen-autofill/store-notice.json';
  const CACHE_KEY = 'kcgStoreNoticeCache';
  const DISMISS_KEY = 'kcgStoreNoticeDismissed';
  const FETCH_TTL_MS = 24 * 60 * 60 * 1000;
  const DEFAULT_TITLE = '高雄版已上架 Chrome 線上應用程式商店';
  const DEFAULT_MESSAGE = '改裝商店版後可自動更新，不用再手動下載解壓縮！換裝前記得先在設定頁「匯出備份設定」，移除舊離線版後安裝商店版，再匯入設定即可。';

  function isOfflineKcgRuntime(env) {
    const ed = (env && env.edition) || root.GW_EDITION || {};
    if (ed.county !== 'kcg') return false;
    if (ed.storeEdition === true) return false;
    const runtime = (env && env.runtime) || (typeof chrome !== 'undefined' && chrome && chrome.runtime) || null;
    try {
      if (runtime && typeof runtime.getManifest === 'function') {
        const mf = runtime.getManifest();
        if (mf && mf.manifest_version && !mf.key) return false;
      }
    } catch (e) { /* ignore */ }
    return true;
  }

  function isValidStoreUrl(raw) {
    try {
      const u = new URL(String(raw || '').trim());
      if (u.protocol !== 'https:') return false;
      const host = u.hostname.toLowerCase();
      if (host === 'chromewebstore.google.com') return u.pathname.length > 1;
      if (host === 'chrome.google.com') return /^\/webstore\/.+/i.test(u.pathname);
      return false;
    } catch (e) {
      return false;
    }
  }

  function validateNotice(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    if (data.enabled !== true) return null;
    if (!isValidStoreUrl(data.storeUrl)) return null;
    const storeUrl = new URL(String(data.storeUrl).trim()).href;
    const dismissKey = String(data.dismissKey || 'kcg-store-v1').trim().slice(0, 64) || 'kcg-store-v1';
    const title = String(data.title || DEFAULT_TITLE).trim().slice(0, 120) || DEFAULT_TITLE;
    const message = String(data.message || DEFAULT_MESSAGE).trim().slice(0, 400) || DEFAULT_MESSAGE;
    return { enabled: true, title, message, storeUrl, dismissKey };
  }

  async function storageGet(storage, keys) {
    if (!storage || typeof storage.get !== 'function') return {};
    try {
      return await new Promise((resolve) => {
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; resolve(v || {}); } };
        const ret = storage.get(keys, done);
        if (ret && typeof ret.then === 'function') ret.then(done, () => done({}));
      });
    } catch (e) {
      return {};
    }
  }

  async function storageSet(storage, obj) {
    if (!storage || typeof storage.set !== 'function') return;
    try {
      const ret = storage.set(obj);
      if (ret && typeof ret.then === 'function') await ret;
    } catch (e) { /* ignore */ }
  }

  async function checkNotice(opts = {}) {
    if (!isOfflineKcgRuntime(opts.env)) return null;
    const storage = opts.storage || (typeof chrome !== 'undefined' && chrome && chrome.storage && chrome.storage.local) || null;
    const fetchFn = opts.fetchFn || (typeof fetch === 'function' ? fetch : null);
    const now = typeof opts.nowFn === 'function' ? opts.nowFn() : Date.now();
    if (!storage) return null;

    const stored = await storageGet(storage, [CACHE_KEY, DISMISS_KEY]);
    const cache = stored[CACHE_KEY];
    const dismissed = (stored[DISMISS_KEY] && typeof stored[DISMISS_KEY] === 'object') ? stored[DISMISS_KEY] : {};

    let rawData = null;
    const cacheFresh = !!(cache && typeof cache === 'object' && typeof cache.ts === 'number' && now >= cache.ts && (now - cache.ts) < FETCH_TTL_MS);
    if (cacheFresh) {
      rawData = cache.data;
    } else if (fetchFn) {
      try {
        const res = await fetchFn(NOTICE_URL, {
          method: 'GET',
          cache: 'no-cache',
          credentials: 'omit',
          mode: 'cors',
        });
        if (res && res.ok) {
          const json = await res.json();
          if (json && typeof json === 'object' && !Array.isArray(json)) rawData = json;
        }
      } catch (e) {
        rawData = null;
      }
      await storageSet(storage, { [CACHE_KEY]: { ts: now, data: rawData } });
    }

    const notice = validateNotice(rawData);
    if (!notice) return null;
    if (dismissed[notice.dismissKey]) return null;
    return notice;
  }

  async function dismissNotice(dismissKey, opts = {}) {
    const key = String(dismissKey || '').trim();
    if (!key) return;
    const storage = opts.storage || (typeof chrome !== 'undefined' && chrome && chrome.storage && chrome.storage.local) || null;
    if (!storage) return;
    const stored = await storageGet(storage, [DISMISS_KEY]);
    const prev = (stored[DISMISS_KEY] && typeof stored[DISMISS_KEY] === 'object') ? stored[DISMISS_KEY] : {};
    const now = typeof opts.nowFn === 'function' ? opts.nowFn() : Date.now();
    await storageSet(storage, { [DISMISS_KEY]: Object.assign({}, prev, { [key]: now }) });
  }

  function renderBanner(doc, notice, opts = {}) {
    const safe = validateNotice(notice);
    if (!safe || !doc || typeof doc.createElement !== 'function') return null;

    const compact = !!opts.compact;
    const box = doc.createElement('aside');
    box.id = 'kcg-store-notice-banner';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', '高雄版 Chrome 商店上架換裝通知');
    box.style.cssText = compact
      ? 'margin:0 0 12px;padding:10px 12px;border-radius:10px;border:1.5px solid #16a34a;background:#f0fdf4;color:#14532d;font-size:13px;line-height:1.55;'
      : 'margin:12px auto 0;max-width:1080px;padding:12px 16px;border-radius:12px;border:1.5px solid #16a34a;background:#f0fdf4;color:#14532d;font-size:14px;line-height:1.6;box-shadow:0 2px 10px rgba(20,83,45,.08);';

    const titleEl = doc.createElement('div');
    titleEl.style.cssText = 'font-weight:700;margin-bottom:4px;color:#14532d;';
    titleEl.textContent = '🎉 ' + safe.title;

    const msgEl = doc.createElement('div');
    msgEl.style.cssText = 'margin-bottom:8px;color:#166534;';
    msgEl.textContent = safe.message;

    const btnRow = doc.createElement('div');
    btnRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;';

    const makeBtn = (label, act, style) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.setAttribute('data-kcg-notice-act', act);
      b.textContent = label;
      b.style.cssText = style;
      return b;
    };

    const backupBtn = makeBtn(
      '💾 前往備份設定',
      'backup',
      'border:1px solid #15803d;background:#fff;color:#14532d;border-radius:8px;padding:5px 11px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;'
    );
    const storeBtn = makeBtn(
      '🏪 前往商店安裝',
      'store',
      'border:0;background:#15803d;color:#fff;border-radius:8px;padding:5px 12px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;'
    );
    const dismissBtn = makeBtn(
      '不再提醒',
      'dismiss',
      'border:1px solid #cbd5e1;background:transparent;color:#475569;border-radius:8px;padding:5px 10px;font:inherit;font-size:12.5px;cursor:pointer;margin-left:auto;'
    );

    backupBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof opts.onBackup === 'function') opts.onBackup();
    });
    storeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isValidStoreUrl(safe.storeUrl)) return;
      if (typeof opts.onOpenStore === 'function') opts.onOpenStore(safe.storeUrl);
      else if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(safe.storeUrl, '_blank', 'noopener,noreferrer');
      }
    });
    dismissBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await dismissNotice(safe.dismissKey, { storage: opts.storage, nowFn: opts.nowFn });
      box.remove();
      if (typeof opts.onDismiss === 'function') opts.onDismiss(safe.dismissKey);
    });

    btnRow.appendChild(backupBtn);
    btnRow.appendChild(storeBtn);
    btnRow.appendChild(dismissBtn);
    box.appendChild(titleEl);
    box.appendChild(msgEl);
    box.appendChild(btnRow);
    return box;
  }

  async function mountInOptions(doc, opts = {}) {
    if (!doc || !doc.getElementById || !doc.getElementById('sec-io')) return null;
    if (doc.getElementById('kcg-store-notice-banner')) return null;
    const notice = await checkNotice(opts);
    if (!notice || doc.getElementById('kcg-store-notice-banner')) return null;
    const banner = renderBanner(doc, notice, Object.assign({}, opts, {
      compact: false,
      onBackup: opts.onBackup || (() => {
        const sec = doc.getElementById('sec-io');
        const expBtn = doc.getElementById('export');
        if (sec && typeof sec.scrollIntoView === 'function') {
          const reduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          sec.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
        }
        if (expBtn && typeof expBtn.focus === 'function') {
          try { expBtn.focus({ preventScroll: true }); } catch (e) { expBtn.focus(); }
        }
      }),
    }));
    if (!banner) return null;
    const mainWrap = doc.querySelector('main .wrap') || doc.querySelector('main') || doc.body;
    if (mainWrap) mainWrap.insertBefore(banner, mainWrap.firstChild);
    return banner;
  }

  async function mountInPanel(shadowRoot, ui, opts = {}) {
    if (!shadowRoot || !shadowRoot.querySelector) return null;
    if (shadowRoot.getElementById && shadowRoot.getElementById('kcg-store-notice-banner')) return null;
    const notice = await checkNotice(opts);
    if (!notice || (shadowRoot.getElementById && shadowRoot.getElementById('kcg-store-notice-banner'))) return null;
    const doc = shadowRoot.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return null;
    const banner = renderBanner(doc, notice, Object.assign({}, opts, {
      compact: true,
      onBackup: opts.onBackup || (() => {
        try {
          if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
            chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' });
          }
        } catch (e) { /* ignore */ }
      }),
    }));
    if (!banner) return null;
    const bodyEl = shadowRoot.querySelector('.drawer .body') || shadowRoot.querySelector('.body');
    if (bodyEl) bodyEl.insertBefore(banner, bodyEl.firstChild);
    return banner;
  }

  const api = {
    NOTICE_URL,
    CACHE_KEY,
    DISMISS_KEY,
    FETCH_TTL_MS,
    isOfflineKcgRuntime,
    isValidStoreUrl,
    validateNotice,
    checkNotice,
    dismissNotice,
    renderBanner,
    mountInOptions,
    mountInPanel,
  };
  root.GW_KCG_STORE_NOTICE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  // 在設定頁自動檢查（SWeb 面板由 kcg-sweb.js customizeUi 呼叫 mountInPanel）
  if (typeof document !== 'undefined' && document && document.getElementById && document.getElementById('sec-io') && isOfflineKcgRuntime()) {
    mountInOptions(document).catch(() => {});
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
