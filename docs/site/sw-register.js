/*
 * 公文自動填入小幫手官網與練習場 Service Worker 註冊與版本自動更新提示
 * 設計重點：
 * 1. 本機開發（localhost / 127.0.0.1）自動停用並清除本專案 SW，不干擾開發
 * 2. 採「版本比對閘門」＋四重防重複（靜默冷卻、ACK/略過記憶、單頁去重、非首裝判定）
 * 3. 下方浮動立體更新卡片（不打斷閱讀與練習場操作，點「立刻更新」才 SKIP_WAITING → reload）
 */
(function () {
  'use strict';

  const ACK_KEY = 'tw_gongwen_site_ack_ver';
  const DISMISS_KEY = 'tw_gongwen_site_dismiss_ver';
  const POLL_MS = 5 * 60 * 1000;
  const FOCUS_THROTTLE_MS = 60 * 1000;

  const metaVer = document.querySelector('meta[name="build-version"]');
  const PAGE_VERSION = metaVer ? String(metaVer.getAttribute('content') || '').trim() : '';
  const PAGE_VER_KNOWN = Boolean(PAGE_VERSION) && !PAGE_VERSION.startsWith('__');

  // 依目前腳本位置自動算出網站根路徑（支援 /tw-school-gongwen-autofill/ 與 /simulator/ 子頁）
  const scriptEl = document.currentScript;
  const baseUrl = new URL('./', scriptEl ? scriptEl.src : location.href);
  const BASE_PATH = baseUrl.pathname;
  const SW_URL = new URL('sw.js', baseUrl).href;
  const VER_URL = new URL('version.json', baseUrl).href;

  // 時間前綴＋雜湊版本比對（例：2026.12.28-0230-abc1234）
  function stampPrefix(v) {
    return String(v || '').trim().replace(/-[0-9a-f]{6,}$/i, '');
  }
  function isValidVersion(v) {
    const s = String(v || '').trim();
    return Boolean(s) && !s.startsWith('__');
  }
  function isNewerVersion(candidate, base) {
    if (!isValidVersion(candidate)) return false;
    if (!isValidVersion(base)) return true;
    const c = String(candidate).trim();
    const b = String(base).trim();
    if (c === b) return false;
    const cp = stampPrefix(c);
    const bp = stampPrefix(b);
    if (cp !== bp) return cp > bp;
    return true; // 同分鐘不同提交雜湊 → 視為新版
  }

  function readStorage(key) {
    try { return sessionStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function writeStorage(key, val) {
    try { sessionStorage.setItem(key, val); } catch (e) { /* ignore */ }
  }

  function queryWorkerVersion(worker) {
    return new Promise((resolve) => {
      if (!worker) return resolve(null);
      try {
        const ch = new MessageChannel();
        const timer = setTimeout(() => resolve(null), 1500);
        ch.port1.onmessage = (e) => {
          clearTimeout(timer);
          resolve(e.data && typeof e.data.version === 'string' ? e.data.version : null);
        };
        worker.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
      } catch (e) {
        resolve(null);
      }
    });
  }

  function formatVersionLabel(v) {
    if (!isValidVersion(v)) return '最新版本';
    const m = String(v).match(/^(\d{4})\.(\d{2})\.(\d{2})-(\d{2})(\d{2})-([0-9a-f]+)/i);
    return m ? `${m[2]}/${m[3]} 更新（${m[6].slice(0, 7)}）` : String(v);
  }

  const params = new URLSearchParams(location.search);
  const justRefreshed = params.has('__sw_refresh');
  const silenceUntil = justRefreshed ? Date.now() + 15000 : 0;
  if (justRefreshed && history.replaceState) {
    params.delete('__sw_refresh');
    const clean = location.pathname + (params.toString() ? '?' + params.toString() : '') + location.hash;
    try { history.replaceState(null, '', clean); } catch (e) { /* ignore */ }
  }

  let lastAnnouncedVersion = '';
  let requestedVersion = '';
  let activeWaitingWorker = null;
  let hadController = Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
  let reloaded = false;

  function triggerReload() {
    if (reloaded) return;
    reloaded = true;
    const u = new URL(location.href);
    u.searchParams.set('__sw_refresh', String(Date.now()));
    location.replace(u.href);
  }

  function showUpdateToast(waitingWorker, version, forceDemo) {
    const ver = isValidVersion(version) ? String(version).trim() : '';
    if (!forceDemo) {
      if (Date.now() < silenceUntil) return;
      if (ver) {
        if (PAGE_VER_KNOWN && !isNewerVersion(ver, PAGE_VERSION)) return;
        if (readStorage(ACK_KEY) === ver || readStorage(DISMISS_KEY) === ver) return;
        if (lastAnnouncedVersion === ver) return;
      } else if (lastAnnouncedVersion === '__unknown__') {
        return;
      }
    }

    lastAnnouncedVersion = ver || '__unknown__';
    activeWaitingWorker = waitingWorker || activeWaitingWorker;

    const existing = document.getElementById('gw-sw-update-toast');
    if (existing) existing.remove();

    const toast = document.createElement('aside');
    toast.id = 'gw-sw-update-toast';
    toast.setAttribute('role', 'alert');
    toast.setAttribute('aria-live', 'polite');
    toast.style.cssText = [
      'position:fixed',
      'left:50%',
      'bottom:20px',
      'transform:translateX(-50%)',
      'z-index:2147483000',
      'width:min(540px, calc(100vw - 28px))',
      'background:linear-gradient(135deg, #162b44 0%, #1f3550 100%)',
      'color:#f8fafc',
      'border:2px solid #38bdf8',
      'border-radius:18px',
      'padding:16px 18px',
      'box-shadow:0 8px 0 rgba(11,21,35,0.45), 0 22px 48px rgba(11,21,35,0.42)',
      'display:grid',
      'grid-template-columns:1fr auto',
      'gap:12px 14px',
      'align-items:center',
      'font-family:"Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif',
    ].join(';');

    const left = document.createElement('div');
    left.style.minWidth = '0';

    const titleRow = document.createElement('div');
    titleRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';

    const pill = document.createElement('span');
    pill.textContent = 'NEW';
    pill.style.cssText = 'background:#b42f25;color:#fff;font-size:12px;font-weight:800;padding:2px 8px;border-radius:999px;letter-spacing:0.06em;';

    const title = document.createElement('strong');
    title.textContent = '網站已更新到最新版';
    title.style.cssText = 'font-size:17px;line-height:1.35;color:#ffffff;';
    titleRow.append(pill, title);

    const desc = document.createElement('div');
    desc.textContent = `${formatVersionLabel(ver)}，點一下立刻載入最新內容，避免看到舊版頁面`;
    desc.style.cssText = 'font-size:14px;line-height:1.5;color:#dbeafe;margin-top:4px;';

    left.append(titleRow, desc);

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';

    const btnNow = document.createElement('button');
    btnNow.type = 'button';
    btnNow.id = 'gw-sw-reload-btn';
    btnNow.textContent = '立刻更新';
    btnNow.style.cssText = 'background:#22c55e;color:#052e16;border:0;border-radius:12px;padding:10px 16px;font:700 15px/1.2 inherit;cursor:pointer;white-space:nowrap;box-shadow:0 3px 0 #15803d;';

    const btnLater = document.createElement('button');
    btnLater.type = 'button';
    btnLater.id = 'gw-sw-dismiss-btn';
    btnLater.textContent = '稍後';
    btnLater.setAttribute('aria-label', '稍後再說');
    btnLater.style.cssText = 'background:rgba(255,255,255,0.12);color:#e2e8f0;border:1px solid rgba(255,255,255,0.28);border-radius:12px;padding:10px 12px;font:600 14px/1.2 inherit;cursor:pointer;white-space:nowrap;';

    actions.append(btnNow, btnLater);
    toast.append(left, actions);
    document.body.appendChild(toast);

    btnNow.addEventListener('click', () => {
      if (forceDemo) { toast.remove(); return; }
      btnNow.disabled = true;
      btnNow.textContent = '更新中…';
      requestedVersion = ver || '__requested__';
      if (ver) writeStorage(ACK_KEY, ver);
      if (activeWaitingWorker) {
        try {
          activeWaitingWorker.postMessage({ type: 'SKIP_WAITING' });
        } catch (e) {
          triggerReload();
        }
        // 安全保底（8 秒，避免行動裝置接管稍慢）
        setTimeout(() => { if (!reloaded) triggerReload(); }, 8000);
      } else {
        triggerReload();
      }
    });

    btnLater.addEventListener('click', () => {
      if (ver) writeStorage(DISMISS_KEY, ver);
      toast.remove();
    });
  }

  window.__GW_SW_GATE__ = {
    isNewerVersion,
    showUpdateToast,
    pageVersion: PAGE_VERSION,
    basePath: BASE_PATH,
  };

  // ?swdemo=1 預覽更新通知外觀
  if (params.get('swdemo') === '1') {
    const showDemo = () => showUpdateToast(null, PAGE_VER_KNOWN ? PAGE_VERSION : '2026.12.28-1030-demo123', true);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showDemo);
    else showDemo();
  }

  if (!('serviceWorker' in navigator)) return;

  // 本地開發隔離（exact localhost / 127.0.0.1 註銷本專案 SW；*.localhost 保留給 Playwright 測試）
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs
        .filter((r) => r.scope.startsWith(location.origin + BASE_PATH))
        .forEach((r) => r.unregister());
    }).catch(() => {});
    return;
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    if (requestedVersion) {
      triggerReload();
    }
  });

  async function inspectWaiting(worker, active) {
    if (!worker) return;
    const [waitVer, actVer] = await Promise.all([
      queryWorkerVersion(worker),
      queryWorkerVersion(active),
    ]);
    // 單檔頁面本身已是最新版（剛載入最新 HTML）→ 靜默接管，不跳多餘提示
    if (PAGE_VER_KNOWN && waitVer && waitVer === PAGE_VERSION) {
      try { worker.postMessage({ type: 'SKIP_WAITING' }); } catch (e) { /* ignore */ }
      return;
    }
    const baseVer = PAGE_VER_KNOWN ? PAGE_VERSION : actVer;
    if (waitVer && baseVer && !isNewerVersion(waitVer, baseVer)) {
      return; // CDN 殘留舊版或同版重包：忽略，不動它
    }
    showUpdateToast(worker, waitVer || '', false);
  }

  navigator.serviceWorker.register(SW_URL, {
    scope: BASE_PATH,
    updateViaCache: 'none',
  }).then((reg) => {
    const watch = (worker) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          inspectWaiting(worker, reg.active || navigator.serviceWorker.controller);
        }
      });
    };

    if (reg.waiting && navigator.serviceWorker.controller) {
      inspectWaiting(reg.waiting, reg.active || navigator.serviceWorker.controller);
    }
    if (reg.installing) watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));

    navigator.serviceWorker.addEventListener('message', (event) => {
      const data = event.data || {};
      if (data.type !== 'SW_ACTIVATED') return;
      if (!hadController) return;
      if (requestedVersion && data.version === requestedVersion) return;
      if (PAGE_VER_KNOWN && data.version && !isNewerVersion(data.version, PAGE_VERSION)) return;
      showUpdateToast(null, data.version || '', false);
    });

    // version.json 輪詢只觸發 reg.update()，等真有 waiting worker 才顯示通知
    let lastCheck = 0;
    async function pollVersion() {
      const now = Date.now();
      if (now - lastCheck < FOCUS_THROTTLE_MS) return;
      lastCheck = now;
      try {
        const res = await fetch(`${VER_URL}?t=${now}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data && isValidVersion(data.version) && (!PAGE_VER_KNOWN || isNewerVersion(data.version, PAGE_VERSION))) {
          await reg.update();
          if (reg.waiting && navigator.serviceWorker.controller) {
            inspectWaiting(reg.waiting, reg.active || navigator.serviceWorker.controller);
          }
        }
      } catch (e) { /* 離線略過 */ }
    }

    setTimeout(() => { lastCheck = 0; pollVersion(); }, 5000);
    setInterval(pollVersion, POLL_MS);
    window.addEventListener('focus', pollVersion);
    window.addEventListener('online', pollVersion);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') pollVersion();
    });
  }).catch(() => { /* 非安全環境或瀏覽器停用 SW 時靜默略過 */ });
})();
