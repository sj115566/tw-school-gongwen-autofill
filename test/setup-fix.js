// 簽辦出錯要帶老師到「我的設定」的那一格（2026-12-17 使用者要求）
// 用法：node test/setup-fix.js extension   （各處室版：extension-office）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const ed = process.argv[2] || 'extension';
const read = (f) => fs.readFileSync(`${ed}/${f}`, 'utf8');
const results = [];
const check = (name, ok, extra) => results.push(`${ok ? '通過' : '失敗'}：${name}${ok || !extra ? '' : '（' + extra + '）'}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function page(url, html) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const W = dom.window;
  Object.defineProperty(W.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  W.HTMLElement.prototype.getClientRects = () => [1];
  const sent = [];
  const saved = {};
  W.chrome = {
    storage: {
      local: {
        get: (k, cb) => { if (cb) cb({}); return Promise.resolve({}); },
        set: (v) => { Object.assign(saved, v); return Promise.resolve(); },
        remove: () => Promise.resolve(),
      },
      onChanged: { addListener() {} },
    },
    runtime: { sendMessage: (m) => sent.push(m) },
  };
  return { W, d: W.document, sent, saved };
}
const demoCfg = (unit) => ({
  title: '資訊組長', classes: [{ cls: '019', name: '綜合業務', caseNo: '01' }],
  templates: [{ label: '出差研習', text: '擬：參加研習', level: '第一層決行', coUnits: [{ unit, parent: '人事室' }] }],
});
const fixOf = (sent) => (sent.find((m) => m.type === 'GW_OPEN_OPTIONS' && m.fix) || {}).fix;

async function listPage(unit) {
  const p = page('https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx', `<table><tr><td class="UltraWebTab1_2">主辦公文(1)</td><td class="UltraWebTab1_0">受會公文(0)</td></tr></table>
<input type="submit" value="查  詢"><table><tr><td>速別</td><td>公文文號</td><td>主旨</td></tr>
<tr><td><input type="image" onclick="javascript:EDMS_Open_File('x')"></td><td onclick="OpenPopMenuUser(event,'1','1150007634')"><a onclick="js_clsGDOC.EDOCWinOpen('376439751Y','376439638X')">1150007634</a></td><td onclick="OpenPopMenuUser(event,'1','1150007634')">主旨</td></tr></table>`);
  p.W.eval(read('edition.js'));
  p.W.eval(read('sign-templates.js'));
  p.W.GW_APPLY_CONFIG(demoCfg(unit));
  p.W.eval(read('odis.js'));
  await sleep(200);
  let opened = 0;
  p.d.querySelector('input[type=image]').addEventListener('click', () => { opened++; });
  p.d.querySelector('.gw-btn.sign').click();
  p.d.querySelector('.gw-signmenu button.gw-sm-tpl[data-i="0"]').click();
  await sleep(100);
  return { ...p, opened };
}

async function main() {
  for (const unit of ['曾主任', '人事主任（請改姓名）']) {
    const r = await listPage(unit);
    const fix = fixOf(r.sent);
    check(`清單頁按範本，會辦對象是「${unit}」→ 帶到設定頁那一格`, !!fix && fix.field === 'unit' && fix.unit === unit && fix.tpl === '出差研習', JSON.stringify(r.sent));
    check(`清單頁按範本，「${unit}」擋在打開公文製作之前`, r.opened === 0 && !r.saved.pendingSign);
  }
  {
    const r = await listPage('王小明');
    check('清單頁按範本，會辦對象是真名 → 照常打開公文製作', r.opened === 1 && !!r.saved.pendingSign && !fixOf(r.sent));
  }
  // 公文製作左下角面板
  {
    const p = page('https://edms.tycg.gov.tw/DocEditorHome', '<div></div>');
    p.W.eval(read('edition.js'));
    p.W.eval(read('sign-templates.js'));
    p.W.GW_APPLY_CONFIG(demoCfg('曾主任'));
    const filled = [];
    p.W.postMessage = (m) => filled.push(m);
    let root = null;
    const attach = p.W.Element.prototype.attachShadow;
    p.W.Element.prototype.attachShadow = function (o) { root = attach.call(this, o); return root; };
    p.W.eval(read('edms.js'));
    await sleep(100);
    root.querySelector('.tpl[data-i="0"]').click();
    await sleep(50);
    const fix = fixOf(p.sent);
    check('公文製作面板按範本 → 帶到設定頁那一格，不開始填', !!fix && fix.unit === '曾主任' && !filled.some((m) => m.type === 'GW_SIGN_FILL'), JSON.stringify(p.sent));
    // 填到一半出錯（公文系統找不到人）
    p.sent.length = 0;
    p.W.GW_APPLY_CONFIG(demoCfg('王小名'));
    p.W.dispatchEvent(new p.W.Event('gw-config-changed'));
    root.querySelector('.tpl[data-i="0"]').click();
    p.W.dispatchEvent(new p.W.MessageEvent('message', { source: p.W, data: { type: 'GW_SIGN_DONE', ok: false, msg: '單位清單裡找不到「王小名」', steps: ['便簽', '檔號', '決行層級', '內容'], fix: { field: 'unit', unit: '王小名', msg: '找不到' } } }));
    await sleep(50);
    const f2 = fixOf(p.sent);
    check('填到一半出錯 → 帶著範本名稱跳到設定頁', !!f2 && f2.unit === '王小名' && f2.tpl === '出差研習', JSON.stringify(p.sent));
    check('畫面訊息告訴老師已開啟我的設定', /已自動打開「⚙ 我的設定」/.test(root.querySelector('.toast').textContent), root.querySelector('.toast').textContent);
  }
  // 頁面世界的程式：出錯時要說清楚是哪一格
  {
    const p = page('https://edms.tycg.gov.tw/DocEditorHome', '<div class="contentFormat">檔號</div><div class="textButtonMode">會辦單位</div><div id="t"></div>');
    p.W.eval(read('edms-main.js'));
    const replies = [];
    p.W.addEventListener('message', (e) => { if (e.data && e.data.type === 'GW_SIGN_DONE') replies.push(e.data); });
    p.W.CKEDITOR = {};
    p.W.dispatchEvent(new p.W.MessageEvent('message', { source: p.W, data: { type: 'GW_SIGN_FILL', job: { label: 'x', fileClass: '' } } }));
    await sleep(600);
    check('沒設定檔號 → 回報要改檔號那一格', !!replies[0] && !!replies[0].fix && replies[0].fix.field === 'cls', JSON.stringify(replies));
    const set = p.W.__gwSetCoUnits;
    if (!set) check('會辦單位出錯可單獨測試', false, '沒有 __gwSetCoUnits');
    else {
      const run = (items) => set(items).then(() => null, (e) => e);
      const demo = await run([{ unit: '曾主任', parent: '人事室' }]);
      check('範例字 → 回報會辦對象那一格', !!demo && !!demo.gwFix && demo.gwFix.field === 'unit', demo && demo.message);
      const nodes = [{ get_text: () => '人事室  ', expand() {} }];
      const fake = {
        document: { getElementById: () => p.d.getElementById('t'), querySelectorAll: () => [] },
        $find: (id) => (id === 'RadTreeView_Unit' ? { get_allNodes: () => nodes } : null),
      };
      Object.defineProperty(p.W, 'length', { value: 1, configurable: true });
      Object.defineProperty(p.W, '0', { value: fake, configurable: true });
      const noParent = await run([{ unit: '王小明', parent: '人事處' }]);
      check('清單找不到所屬單位 → 回報所屬單位那一格', !!noParent && !!noParent.gwFix && noParent.gwFix.field === 'parent' && noParent.gwFix.unit === '王小明', noParent && noParent.message);
      const noUnit = await run([{ unit: '教導處', parent: '' }]);
      check('清單找不到會辦對象 → 回報會辦對象那一格', !!noUnit && !!noUnit.gwFix && noUnit.gwFix.field === 'unit' && noUnit.gwFix.unit === '教導處', noUnit && noUnit.message);
    }
  }
  console.log(`${ed}\n  ` + results.join('\n  '));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
}
main().catch((e) => { console.log(results.join('\n')); console.error(e); process.exit(1); });
