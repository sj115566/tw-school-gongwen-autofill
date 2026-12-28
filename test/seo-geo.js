'use strict';
// SEO 與 GEO 守門：確認官網、llms.txt、sitemap.xml、隱私權政策與 Chrome 商店 manifest
// 符合字元上限、結構化資料合法、雙向連結齊全且沒有誤植學校名稱。
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const manifest = JSON.parse(read('extension/manifest.json'));
assert.ok(manifest.name.length <= 75, `manifest.name 超過 75 字元：${manifest.name.length}`);
assert.ok(manifest.short_name.length <= 12, `manifest.short_name 超過 12 字元：${manifest.short_name.length}`);
assert.ok(manifest.description.length <= 132, `manifest.description 超過 132 字元：${manifest.description.length}`);
assert.match(manifest.name, /公文自動填入小幫手/);
assert.match(manifest.description, /無障礙/);
assert.match(manifest.description, /自然人憑證 PIN 碼/);
// 防範 Chrome 商店 Yellow Argon（關鍵字堆疊退件）：名稱不可堆疊分隔符號與多項功能列舉
assert.ok(!/[｜|]/.test(manifest.name), 'manifest.name 不應使用分隔線堆疊功能關鍵字（易觸發 Yellow Argon）');
assert.ok((manifest.name.match(/[、／/]/g) || []).length === 0, 'manifest.name 不應包含頓號或斜線清單');

const storeListingPath = path.join(ROOT, 'docs', 'store', '商店上架資料.md');
if (fs.existsSync(storeListingPath)) {
  const listingDoc = fs.readFileSync(storeListingPath, 'utf8');
  const m = listingDoc.match(/```text\r?\n([\s\S]*?)\r?\n```/);
  assert.ok(m, '商店上架資料.md 缺少 ```text 說明區塊');
  const storeDesc = m[1];
  assert.ok(!/(?:[^、\s]{1,6}[／/]){3,}/.test(storeDesc), '商店說明不可含 4 項以上連續斜線關鍵字列舉（Yellow Argon）');
  assert.ok(!/(?:[^、\s]{1,6}、){4,}/.test(storeDesc), '商店說明不可含 5 項以上連續頓號關鍵字列舉（Yellow Argon）');
}

const indexHtml = read('docs/site/index.html');
assert.match(indexHtml, /<link rel="canonical" href="https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/">/);
assert.match(indexHtml, /href="simulator\/"/);
assert.match(indexHtml, /https:\/\/chromewebstore\.google\.com\/detail\/mgngigfchifffeiajgekeeadcoglcfbe/);
assert.match(indexHtml, /https:\/\/cagoooo\.github\.io\/Akai\/tool\/156\//);
assert.match(indexHtml, /https:\/\/cagoooo\.github\.io\/Akai\/blog\/gongwen-autofill-156-tw-school-open-source\//);
assert.match(indexHtml, /https:\/\/cagoooo\.github\.io\/Akai\//);

const ldMatch = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
assert.ok(ldMatch, 'docs/site/index.html 缺少 JSON-LD');
const ld = JSON.parse(ldMatch[1]);
const graph = ld['@graph'] || [];
const app = graph.find((n) => n['@type'] === 'SoftwareApplication');
const faq = graph.find((n) => n['@type'] === 'FAQPage');
assert.ok(app, 'JSON-LD 缺少 SoftwareApplication');
assert.match(app.softwareVersion, /^\d+\.\d+\.\d+$/, '官網 JSON-LD 版本號格式應為 X.Y.Z');
assert.ok(faq && Array.isArray(faq.mainEntity) && faq.mainEntity.length >= 7, 'JSON-LD 至少應有 7 題 FAQ');
for (const item of faq.mainEntity) {
  assert.ok(indexHtml.includes(item.name), '官網可見區塊缺少對應 FAQ：' + item.name);
}

const llms = read('docs/site/llms.txt');
assert.match(llms, /https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\//);
assert.match(llms, /https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/simulator\//);
assert.match(llms, /https:\/\/cagoooo\.github\.io\/Akai\/tool\/156\//);
assert.match(llms, /桃園市龍潭區石門國民小學/);

const sitemap = read('docs/site/sitemap.xml');
assert.match(sitemap, /<loc>https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/<\/loc>/);
assert.match(sitemap, /<loc>https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/simulator\/<\/loc>/);
assert.match(sitemap, /<loc>https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/privacy-policy\.html<\/loc>/);

const privacy = read('docs/store/privacy-policy.html');
assert.match(privacy, /https:\/\/cagoooo\.github\.io\/tw-school-gongwen-autofill\/privacy-policy\.html/);
assert.match(privacy, /桃園市龍潭區石門國民小學/);

for (const rel of ['docs/site/index.html', 'docs/site/llms.txt', 'docs/site/sitemap.xml', 'docs/store/privacy-policy.html', 'docs/simulator/index.html', 'README.md']) {
  assert.ok(!read(rel).includes('\u65b0\u660e'), `${rel} 不得誤植學校名稱`);
}

// 練習場基本 UX 防呆：[hidden] 不可被 .home/.play/.dock 的 display:grid/flex 蓋掉，且點擊關卡須自動捲動到互動區
const simHtml = read('docs/simulator/index.html');
assert.match(simHtml, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/, '練習場缺少 [hidden] display:none !important，會導致 #home 與 #play 同時顯示');
assert.match(simHtml, /function scrollToEl\(/, '練習場缺少按鈕點擊自動平滑捲動至互動區的 scrollToEl 函式');

// Favicon、PWA 圖示、OG 卡片雜湊與 Manifest 完整核對
const requiredSiteAssets = [
  'favicon.svg', 'favicon.ico', 'favicon-16.png', 'favicon-32.png',
  'apple-touch-icon.png', 'icon-192.png', 'icon-512.png',
  'icon-maskable-192.png', 'icon-maskable-512.png', 'og-preview.png',
  'manifest.webmanifest', 'sw.js', 'sw-register.js', 'version.json',
];
for (const asset of requiredSiteAssets) {
  const full = path.join(ROOT, 'docs', 'site', asset);
  assert.ok(fs.existsSync(full) && fs.statSync(full).size > 0, `docs/site/${asset} 缺失或為空`);
}
const ogHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'docs', 'site', 'og-preview.png'))).digest('hex').slice(0, 12);
const expectedOgUrl = `https://cagoooo.github.io/tw-school-gongwen-autofill/og-preview.png?v=${ogHash}`;
// 縣市版練習場（canonical 不在桃園官網）由自己的 Pages 部署，用自己的預覽圖，也沒有官網的 SW 與 build-version 替換
const KCG_SITE = 'https://sj115566.github.io/tw-school-gongwen-autofill/';
for (const rel of ['docs/site/index.html', 'docs/simulator/index.html', 'docs/store/privacy-policy.html']) {
  const txt = read(rel);
  if (rel === 'docs/simulator/index.html' && txt.includes(`<link rel="canonical" href="${KCG_SITE}simulator/">`)) {
    const kcgImg = `${KCG_SITE}icon128.png`;
    for (const tag of [`property="og:image" content="${kcgImg}"`, `name="twitter:image" content="${kcgImg}"`, `property="og:url" content="${KCG_SITE}simulator/"`, `rel="icon" type="image/png" sizes="128x128" href="${kcgImg}"`]) {
      assert.ok(txt.includes(tag), `${rel} 缺少高雄版預覽卡／favicon：${tag}`);
    }
    assert.ok(/property="og:title" content="[^"]+"/.test(txt) && /property="og:description" content="[^"]+"/.test(txt), `${rel} 缺少 og:title／og:description`);
    assert.ok(!txt.includes('cagoooo.github.io/tw-school-gongwen-autofill/og-preview.png'), `${rel} 不可混用桃園官網預覽圖`);
    continue;
  }
  assert.ok(txt.includes(expectedOgUrl), `${rel} 的 og:image 雜湊未對齊最新 og-preview.png（預期 ${expectedOgUrl}）`);
  assert.ok(txt.includes('__PAGE_BUILD_VERSION__'), `${rel} 缺少 build-version 佔位符`);
  assert.ok(txt.includes('sw-register.js'), `${rel} 未載入 sw-register.js`);
}
assert.ok(indexHtml.includes('og:image:secure_url') && indexHtml.includes('content="1200"') && indexHtml.includes('content="630"'), '官網缺少完整 1200x630 OG meta');
assert.ok(indexHtml.includes('manifest.webmanifest') && indexHtml.includes('apple-touch-icon.png'), '官網缺少 manifest 或 apple-touch-icon');
const webManifest = JSON.parse(read('docs/site/manifest.webmanifest'));
assert.equal(webManifest.start_url, '/tw-school-gongwen-autofill/');
assert.ok(webManifest.icons.some((i) => i.purpose === 'maskable'), 'manifest 應含 maskable 圖示');

// SW 共用網域快取前綴與導覽防快取驗證（Node VM 隔離實測）
const swCode = read('docs/site/sw.js').replace('__BUILD_VERSION__', '2026.12.28-1000-aaaa111');
const swListeners = {};
const deletedCaches = [];
const fetchedRequests = [];
const swCtx = {
  URL,
  Request: class MockReq { constructor(u, init) { this.url = u; Object.assign(this, init); } },
  Response: { error: () => ({ ok: false }) },
  caches: {
    open: async () => ({ addAll: async () => {}, put: async () => {} }),
    keys: async () => [
      'tw-gongwen-site-2026.12.27-0900-old0000',
      'tw-gongwen-site-2026.12.28-1000-aaaa111',
      'other-site-v1',
      'workbox-precache-v2-https://cagoooo.github.io/Akai/',
    ],
    delete: async (k) => { deletedCaches.push(k); return true; },
    match: async () => null,
  },
  fetch: async (req) => { fetchedRequests.push(req); return { ok: true, type: 'basic', clone: () => ({}) }; },
  self: {
    location: { origin: 'https://cagoooo.github.io', href: 'https://cagoooo.github.io/tw-school-gongwen-autofill/sw.js' },
    addEventListener: (t, fn) => { swListeners[t] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [] },
  },
};
vm.runInNewContext(swCode, swCtx);
let waitP = null;
swListeners.activate({ waitUntil: (p) => { waitP = p; } });
let navP = null;
swListeners.fetch({
  request: { method: 'GET', mode: 'navigate', url: 'https://cagoooo.github.io/tw-school-gongwen-autofill/' },
  respondWith: (p) => { navP = p; },
});
Promise.all([waitP, navP]).then(() => {
  assert.deepEqual(deletedCaches, ['tw-gongwen-site-2026.12.27-0900-old0000'], `SW 只應刪除自己前綴舊快取，實際刪了：${deletedCaches}`);
  assert.equal(fetchedRequests.length, 1);
  assert.equal(fetchedRequests[0].cache, 'no-cache', 'SW 導覽必須設 cache: no-cache 繞過 HTTP 快取');
  assert.equal(fetchedRequests[0].redirect, 'manual', 'SW 導覽必須設 redirect: manual 保留 301 重導');

  // 版本閘門判準測試
  const gateCtx = {
    window: {},
    document: { querySelector: () => ({ getAttribute: () => '2026.12.28-1000-aaaa111' }), currentScript: { src: 'https://cagoooo.github.io/tw-school-gongwen-autofill/sw-register.js' } },
    location: { href: 'https://cagoooo.github.io/tw-school-gongwen-autofill/', hostname: 'localhost', origin: 'http://localhost', pathname: '/tw-school-gongwen-autofill/', search: '', hash: '' },
    navigator: {},
    URL,
    URLSearchParams,
    history: {},
    sessionStorage: { getItem: () => '', setItem: () => {} },
  };
  vm.runInNewContext(read('docs/site/sw-register.js'), gateCtx);
  const { isNewerVersion } = gateCtx.window.__GW_SW_GATE__;
  assert.equal(isNewerVersion('2026.12.28-1000-aaaa111', '2026.12.28-1000-aaaa111'), false, '同版本不應判定為新版');
  assert.equal(isNewerVersion('2026.12.27-2300-old1111', '2026.12.28-1000-aaaa111'), false, '較舊 CDN 快取應忽略');
  assert.equal(isNewerVersion('2026.12.28-1005-bbbb222', '2026.12.28-1000-aaaa111'), true, '較新時間戳應判定為新版');
  assert.equal(isNewerVersion('2026.12.28-1000-bbbb222', '2026.12.28-1000-aaaa111'), true, '同分鐘不同雜湊應判定為新版');

  console.log(`✓ SEO／GEO／PWA／SW 檢查通過（manifest v${manifest.version}、官網 ${faq.mainEntity.length} 題 FAQ、OG ${ogHash}、SW 快取與版本閘門）`);
});
