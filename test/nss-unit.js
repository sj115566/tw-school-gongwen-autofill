// NSS（New SiteServer）校網對接層單元與 DOM 整合測試
// 用法：node test/nss-unit.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');

const ROOT = path.resolve(__dirname, '..');
const NSS = require(path.join(ROOT, 'extension', 'nss.js'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8'));
const bgSrc = fs.readFileSync(path.join(ROOT, 'extension', 'background.js'), 'utf8');
const optSrc = fs.readFileSync(path.join(ROOT, 'extension', 'options.js'), 'utf8');
const panelSrc = fs.readFileSync(path.join(ROOT, 'extension', 'panel.js'), 'utf8');

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push(`通過：${name}`);
  } catch (e) {
    results.push(`失敗：${name}（${e && e.message || e}）`);
  }
}

test('manifest 已掛載 /nss/* 雙世界腳本且未新增任何額外權限', () => {
  const nssScripts = manifest.content_scripts.filter((c) => (c.matches || []).includes('https://*.tyc.edu.tw/nss/*'));
  assert.strictEqual(nssScripts.length, 2);
  assert.ok(nssScripts.some((c) => !c.world && c.js.includes('nss.js') && c.js.includes('panel.js')));
  assert.ok(nssScripts.some((c) => c.world === 'MAIN' && c.js.includes('nss.js') && c.js.includes('bridge-main.js')));
  // 原始碼 manifest 另含高雄版網域（scripts/build-county.js 打包桃園版時會用同一規則移除），比對時先排除
  assert.deepStrictEqual(manifest.host_permissions.filter((h) => !/(?:kcg\.gov\.tw|kh\.edu\.tw)/i.test(h)), [
    'https://*.tyc.edu.tw/*',
    'https://odis.tycg.gov.tw/*',
    'https://edms.tycg.gov.tw/*',
  ]);
});

test('分類猜測正確且「榮譽榜」永遠不會被自動選取', () => {
  assert.deepStrictEqual(NSS.guessCategoryCandidates('辦理教師AI研習', ''), ['研習公告', '最新消息']);
  assert.deepStrictEqual(NSS.guessCategoryCandidates('轉知本市學生競賽活動', ''), ['轉知訊息', '最新消息']);
  assert.deepStrictEqual(NSS.guessCategoryCandidates('賀本校榮獲全市第一名', '榮譽榜'), ['最新消息']);
  assert.strictEqual(NSS.pickCategory(['榮譽榜'], ['榮譽榜', '最新消息']), '');
  assert.strictEqual(NSS.pickCategory(['研習公告', '最新消息'], ['最新消息', '資訊組']), '最新消息');
  assert.strictEqual(NSS.pickCategory(['研習公告', '最新消息'], ['最新消息', '研習公告']), '研習公告');
});

test('下架日期格式依欄位現有格式正確轉換', () => {
  assert.deepStrictEqual(NSS.formatDisableDate('2026-12-31 23:59:59', '', 'date'), { date: '2026-12-31', time: '23:59' });
  assert.deepStrictEqual(NSS.formatDisableDate('2026-12-31 23:59:59', '2026/01/01', 'text'), { date: '2026/12/31', time: '23:59' });
  assert.deepStrictEqual(NSS.formatDisableDate('2026-12-31 23:59:59', '2026-01-01', 'text'), { date: '2026-12-31', time: '23:59' });
  assert.strictEqual(NSS.formatDisableDate('', '', 'text'), null);
});

test('CKEditor 5 內文清單攤平避免 1. 2. 3. 與一、二、三重複且保留巢狀縮排與連結', () => {
  const html = '<ol class="list-unstyled"><li>一、依據來文辦理。<ol class="list-unstyled ps-3"><li>(一) 時間：115年12月31日</li></ol></li><li>二、<a href="https://example.edu.tw" target="_blank">報名連結</a></li></ol>';
  const dom = new JSDOM('<!doctype html><body></body>');
  const flat = NSS.flattenListsToParagraphs(html, dom.window.document);
  assert.ok(!/<(ol|ul|li)\b/i.test(flat), '應移除所有 ol/ul/li：' + flat);
  assert.ok(flat.includes('一、依據來文辦理。'));
  assert.ok(flat.includes('margin-left: 2em'));
  assert.ok(flat.includes('href="https://example.edu.tw"'));
});

test('NSS 動態偵測各校頁面分類並保留預設清單', () => {
  const dom = new JSDOM(`<!doctype html><body>
    <div class="cat-wrap">
      <button type="button">分類</button>
      <ul><li>訊息公告-校長室專區</li><li>訊息公告-最新消息</li></ul>
    </div>
  </body>`);
  const cats = NSS.discoverCategories(dom.window.document);
  assert.ok(cats.includes('校長室專區'), '應抓出該校自訂分類：' + cats.join(','));
  assert.ok(cats.includes('最新消息'));
});

test('background.js 與 options.js 均原樣放行 NSS 網址，讓「📤 送校網」直接開啟 NSS 公告頁', () => {
  const nssUrl = 'https://www.demo.tyc.edu.tw/nss/s/main/p/staff1';
  // 直接萃取 background.js 的純函式驗證
  const fnCode = bgSrc.match(/function normalizeCreateUrl[\s\S]*?function resolveCreateUrl[\s\S]*?\n\}/)[0];
  const evalBg = new Function(fnCode + '\nreturn { normalizeCreateUrl, hasFullNewsParams, resolveCreateUrl };')();
  assert.strictEqual(evalBg.normalizeCreateUrl(nssUrl), nssUrl);
  assert.strictEqual(evalBg.hasFullNewsParams(nssUrl), true);
  assert.strictEqual(evalBg.resolveCreateUrl({ gwConfig: { createUrl: nssUrl }, createUrl: 'https://www.demo.tyc.edu.tw/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news' }, ''), nssUrl);
  assert.ok(/if \(\/\\\/nss\\\/\/i\.test\(p\.pathname\)\) return true/.test(optSrc), 'options.js hasFullNewsParams 應回傳布林 true');
  assert.ok(/if \(\/\\\/nss\\\/\/i\.test\(p\.pathname\)\) return `https:/.test(optSrc), 'options.js normalizeCreateUrl 應原樣保留 /nss/');
  assert.ok(/\/\\\/nss\\\/\/i\.test\(norm\)/.test(optSrc), 'options.js 存檔時應完整保留 NSS 網址不被截回首頁');
});

test('NSS 填表程式與面板絕不包含自動點擊「發布」或「存為草稿」邏輯，且無個人稱呼殘留', () => {
  const nssSrc = fs.readFileSync(path.join(ROOT, 'extension', 'nss.js'), 'utf8');
  assert.ok(!/findButtonByText\([^)]*(?:發布|草稿|送出)/.test(nssSrc), 'nss.js 不可點擊發布／草稿按鈕');
  assert.ok(!/截圖傳給\s*[A-Za-z]/.test(panelSrc) && !/截圖傳給\s*[A-Za-z]/.test(nssSrc), '不可殘留特定個人稱呼');
});

// 只貼首頁的 NSS 學校：以前會被帶到 XOOPS 舊網址變成 404，現在要認出來並請老師改貼公告頁（2026-12-24 自強國中實測回饋）
async function testAsync(name, fn) {
  try { await fn(); results.push(`通過：${name}`); } catch (e) { results.push(`失敗：${name}（${e && e.message || e}）`); }
}
function loadBg({ pages = {}, store = {} }) {
  const code = bgSrc.slice(bgSrc.indexOf('function normalizeCreateUrl'), bgSrc.indexOf('function openDb')) +
    bgSrc.slice(bgSrc.indexOf('async function handleHandoff'), bgSrc.indexOf('\n}\n', bgSrc.indexOf('async function handleHandoff')) + 3) +
    bgSrc.slice(bgSrc.indexOf('async function openSchoolCreate'), bgSrc.indexOf('\n}\n', bgSrc.indexOf('async function openSchoolCreate')) + 3);
  const log = { tabs: [], options: 0, saved: 0 };
  const chrome = {
    storage: { local: {
      get: async (k) => Object.fromEntries([].concat(k).filter((x) => x in store).map((x) => [x, store[x]])),
      set: async (o) => { Object.assign(store, o); },
    } },
    tabs: { create: async (o) => { log.tabs.push(o.url); } },
    runtime: { openOptionsPage: () => { log.options++; } },
  };
  const fetch = async (url) => {
    const p = pages[url];
    if (!p) return { ok: false, url, text: async () => '' };
    return { ok: true, url: p.url || url, text: async () => p.html || '' };
  };
  const api = new Function('chrome', 'fetch', 'DEFAULT_CREATE_URL', 'dbDo', 'saveCopies',
    code + '\nreturn { handleHandoff, openSchoolCreate };')(chrome, fetch, '', async () => {}, async () => { log.saved++; return { saved: 1, folder: 'x' }; });
  return { api, log, store };
}
const HOST = 'https://www.demo.tyc.edu.tw';
const NSS_PAGE = HOST + '/nss/s/main/p/staff1';
const NSS_HOME = { [HOST + '/']: { url: HOST + '/nss/p/index', html: '<script src="/nss/core?v=4"></script>' } };
const XOOPS_HOME = { [HOST + '/']: { html: '<a href="/modules/school/index.php?department_id=5&page_id=12&type=news">教務處</a><a href="https://www.other.tyc.edu.tw/nss/s/main/p/index">友校</a>' } };
const files = [{ name: 'a_print.pdf', b64: '' }];

(async () => {
  await testAsync('設定頁「前往新增公告頁」：NSS 學校只貼首頁時不開 404 舊網址，改提示貼公告頁', async () => {
    for (const createUrl of [HOST, HOST + '/nss']) {
      const { api, log } = loadBg({ pages: NSS_HOME });
      const r = await api.openSchoolCreate({ createUrl });
      assert.strictEqual(r.ok, false);
      assert.ok(/NSS/.test(r.error) && /公告頁/.test(r.error), r.error);
      assert.deepStrictEqual(log.tabs, []);
    }
  });
  await testAsync('公文系統「📤 送校網」：NSS 學校只貼首頁時打開設定頁提示，不存檔也不開 404', async () => {
    const { api, log, store } = loadBg({ pages: NSS_HOME, store: { gwConfig: { createUrl: HOST } } });
    await assert.rejects(api.handleHandoff({ action: 'post', files }), /NSS[\s\S]*公告頁/);
    assert.deepStrictEqual([log.tabs.length, log.options, log.saved], [0, 1, 0]);
    assert.ok(store.needCreateUrlHint);
    const diagSrc = fs.readFileSync(path.join(ROOT, 'extension', 'diag.js'), 'utf8');
    assert.ok(/\['D09', \/NSS 校網，只貼首頁\//.test(diagSrc) && /NSS 校網，只貼首頁/.test(bgSrc), '問題資訊要有對應的錯誤代碼');
  });
  await testAsync('NSS 學校只貼首頁但已記住公告頁時，直接用記住的公告頁', async () => {
    const a = loadBg({ pages: NSS_HOME, store: { createUrl: NSS_PAGE, gwConfig: { createUrl: HOST } } });
    await a.api.handleHandoff({ action: 'post', files });
    assert.deepStrictEqual(a.log.tabs, [NSS_PAGE + '#gongwen-handoff']);
    const b = loadBg({ pages: NSS_HOME, store: { createUrl: NSS_PAGE } });
    assert.strictEqual((await b.api.openSchoolCreate({ createUrl: HOST })).url, NSS_PAGE);
    // 別校的記憶不可以拿來用
    const c = loadBg({ pages: NSS_HOME, store: { createUrl: 'https://www.other.tyc.edu.tw/nss/s/main/p/staff1' } });
    assert.strictEqual((await c.api.openSchoolCreate({ createUrl: HOST })).ok, false);
  });
  await testAsync('XOOPS 學校照舊自動偵測，連不上首頁時也維持原本備援', async () => {
    const x = loadBg({ pages: XOOPS_HOME });
    assert.strictEqual((await x.api.openSchoolCreate({ createUrl: HOST })).url, HOST + '/modules/school/index.php?op=school_content_create&department_id=5&page_id=12&type=news');
    const off = loadBg({});
    assert.strictEqual((await off.api.openSchoolCreate({ createUrl: HOST })).url, HOST + '/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news');
  });
  await testAsync('設定頁與說明都有寫 NSS 要貼公告頁，不再只叫人貼首頁', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'extension', 'options.html'), 'utf8');
    for (const [name, re] of [['欄位說明', /<label class="f">貴校校網網址[^\n]*NSS/], ['欄位提示', /id="create-url-hint">[^\n]*NSS[^\n]*公告頁/], ['送校網提示條', /id="url-needed-bar"[\s\S]{0,400}NSS/]]) {
      assert.ok(re.test(html), name + '要提到 NSS');
    }
    assert.ok(/sel: '#sec-me'[^\n]*NSS/.test(optSrc), '導覽第一步要提到 NSS');
  });
  test('面板會顯示活動過期提醒', () => assert.ok(/dis\.warning/.test(panelSrc)));

  console.log(results.join('\n'));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
})();
