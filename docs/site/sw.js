// 公文自動填入小幫手官網與練習場 Service Worker（純靜態 prompt-to-refresh）
// BUILD_VERSION 由 GitHub Actions 部署時注入（取最後提交時間＋短雜湊，同提交重跑值不變）
const BUILD_VERSION = '__BUILD_VERSION__';
const CACHE_PREFIX = 'tw-gongwen-site-';
const CACHE_NAME = CACHE_PREFIX + BUILD_VERSION;

self.addEventListener('install', (event) => {
  // 不主動 skipWaiting：採 prompt-to-refresh，避免打斷閱讀或練習場模擬操作
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(['./', './simulator/', './manifest.webmanifest']).catch(() => {})
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // 共用網域鐵則：只清除本專案專屬前綴的舊快取，絕不動同網域其他工具
      .then((keys) => Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ includeUncontrolled: true }))
      .then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: 'SW_ACTIVATED', version: BUILD_VERSION });
        });
      })
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'GET_VERSION') {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ version: BUILD_VERSION });
    }
    return;
  }
  if (data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;

  // sw.js 與 version.json 永遠直走網路，絕不快取
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/version.json')) return;

  // HTML 導覽：network-first 且繞過瀏覽器 10 分鐘 HTTP 快取，保留 301 重導
  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(new Request(req.url, {
        method: 'GET',
        cache: 'no-cache',
        credentials: 'same-origin',
        redirect: 'manual',
      }))
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || Response.error()))
    );
    return;
  }

  // 同站靜態資源：network-first（確保新版圖文即時生效），離線退回快取
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || Response.error()))
  );
});
