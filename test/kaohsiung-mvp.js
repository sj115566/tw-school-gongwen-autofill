// 高雄市公文系統（dmedu.kcg.gov.tw）MVP 單元測試（純 Node vm + 精簡 Mock DOM，零外部套件、全去識別化假資料）
// 用法：node test/kaohsiung-mvp.js
const vm = require('vm');
const fs = require('fs');
const assert = require('assert');

const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};

// 1. 測試 parser.attachIndex 支援高雄 _ATT1/_ATT2 與桃園 _ATTACH1
{
  const ctx = { console, Buffer, URL, URLSearchParams, TextDecoder };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('extension/parser.js', 'utf8'), ctx);
  const P = ctx.GongwenParser;
  check('parser.attachIndex 支援 _ATT1.odt', P.attachIndex('99990001_1159900001_ATT1.odt') === 1);
  check('parser.attachIndex 支援 _ATT2.pdf', P.attachIndex('99990001_1159900001_ATT2.pdf') === 2);
  check('parser.attachIndex 相容 _ATTACH1.pdf', P.attachIndex('99990001_1159900001_ATTACH1.pdf') === 1);
  check('parser.attachIndex 本文 PDF 回傳 0', P.attachIndex('99990001_1159900001.pdf') === 0);
}

// 2. 精簡 Mock DOM 模擬 dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp
function makeEl(tag, attrs = {}, text = '') {
  const listeners = {};
  const classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
  const el = {
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    attrs: { ...attrs },
    dataset: {},
    style: {},
    children: [],
    parentNode: null,
    _text: text,
    type: attrs.type || '',
    value: attrs.value || '',
    disabled: false,
    title: attrs.title || '',
    get className() { return [...classes].join(' '); },
    set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); this.attrs.class = [...classes].join(' '); },
    classList: {
      add: (...cs) => { cs.forEach((c) => classes.add(c)); el.attrs.class = [...classes].join(' '); },
      remove: (...cs) => { cs.forEach((c) => classes.delete(c)); el.attrs.class = [...classes].join(' '); },
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const has = classes.has(c);
        const on = force === undefined ? !has : !!force;
        if (on) classes.add(c); else classes.delete(c);
        el.attrs.class = [...classes].join(' ');
        return on;
      },
    },
    get textContent() {
      if (this.children.length) return (this._text || '') + this.children.map((c) => c.textContent).join('');
      return this._text || '';
    },
    set textContent(v) { this._text = String(v == null ? '' : v); this.children = []; },
    get innerText() { return this.textContent; },
    getAttribute(k) { return k === 'class' ? this.className : (this.attrs[k] !== undefined ? this.attrs[k] : null); },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v); if (k === 'title') this.title = String(v); },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); },
    insertBefore(node, ref) {
      node.parentNode = this;
      const i = this.children.indexOf(ref);
      if (i >= 0) this.children.splice(i, 0, node); else this.children.push(node);
      return node;
    },
    remove() {
      if (!this.parentNode) return;
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    },
    cloneNode() {
      const c = makeEl(this.tagName, { ...this.attrs }, this._text);
      this.children.forEach((ch) => c.appendChild(ch.cloneNode()));
      return c;
    },
    closest(sel) {
      let cur = this;
      while (cur) { if (matches(cur, sel)) return cur; cur = cur.parentNode; }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (matches(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    dispatchEvent(ev) {
      const list = listeners[ev.type] || [];
      list.forEach((fn) => fn(ev));
    },
    click() {
      this.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
    },
    getBoundingClientRect() { return { left: 0, top: 0, right: 80, bottom: 24, width: 80, height: 24 }; },
  };
  return el;
}

function matchSingle(el, sel) {
  sel = sel.trim();
  if (!el || !el.tagName) return false;
  if (sel.includes(',')) return sel.split(',').some((s) => matchSingle(el, s));
  const tagM = sel.match(/^([a-zA-Z0-9]+)/);
  if (tagM && el.tagName !== tagM[1].toUpperCase()) return false;
  const idM = sel.match(/#([a-zA-Z0-9_-]+)/);
  if (idM && el.id !== idM[1]) return false;
  const classRe = /\.([a-zA-Z0-9_-]+)/g;
  let cm;
  while ((cm = classRe.exec(sel))) { if (!el.classList.contains(cm[1])) return false; }
  const attrRe = /\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g;
  let am;
  while ((am = attrRe.exec(sel))) {
    const val = el.getAttribute(am[1]);
    if (val === null) return false;
    if (am[2] !== undefined && val !== am[2]) return false;
  }
  return true;
}

function matches(el, sel) {
  if (sel.includes(',')) return sel.split(',').some((s) => matches(el, s.trim()));
  const parts = sel.trim().split(/\s+/);
  if (!matchSingle(el, parts[parts.length - 1])) return false;
  let cur = el.parentNode;
  for (let i = parts.length - 2; i >= 0; i--) {
    while (cur && !matchSingle(cur, parts[i])) cur = cur.parentNode;
    if (!cur) return false;
    cur = cur.parentNode;
  }
  return true;
}

async function runKaohsiungOdisTest() {
  const docObj = {
    id: '990001',
    doDeptno: '0901',
    doSno: '1159900001',
    odbf01Id: '880001',
  };
  const head = makeEl('head');
  const body = makeEl('body');
  const table = makeEl('table');
  const tr = makeEl('tr', { class: 'highLight' });

  const tdSeq = makeEl('td', { 'data-th': '序號', class: 'list-td' }, '1');
  const hiddenInp = makeEl('input', { type: 'hidden', name: 'gbDocflowObj', value: JSON.stringify(docObj) });
  tdSeq.appendChild(hiddenInp);

  const tdDocNo = makeEl('td', { 'data-th': '公文文號', class: 'list-td' });
  tdDocNo.appendChild(makeEl('span', { id: 'doSnoSpan' }, '1159900001'));

  const tdSubj = makeEl('td', { 'data-th': '主旨摘要', class: 'list-td' });
  const spanSubj = makeEl('span', { id: 'mainSpan' });
  spanSubj.appendChild(makeEl('p', { title: '檢送本市範例學校研習活動實施計畫，請查照。' }, '檢送本市範例學校研習活動實施計畫...'));
  tdSubj.appendChild(spanSubj);

  const tdDue = makeEl('td', { 'data-th': '限辦日期', class: 'list-td' }, '115/12/29');
  const tdAgency = makeEl('td', { 'data-th': '來文機關', class: 'list-td' }, '高雄市範例教育局');
  const tdRecv = makeEl('td', { 'data-th': '收文時間', class: 'list-td' }, '115/12/18 08:30:00');
  const tdOwner = makeEl('td', { 'data-th': '承辦人', class: 'list-td' }, '王小明');

  tr.append(tdSeq, tdDocNo, tdSubj, tdDue, tdAgency, tdRecv, tdOwner);
  table.appendChild(tr);
  body.appendChild(table);

  const htmlEl = makeEl('html');
  htmlEl.append(head, body);

  const document = {
    head,
    body,
    documentElement: htmlEl,
    title: '高雄市公文清單',
    createElement: (t) => makeEl(t),
    getElementById: (id) => htmlEl.querySelector('#' + id),
    querySelector: (s) => htmlEl.querySelector(s),
    querySelectorAll: (s) => htmlEl.querySelectorAll(s),
    addEventListener() {},
  };

  const fetchedUrls = [];
  let sentMsg = null;

  const mockFetch = async (url) => {
    fetchedUrls.push(String(url));
    if (String(url).includes('/tdym/rest/tbkn/aosda006fs07/query')) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            success: true,
            data: {
              attachments: [
                { fileName: '來文本文', fileNo: 'dummyFileNo1', attchName: '880001_1159900001.pdf', attchNo: '', serverId: '27' },
                { fileName: '來文附件(880001_1159900001_ATT1.odt)', fileNo: 'dummyFileNo2', attchName: '880001_1159900001_ATT1.odt', attchNo: '1', serverId: '27' },
                { fileName: '來文附件(880001_1159900001_ATT2.pdf)', fileNo: 'dummyFileNo3', attchName: '880001_1159900001_ATT2.pdf', attchNo: '2', serverId: '27' },
              ],
              pdfPath: 'dummyPdfPath',
              doDeptno: '0901',
              doSno: '1159900001',
            },
          };
        },
      };
    }
    if (String(url).includes('/tdym/rest/downloadFileSimple')) {
      const payload = Buffer.from('PDF-TEST-' + url);
      return {
        ok: true,
        status: 200,
        async arrayBuffer() { return payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength); },
      };
    }
    throw new Error('Unexpected URL: ' + url);
  };

  class MockObserver { observe() {} disconnect() {} }

  const win = {
    document,
    location: {
      hostname: 'dmedu.kcg.gov.tw',
      pathname: '/tdym/tbkn/aosda/AOSDA006F_s02.jsp',
      href: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1459',
    },
    fetch: mockFetch,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    MutationObserver: MockObserver,
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener() {},
    setTimeout,
    clearTimeout,
    console,
    URLSearchParams,
    chrome: {
      storage: {
        local: {
          get: (k, cb) => { const r = {}; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
          set: () => Promise.resolve(),
        },
        onChanged: { addListener() {} },
      },
      runtime: {
        id: 'test-ext-id',
        getManifest: () => ({ version: '1.9.60' }),
        sendMessage(msg, cb) {
          sentMsg = msg;
          if (typeof cb === 'function') cb({ ok: true, saved: (msg.files || []).length });
        },
      },
    },
  };
  win.window = win;
  win.globalThis = win;
  vm.createContext(win);
  vm.runInContext(fs.readFileSync('extension/edition.js', 'utf8'), win);
  vm.runInContext(fs.readFileSync('extension/sign-templates.js', 'utf8'), win);
  vm.runInContext(fs.readFileSync('extension/kcg-odis.js', 'utf8'), win);
  vm.runInContext(fs.readFileSync('extension/odis.js', 'utf8'), win);

  const wrap = tdDocNo.querySelector('.gw-btns');
  check('高雄清單列注入 .gw-btns', !!wrap);
  const saveBtn = wrap && wrap.querySelector('.gw-btn.save');
  const emailBtn = wrap && wrap.querySelector('.gw-btn.email');
  const postBtn = wrap && wrap.querySelector('.gw-btn.post');
  check('高雄清單顯示「📤 送校網」「📥 存檔」與「✉ 轉寄」', !!postBtn && !!saveBtn && !!emailBtn);

  // 模擬點擊「📥 存檔」
  saveBtn.click();
  await new Promise((r) => setTimeout(r, 80));

  check(
    '點擊存檔呼叫 aosda006fs07/query',
    fetchedUrls.some((u) => u.includes('/tdym/rest/tbkn/aosda006fs07/query?gbDocFlowId=990001&doDeptno=0901&doSno=1159900001')),
    fetchedUrls.join(', ')
  );
  const dlUrls = fetchedUrls.filter((u) => u.includes('/tdym/rest/downloadFileSimple'));
  check('依序下載 3 份電子檔（含 serverId=27）', dlUrls.length === 3 && dlUrls.every((u) => u.includes('serverId=27')), dlUrls.join(', '));
  check('GW_HANDOFF metadata 正確擷取文號、完整 p[title] 主旨、機關、日期與 source=kcg',
    !!sentMsg && sentMsg.type === 'GW_HANDOFF' && sentMsg.action === 'save' &&
    sentMsg.meta.source === 'kcg' &&
    sentMsg.meta.docNo === '1159900001' &&
    sentMsg.meta.subject === '檢送本市範例學校研習活動實施計畫，請查照。' &&
    sentMsg.meta.agency === '高雄市範例教育局' &&
    sentMsg.meta.date === '115/12/18',
    JSON.stringify(sentMsg && sentMsg.meta)
  );
  check('來文本文標記 isMain: true，附件標記 isMain: false',
    !!sentMsg && sentMsg.files.length === 3 &&
    sentMsg.files[0].isMain === true &&
    sentMsg.files[1].isMain === false &&
    sentMsg.files[2].isMain === false,
    JSON.stringify(sentMsg && sentMsg.files.map((f) => ({ name: f.name, isMain: f.isMain })))
  );
  assert.strictEqual(sentMsg.files[0].name, '880001_1159900001.pdf');
}

runKaohsiungOdisTest().then(() => {
  console.log(results.join('\n'));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
