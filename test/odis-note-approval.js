// 批次歸檔「只勾如擬」：整句真的是同意才標綠並選取；「請修正後如擬」「不宜如擬」這類帶條件或否定的批示一律黃標、不選
// 用法：node test/odis-note-approval.js extension/odis.js
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const target = process.argv[2] || 'extension/odis.js';
const ed = target.includes('extension-office') ? 'extension-office' : 'extension';
const OK = ['如擬', '如擬。', ' 如 擬 ', '擬如擬', '擬辦如擬', '准如擬', '如擬辦理', '如擬，文存', '如擬 115/12/21 07:59'];
const NO = ['請修正後如擬', '不宜如擬', '未便如擬', '如擬？', '如擬，惟請先會辦總務處', '如擬不可', '是否如擬請再確認', '不同意', '不可', '悉', '閱', '可', ''];
const notes = [...OK, ...NO];

function open(list) {
  const rows = list.map((n, i) => `<tr><td onclick="OpenPopMenuUser(event,'a','11500010${10 + i}')">11500010${10 + i}<a onclick="EDOCWinOpen('${i}','g')">檢視</a></td><td>測試機關</td><td>測試主旨${i}</td><td>${n}</td><td>存查</td><td><input type="button" onclick="GDMS_Message(${i})"></td></tr>`).join('');
  const html = `<input type="button" value="查 詢"><table><tr><th>文號</th><th>機關</th><th>主旨</th><th>批示</th><th>結案方式</th><th>動作</th></tr>${rows}</table>`;
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx' });
  dom.window.chrome = { storage: { local: { get: (k, cb) => { if (cb) cb({}); return Promise.resolve({}); }, set: () => Promise.resolve() }, onChanged: { addListener() {} } }, runtime: { sendMessage() {} } };
  // jsdom 沒有 innerText，用 textContent 代替
  Object.defineProperty(dom.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  for (const f of [`${ed}/edition.js`, `${ed}/sign-templates.js`, target]) dom.window.eval(fs.readFileSync(f, 'utf8'));
  const d = dom.window.document;
  d.querySelector('.gw-btn.batch-archive').click();
  return d;
}

let bad = 0;
const check = (name, cond) => { if (!cond) bad++; console.log(`${cond ? '通過' : '失敗'}：${name}`); };

const d = open(notes);
const boxes = [...d.querySelectorAll('#gw-bm-list input[type=checkbox]')];
check(`清單 ${notes.length} 件都讀到，預設全不勾`, boxes.length === notes.length && boxes.every((b) => !b.checked));
d.querySelector('#gw-bm-only-ok').click();
notes.forEach((n, i) => {
  const want = i < OK.length;
  const pill = boxes[i].closest('.gw-batch-row').querySelector('.gw-note-pill');
  check(`批示「${n}」→ ${want ? '綠標並選取' : '不選取'}`, boxes[i].checked === want && pill.classList.contains('good') === want);
});

const d2 = open(['請修正後如擬', '不宜如擬']);
check('整頁都沒有真正的如擬時，「只勾如擬」停用', d2.querySelector('#gw-bm-only-ok').disabled);
console.log(bad ? `✗ 共 ${bad} 項失敗` : '✓ 批示判斷測試全部通過');
process.exit(bad ? 1 : 0);
