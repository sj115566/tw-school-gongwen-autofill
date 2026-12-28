// 「我的會辦／核稿意見」：紫色「✍ 會辦」選單只顯示這一區，沒設定過的老師維持原本的選單
// 用法：node test/review-templates.js extension   （各處室版：extension-office）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const ed = process.argv[2] || 'extension';
const read = (f) => fs.readFileSync(`${ed}/${f}`, 'utf8');
const results = [];
const check = (name, ok, extra) => results.push(`${ok ? '通過' : '失敗'}：${name}${ok || !extra ? '' : '（' + extra + '）'}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function page(url, html, store = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const W = dom.window;
  Object.defineProperty(W.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  W.HTMLElement.prototype.getClientRects = () => [1];
  const saved = {};
  W.chrome = {
    storage: {
      local: {
        get: (k, cb) => { if (cb) cb(store); return Promise.resolve(store); },
        set: (v) => { Object.assign(saved, v); return Promise.resolve(); },
        remove: () => Promise.resolve(),
      },
      onChanged: { addListener() {} },
    },
    runtime: { sendMessage() {} },
  };
  return { W, d: W.document, saved };
}
const base = {
  title: '教務主任',
  classes: [{ cls: '019', name: '綜合業務', caseNo: '01' }],
  templates: [{ label: '承辦用範本', text: '擬依說明辦理', level: '第二層決行' }],
};
const mine = {
  on: true,
  co: [{ label: '知悉', text: '知悉，配合辦理', level: '第二層決行' }],
  check: [{ label: '如擬', text: '如擬', level: '第一層決行' }, { label: '<b>請再補充</b>', text: '請再補充說明', level: '第二層決行' }],
};

// tab：目前選取的分頁（主辦／受會／會核）
async function menu(cfg, tab, initStore = {}) {
  const cls = (t) => (t === tab ? 'UltraWebTab1_2' : 'UltraWebTab1_0');
  const p = page('https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx', `<table><tr><td class="${cls('主辦')}">主辦公文(1)</td><td class="${cls('受會')}">受會公文(1)</td><td class="${cls('決行')}">決行公文(0)</td><td class="${cls('會核')}">會核公文(1)</td></tr></table>
<input type="submit" value="查  詢"><table><tr><td>速別</td><td>公文文號</td><td>主旨</td></tr>
<tr><td><input type="image" onclick="javascript:EDMS_Open_File('x')"></td><td onclick="OpenPopMenuUser(event,'1','1150007634')"><a onclick="js_clsGDOC.EDOCWinOpen('376439751Y','376439638X')">1150007634</a></td><td onclick="OpenPopMenuUser(event,'1','1150007634')">主旨</td></tr></table>`, initStore);
  p.W.eval(read('edition.js'));
  p.W.eval(read('sign-templates.js'));
  p.W.GW_APPLY_CONFIG(cfg);
  p.W.eval(read('odis.js'));
  await sleep(200);
  const btn = p.d.querySelector('.gw-btn.sign');
  if (!btn) return { ...p, noButton: true, labels: [], groups: [], auto: null, pick: async () => null };
  btn.click();
  await sleep(30);
  const m = p.d.querySelector('.gw-signmenu');
  const name = (b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  return {
    ...p, m, purple: btn.classList.contains('review'),
    labels: [...m.querySelectorAll('.gw-sm-tpl[data-i]')].map(name),
    groups: [...m.querySelectorAll('.gw-sm-g')].map((g) => g.textContent.trim()),
    auto: (m.querySelector('input[name=gw-auto]') || {}).checked,
    pick: async (label) => {
      const b = [...m.querySelectorAll('.gw-sm-tpl[data-i]')].find((x) => name(x) === label);
      if (!b) return null;
      b.click();
      await sleep(50);
      return p.saved.pendingSign;
    },
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const QUICK = ['敬悉', '本處室無意見', '配合辦理', '同意會辦'];

async function main() {
  for (const tab of ['受會', '會核']) {
    const old = await menu(base, tab);
    check(`${tab}：公文列上有紫色「✍ 會辦」按鈕`, !old.noButton && old.purple);
    check(`${tab}：沒設定過新區 → 維持原本選單（四個內建意見＋擬辦範本）`, same(old.labels, [...QUICK, '承辦用範本']) && !old.groups.length, JSON.stringify([old.labels, old.groups]));
    const now = await menu({ ...base, reviewTemplates: mine }, tab);
    check(`${tab}：設定過 → 只顯示這一區，不混進擬辦範本`, same(now.labels, ['知悉', '如擬', '<b>請再補充</b>']), JSON.stringify(now.labels));
    check(`${tab}：會辦和核稿分兩組`, same(now.groups, ['會辦意見', '核稿意見']), JSON.stringify(now.groups));
    check(`${tab}：自動傳送預設不勾（設定前後都一樣）`, old.auto === false && now.auto === false);
  }
  {
    const r = await menu({ ...base, reviewTemplates: mine }, '主辦', { gwSignSuccessCount: 1 });
    check('主辦：✍ 簽辦選單不受影響，不會出現會辦／核稿意見', same(r.labels, ['承辦用範本']) && !r.groups.length, JSON.stringify(r.labels));
    const job = await r.pick('承辦用範本');
    check('主辦：簽辦工作不帶組別', !!job && !job.reviewKind, JSON.stringify(job));
    check('主辦（已使用過的老用戶）：自動傳送的選擇會記住', r.saved.signAutoSend === true, JSON.stringify(r.saved.signAutoSend));
    const v = await menu({ ...base, reviewTemplates: mine }, '受會');
    await v.pick('知悉');
    check('用紫色選單不會改到主辦「自動傳送」記住的選擇', !!v.saved.pendingSign && !('signAutoSend' in v.saved), JSON.stringify(v.saved.signAutoSend));
    const none = await menu(base, '決行');
    check('決行：沒有簽辦也沒有會辦按鈕', none.noButton === true);
  }
  {
    const a = await (await menu({ ...base, reviewTemplates: mine }, '受會')).pick('知悉');
    check('按會辦意見 → 填入自己的內容，標記是會辦組、不自動傳送', !!a && a.text === '知悉，配合辦理' && a.reviewKind === 'co' && a.autoSend === false, JSON.stringify(a));
    const b = await (await menu({ ...base, reviewTemplates: mine }, '受會')).pick('如擬');
    check('按核稿意見 → 填對內容與決行層級，標記是核稿組', !!b && b.text === '如擬' && b.level === '第一層決行' && b.reviewKind === 'check', JSON.stringify(b));
  }
  {
    const r = await menu({ ...base, reviewTemplates: { ...mine, on: false } }, '受會');
    check('把開關關掉 → 回到原本的選單', same(r.labels, [...QUICK, '承辦用範本']), JSON.stringify(r.labels));
    const e = await menu({ ...base, reviewTemplates: { on: true, co: [], check: [{ label: '', text: '' }] } }, '受會');
    check('兩組都空的 → 用原本的選單，不會打開空選單', same(e.labels, [...QUICK, '承辦用範本']), JSON.stringify(e.labels));
    const one = await menu({ ...base, reviewTemplates: { on: true, co: mine.co, check: [] } }, '受會');
    check('只設會辦一組 → 不顯示空的核稿標題', same(one.groups, ['會辦意見']) && same(one.labels, ['知悉']), JSON.stringify([one.labels, one.groups]));
  }
  // 只收受會公文的老師不需要檔號，沒設定常用檔號也要能會辦（2026-12-28 臺中版 Issue #4 討論時答應補上）
  for (const tab of ['受會', '會核']) {
    const own = await menu({ ...base, classes: [], reviewTemplates: mine }, tab);
    check(`${tab}：沒填檔號、設定過意見 → 選單照樣可以用`, same(own.labels, ['知悉', '如擬', '<b>請再補充</b>']), JSON.stringify(own.labels));
    const a = await own.pick('知悉');
    check(`${tab}：沒填檔號 → 工作標記是會辦、檔號空白、不自動傳送`, !!a && a.review === true && a.fileClass === '' && a.text === '知悉，配合辦理' && a.autoSend === false, JSON.stringify(a));
    const fresh = await menu(undefined, tab);
    check(`${tab}：完全沒設定過 → 只給內建四個意見，不混進範例擬辦範本`, same(fresh.labels, QUICK), JSON.stringify(fresh.labels));
  }
  {
    const r = await menu({ ...base, classes: [], reviewTemplates: mine }, '主辦');
    check('主辦：沒填檔號 → 仍然先請老師填設定', !r.labels.length && !!r.m.querySelector('.gw-sm-setup'), JSON.stringify(r.labels));
    const v = await menu({ ...base, reviewTemplates: mine }, '受會');
    const j = await v.pick('知悉');
    check('有填檔號 → 會辦照舊帶檔號', !!j && j.review === true && j.fileClass === '019', JSON.stringify(j));
    v.W.GW_APPLY_CONFIG({ ...base, classes: [], reviewTemplates: mine });
    check('把檔號刪光再存 → 開著的頁面不會繼續用舊檔號', v.W.GW_FILE_CLASSES.length === 0 && v.W.GW_CONFIGURED === false, JSON.stringify(v.W.GW_FILE_CLASSES));
  }
  // 公文製作頁左下角面板：沒填檔號時，會辦意見可以按，擬辦範本仍然先請老師填檔號
  {
    const posted = [];
    const opened = [];
    const cfg = { ...base, classes: [], reviewTemplates: mine };
    const p = page('https://edms.tycg.gov.tw/DocEditorHome', '<div>文號 1150007634</div>', { gwConfig: cfg });
    p.W.chrome.runtime.sendMessage = (m) => opened.push(m);
    let root = null;
    const attach = p.W.Element.prototype.attachShadow;
    p.W.Element.prototype.attachShadow = function (o) { root = attach.call(this, o); return root; };
    p.W.addEventListener('message', (ev) => { if (ev.data && ev.data.type === 'GW_SIGN_FILL') posted.push(ev.data.job); });
    p.W.eval(read('edition.js'));
    p.W.eval(read('sign-templates.js'));
    p.W.GW_APPLY_CONFIG(cfg);
    p.W.eval(read('edms.js'));
    await sleep(120);
    root.querySelector('.tpl[data-i="0"]').click();
    await sleep(30);
    check('公文製作頁：沒填檔號按擬辦範本 → 不開始填，帶去設定檔號', !posted.length && opened.some((m) => m.fix && m.fix.field === 'cls'), JSON.stringify([posted, opened]));
    root.querySelector('.ptab[data-tab="review"]').click();
    await sleep(30);
    root.querySelector('.tpl.rv').click();
    await sleep(50);
    check('公文製作頁：沒填檔號按會辦意見 → 照樣開始填', posted.length === 1 && posted[0].review === true && posted[0].fileClass === '' && posted[0].text === '知悉，配合辦理', JSON.stringify(posted));
    check('公文製作頁：提示不會出現空白檔號', !/檔號\s*\//.test(root.querySelector('.toast').textContent), root.querySelector('.toast').textContent);
  }
  // 公文製作頁左下角面板：設定過「我的會辦／核稿意見」時可切換分頁點選，預設不勾自動傳送且不改動主辦記憶
  {
    const posted = [];
    const p = page('https://edms.tycg.gov.tw/DocEditorHome', '<div>文號 1150007634</div>', { gwConfig: { ...base, reviewTemplates: mine }, signAutoSend: true });
    let root = null;
    const attach = p.W.Element.prototype.attachShadow;
    p.W.Element.prototype.attachShadow = function (o) { root = attach.call(this, o); return root; };
    p.W.addEventListener('message', (ev) => { if (ev.data && ev.data.type === 'GW_SIGN_FILL') posted.push(ev.data.job); });
    p.W.eval(read('edition.js'));
    p.W.eval(read('sign-templates.js'));
    p.W.GW_APPLY_CONFIG({ ...base, reviewTemplates: mine });
    p.W.eval(read('edms.js'));
    await sleep(120);
    const tabs = root.querySelector('.panel-tabs');
    check('公文製作頁左下角：設定會辦／核稿意見後顯示分頁切換列', !!tabs && !tabs.hidden);
    root.querySelector('.ptab[data-tab="review"]').click();
    await sleep(30);
    const rvGroups = [...root.querySelectorAll('.rv-group')].map((g) => g.textContent.trim());
    const rvBtns = [...root.querySelectorAll('.tpl.rv')];
    const autoChecked = root.querySelector('.auto').checked;
    check('公文製作頁切到「會辦／核稿意見」分頁：顯示兩組且自動傳送預設不勾', same(rvGroups, ['會辦意見', '核稿意見']) && rvBtns.length === 3 && autoChecked === false, JSON.stringify({ rvGroups, n: rvBtns.length, autoChecked }));
    rvBtns[0].click();
    await sleep(50);
    const job = posted[0];
    check('公文製作頁點選會辦意見：帶 reviewKind=co、autoSend=false 且不覆蓋主辦 signAutoSend',
      !!job && job.text === '知悉，配合辦理' && job.reviewKind === 'co' && job.autoSend === false && !('signAutoSend' in p.saved),
      JSON.stringify({ job, saved: p.saved }));
  }
  // 公文系統裡按「存進我的設定」存檔號時會重寫整份設定，不可以弄丟這一區
  {
    const p = page('https://edms.tycg.gov.tw/DocEditorHome', '<div></div>', { gwConfig: { ...base, reviewTemplates: mine } });
    p.W.eval(read('edition.js'));
    p.W.eval(read('sign-templates.js'));
    p.W.eval(read('edms.js'));
    await sleep(100);
    p.W.dispatchEvent(new p.W.MessageEvent('message', { source: p.W, data: { type: 'GW_GRAB_CLASS', cls: '141', name: '資訊業務', caseNo: '1' } }));
    await sleep(100);
    const c = p.saved.gwConfig;
    check('從公文系統存檔號 → 會辦／核稿意見還在', !!c && c.classes.length === 2 && same(c.reviewTemplates, mine), JSON.stringify(c && c.reviewTemplates));
  }
  console.log(`${ed}\n  ` + results.join('\n  '));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
}
main().catch((e) => { console.log(results.join('\n')); console.error(e); process.exit(1); });
