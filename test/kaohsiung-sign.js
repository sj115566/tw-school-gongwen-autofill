// 高雄市第三代公文系統「✍ 一鍵簽辦（方案 A）」＋167 項檔號速查單元測試（全去識別化假資料）
// 用法：node test/kaohsiung-sign.js
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');

const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const kcgClassesMod = require(process.cwd() + '/extension/kcg-file-classes.js');

function testFileClassTable() {
  const { groups, list } = kcgClassesMod;
  const uniqueCodes = new Set(list.map((it) => it.cls));
  const hit1499 = list.find((it) => it.cls === '1499');
  check('高雄市公文檔號分類表包含 0～9 共 10 大類、167 項且代碼皆為唯一 4 碼',
    groups.length === 10 &&
    list.length === 167 &&
    uniqueCodes.size === list.length &&
    list.every((it) => /^\d{4}$/.test(it.cls) && it.name && Number(it.years) > 0),
    `groups=${groups.length}, total=${list.length}, unique=${uniqueCodes.size}`
  );
  check('檔號 1499 對應教務類「其他」（保存 1 年）',
    !!hit1499 && hit1499.name === '其他' && hit1499.years === 1 && hit1499.group === '1',
    JSON.stringify(hit1499)
  );
}

async function testOptionsKcgPicker() {
  const html = fs.readFileSync('extension/options.html', 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'chrome-extension://test-ext-id/options.html' });
  const w = dom.window;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = {}; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: () => Promise.resolve(),
        remove: () => Promise.resolve(),
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
  };
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-file-classes.js', 'utf8'));
  w.eval(fs.readFileSync('extension/options.js', 'utf8'));
  await sleep(100);

  const d = w.document;
  const search = d.getElementById('kcg-cls-search');
  search.value = '1499';
  search.dispatchEvent(new w.Event('input', { bubbles: true }));
  const addBtn = d.querySelector('#kcg-cls-results button');
  check('設定頁檔號速查搜尋 1499 顯示唯一結果與「＋ 加入」鈕',
    d.querySelectorAll('#kcg-cls-results button').length === 1 && !!addBtn
  );
  addBtn.click();
  await sleep(40);
  const firstRowInputs = [...d.querySelectorAll('#cls-list .cls-row input')];
  check('點擊「＋ 加入」將 1499 / 其他 / 1 寫入 #cls-list',
    firstRowInputs.length >= 3 &&
    firstRowInputs[0].value === '1499' &&
    firstRowInputs[1].value === '其他' &&
    firstRowInputs[2].value === '1',
    JSON.stringify(firstRowInputs.slice(0, 3).map((x) => x.value))
  );
}

async function testOdisSignAndRouting() {
  const objJson = JSON.stringify({ id: '990001', doDeptno: '0901', doSno: '1159900001', folderId: '02' }).replace(/"/g, '&quot;');
  const html = `<!doctype html><html><body>
    <div class="panel btnLine nowrap">
      <button type="button" class="btn btn-primary" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subActionName&quot;:&quot;開啟公文&quot;,&quot;subActionUrl&quot;:&quot;&quot;}))">開啟公文</button>
      <button type="button" class="btn btn-primary" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subActionName&quot;:&quot;送陳/會&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s08.jsp&quot;}))">送陳/會</button>
    </div>
    <table><thead><tr><th>序號</th><th>公文文號</th><th>主旨摘要</th><th>來文機關</th><th>承辦人</th></tr></thead>
    <tbody><tr class="highLight">
      <td data-th="序號">1<input type="hidden" name="gbDocflowObj" value="${objJson}"></td>
      <td data-th="公文文號"><span id="doSnoSpan">1159900001</span></td>
      <td data-th="主旨摘要"><span id="mainSpan"><p title="範例公告主旨">範例公告主旨</p></span></td>
      <td data-th="來文機關">高雄市範例教育局</td>
      <td data-th="承辦人">王小明</td>
    </tr></tbody></table>
  </body></html>`;
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1442',
  });
  const w = dom.window;
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  const stored = {};
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...stored }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (obj) => { Object.assign(stored, obj); return Promise.resolve(); },
        remove: (k) => { delete stored[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
  };
  let openedDoc = false;
  w.document.getElementById('mainSpan').addEventListener('click', () => { openedDoc = true; });
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.GW_APPLY_CONFIG({
    office: '教務處',
    title: '資訊組長',
    classes: [{ cls: '1499', name: '其他', caseNo: '1' }],
    templates: [{ label: '文存', text: '文存。', level: '第二層決行' }],
  });
  w.eval(fs.readFileSync('extension/odis.js', 'utf8'));
  await sleep(80);

  const signBtn = w.document.querySelector('.gw-btn.sign');
  check('承辦中清單注入「✍ 簽辦」按鈕', !!signBtn);
  signBtn.click();
  await sleep(40);
  const menu = w.document.querySelector('.gw-signmenu');
  check('簽辦選單顯示方案 A 提示（填好後自動按「送陳/會」）',
    !!menu && menu.textContent.includes('送陳/會') && menu.textContent.includes('停在流程頁')
  );
  menu.querySelector('.gw-sm-tpl').click();
  await sleep(60);
  check('點擊範本寫入 pendingSign (source=kcg) 並點擊 #mainSpan 開啟編輯器',
    openedDoc &&
    stored.pendingSign &&
    stored.pendingSign.source === 'kcg' &&
    stored.pendingSign.text === '文存。' &&
    stored.pendingSign.fileClass === '1499' &&
    stored.pendingSign.autoSend === true,
    JSON.stringify(stored.pendingSign)
  );

  // 測試 AOSDA062F_s08.jsp 會辦流程清單提示與預設流程對齊（且絕不自動按 #updateSubmit）
  const routeDom = new JSDOM(`<!doctype html><html><body>
    <main><form>
      <select name="oddf09Id"><option value="-1">一層決行</option><option value="-2">二層決行</option></select>
      <button type="submit" id="updateSubmit">送出</button>
    </form></main>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s08.jsp',
  });
  const rw = routeDom.window;
  Object.defineProperty(rw.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  let submitClicked = false;
  rw.document.getElementById('updateSubmit').addEventListener('click', (e) => { e.preventDefault(); submitClicked = true; });
  const rStore = {
    kcgRoutingHint: { docNo: '1159900001', label: '文存', level: '第二層決行', fileClass: '1499', ts: Date.now() },
  };
  rw.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...rStore }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (obj) => { Object.assign(rStore, obj); return Promise.resolve(); },
        remove: (k) => { delete rStore[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
  };
  rw.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  rw.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  rw.eval(fs.readFileSync('extension/odis.js', 'utf8'));
  await sleep(60);

  const banner = rw.document.getElementById('gw-kcg-routing-banner');
  check('AOSDA062F_s08.jsp 對齊二層決行、顯示提醒橫幅、清除一次性 hint 且絕不自動按送出',
    !!banner &&
    banner.textContent.includes('文存') &&
    rw.document.querySelector('select[name="oddf09Id"]').value === '-2' &&
    !rStore.kcgRoutingHint &&
    submitClicked === false,
    JSON.stringify({ banner: !!banner, val: rw.document.querySelector('select[name="oddf09Id"]').value, submitClicked, hasHint: !!rStore.kcgRoutingHint })
  );
}

async function testEditorFlow(autoSend) {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="toolEdit"><div class="x-button"><span class="fa-file-o"></span><span class="x-button-label">新增文稿</span></div></div>
    <div id="toolActions1"><div aria-label="送陳/會"><span class="x-button-label">送陳/會</span></div></div>
    <div id="canvas"></div>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
  });
  const w = dom.window;
  const d = w.document;
  w.postMessage = (data, origin) => {
    setTimeout(() => {
      w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w }));
    }, 0);
  };

  let filledText = '';
  let chosenLevel = '';
  let chosenClass = '';
  let sentClicked = false;

  // 模擬 execCommand('insertText') 寫進 SVG 畫布節點
  d.execCommand = (cmd, ui, val) => {
    if (cmd === 'insertText') {
      const node = d.getElementById('KDRichTextBlock_2_context');
      if (node) { node.textContent = val; filledText = val; }
      return true;
    }
    return true;
  };

  // 模擬 新增文稿 → 簽 → 擬辦 → 確定
  d.querySelector('#toolEdit .x-button-label').addEventListener('click', () => {
    const dlg = d.createElement('div');
    dlg.id = 'FormNewDoc';
    dlg.innerHTML = `<div id="selectDoc"><div class="x-list-item"><div class="x-innerhtml">簽</div></div></div><div id="newPaper">確定</div>`;
    d.body.appendChild(dlg);
    dlg.querySelector('.x-innerhtml').addEventListener('click', () => {
      dlg.querySelector('#selectDoc').innerHTML = `<div class="x-list-item"><div class="x-innerhtml">擬辦 ( 無法電子交換 )</div></div>`;
      dlg.querySelector('.x-innerhtml').addEventListener('click', () => {});
    });
    dlg.querySelector('#newPaper').addEventListener('click', () => {
      dlg.remove();
      d.getElementById('canvas').innerHTML = `
        <div id="KDRichTextBlock_2_context"></div>
        <div id="決行層級_title"></div>
        <div id="檔號"></div>`;
      // 決行層級彈窗
      d.getElementById('決行層級_title').addEventListener('click', () => {
        const m = d.createElement('div');
        m.id = 'ext-FormDraftTopMark-1';
        m.innerHTML = `<div id="ext-selectfield-1"><div class="x-field-mask"></div></div><div class="x-button"><span class="x-button-label">確定</span></div>`;
        d.body.appendChild(m);
        m.querySelector('.x-field-mask').addEventListener('click', () => {
          const p = d.createElement('div');
          p.className = 'x-panel x-floating';
          p.id = 'ext-panel-1';
          p.innerHTML = `<div id="ext-list-2"><div class="x-list-item"><div class="x-innerhtml">第一層決行</div></div><div class="x-list-item"><div class="x-innerhtml">第二層決行</div></div></div>`;
          d.body.appendChild(p);
          p.querySelectorAll('.x-innerhtml').forEach((opt) => {
            opt.addEventListener('click', () => { chosenLevel = opt.textContent; p.remove(); });
          });
        });
        m.querySelector('.x-button-label').addEventListener('click', () => {
          d.getElementById('決行層級_title').textContent = chosenLevel;
          m.remove();
        });
      });
      // 檔號彈窗
      d.getElementById('檔號').addEventListener('click', () => {
        const fm = d.createElement('div');
        fm.id = 'FormFileYear';
        fm.innerHTML = `<div id="txtKindno"><input name="分類號"></div><button id="ext-button-133" aria-label="▼"><span class="x-button-label">▼</span></button><input name="案次號" value="1"><div class="x-button"><span class="x-button-label">確定</span></div>`;
        d.body.appendChild(fm);
        fm.querySelector('#ext-button-133 .x-button-label').addEventListener('click', () => {
          const cp = d.createElement('div');
          cp.id = 'FormCaseNo';
          cp.innerHTML = `<div id="txtCaseNo"><input class="x-input-el"></div><div class="x-button"><span class="fa-search"></span></div><div id="case-items"></div>`;
          d.body.appendChild(cp);
          cp.querySelector('.fa-search').closest('.x-button').addEventListener('click', () => {
            const q = cp.querySelector('input.x-input-el').value;
            cp.querySelector('#case-items').innerHTML = q === '1499'
              ? `<div class="x-list-item"><div class="x-innerhtml">1499 / 其他 ( 1 年 )</div></div>`
              : '';
            const hit = cp.querySelector('.x-list-item .x-innerhtml');
            if (hit) hit.addEventListener('click', () => { chosenClass = '1499'; cp.remove(); });
          });
        });
        fm.querySelector('.x-button-label').addEventListener('click', () => {
          d.getElementById('檔號').textContent = `115/${chosenClass}/1`;
          fm.remove();
        });
      });
    });
  });

  d.querySelector('#toolActions1 [aria-label="送陳/會"] .x-button-label').addEventListener('click', () => {
    sentClicked = true;
  });

  const store = {
    pendingSign: {
      docNo: '1159900001',
      ts: Date.now(),
      label: '文存',
      text: '文存。',
      level: '第二層決行',
      fileClass: '1499',
      caseNo: '1',
      autoSend,
      source: 'kcg',
    },
  };
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...store }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (obj) => { Object.assign(store, obj); return Promise.resolve(); },
        remove: (k) => { delete store[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
  };

  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));

  // 等候非同步步驟完成
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    if (store.lastSign) break;
  }

  const label = autoSend ? 'autoSend=true' : 'autoSend=false';
  check(`編輯器完整自動簽辦（${label}）：擬辦／決行層級／檔號皆填妥且送陳/會行為正確`,
    !!store.lastSign &&
    store.lastSign.ok === true &&
    !store.pendingSign &&
    filledText === '文存。' &&
    chosenLevel === '第二層決行' &&
    chosenClass === '1499' &&
    sentClicked === autoSend &&
    (autoSend ? (!!store.kcgRoutingHint && store.kcgRoutingHint.fileClass === '1499') : !store.kcgRoutingHint),
    JSON.stringify({ filledText, chosenLevel, chosenClass, sentClicked, lastSign: store.lastSign, hint: store.kcgRoutingHint })
  );
}

Promise.resolve()
  .then(testFileClassTable)
  .then(testOptionsKcgPicker)
  .then(testOdisSignAndRouting)
  .then(() => testEditorFlow(true))
  .then(() => testEditorFlow(false))
  .then(() => {
    console.log(results.join('\n'));
    process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
  })
  .catch((err) => { console.error(err); process.exit(1); });
