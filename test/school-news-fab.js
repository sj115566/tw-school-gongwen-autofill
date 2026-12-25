/*
 * 校網公告頁小按鈕（extension/school-news-fab.js）：找「新增公告」網址與接續帶入公文。
 * 各校、各處室的 page_id 都不同，找不到時不可以猜別的處室（學校、公告皆為虛構）。
 * 用法：node test/school-news-fab.js [extension 資料夾]
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const dir = path.resolve(process.argv[2] || 'extension');
const src = fs.readFileSync(path.join(dir, 'school-news-fab.js'), 'utf8');
const BASE = 'https://www.demo.tyc.edu.tw/modules/school/index.php';
const news = (d, p, text) => `<a href="${BASE}?department_id=${d}&zone_id=0&page_id=${p}&type=news">${text}</a>`;
const menu = (d, name) => `<a href="${BASE}?department_id=${d}">${name}</a>`;
const create = (d, p) => `${BASE}?op=school_content_create&department_id=${d}&page_id=${p}&type=news`;
const MENU = menu(2, '人事會計室') + menu(4, '輔導室') + menu(5, '教務處');

async function open(query, html, store = {}) {
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`, { url: BASE + query, runScripts: 'outside-only' });
  const data = { ...store };
  dom.window.chrome = {
    runtime: { id: 'x' },
    storage: { local: { get: async () => ({ ...data }), set: async (o) => { Object.assign(data, o); } } },
  };
  dom.window.eval(src);
  await new Promise((r) => setTimeout(r, 20));
  const banner = dom.window.document.getElementById('gongwen-pending-banner');
  return {
    data,
    fab: !!dom.window.document.getElementById('gongwen-autofill-fab'),
    banner: banner ? banner.shadowRoot.querySelector('.card').textContent.replace(/\s+/g, ' ') : '',
    go: banner ? !!banner.shadowRoot.querySelector('.go') : false,
  };
}

let bad = 0;
async function test(name, fn) {
  try { await fn(); console.log('通過：' + name); } catch (e) { bad++; console.log(`失敗：${name}（${e.message}）`); }
}

(async () => {
  const pending = () => ({ pendingHandoff: Date.now() });

  await test('全部公告頁：依設定的處室帶入，並記住該處室的公告頁', async () => {
    const r = await open('?op=all_news', MENU + news(2, 2, '人事公告') + news(5, 35, '新生入學'), { ...pending(), gwConfig: { office: '教務處' } });
    assert.ok(r.fab && r.go, '要有綠色按鈕與帶入按鈕');
    assert.strictEqual(r.data.createUrl, create(5, 35));
  });

  await test('指定處室頁查不到自己的公告編號時，不帶到別的處室，改說明怎麼做', async () => {
    const r = await open('?department_id=4', MENU + news(2, 2, '人事公告'), { ...pending(), gwConfig: { createUrl: `${BASE}?department_id=4` } });
    assert.strictEqual(r.go, false, '不可以給會帶錯處室的按鈕');
    assert.strictEqual(r.fab, false, '綠色按鈕也不可以帶到別的處室');
    assert.ok(/公告列表/.test(r.banner), '要說明下一步：' + r.banner);
    assert.strictEqual(r.data.createUrl, undefined, '不可以記住別的處室');
  });

  await test('處室頁用相對網址的「所有校園公告」，不會拿到「完整業務職掌」的編號', async () => {
    const rel = (p, text) => `<a href="index.php?department_id=4&page_id=${p}&type=news">${text}</a>`;
    const r = await open('?department_id=4', MENU + rel(25, '完整業務職掌') + rel(24, ' 所有校園公告 ') + news(2, 2, '人事公告'), pending());
    assert.ok(r.fab && r.go);
    assert.strictEqual(r.data.createUrl, create(4, 24));
  });

  await test('有指定處室時，不拿別處室的舊記憶帶入', async () => {
    const old = create(2, 2);
    const r = await open('?department_id=4', MENU, { ...pending(), createUrl: old, gwConfig: { createUrl: `${BASE}?department_id=4` } });
    assert.strictEqual(r.go, false);
    const same = await open('?department_id=4', MENU, { ...pending(), createUrl: create(4, 24), gwConfig: { createUrl: `${BASE}?department_id=4` } });
    assert.strictEqual(same.go, true, '同處室的記憶可以用');
  });

  await test('沒有設定處室、瀏覽的處室也查不到編號時，不默默記成別的處室', async () => {
    const r = await open('?department_id=4', MENU + news(2, 2, '人事公告'));
    assert.strictEqual(r.data.createUrl, undefined);
  });

  await test('登入後畫面上有「新增公告」連結時直接採用', async () => {
    const r = await open('?department_id=4', `<a href="${create(4, 24)}">新增公告</a>` + news(2, 2, '人事公告'), pending());
    assert.ok(r.fab && r.go);
    assert.strictEqual(r.data.createUrl, create(4, 24));
  });

  await test('還沒登入、畫面沒有公告連結時，照舊用記住的網址接續', async () => {
    const r = await open('?op=login', '<p>請先登入</p>', { ...pending(), createUrl: create(5, 35) });
    assert.strictEqual(r.go, true);
    assert.strictEqual(r.fab, false);
  });

  await test('某篇文章的連結剛好叫「學務處」時，不會被它帶到教務處', async () => {
    const art = `<a href="${BASE}?department_id=2&page_id=8&content_id=9">學務處</a>`;
    const r = await open('?op=all_news', art + menu(3, '學務處公告') + news(2, 2, '公告') + news(3, 13, '公告'), { ...pending(), gwConfig: { office: '學務處' } });
    assert.ok(r.go);
    assert.strictEqual(r.data.createUrl, create(3, 13));
  });

  await test('找不到設定的處室，或沒填處室又有好幾個處室時，不給會帶到教務處的按鈕', async () => {
    for (const office of ['總務處', '']) {
      const r = await open('?op=all_news', news(2, 2, '公告') + news(3, 13, '公告'), { ...pending(), gwConfig: { office } });
      assert.deepStrictEqual([office, r.go, r.fab, r.data.createUrl], [office, false, false, undefined]);
      assert.ok(/公告列表/.test(r.banner));
    }
    assert.ok((await open('?op=all_news', news(2, 2, '公告'), pending())).go, '全校只有一個公告頁時照舊');
  });

  await test('只是逛別的處室公告頁時有按鈕可用，但不默默記成老師的處室', async () => {
    const r = await open('?department_id=2&page_id=2&type=news', menu(2, '教務處') + menu(3, '學務處') + news(2, 2, '公告'), { ...pending(), gwConfig: { office: '學務處' } });
    assert.ok(r.go && r.fab);
    assert.strictEqual(r.data.createUrl, undefined);
  });

  process.exit(bad ? 1 : 0);
})();
