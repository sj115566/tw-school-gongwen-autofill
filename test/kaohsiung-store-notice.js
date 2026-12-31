// 高雄離線版「Chrome 商店上架換裝通知」單元測試（純 Node + jsdom，零網路請求）
// 用法：node test/kaohsiung-store-notice.js
'use strict';

const fs = require('fs');
const path = require('path');
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');

const ROOT = path.resolve(__dirname, '..');
const noticeMod = require('../extension/kcg-store-notice.js');

const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};

function makeStorage(seed = {}) {
  const data = { ...seed };
  return {
    data,
    api: {
      get(keys, cb) {
        let out = {};
        if (typeof keys === 'string') out[keys] = data[keys];
        else if (Array.isArray(keys)) keys.forEach((k) => { out[k] = data[k]; });
        else out = { ...data };
        if (typeof cb === 'function') cb(out);
        return Promise.resolve(out);
      },
      set(obj) {
        Object.assign(data, obj);
        return Promise.resolve();
      },
    },
  };
}

const OFFLINE_ENV = {
  edition: { county: 'kcg', storeEdition: false },
  runtime: { getManifest: () => ({ manifest_version: 3, key: 'dummy-public-key' }) },
};

const VALID_URL = 'https://chromewebstore.google.com/detail/example-kcg-ext/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

async function run() {
  // 1. 原始碼零 innerHTML 與預設靜態檔／Pages 工作流核對
  const src = fs.readFileSync(path.join(ROOT, 'extension', 'kcg-store-notice.js'), 'utf8');
  const noInnerHtml = !/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(src);
  check('kcg-store-notice.js 全程使用純 DOM API，零 innerHTML / outerHTML / insertAdjacentHTML', noInnerHtml);

  const staticJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'kcg', 'store-notice.json'), 'utf8'));
  const pagesYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'kcg-pages.yml'), 'utf8');
  check('docs/kcg/store-notice.json 已過審啟用（enabled:true、正式商店網址通過驗證）、含 3 步備份提醒，且 kcg-pages.yml 會部署至 _site/store-notice.json',
    staticJson.enabled === true &&
    typeof staticJson.title === 'string' && staticJson.title.length > 0 &&
    typeof staticJson.message === 'string' && staticJson.message.includes('匯出設定檔') && staticJson.message.includes('匯入設定檔') &&
    staticJson.message.length <= 400 &&
    staticJson.storeUrl === 'https://chromewebstore.google.com/detail/mficijjinoegmhfnllpgblgacbfcngij' &&
    noticeMod.validateNotice(staticJson) !== null &&
    staticJson.dismissKey === 'kcg-store-v1' &&
    pagesYml.includes('docs/kcg/store-notice.json') &&
    pagesYml.includes('_site/store-notice.json') &&
    noticeMod.NOTICE_URL === 'https://sj115566.github.io/tw-school-gongwen-autofill/store-notice.json',
    JSON.stringify(staticJson)
  );

  // 2. enabled: false 不顯示
  {
    const st = makeStorage();
    let fetched = 0;
    const res = await noticeMod.checkNotice({
      env: OFFLINE_ENV,
      storage: st.api,
      nowFn: () => 1000000,
      fetchFn: async (url) => {
        fetched++;
        if (url !== noticeMod.NOTICE_URL) throw new Error('unexpected url: ' + url);
        return { ok: true, json: async () => ({ ...staticJson, storeUrl: VALID_URL, enabled: false }) };
      },
    });
    check('enabled: false 時不顯示通知', res === null && fetched === 1, JSON.stringify({ res, fetched }));
  }

  // 3. storeUrl 嚴格白名單驗證
  {
    const okUrls = [
      VALID_URL,
      'https://chrome.google.com/webstore/detail/test/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    ];
    const badUrls = [
      '',
      'http://chromewebstore.google.com/detail/abc',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://evil.example.com/detail/abc',
      'https://chromewebstore.google.com.evil.com/detail/abc',
      'https://chromewebstore.google.com/',
      'https://chrome.google.com/other/path',
    ];
    const allOkPass = okUrls.every((u) => noticeMod.isValidStoreUrl(u));
    const allBadFail = badUrls.every((u) => !noticeMod.isValidStoreUrl(u));
    const st = makeStorage();
    const rejectedRes = await noticeMod.checkNotice({
      env: OFFLINE_ENV,
      storage: st.api,
      nowFn: () => 1000000,
      fetchFn: async () => ({ ok: true, json: async () => ({ enabled: true, title: 't', message: 'm', storeUrl: 'https://evil.example.com/x', dismissKey: 'k1' }) }),
    });
    check('storeUrl 僅允許 https://chromewebstore.google.com/... 與 https://chrome.google.com/webstore/...，其餘一律拒絕',
      allOkPass && allBadFail && rejectedRes === null,
      JSON.stringify({ allOkPass, allBadFail, rejectedRes })
    );
  }

  // 4. 每天最多 fetch 一次（24h 快取）＋ 24h 後重新 fetch
  {
    const st = makeStorage();
    let now = 10_000_000;
    let fetches = 0;
    const fetchFn = async () => {
      fetches++;
      return {
        ok: true,
        json: async () => ({
          enabled: true,
          title: '高雄版已上架 Chrome 商店',
          message: '換裝前請先匯出備份設定。',
          storeUrl: VALID_URL,
          dismissKey: 'kcg-store-v1',
        }),
      };
    };
    const r1 = await noticeMod.checkNotice({ env: OFFLINE_ENV, storage: st.api, nowFn: () => now, fetchFn });
    now += 60 * 60 * 1000; // +1 小時（仍在 24 小時內）
    const r2 = await noticeMod.checkNotice({ env: OFFLINE_ENV, storage: st.api, nowFn: () => now, fetchFn });
    now += 24 * 60 * 60 * 1000; // 超過 24 小時
    const r3 = await noticeMod.checkNotice({ env: OFFLINE_ENV, storage: st.api, nowFn: () => now, fetchFn });
    check('每天最多 fetch 一次快取生效，24 小時內重複呼叫不發請求、逾時才重新檢查',
      !!r1 && !!r2 && !!r3 && fetches === 2,
      JSON.stringify({ fetches, r1: !!r1, r2: !!r2, r3: !!r3 })
    );
  }

  // 5. 網路失敗時靜默略過不拋錯，且快取避免反覆請求
  {
    const st = makeStorage();
    let fetches = 0;
    const fetchFn = async () => { fetches++; throw new Error('offline'); };
    const r1 = await noticeMod.checkNotice({ env: OFFLINE_ENV, storage: st.api, nowFn: () => 5000, fetchFn });
    const r2 = await noticeMod.checkNotice({ env: OFFLINE_ENV, storage: st.api, nowFn: () => 6000, fetchFn });
    check('網路失敗時靜默略過不影響功能，且同日不重複打失敗請求', r1 === null && r2 === null && fetches === 1, JSON.stringify({ r1, r2, fetches }));
  }

  // 6. 商店版（storeEdition: true 或無 manifest.key）絕不發請求
  {
    const st = makeStorage();
    let fetches = 0;
    const fetchFn = async () => { fetches++; return { ok: true, json: async () => ({ enabled: true, storeUrl: VALID_URL }) }; };
    const rStoreFlag = await noticeMod.checkNotice({
      env: { edition: { county: 'kcg', storeEdition: true }, runtime: { getManifest: () => ({ manifest_version: 3, key: 'k' }) } },
      storage: st.api, fetchFn,
    });
    const rNoKey = await noticeMod.checkNotice({
      env: { edition: { county: 'kcg', storeEdition: false }, runtime: { getManifest: () => ({ manifest_version: 3 }) } },
      storage: st.api, fetchFn,
    });
    check('商店版（storeEdition=true 或 manifest 無 key）完全停用且 0 次 fetch',
      rStoreFlag === null && rNoKey === null && fetches === 0,
      JSON.stringify({ rStoreFlag, rNoKey, fetches })
    );
  }

  // 7. 純 DOM 橫幅渲染、3 顆按鈕互動與 dismissKey「不再提醒」持久生效
  {
    const st = makeStorage();
    const dom = new JSDOM('<!doctype html><html><body><main><div class="wrap"><section id="sec-io"><button id="export">匯出</button></section></div></main></body></html>');
    const doc = dom.window.document;
    let backupCalled = 0;
    let openedUrl = '';
    const fetchFn = async () => ({
      ok: true,
      json: async () => ({
        enabled: true,
        title: '高雄版已上架 Chrome 線上應用程式商店',
        message: '換裝前記得先在設定頁「匯出備份設定」。',
        storeUrl: VALID_URL,
        dismissKey: 'kcg-store-v1',
      }),
    });
    const banner = await noticeMod.mountInOptions(doc, {
      env: OFFLINE_ENV,
      storage: st.api,
      nowFn: () => 20_000_000,
      fetchFn,
      onBackup: () => { backupCalled++; },
      onOpenStore: (u) => { openedUrl = u; },
    });
    const btns = banner ? [...banner.querySelectorAll('button')] : [];
    const backupBtn = banner && banner.querySelector('[data-kcg-notice-act="backup"]');
    const storeBtn = banner && banner.querySelector('[data-kcg-notice-act="store"]');
    const dismissBtn = banner && banner.querySelector('[data-kcg-notice-act="dismiss"]');
    if (backupBtn) backupBtn.click();
    if (storeBtn) storeBtn.click();
    if (dismissBtn) dismissBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    const afterDismiss = await noticeMod.checkNotice({
      env: OFFLINE_ENV,
      storage: st.api,
      nowFn: () => 20_000_000 + 1000,
      fetchFn,
    });
    check('設定頁純 DOM 橫幅具 3 顆按鈕（備份／前往商店／不再提醒），按不再提醒後移除且不再顯示',
      !!banner && btns.length === 3 &&
      backupCalled === 1 &&
      openedUrl === VALID_URL &&
      !doc.getElementById('kcg-store-notice-banner') &&
      !!(st.data[noticeMod.DISMISS_KEY] && st.data[noticeMod.DISMISS_KEY]['kcg-store-v1']) &&
      afterDismiss === null,
      JSON.stringify({ btns: btns.length, backupCalled, openedUrl, afterDismiss, dismissed: st.data[noticeMod.DISMISS_KEY] })
    );
  }

  console.log(results.join('\n'));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
