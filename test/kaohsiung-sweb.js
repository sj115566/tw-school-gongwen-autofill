// 高雄市 SWeb 校網後台（schoolmgn.kh.edu.tw/manage/index.php）自動填入單元測試（全去識別化假資料）
// 用法：node test/kaohsiung-sweb.js
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');

const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 補 jsdom 缺少的 DataTransfer / FileList / File.arrayBuffer / postMessage(source) 模擬
function installDataTransfer(win) {
  win.DataTransfer = class {
    constructor() { this._items = []; }
    get items() {
      return { add: (f) => this._items.push(f) };
    }
    get files() {
      const arr = this._items;
      return Object.assign([...arr], { item: (i) => arr[i] || null });
    }
  };
  if (win.File && !win.File.prototype.arrayBuffer) {
    win.File.prototype.arrayBuffer = async function () { return new ArrayBuffer(0); };
  }
  // jsdom 的 window.postMessage() 不會把 event.source 設成 window，這裡補齊真實瀏覽器行為
  win.postMessage = (data, origin) => {
    setTimeout(() => {
      win.dispatchEvent(new win.MessageEvent('message', { data, origin: origin || win.location.origin, source: win }));
    }, 0);
  };
}

async function testBridgeTinyMce() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <span id="Content_parent" class="mceEditor"></span>
  </body></html>`, { runScripts: 'outside-only', url: 'https://schoolmgn.kh.edu.tw/manage/index.php' });
  const w = dom.window;
  installDataTransfer(w);
  let savedHtml = '';
  let triggerSaved = false;
  w.tinyMCE = {
    get: (id) => (id === 'Content' ? {
      setContent(h) { savedHtml = h; },
      getContent() { return '已有文字內容'; },
    } : null),
    triggerSave() { triggerSaved = true; },
  };
  w.eval(fs.readFileSync('extension/bridge-main.js', 'utf8'));

  let fillRes = null;
  let queryRes = null;
  w.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'GONGWEN_FILL_DONE') fillRes = e.data;
    if (e.data && e.data.type === 'GONGWEN_QUERY_RESULT') queryRes = e.data;
  });

  w.postMessage({ type: 'GONGWEN_QUERY' }, w.location.origin);
  w.postMessage({ type: 'GONGWEN_FILL', html: '<p>測試無障礙公告</p>', disableTime: '' }, w.location.origin);
  await sleep(60);

  check('bridge-main.js 支援 TinyMCE v3 setContent + triggerSave',
    !!fillRes && fillRes.ok === true && savedHtml === '<p>測試無障礙公告</p>' && triggerSaved === true,
    JSON.stringify({ fillRes, savedHtml, triggerSaved })
  );
  check('bridge-main.js GONGWEN_QUERY 可讀取 TinyMCE 文字長度',
    !!queryRes && queryRes.contentLength === 6,
    JSON.stringify(queryRes)
  );
}

async function testNonAddPageShowsPill() {
  const dom = new JSDOM(`<!doctype html><html><body><div>SWeb 首頁選單</div></body></html>`, {
    runScripts: 'outside-only',
    url: 'https://schoolmgn.kh.edu.tw/manage/index.php',
  });
  const w = dom.window;
  let took = false;
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => {
          const r = { pendingHandoff: 123456 };
          if (typeof cb === 'function') cb(r);
          return Promise.resolve(r);
        },
        set: () => Promise.resolve(),
      },
    },
    runtime: {
      id: 'test-ext-id',
      getManifest: () => ({ version: '1.9.60' }),
      sendMessage(msg) { if (msg && msg.type === 'GW_TAKE') took = true; },
    },
  };
  w.eval(fs.readFileSync('extension/kcg-sweb.js', 'utf8'));
  w.eval(fs.readFileSync('extension/panel.js', 'utf8'));
  await sleep(50);

  const pill = w.document.getElementById('gw-sweb-pending-pill');
  check('SWeb 非新增頁有 pendingHandoff 時顯示提示小條且不提前取走 GW_TAKE',
    !!pill && pill.textContent.includes('訊息布告') && !took,
    JSON.stringify({ hasPill: !!pill, took })
  );
}

async function testSwebAddFormAutofill() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <form id="doit" name="doit" method="post" enctype="multipart/form-data">
      <input type="text" id="Source" name="Source" value="教務處">
      <input type="text" id="Subject" name="Subject" maxlength="40" value="">
      <input type="radio" name="validDate" id="validDate0">
      <input type="radio" name="validDate" id="validDate1">
      <select name="year" id="year">
        <option value="2026">2026</option>
        <option value="2027">2027</option>
      </select>
      <select name="month" id="month">
        ${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}
      </select>
      <select name="day" id="day">
        ${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}
      </select>
      <span id="Content_parent" class="mceEditor"></span>
      <input type="file" name="attach_0" id="attach_0">
      <input type="file" name="attach_1" id="attach_1">
      <input type="file" name="attach_2" id="attach_2">
      <input type="file" name="attach_3" id="attach_3">
      <input type="file" name="attach_4" id="attach_4">
      <input type="button" id="b1" name="b1" value="確定">
    </form>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://schoolmgn.kh.edu.tw/manage/index.php',
  });
  const w = dom.window;
  installDataTransfer(w);
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.scrollTo = () => {};
  w.confirm = () => true;

  // 模擬 TinyMCE v3 + bridge-main.js
  let tmHtml = '';
  let tmSaved = false;
  w.tinyMCE = {
    get: (id) => (id === 'Content' ? {
      setContent(h) { tmHtml = h; },
      getContent() { return ''; },
    } : null),
    triggerSave() { tmSaved = true; },
  };
  w.eval(fs.readFileSync('extension/bridge-main.js', 'utf8'));

  // 模擬 #b1 不可被自動點擊
  let submitClicked = false;
  w.document.getElementById('b1').addEventListener('click', () => { submitClicked = true; });

  // 模擬 pdfjsLib + 假公文（標題 > 40 字、含 6 個附件以測試上限 5 格）
  const longSubject = '檢送本市範例國民小學辦理一百一十五學年度數位學習推動與資訊素養提升實施計畫及相關報名須知一案，請查照。';
  w.pdfjsLib = { __mock: true };
  w.eval(fs.readFileSync('extension/parser.js', 'utf8'));
  w.GongwenParser.readPdf = async () => ({
    pages: [{
      page: 1,
      w: 595,
      h: 842,
      links: [],
      items: [
        { str: '高雄市政府範例局 函', x: 50, y: 780, h: 14 },
        { str: '發文日期：中華民國115年12月20日', x: 50, y: 750, h: 12 },
        { str: '發文字號：高市範字第1159900001號', x: 50, y: 730, h: 12 },
        { str: '主旨：' + longSubject, x: 50, y: 700, h: 12 },
        { str: '說明：一、請於116年1月5日前完成報名。', x: 50, y: 670, h: 12 },
      ],
    }],
  });

  const dummyB64 = Buffer.from('%PDF-1.4 dummy').toString('base64');
  let took = false;
  let createUrlSaved = false;
  let convertAsked = false;
  const handoffFiles = [
    { name: '880001_1159900001.pdf', type: 'application/pdf', size: 14, b64: dummyB64, isMain: true },
    { name: '880001_1159900001_ATT1.pdf', type: 'application/pdf', size: 14, b64: dummyB64, isMain: false },
    { name: '880001_1159900001_ATT2.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 14, b64: dummyB64, isMain: false },
    { name: '880001_1159900001_ATT3.pdf', type: 'application/pdf', size: 14, b64: dummyB64, isMain: false },
    { name: '880001_1159900001_ATT4.pdf', type: 'application/pdf', size: 14, b64: dummyB64, isMain: false },
    { name: '880001_1159900001_ATT5.pdf', type: 'application/pdf', size: 14, b64: dummyB64, isMain: false },
    { name: '880001_1159900001_ATT6.pdf', type: 'application/pdf', size: 14, b64: dummyB64, isMain: false },
  ];

  // 模擬 jsdom input.files setter（接受自訂 FileList）
  for (let i = 0; i < 5; i++) {
    const slot = w.document.getElementById('attach_' + i);
    let _files = [];
    Object.defineProperty(slot, 'files', {
      get: () => _files,
      set: (v) => { _files = v; },
      configurable: true,
    });
  }

  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => {
          const r = { pendingHandoff: 999, attachMain: false, saveCopy: true };
          if (typeof cb === 'function') cb(r);
          return Promise.resolve(r);
        },
        set: (obj) => {
          if (obj && 'createUrl' in obj) createUrlSaved = true;
          return Promise.resolve();
        },
      },
    },
    runtime: {
      id: 'test-ext-id',
      getManifest: () => ({ version: '1.9.60' }),
      sendMessage(msg, cb) {
        if (msg && msg.type === 'GW_CONVERT') convertAsked = true;
        if (msg && msg.type === 'GW_TAKE') {
          took = true;
          cb({ ok: true, files: handoffFiles, meta: { docNo: '1159900001', subject: longSubject, source: 'kcg' } });
        }
      },
    },
  };

  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-sweb.js', 'utf8'));
  w.eval(fs.readFileSync('extension/panel.js', 'utf8'));
  await sleep(150);

  const shadow = w.document.getElementById('gongwen-autofill-host').shadowRoot;
  check('SWeb 新增頁自動取走 GW_TAKE 且不覆蓋 createUrl', took && !createUrlSaved, JSON.stringify({ took, createUrlSaved }));
  const panelText = shadow.textContent || '';
  check('SWeb 面板提示文案已同步為「每列主旨下方」而非「每列文號底下」',
    panelText.includes('每列主旨下方') && !panelText.includes('每列文號底下'),
    panelText.slice(0, 200)
  );
  check('Word 附件：高雄版不呼叫轉檔元件，提示要填寫的另存 ODT／ODS、只給人看的另存 PDF，並有替換按鈕',
    !convertAsked && panelText.includes('要讓人填寫的（報名表、調查表）請另存成 ODT／ODS') &&
      panelText.includes('是 Word／Excel 檔，高雄版不會自動轉檔') && panelText.includes('🔄 改選已轉好的 PDF／ODT') &&
      !panelText.includes('尚未安裝「Word 自動轉 PDF」') && !panelText.includes('沒轉成 PDF'),
    JSON.stringify({ convertAsked, panelText: panelText.slice(0, 600) }));

  // 確保填表前預設標題 > 40 字且有效期限有值
  shadow.getElementById('title').value = longSubject;
  shadow.getElementById('disable').value = '2027-01-05 23:59:59';
  shadow.getElementById('fill').click();
  await sleep(150);

  const subjectVal = w.document.getElementById('Subject').value;
  check('SWeb #Subject 依上限截為 40 字', subjectVal.length === 40 && subjectVal === longSubject.slice(0, 40), `len=${subjectVal.length}`);
  check('SWeb 有效期限設定 validDate1 + year/month/day（不補零）',
    w.document.getElementById('validDate1').checked === true &&
    w.document.getElementById('year').value === '2027' &&
    w.document.getElementById('month').value === '1' &&
    w.document.getElementById('day').value === '5',
    JSON.stringify({
      checked: w.document.getElementById('validDate1').checked,
      y: w.document.getElementById('year').value,
      m: w.document.getElementById('month').value,
      d: w.document.getElementById('day').value,
    })
  );
  const slotCounts = [0, 1, 2, 3, 4].map((i) => w.document.getElementById('attach_' + i).files.length);
  check('SWeb 附件依序填入 #attach_0..#attach_4（上限 5 個）',
    slotCounts.every((n) => n === 1),
    JSON.stringify(slotCounts)
  );
  check('SWeb TinyMCE 已寫入 HTML 並呼叫 triggerSave（含 inline list-style: none 防雙重編號）',
    tmHtml.length > 0 && tmSaved === true && /<(ol|ul)\s+class="list-unstyled"\s+style="list-style:\s*none;/i.test(tmHtml),
    `len=${tmHtml.length}, saved=${tmSaved}, html=${tmHtml.slice(0, 120)}`
  );
  check('SWeb 安全底線：絕不自動點擊「確定（#b1）」', submitClicked === false);
}

function testBackgroundUsesPortalSsoRedirect() {
  const kcgBgSrc = fs.readFileSync('extension/kcg-background.js', 'utf8');
  const bgSrc = fs.readFileSync('extension/background.js', 'utf8');
  check('kcg-background.js 送校網透過資訊服務入口 SSO 轉導且 background.js 不含高雄網址',
    kcgBgSrc.includes("https://portal.kh.edu.tw/redirect.php?func=kh:school") &&
    !kcgBgSrc.includes("targetUrl = 'https://schoolmgn.kh.edu.tw/manage/index.html'") &&
    !/(dmedu\.kcg\.gov\.tw|schoolmgn\.kh\.edu\.tw|portal\.kh\.edu\.tw)/.test(bgSrc)
  );
}

Promise.resolve()
  .then(testBackgroundUsesPortalSsoRedirect)
  .then(testBridgeTinyMce)
  .then(testNonAddPageShowsPill)
  .then(testSwebAddFormAutofill)
  .then(() => {
    console.log(results.join('\n'));
    process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
