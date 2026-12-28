// 兩個附件讀到同一個標題時，面板一開始就要顯示不同檔名（2026-12-28 臺中版 Issue #4 討論時發現）
// 上傳時本來就會自動加「(2)」，但面板還是顯示一樣的名字，老師看不出哪個是哪個
// 用法：node test/attachment-names.js extension   （各處室版：extension-office）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const ed = process.argv[2] || 'extension';
const read = (f) => fs.readFileSync(`${ed}/${f}`, 'utf8');
const results = [];
const check = (name, ok, extra) => results.push(`${ok ? '通過' : '失敗'}：${name}${ok || extra === undefined ? '' : '（' + JSON.stringify(extra) + '）'}`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLAN = '桃園市115學年度雙語課程亮點學校公開觀議課實施計畫';
const page1 = (title) => [title && [title, 740, 18], ['一、依據：桃園市政府教育局函辦理', 690, 12], ['二、目的：提升雙語教學品質', 660, 12], ['三、對象：全市國民小學教師', 630, 12]].filter(Boolean);
const GOV = [['主旨：檢送雙語課程公開觀議課實施計畫，請查照。', 740, 12], ['說明：', 700, 12], ['一、依據教育局年度計畫辦理。', 670, 12]];

// files：[檔名, 第 1 頁文字或 'BROKEN'（讀不到）]
async function panel(files, gwConfig = {}) {
  const dom = new JSDOM('<form id="myForm"><input id="content_title"><input type="file" id="content_files" multiple></form>',
    { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://demo.tyc.edu.tw/modules/school/index.php?op=school_content_create' });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', (e) => errors.push(String(e.message)));
  w.chrome = {
    storage: { local: { get: (k, cb) => { const r = { gwConfig }; if (cb) cb(r); return Promise.resolve(r); }, set: () => Promise.resolve(), remove: () => Promise.resolve() }, onChanged: { addListener() {} } },
    runtime: { sendMessage: () => Promise.resolve({ ok: false, code: 'NO_HOST' }), getManifest: () => ({ version: '0' }) },
  };
  let root = null;
  const attach = w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow = function (o) { root = attach.call(this, o); return root; };
  w.eval(read('parser.js'));
  w.eval(read('edition.js'));
  w.pdfjsLib = {};
  const pages = new Map(files.map(([, rows], i) => [i, rows]));
  w.GongwenParser.readPdf = async (lib, buf) => {
    const rows = pages.get(buf[0]);
    if (rows === 'BROKEN') throw new Error('讀不到');
    return { numPages: 1, pages: [{ page: 1, width: 595, height: 842, links: [], items: rows.map(([str, y, h]) => ({ str, x: 72, y, w: 400, h })) }] };
  };
  w.eval(read('panel.js'));
  const input = root.getElementById('file');
  Object.defineProperty(input, 'files', { value: files.map(([name], i) => new w.File([new w.Uint8Array([i])], name)), configurable: true });
  input.dispatchEvent(new w.Event('change'));
  const names = () => [...root.querySelectorAll('input[aria-label="附檔檔名"]')].map((e) => e.value);
  for (let i = 0; i < 100 && names().length < files.length; i++) await sleep(30);
  return { names: names(), errors, status: root.textContent.includes('讀不到') };
}
const A = (n, ext = 'pdf') => `376439638X_1150009999_ATTACH${n}.${ext}`;
const MAIN = ['376439638X_1150009999_print.pdf', GOV];

async function main() {
  const P = require(`${process.cwd()}/${ed}/parser.js`);
  if (!P.uniqueFileName) check('有共用的檔名編號工具', false);
  else {
    const taken = new Set();
    const u = (n) => P.uniqueFileName(n, taken);
    check('同名依序加 (2)、(3)，加在副檔名前面', same([u('計畫.pdf'), u('計畫.pdf'), u('計畫.pdf')], ['計畫.pdf', '計畫(2).pdf', '計畫(3).pdf']));
    check('大小寫不同也算同名；副檔名不同不算', same([u('Plan.PDF'), u('plan.pdf'), u('計畫.odt')], ['Plan.PDF', 'plan(2).pdf', '計畫.odt']));
    check('本來就叫 (2) 的檔名不會被蓋掉', same([u('表(2).pdf'), u('表.pdf'), u('表.pdf')], ['表(2).pdf', '表.pdf', '表(3).pdf']));
    check('沒有副檔名也可以', same([u('附表'), u('附表')], ['附表', '附表(2)']));
  }

  const two = await panel([MAIN, [A(1), page1(PLAN)], [A(2), page1(PLAN)]]);
  check('兩個附件讀到同一個標題 → 面板顯示不同檔名', same(two.names.slice(1), [`${PLAN}.pdf`, `${PLAN}(2).pdf`]), two.names);
  const tag = await panel([MAIN, [A(1), page1(PLAN)], [A(2), page1(PLAN)]], { appendFileType: true });
  check('有開「檔名結尾標示格式」也不重複', same(tag.names.slice(1), [`${PLAN}(PDF).pdf`, `${PLAN}(PDF)(2).pdf`]), tag.names);
  const diff = await panel([MAIN, [A(1), page1(PLAN)], [A(2), page1(PLAN.replace('雙語課程', '數位學習'))]]);
  check('標題不同 → 檔名不加編號', diff.names.length === 3 && !diff.names.some((n) => /\(\d\)/.test(n)), diff.names);
  const same2 = await panel([MAIN, ['報名表.odt', []], ['報名表.odt', []]]);
  check('不是 PDF 的附件同名也會編號', same(same2.names.slice(1), ['報名表.odt', '報名表(2).odt']), same2.names);
  const broken = await panel([MAIN, ['說明.pdf', 'BROKEN'], ['說明.pdf', page1('')]]);
  check('附件讀不到文字 → 照樣列出，也不重複', same(broken.names.slice(1), ['說明.pdf', '說明(2).pdf']), broken.names);
  const clash = await panel([MAIN, [two.names[0], page1('')]]);
  check('附件和公文本文同名 → 本文保留原名，附件加編號', clash.names[0] === two.names[0] && clash.names[1] === two.names[0].replace(/\.pdf$/, '(2).pdf'), clash.names);
  const errs = [two, tag, diff, same2, broken, clash].flatMap((r) => r.errors);
  check('過程沒有程式錯誤', !errs.length, errs);

  console.log(`${ed}\n  ` + results.join('\n  '));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
}
main().catch((e) => { console.log(results.join('\n')); console.error(e); process.exit(1); });
