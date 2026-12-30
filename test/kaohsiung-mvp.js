// 高雄市公文系統（dmedu.kcg.gov.tw）MVP 單元測試（純 Node vm + 精簡 Mock DOM，零外部套件、全去識別化假資料）
// 用法：node test/kaohsiung-mvp.js
const vm = require('vm');
const fs = require('fs');
const assert = require('assert');

const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};

// 1. 精簡 Mock DOM 模擬 dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp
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

  const wrap = tdSubj.querySelector('.gw-btns');
  check('高雄清單列優先將 .gw-btns 注入「主旨摘要」欄（而非「公文文號」欄）', !!wrap && !tdDocNo.querySelector('.gw-btns'));
  const saveBtn = wrap && wrap.querySelector('.gw-btn.save');
  const emailBtn = wrap && wrap.querySelector('.gw-btn.email');
  const postBtn = wrap && wrap.querySelector('.gw-btn.post');
  check('高雄清單顯示「📤 送校網」「📥 存檔」與「✉ 轉寄」', !!postBtn && !!saveBtn && !!emailBtn);

  // 驗證無 p[title] 時 kcgRowMeta + cleanCellText 仍不會把按鈕文字混入主旨擷取
  {
    const pEl = spanSubj.querySelector('p');
    const origTitle = pEl.attrs.title;
    delete pEl.attrs.title;
    const metaNoTitle = win.GW_ODIS_ADAPTER.rowMeta(tr);
    pEl.attrs.title = origTitle;
    check('無 p[title] 時 kcgRowMeta 擷取主旨不混入 .gw-btns 按鈕文字',
      metaNoTitle.subject === '檢送本市範例學校研習活動實施計畫...' &&
      !metaNoTitle.subject.includes('送校網') && !metaNoTitle.subject.includes('存檔'),
      JSON.stringify(metaNoTitle)
    );
  }
  // 驗證按鈕容器與樣式：click 冒泡有 stopPropagation、樣式含防誤觸虛線分隔與放寬 max-width
  {
    let stopped = false;
    wrap.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() { stopped = true; } });
    const styleTxt = (head.querySelector('#gw-odis-style') && head.querySelector('#gw-odis-style').textContent) || '';
    check('.gw-btns 容器攔截 click 冒泡且樣式放寬主旨欄寬度並加虛線分隔',
      stopped &&
      /td\[data-th="主旨摘要"\]\s*>\s*\.gw-btns[\s\S]*max-width:\s*none/.test(styleTxt) &&
      /border-top:\s*1px\s+dashed/.test(styleTxt),
      JSON.stringify({ stopped })
    );
  }
  // 驗證缺「主旨摘要」欄時能安全退回掛在「公文文號」欄
  {
    const trFallback = makeEl('tr', { class: 'highLight' });
    const tdSeq2 = makeEl('td', { 'data-th': '序號', class: 'list-td' }, '2');
    tdSeq2.appendChild(makeEl('input', { type: 'hidden', name: 'gbDocflowObj', value: JSON.stringify({ ...docObj, id: '990002', doSno: '1159900002' }) }));
    const tdDocNo2 = makeEl('td', { 'data-th': '公文文號', class: 'list-td' });
    tdDocNo2.appendChild(makeEl('span', { id: 'doSnoSpan' }, '1159900002'));
    trFallback.append(tdSeq2, tdDocNo2);
    table.appendChild(trFallback);
    win.GW_ODIS_ADAPTER.decorateList(document, {
      makeButtons: () => makeEl('span', { class: 'gw-btns' }),
      rowMeta: () => ({}),
      cleanCellText: (el) => el.textContent,
      markDueDates() {}, placeToggle() {}, placeBatchArchiveBtn() {}, placeOdisGuide() {}, openSignMenu() {}, showDoneBanner() {}, trapFocus() {},
    });
    check('缺少「主旨摘要」欄時 .gw-btns 自動退回掛載於「公文文號」欄', !!tdDocNo2.querySelector('.gw-btns'));
    trFallback.remove();
  }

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

  // P3：多附件均無 attchNo 時也只標記唯一一個 isMain:true，且下載遇到 text/html（逾時登出頁）應拋錯提示
  {
    const fetchHtmlLogin = async (url) => {
      if (String(url).includes('/tdym/rest/tbkn/aosda006fs07/query')) {
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              success: true,
              data: {
                attachments: [
                  { fileName: '來文本文', fileNo: 'f1', attchName: 'main.pdf', attchNo: '', serverId: '1' },
                  { fileName: '另一PDF', fileNo: 'f2', attchName: 'extra.pdf', attchNo: '', serverId: '1' },
                ],
              },
            };
          },
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null) },
        async arrayBuffer() { return Buffer.from('<html>login</html>').buffer; },
      };
    };
    win.fetch = fetchHtmlLogin;
    sentMsg = null;
    saveBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const msgTxt = (wrap.querySelector('.gw-msg') && wrap.querySelector('.gw-msg').textContent) || '';
    check('P3：下載回傳 text/html 登入頁時拋錯並顯示逾時登出提醒',
      msgTxt.includes('逾時登出') && !sentMsg,
      msgTxt
    );

    // 驗證多 PDF 僅唯一 isMain: true
    win.fetch = async (url) => {
      if (String(url).includes('/tdym/rest/tbkn/aosda006fs07/query')) return fetchHtmlLogin(url);
      const b = Buffer.from('%PDF-test');
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/pdf' },
        async arrayBuffer() { return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
      };
    };
    saveBtn.click();
    await new Promise((r) => setTimeout(r, 80));
    const mainCount = sentMsg && sentMsg.files ? sentMsg.files.filter((f) => f.isMain).length : -1;
    check('P3：多個無 attchNo 的 PDF 僅標記唯一一個 isMain: true',
      mainCount === 1 && sentMsg.files[0].isMain === true && sentMsg.files[1].isMain === false,
      JSON.stringify(sentMsg && sentMsg.files)
    );
  }
}

Promise.resolve()
  .then(async () => {
    // 1. 測試 parser.attachIndex 支援高雄 _ATT1/_ATT2 與桃園 _ATTACH1 + P2-3
    const ctx = { console, Buffer, URL, URLSearchParams, TextDecoder };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync('extension/parser.js', 'utf8'), ctx);
    const P = ctx.GongwenParser;
    check('parser.attachIndex 支援 _ATT1.odt', P.attachIndex('99990001_1159900001_ATT1.odt') === 1);
    check('parser.attachIndex 支援 _ATT2.pdf', P.attachIndex('99990001_1159900001_ATT2.pdf') === 2);
    check('parser.attachIndex 相容 _ATTACH1.pdf', P.attachIndex('99990001_1159900001_ATTACH1.pdf') === 1);
    check('parser.attachIndex 本文 PDF 回傳 0', P.attachIndex('99990001_1159900001.pdf') === 0);

    const mockPdfjs = {
      getDocument() {
        return {
          promise: Promise.resolve({
            numPages: 1,
            async getPage() {
              return {
                getViewport: () => ({ width: 595, height: 842 }),
                async getTextContent() { return { items: [{ str: '主旨：測試公文', transform: [1, 0, 0, 12, 60, 700], width: 80, height: 12 }] }; },
                async getAnnotations() {
                  return [
                    { subtype: 'Link', url: 'javascript:alert(1)', rect: [0, 0, 10, 10] },
                    { subtype: 'Link', url: 'data:text/html,<script>', rect: [0, 0, 10, 10] },
                    { subtype: 'Link', url: 'https://example.com/ok', rect: [0, 0, 10, 10] },
                  ];
                },
              };
            },
            async destroy() {},
          }),
        };
      },
    };
    const parsedPdf = await P.readPdf(mockPdfjs, new Uint8Array([1, 2, 3]));
    check('P2-3：parser.readPdf 濾掉 javascript:/data: 連結並保留 https://',
      parsedPdf.pages[0].links.length === 1 && parsedPdf.pages[0].links[0].url === 'https://example.com/ok',
      JSON.stringify(parsedPdf.pages[0].links)
    );
    const htmlOut = P.buildHtml(
      { agency: '測試局', subject: '測試', sectionOrder: ['主旨'], paragraphs: {} },
      {
        links: [
          { url: 'javascript:alert(1)', label: '壞連結1' },
          { url: 'data:text/html,hi', label: '壞連結2' },
          { url: 'https://example.com/signup', label: '報名表' },
        ],
      }
    );
    check('P2-3：parser.buildHtml 濾掉 javascript:/data: 連結並保留 https://',
      !htmlOut.includes('javascript:') && !htmlOut.includes('data:text/html') && htmlOut.includes('https://example.com/signup'),
      htmlOut
    );
  })
  .then(runKaohsiungOdisTest)
  .then(() => {
    console.log(results.join('\n'));
    process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
