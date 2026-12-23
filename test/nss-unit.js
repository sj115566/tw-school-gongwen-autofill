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

console.log(results.join('\n'));
process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
