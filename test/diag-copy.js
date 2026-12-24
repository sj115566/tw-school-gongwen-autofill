// 出錯時「📋 複製問題資訊」：只能帶版本、步驟、錯誤代碼，不可帶出公文內容、姓名、檔名、檔號
// 用法：node test/diag-copy.js extension   （各處室版：extension-office）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const ed = process.argv[2] || 'extension';
const read = (f) => fs.readFileSync(`${ed}/${f}`, 'utf8');
let bad = 0;
const check = (name, cond, info = '') => { if (!cond) bad++; console.log(`${cond ? '通過' : '失敗'}：${name}${cond || !info ? '' : `（${info}）`}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 虛構的公文內容
const SECRETS = ['王小明', '測試國小經費核定案', '名單.pdf', '1150009999', '376439999X', 'demo@example.com', '019'];
const NASTY = SECRETS.join(' ');
const leak = (t) => SECRETS.filter((s) => t.includes(s));

function page(url, html = '<div></div>', store = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const W = dom.window;
  const copied = [];
  Object.defineProperty(W.navigator, 'clipboard', { value: { writeText: async (t) => { copied.push(t); } }, configurable: true });
  Object.defineProperty(W.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  W.HTMLElement.prototype.getClientRects = () => [1];
  W.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const o = {}; for (const x of [].concat(k)) if (x in store) o[x] = JSON.parse(JSON.stringify(store[x])); if (cb) cb(o); return Promise.resolve(o); },
        set: (v) => { Object.assign(store, v); return Promise.resolve(); }, remove: () => Promise.resolve(),
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test', sendMessage() {}, getManifest: () => ({ version: '9.9.9' }) },
  };
  let root = null;
  const attach = W.Element.prototype.attachShadow;
  W.Element.prototype.attachShadow = function (o) { root = attach.call(this, o); return root; };
  return { W, d: W.document, copied, store, load: (...f) => f.forEach((x) => W.eval(read(x))), root: () => root };
}

(async () => {
  const p = page('https://edms.tycg.gov.tw/DocEditorHome');
  p.load('edition.js', 'diag.js');
  const D = p.W.GW_DIAG;

  // 1. 程式裡每一句錯誤訊息都要有代碼
  const src = { 'edms-main.js': read('edms-main.js'), 'odis.js': read('odis.js'), 'nss.js': read('nss.js') };
  const msgs = [];
  for (const [f, s] of Object.entries(src)) {
    // 取錯誤訊息那一段程式，把變數換成假的公文內容，組回一句完整訊息
    for (const m of s.matchAll(/(?:new Error|needFix)\(\s*((?:'[^'\n]*'|`[^`\n]*`)[^;]*)/g)) {
      const parts = [...m[1].matchAll(/'([^'\n]*)'|`([^`\n]*)`/g)].map((x) => (x[1] != null ? x[1] : x[2].replace(/\$\{[^}]*\}/g, NASTY)));
      msgs.push([f, parts.join(NASTY)]);
    }
  }
  for (const m of src['edms-main.js'].matchAll(/(?:where \+ )'(時[^']*)'/g)) msgs.push(['edms-main.js', '傳送' + m[1] + NASTY]);
  for (const m of src['edms-main.js'].matchAll(/'(傳送方式[^']*)'/g)) msgs.push(['edms-main.js', m[1] + NASTY]);
  const miss = msgs.filter(([, t]) => D.classify(t) === 'X00');
  check(`程式裡的錯誤訊息都有代碼（共 ${msgs.length} 句）`, msgs.length > 45 && !miss.length, miss.map((x) => x.join('：').replaceAll(NASTY, '…')).join(' / '));

  // 2. 任何訊息都不會帶出內容
  const outs = msgs.map(([, t]) => D.text({ place: 'sign', msg: t, step: NASTY, done: [NASTY, '便簽'], missing: [NASTY] }));
  outs.push(D.text({ place: NASTY, code: NASTY, err: Object.assign(new Error(NASTY), { name: NASTY }) }), D.text({ msg: `下載「${NASTY}」失敗（500）` }), D.text());
  check('複製內容不含主旨、姓名、檔名、文號、檔號', outs.every((t) => !leak(t).length), outs.map(leak).flat().join());
  check('沒有代碼的錯誤只寫「未分類」', /錯誤代碼：X00 未分類的錯誤$/m.test(D.text({ msg: NASTY })));
  check('保留 HTTP 狀態碼與程式錯誤類型', /D01 .*（HTTP 500）/.test(D.text({ msg: '公文系統回應 500（可能已登出）' })) && /（TypeError）/.test(D.text({ err: new TypeError(NASTY) })));
  check('文號不會被當成 HTTP 狀態碼', !/HTTP/.test(D.text({ msg: '公文系統回應 4041234567' })));
  check('有版本、畫面、代碼', /外掛版本：v9\.9\.9/.test(outs[0]) && /畫面：公文製作/.test(outs[0]) && /錯誤代碼：[A-Z]\d\d /.test(outs[0]));
  const codes = D.CODES.map(([c]) => c);
  check('代碼沒有重複', new Set(codes).size === codes.length);

  // 3. 公文製作：簽辦失敗、歸檔失敗
  p.load('sign-templates.js', 'edms.js');
  await sleep(100);
  const post = (data) => p.W.dispatchEvent(new p.W.MessageEvent('message', { source: p.W, data }));
  const diagBtn = () => [...p.root().querySelectorAll('.toast-actions button')].find((b) => b.textContent.includes('複製問題資訊'));
  post({ type: 'GW_SIGN_DONE', ok: false, msg: `設定檔號時公文系統提示「${NASTY}」，已安全暫停`, steps: ['便簽'] });
  await sleep(30);
  let b = diagBtn();
  check('簽辦失敗的訊息有複製按鈕', !!b);
  b.click(); await sleep(30);
  let t = p.copied.pop() || '';
  check('簽辦失敗：帶停在哪一步、已完成與代碼', /停在：檔號/.test(t) && /已完成：便簽/.test(t) && /F04/.test(t) && !leak(t).length, t);
  check('按完會顯示已複製', /已複製/.test(b.textContent), b.textContent);
  post({ type: 'GW_ARCHIVE_DONE', ok: false, msg: '「線上簽核傳送」還開著，沒有送出。要送出請按「確定」；不要就按「離開」' });
  await sleep(30);
  b = diagBtn();
  check('歸檔失敗的訊息有複製按鈕', !!b);
  b.click(); await sleep(30);
  t = p.copied.pop() || '';
  check('歸檔失敗：代碼正確', /畫面：公文製作（歸檔）/.test(t) && /T06/.test(t), t);
  post({ type: 'GW_ARCHIVE_DONE', ok: true, msg: '' });
  await sleep(30);
  check('成功時沒有複製按鈕', !diagBtn());
  // 不能用剪貼簿時要說失敗，不可以假裝成功
  post({ type: 'GW_ARCHIVE_DONE', ok: false, msg: 'x' });
  await sleep(30);
  p.W.navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  p.d.execCommand = () => false;
  b = diagBtn(); b.click(); await sleep(30);
  check('複製失敗會說明改用截圖', /複製失敗/.test(b.textContent), b.textContent);

  // 4. 公文清單：批次歸檔暫停、送校網失敗
  const now = Date.now(), A = '1150009999';
  const q = page('https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx',
    `<input type="button" value="查 詢"><table><tr><th>文號</th><th>主旨</th><th>結案方式</th><th>動作</th></tr>
     <tr><td onclick="OpenPopMenuUser(event,'a','${A}')">${A}<a onclick="EDOCWinOpen('1','g')">檢視</a></td><td>測試國小經費核定案</td><td>存查</td><td><input type="image" onclick="javascript:EDMS_Open_File('x')"></td></tr></table>`,
    { archiveBatch: { active: true, queue: [{ docNo: A }], done: [], current: A, stepTs: now - 1000, ts: now }, lastArchive: { docNo: A, ok: false, msg: `✗ 歸檔沒有完成：憑證 PIN 碼沒有記住 ${NASTY}`, ts: now } });
  q.W.fetch = async () => ({ ok: false, status: 500 });
  q.load('edition.js', 'diag.js', 'sign-templates.js', 'odis.js');
  await sleep(3600);
  const bar = q.d.querySelector('#gw-batch-bar.paused');
  b = bar && [...bar.querySelectorAll('button')].find((x) => x.textContent.includes('複製問題資訊'));
  check('批次歸檔暫停時有複製按鈕', !!b, q.d.body.textContent.slice(0, 200));
  if (b) { b.click(); await sleep(30); }
  t = q.copied.pop() || '';
  check('批次歸檔：代碼正確、不含文號', /T05/.test(t) && /批次歸檔/.test(t) && !leak(t).length, t);
  check('暫停狀態只多存代碼', q.store.archiveBatch.diag === 'T05', JSON.stringify(q.store.archiveBatch));

  const send = [...q.d.querySelectorAll('table button')].find((x) => x.textContent.includes('送校網'));
  check('清單列有「送校網」可以測', !!send);
  if (send) {
    send.click(); await sleep(300);
    b = [...q.d.querySelectorAll('.gw-msg button')].find((x) => x.textContent.includes('複製問題資訊'));
    check('送校網失敗時，那一列有複製按鈕', !!b, (q.d.querySelector('.gw-msg') || {}).textContent);
    if (b) { b.click(); await sleep(30); }
    t = q.copied.pop() || '';
    check('送校網失敗：代碼正確、不含文號', /D0\d/.test(t) && !leak(t).length, t);
  }

  // 5. 每個會用到的頁面都有載入，而且排在使用它的程式前面
  const m = JSON.parse(read('manifest.json'));
  // 高雄版（kcg.gov.tw／kh.edu.tw）的頁面打包桃園版時會移除，診斷文字也是桃園用語，所以不列入檢查
  const need = m.content_scripts.filter((c) => !c.matches.some((u) => /(?:kcg\.gov\.tw|kh\.edu\.tw)/i.test(u)) && c.js.some((j) => ['panel.js', 'odis.js', 'edms.js'].includes(j)));
  check('公文清單、公文製作、校網面板都有載入', need.length === 4 && need.every((c) => c.js.includes('diag.js') && c.js.indexOf('diag.js') < c.js.length - 1));
  console.log(bad ? `✗ ${bad} 項沒過` : '✓ 全部通過');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
