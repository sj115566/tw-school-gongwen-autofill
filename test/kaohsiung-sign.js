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
  const mountOptions = async (seedStorage) => {
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'chrome-extension://test-ext-id/options.html' });
    const w = dom.window;
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.chrome = {
      storage: {
        local: {
          get: (k, cb) => {
            const r = { ...seedStorage };
            if (typeof cb === 'function') cb(r);
            return Promise.resolve(r);
          },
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
    return w;
  };

  // (a) 桃園預設（無 gwCounty）
  const tw = await mountOptions({});
  const td = tw.document;
  const tyPicker = td.getElementById('county-cls-picker');
  const tyLevels = [...td.querySelectorAll('#tpl-list .tpl select option')].map((o) => o.value);
  const tyFirstTplLevels = td.querySelectorAll('#tpl-list .tpl select')[0]
    ? [...td.querySelectorAll('#tpl-list .tpl select')[0].options].map((o) => o.value)
    : [];
  const tyCaseInputs = [...td.querySelectorAll('#cls-list .cls-row input')];
  check('設定頁桃園預設（無 gwCounty）：範本沒有「會辦方式」選項（桃園版畫面不變）',
    td.querySelectorAll('#tpl-list select.co-method').length === 0
  );
  check('設定頁桃園預設（無 gwCounty）：隱藏縣市檔號速查、3 個決行層級、預設案次號 01',
    !!tyPicker && tyPicker.hidden === true &&
    tyFirstTplLevels.length === 3 &&
    !tyLevels.includes('第四層決行') &&
    tyCaseInputs.length >= 3 && tyCaseInputs[2].value === '01',
    JSON.stringify({ hidden: tyPicker && tyPicker.hidden, levels: tyFirstTplLevels, caseNo: tyCaseInputs[2] && tyCaseInputs[2].value })
  );

  // (b) 高雄（gwCounty: 'kcg'）
  const kw = await mountOptions({ gwCounty: 'kcg' });
  const d = kw.document;
  const kcgPicker = d.getElementById('county-cls-picker');
  const kcgFirstTplLevels = d.querySelectorAll('#tpl-list .tpl select')[0]
    ? [...d.querySelectorAll('#tpl-list .tpl select')[0].options].map((o) => o.value)
    : [];
  check('設定頁高雄環境（gwCounty=kcg）：每個範本都有「會辦方式」選項（分會／順會）',
    d.querySelectorAll('#tpl-list select.co-method').length === d.querySelectorAll('#tpl-list .tpl').length &&
      [...d.querySelectorAll('#tpl-list select.co-method')[0].options].map((o) => o.value).join(',') === '2,1'
  );
  check('設定頁高雄環境（gwCounty=kcg）：顯示縣市檔號速查且具備 4 個決行層級',
    !!kcgPicker && kcgPicker.hidden === false &&
    kcgFirstTplLevels.length === 4 &&
    kcgFirstTplLevels.includes('第四層決行'),
    JSON.stringify({ hidden: kcgPicker && kcgPicker.hidden, levels: kcgFirstTplLevels })
  );

  const search = d.getElementById('county-cls-search');
  search.value = '1499';
  search.dispatchEvent(new kw.Event('input', { bubbles: true }));
  const addBtn = d.querySelector('#county-cls-results button');
  check('設定頁檔號速查搜尋 1499 顯示唯一結果與「＋ 加入」鈕',
    d.querySelectorAll('#county-cls-results button').length === 1 && !!addBtn
  );
  addBtn.click();
  await sleep(40);
  // 高雄版的檔號只能從分類表選：第一欄是下拉選單（顯示「1499 其他」），旁邊只剩案次號輸入框
  const firstRow = d.querySelector('#cls-list .cls-row');
  const clsSel = firstRow && firstRow.querySelector('select');
  const caseIn = firstRow && firstRow.querySelector('input');
  const selText = clsSel && clsSel.selectedOptions[0] ? clsSel.selectedOptions[0].textContent : '';
  check('點擊「＋ 加入」將 1499 / 其他 / 1 寫入 #cls-list（檔號是分類表下拉選單）',
    !!clsSel && clsSel.value === '1499' && selText === '1499 其他' &&
    !!caseIn && caseIn.value === '1',
    JSON.stringify({ sel: clsSel && clsSel.value, selText, caseNo: caseIn && caseIn.value })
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
  w.eval(fs.readFileSync('extension/kcg-odis.js', 'utf8'));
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
    <main><div>公文文號：1159900001</div><form>
      <select name="oddf09Id"><option value="-1">一層決行</option><option value="-2">二層決行</option><option value="-3">三層決行</option><option value="-4">四層決行</option></select>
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
  rw.eval(fs.readFileSync('extension/kcg-odis.js', 'utf8'));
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

async function testEditorFlow(autoSend, directYears = true) {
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
  let pickerOpened = false;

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
      // 檔號彈窗（刻意使用動態 ID 驗證不依賴 #ext-button-133）
      d.getElementById('檔號').addEventListener('click', () => {
        const fm = d.createElement('div');
        fm.id = 'FormFileYear';
        fm.innerHTML = `<div id="txtKindno"><input name="分類號"></div><div id="ext-button-999" class="x-button" aria-label="▼"><span class="x-button-label">▼</span></div><input name="案次號" value="1"><input name="保存年限" value="" readonly><div class="x-button"><span class="x-button-label">確定</span></div>`;
        d.body.appendChild(fm);
        const kindInp = fm.querySelector('input[name="分類號"]');
        const yearsInp = fm.querySelector('input[name="保存年限"]');
        kindInp.addEventListener('blur', () => {
          if (directYears && kindInp.value === '1499') {
            chosenClass = '1499';
            yearsInp.value = '1';
          }
        });
        fm.querySelector('#ext-button-999 .x-button-label').addEventListener('click', () => {
          pickerOpened = true;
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
            if (hit) hit.addEventListener('click', () => { chosenClass = '1499'; yearsInp.value = '1'; cp.remove(); });
          });
        });
        const okBtn = [...fm.querySelectorAll('.x-button-label')].find((el) => el.textContent === '確定');
        okBtn.addEventListener('click', () => {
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
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));

  // 等候非同步步驟完成
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    if (store.lastSign) break;
  }

  const label = `${autoSend ? 'autoSend=true' : 'autoSend=false'}, ${directYears ? '直填分類號' : '備援查詢視窗'}`;
  check(`編輯器完整自動簽辦（${label}）：擬辦／決行層級／檔號皆填妥且送陳/會行為正確`,
    !!store.lastSign &&
    store.lastSign.ok === true &&
    !store.pendingSign &&
    filledText === '文存。' &&
    chosenLevel === '第二層決行' &&
    chosenClass === '1499' &&
    pickerOpened === !directYears &&
    sentClicked === autoSend &&
    (autoSend ? (!!store.kcgRoutingHint && store.kcgRoutingHint.fileClass === '1499') : !store.kcgRoutingHint),
    JSON.stringify({ filledText, chosenLevel, chosenClass, pickerOpened, sentClicked, lastSign: store.lastSign, hint: store.kcgRoutingHint })
  );
}

async function testReopenSavedDraftAndSwitchClass(answer = true) {
  const dom = new JSDOM(`<!doctype html><html><body>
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
  let chosenLevel = '第二層決行';
  let chosenClass = '1499';
  let pickerOpened = false;
  // 從清單交接過來、畫面上已有「舊擬辦」：一定要先問要不要覆蓋
  let confirmMsg = '';
  w.confirm = (m) => { confirmMsg = String(m || ''); return answer; };

  d.execCommand = (cmd, ui, val) => {
    if (cmd === 'insertText') {
      const node = d.getElementById('KDRichTextBlock_2_context');
      if (node) { node.textContent = val; filledText = val; }
      return true;
    }
    return true;
  };

  // 模擬重開已存草稿：無「新增文稿」按鈕，且 450ms 後才掛載 #KDRichTextBlock_2_context（原檔號為 1499）
  setTimeout(() => {
    d.getElementById('canvas').innerHTML = `
      <div id="KDRichTextBlock_2_context">舊擬辦</div>
      <div id="決行層級_title">第二層決行</div>
      <div id="檔號">115/1499/1</div>`;
    d.getElementById('決行層級_title').addEventListener('click', () => {
      const m = d.createElement('div');
      m.id = 'ext-FormDraftTopMark-1';
      m.innerHTML = `<div id="ext-selectfield-1"><div class="x-field-mask"></div></div><div class="x-button"><span class="x-button-label">確定</span></div>`;
      d.body.appendChild(m);
      m.querySelector('.x-field-mask').addEventListener('click', () => {
        const p = d.createElement('div');
        p.className = 'x-panel x-floating';
        p.innerHTML = `<div id="ext-list-2"><div class="x-list-item"><div class="x-innerhtml">第二層決行</div></div></div>`;
        d.body.appendChild(p);
        p.querySelector('.x-innerhtml').addEventListener('click', () => { chosenLevel = '第二層決行'; p.remove(); });
      });
      m.querySelector('.x-button-label').addEventListener('click', () => { m.remove(); });
    });
    d.getElementById('檔號').addEventListener('click', () => {
      const fm = d.createElement('div');
      fm.id = 'FormFileYear';
      // 刻意讓保存年限保留舊值 '1'，且直填不會更新 chosenClass，模擬實際 Sencha Touch 忽略 DOM .value 的情況
      fm.innerHTML = `<div id="txtKindno"><input name="分類號" value="1499"></div><div id="ext-button-888" class="x-button" aria-label="▼"><span class="x-button-label">▼</span></div><input name="案次號" value="1"><input name="保存年限" value="1" readonly><div class="x-button"><span class="x-button-label">確定</span></div>`;
      d.body.appendChild(fm);
      fm.querySelector('#ext-button-888 .x-button-label').addEventListener('click', () => {
        pickerOpened = true;
        const cp = d.createElement('div');
        cp.id = 'FormCaseNo';
        cp.innerHTML = `<div id="txtCaseNo"><input class="x-input-el"></div><div class="x-button"><span class="fa-search"></span></div><div id="case-items"></div>`;
        d.body.appendChild(cp);
        cp.querySelector('.fa-search').closest('.x-button').addEventListener('click', () => {
          const q = cp.querySelector('input.x-input-el').value;
          cp.querySelector('#case-items').innerHTML = q === '1402'
            ? `<div class="x-list-item"><div class="x-innerhtml">1402 / 資訊教育活動 ( 3 年 )</div></div>`
            : '';
          const hit = cp.querySelector('.x-list-item .x-innerhtml');
          if (hit) hit.addEventListener('click', () => { chosenClass = '1402'; cp.remove(); });
        });
      });
      const okBtn = [...fm.querySelectorAll('.x-button-label')].find((el) => el.textContent === '確定');
      okBtn.addEventListener('click', () => {
        d.getElementById('檔號').textContent = `115/${chosenClass}/1`;
        fm.remove();
      });
    });
  }, 450);

  const store = {
    pendingSign: {
      docNo: '1159900001',
      ts: Date.now(),
      label: '資訊活動',
      text: '文陳閱後存查。',
      level: '第二層決行',
      fileClass: '1402',
      caseNo: '1',
      autoSend: false,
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
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));

  for (let i = 0; i < 60; i++) {
    await sleep(100);
    if (store.lastSign) break;
  }

  if (!answer) {
    check('清單交接的簽辦：畫面已有擬辦時先問，按「取消」就停手、不改擬辦和檔號',
      /覆蓋/.test(confirmMsg) && !!store.lastSign && store.lastSign.ok === false && /已取消/.test(store.lastSign.msg) &&
      d.getElementById('KDRichTextBlock_2_context').textContent === '舊擬辦' && filledText === '' &&
      d.getElementById('檔號').textContent === '115/1499/1',
      JSON.stringify({ confirmMsg, lastSign: store.lastSign, filledText }));
    return;
  }
  check('清單交接的簽辦：畫面已有不同的擬辦時先問要不要覆蓋', /覆蓋/.test(confirmMsg), confirmMsg);
  check('重開已存草稿（延遲掛載且無新增文稿鈕）正常等待並將檔號從 1499 改為 1402',
    !!store.lastSign &&
    store.lastSign.ok === true &&
    filledText === '文陳閱後存查。' &&
    chosenLevel === '第二層決行' &&
    chosenClass === '1402' &&
    pickerOpened === true &&
    d.getElementById('檔號').textContent === '115/1402/1',
    JSON.stringify({ filledText, chosenClass, pickerOpened, docNoText: d.getElementById('檔號') && d.getElementById('檔號').textContent, lastSign: store.lastSign })
  );
}

async function testStrictGateStopsBeforeSendWhenBlank() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="toolActions1"><div aria-label="送陳/會"><span class="x-button-label">送陳/會</span></div></div>
    <div id="canvas">
      <div id="KDRichTextBlock_2_context"></div>
      <div id="決行層級_title">第一層決行</div>
      <div id="檔號">115/1499/1</div>
    </div>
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
  let sentClicked = false;
  let trustedCalled = false;
  d.querySelector('#toolActions1 [aria-label="送陳/會"] .x-button-label').addEventListener('click', () => {
    sentClicked = true;
  });
  // 刻意讓 execCommand 與 trusted input 都無法寫進 SVG，驗證絕不會在空白時誤按「送陳/會」
  d.execCommand = () => false;
  const store = {
    pendingSign: {
      docNo: '1159900001',
      ts: Date.now(),
      label: '網路公告周知',
      text: '網路公告周知。',
      level: '第二層決行',
      fileClass: '1499',
      caseNo: '1',
      autoSend: true,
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
    runtime: {
      id: 'test-ext-id',
      getManifest: () => ({ version: '1.9.60' }),
      sendMessage(msg, cb) {
        if (msg && msg.type === 'GW_KCG_TRUSTED_INPUT') {
          trustedCalled = true;
          cb({ ok: false, error: 'mock blocked' });
        }
      },
    },
  };
  // 給 #KDRichTextBlock_2_context 一個非零座標以確認 smart/trusted input 有被呼叫
  d.getElementById('KDRichTextBlock_2_context').getBoundingClientRect = () => ({ left: 100, top: 200, width: 80, height: 20 });
  // jsdom 沒有 elementFromPoint：模擬座標上最上層就是擬辦畫布
  d.elementFromPoint = () => d.getElementById('KDRichTextBlock_2_context');

  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));

  for (let i = 0; i < 40; i++) {
    await sleep(100);
    if (store.lastSign) break;
  }

  check('擬辦文字未成功寫入畫布時：曾呼叫 GW_KCG_TRUSTED_INPUT、回報錯誤且絕不誤按「送陳/會」',
    trustedCalled === true &&
    sentClicked === false &&
    !!store.lastSign &&
    store.lastSign.ok === false &&
    // 背景程式回報失敗（不確定有沒有動手）：直接停手，不再改用一般輸入重打
    /未能寫入畫布|沒有完成/.test(store.lastSign.msg) && store.lastSign.msg.includes('沒有送出'),
    JSON.stringify({ trustedCalled, sentClicked, lastSign: store.lastSign })
  );
}

async function testReviewListAndMenu() {
  const objJson = JSON.stringify({ id: '990002', doDeptno: '0901', doSno: '1159900002', folderId: '04' }).replace(/"/g, '&quot;');
  const html = `<!doctype html><html><body>
    <div class="panel btnLine nowrap">
      <button type="button" class="btn btn-primary">決行</button>
    </div>
    <table><thead><tr><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>來文機關</th></tr></thead>
    <tbody><tr class="highLight">
      <td data-th="序號">1<input type="hidden" name="gbDocflowObj" value="${objJson}"></td>
      <td data-th="狀態">陳核中</td>
      <td data-th="公文文號"><span id="doSnoSpan">1159900002</span></td>
      <td data-th="主旨摘要"><span id="mainSpan"><p title="陳核範例主旨">陳核範例主旨</p></span></td>
      <td data-th="來文機關">高雄市範例教育局</td>
    </tr></tbody></table>
  </body></html>`;
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1453',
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
  let opened = false;
  w.document.getElementById('mainSpan').addEventListener('click', () => { opened = true; });
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-odis.js', 'utf8'));
  w.eval(fs.readFileSync('extension/odis.js', 'utf8'));
  await sleep(60);

  const btn = w.document.querySelector('.gw-btn.sign.review');
  check('陳核案件清單顯示紫色「✍ 核稿／會辦」按鈕', !!btn && btn.textContent === '✍ 核稿／會辦');
  btn.click();
  await sleep(40);
  const menu = w.document.querySelector('.gw-signmenu');
  const autoCb = menu && menu.querySelector('input[name=gw-auto]');
  check('主管選單隱藏檔號選項，也沒有「自動送出」勾選框（清單上還沒看過擬辦，只填意見）',
    !!menu && !menu.querySelector('.gw-sm-cls') && !autoCb && /會畢/.test(menu.textContent) && /送陳\/會/.test(menu.textContent)
  );
  menu.querySelector('.gw-sm-tpl').click();
  await sleep(60);
  check('點擊主管意見「如擬」寫入 mode=review 且不含檔號並開啟公文',
    opened && stored.pendingSign && stored.pendingSign.mode === 'review' && stored.pendingSign.label === '如擬' && !stored.pendingSign.fileClass &&
    stored.pendingSign.autoSend === false,
    JSON.stringify(stored.pendingSign)
  );
  // 設定過「我的會辦／核稿意見」：只顯示那一區、分兩組，不混進內建意見和擬辦範本
  w.GW_APPLY_CONFIG({
    classes: [{ cls: '1499', name: '其他', caseNo: '1' }],
    templates: [{ label: '承辦用範本', text: '擬依說明辦理', level: '第二層決行' }],
    reviewTemplates: { on: true, co: [{ label: '知悉', text: '知悉，配合辦理。' }], check: [{ label: '如擬', text: '如擬，請留意期程。' }] },
  });
  btn.click();
  await sleep(40);
  const mine = w.document.querySelector('.gw-signmenu');
  const items = [...mine.querySelectorAll('.gw-sm-tpl[data-i]')].map((b) => b.textContent.replace(/推薦|我的意見/g, '').trim());
  const heads = [...mine.querySelectorAll('.gw-sm-g')].map((g) => g.textContent.trim());
  check('設定過「我的會辦／核稿意見」→ 紫色選單只顯示這一區並分兩組，沒有自動送出勾選框',
    items.join() === '知悉,如擬' && heads.join() === '會辦意見,核稿意見' && !mine.querySelector('input[name=gw-auto]'), JSON.stringify({ items, heads }));
  mine.querySelector('.gw-sm-tpl[data-i="0"]').click();
  await sleep(60);
  check('選自訂會辦意見 → 填自己的內容、標記會辦組、不自動送出',
    stored.pendingSign.text === '知悉，配合辦理。' && stored.pendingSign.reviewKind === 'co' && stored.pendingSign.autoSend === false && stored.pendingSign.mode === 'review',
    JSON.stringify(stored.pendingSign));
}

async function testEditorReviewMode({ canvasLevel, autoSend, expectSent, caseLabel, meetDone = false, reviewKind = '' }) {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="suggestionText"><textarea name="fieldNote"></textarea></div>
    <div id="listSuggest"><div class="x-list-item">組長意見</div></div>
    <div id="toolActions1">
      <div aria-label="送陳/會"><span class="x-button-label">送陳/會</span></div>
      <div aria-label="決行"><span class="x-button-label">決行</span></div>
      ${meetDone ? '<div aria-label="會畢"><span class="x-button-label">會畢</span></div>' : ''}
    </div>
    <div id="canvas">
      <div id="KDRichTextBlock_2_context">組長原本寫好的擬辦內容</div>
      <div id="決行層級_title">${canvasLevel}</div>
      <div id="檔號">115/1499/1</div>
    </div>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900002&dialogType=1',
  });
  const w = dom.window;
  const d = w.document;
  w.postMessage = (data, origin) => {
    setTimeout(() => {
      w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w }));
    }, 0);
  };
  let sendClicked = false;
  let decisionClicked = false;
  d.querySelector('#toolActions1 [aria-label="送陳/會"] .x-button-label').addEventListener('click', () => { sendClicked = true; });
  d.querySelector('#toolActions1 [aria-label="決行"] .x-button-label').addEventListener('click', () => { decisionClicked = true; });
  let meetDoneClicked = false;
  if (meetDone) {
    const md = d.querySelector('#toolActions1 [aria-label="會畢"]');
    md.addEventListener('click', () => { meetDoneClicked = true; });
  }
  // 確保組長 SVG 擬辦節點沒有被點擊
  let svgTouched = false;
  d.getElementById('KDRichTextBlock_2_context').addEventListener('click', () => { svgTouched = true; });

  const store = {
    pendingSign: {
      docNo: '1159900002',
      ts: Date.now(),
      label: '如擬',
      text: '如擬。',
      autoSend,
      reviewKind,
      source: 'kcg',
      mode: 'review',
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
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));

  for (let i = 0; i < 40; i++) {
    await sleep(100);
    if (store.lastSign) break;
  }

  const noteVal = d.querySelector('textarea[name="fieldNote"]').value;
  const svgVal = d.getElementById('KDRichTextBlock_2_context').textContent;
  check(`主管意見模式（${caseLabel}）：只填 fieldNote、不動組長 SVG 擬辦、絕不按「決行」`,
    !!store.lastSign &&
    store.lastSign.ok === true &&
    noteVal === '如擬。' &&
    svgVal === '組長原本寫好的擬辦內容' &&
    svgTouched === false &&
    decisionClicked === false &&
    meetDoneClicked === false &&
    sendClicked === expectSent &&
    (!meetDone || /會畢/.test(String(store.lastSign.msg || ''))),
    JSON.stringify({ noteVal, svgVal, svgTouched, decisionClicked, sendClicked, meetDoneClicked, lastSign: store.lastSign })
  );
}

// P0-2：無 activeJob 偽造 GW_KCG_TRUSTED_REQ / GW_KCG_PREPARE_ROUTE 拒絕、執行中非法 targetKind 拒絕
async function testSecurityTrustedGate() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="canvas">
      <div id="KDRichTextBlock_2_context"></div>
      <div id="決行層級_title">第二層決行</div>
      <div id="檔號">115/1499/1</div>
    </div>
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
  d.getElementById('KDRichTextBlock_2_context').getBoundingClientRect = () => ({ left: 50, top: 60, width: 100, height: 20 });
  let sendCount = 0;
  const store = {};
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...store }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (obj) => { Object.assign(store, obj); return Promise.resolve(); },
        remove: (k) => { delete store[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: {
      id: 'test-ext-id',
      getManifest: () => ({ version: '1.9.63' }),
      sendMessage(msg, cb) {
        if (msg && msg.type === 'GW_KCG_TRUSTED_INPUT') sendCount++;
        if (typeof cb === 'function') cb({ ok: true });
      },
    },
  };
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);

  const resList = [];
  let realJobId = '';
  w.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'GW_KCG_TRUSTED_RES') resList.push(e.data);
    if (e.data && e.data.type === 'GW_KCG_SIGN') realJobId = e.data.job.jobId;
  });

  // 1) 無 activeJob 偽造 GW_KCG_TRUSTED_REQ 與 GW_KCG_PREPARE_ROUTE（沒有工作編號：不回應、不動作）
  w.postMessage({ type: 'GW_KCG_TRUSTED_REQ', reqId: 'forge1', targetKind: 'draftCanvas', action: 'type', payload: { x: 10, y: 10, text: 'hacked' } }, w.location.origin);
  w.postMessage({ type: 'GW_KCG_PREPARE_ROUTE', hint: { docNo: '1159900001', label: 'hacked' } }, w.location.origin);
  await sleep(50);
  check('P0-2：無 activeJob 時偽造 GW_KCG_TRUSTED_REQ 與 GW_KCG_PREPARE_ROUTE 皆被拒絕且不觸發 debugger',
    !resList.some((r) => r.reqId === 'forge1' && r.ok) && sendCount === 0 && !store.kcgRoutingHint,
    JSON.stringify({ resList, sendCount, hasHint: !!store.kcgRoutingHint })
  );

  // 2) activeJob 執行中送出非法 targetKind（如 decisionSubmit）
  const hostShadow = d.getElementById('gw-kcg-sign-host').shadowRoot;
  hostShadow.getElementById('fab').click();
  await sleep(20);
  const firstTpl = hostShadow.querySelector('#tpl-box .tpl');
  firstTpl.click();
  await sleep(30);
  // 工作編號是隨機的；這裡從派出去的 GW_KCG_SIGN 取得（模擬最壞情況：頁面程式偷看到了編號），白名單仍要擋
  check('工作編號是隨機的 kcgjob_<hex>', /^kcgjob_[0-9a-f]{24}$/.test(realJobId), realJobId);
  w.postMessage({ type: 'GW_KCG_TRUSTED_REQ', reqId: 'badKind', targetKind: 'decisionSubmit', action: 'click', jobId: realJobId }, w.location.origin);
  w.postMessage({ type: 'GW_KCG_TRUSTED_REQ', reqId: 'noJob', targetKind: 'draftCanvas', action: 'type' }, w.location.origin);
  await sleep(50);
  check('執行中但沒帶工作編號的模擬輸入請求不回應、不送出',
    !resList.some((r) => r.reqId === 'noJob') && sendCount === 0, JSON.stringify({ resList, sendCount }));
  w.postMessage({ type: 'GW_KCG_SIGN_DONE', jobId: realJobId, ok: true, sent: false, msg: 'done' }, w.location.origin);
  await sleep(30);
  check('P0-2：activeJob 執行中送出非白名單 targetKind 被拒絕且不送出 GW_KCG_TRUSTED_INPUT',
    resList.some((r) => r.reqId === 'badKind' && r.ok === false) && sendCount === 0,
    JSON.stringify({ resList, sendCount })
  );
}

// P1-1：編輯器空 doSno / 過期清除 / AOSDA062F_s08.jsp 文號不符不套用與三/四層對應
async function testStrictDocNoAndRoutingLevels() {
  // (a) 空 doSno 不執行 pendingSign
  const emptyDom = new JSDOM('<!doctype html><html><body><div id="canvas"><div id="KDRichTextBlock_2_context"></div></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&dialogType=1',
  });
  const ew = emptyDom.window;
  const eStore = { pendingSign: { docNo: '1159900001', ts: Date.now(), label: '文存', text: '文存。', source: 'kcg' } };
  let signDispatched = false;
  ew.addEventListener('message', (e) => { if (e.data && e.data.type === 'GW_KCG_SIGN') signDispatched = true; });
  ew.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...eStore }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (o) => { Object.assign(eStore, o); return Promise.resolve(); },
        remove: (k) => { delete eStore[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
  };
  ew.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  ew.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  ew.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  ew.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);
  check('P1-1：網址無 doSno 時絕不執行 pendingSign', !signDispatched && !!eStore.pendingSign);

  // (b) 過期 pendingSign 立即移除
  const expDom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
  });
  const xw = expDom.window;
  const xStore = { pendingSign: { docNo: '1159900001', ts: Date.now() - 5 * 60 * 1000, label: '文存', text: '文存。', source: 'kcg' } };
  xw.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...xStore }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (o) => { Object.assign(xStore, o); return Promise.resolve(); },
        remove: (k) => { delete xStore[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
  };
  xw.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  xw.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  xw.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  xw.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);
  check('P1-1：過期 pendingSign 立即從 storage 清除且不執行', !xStore.pendingSign);

  // (c) AOSDA062F_s08.jsp 文號不符不套用，且四層決行可正確對應
  const mountRoute = async (pageDocNo, hintLevel) => {
    const rdom = new JSDOM(`<!doctype html><html><body>
      <main><div>公文文號：${pageDocNo}</div><form>
        <select name="oddf09Id"><option value="-1">一層決行</option><option value="-2">二層決行</option><option value="-3">三層決行</option><option value="-4">四層決行</option></select>
      </form></main>
    </body></html>`, { runScripts: 'outside-only', url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s08.jsp' });
    const rw = rdom.window;
    Object.defineProperty(rw.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    const rs = { kcgRoutingHint: { docNo: '1159900001', label: '文存', level: hintLevel, fileClass: '1499', coUnits: [{ unit: '人事室', parent: '' }], ts: Date.now() } };
    rw.chrome = {
      storage: {
        local: {
          get: (k, cb) => { const r = { ...rs }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
          set: (o) => { Object.assign(rs, o); return Promise.resolve(); },
          remove: (k) => { delete rs[k]; return Promise.resolve(); },
        },
        onChanged: { addListener() {} },
      },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
    };
    rw.eval(fs.readFileSync('extension/edition.js', 'utf8'));
    rw.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
    rw.eval(fs.readFileSync('extension/kcg-odis.js', 'utf8'));
    rw.eval(fs.readFileSync('extension/odis.js', 'utf8'));
    await sleep(60);
    return { doc: rw.document, rs };
  };

  const mismatch = await mountRoute('1159900099', '第四層決行');
  check('P1-1：AOSDA062F_s08.jsp 文號不符時不套用 <select> 也不顯示橫幅',
    mismatch.doc.querySelector('select[name="oddf09Id"]').value === '-1' &&
    !mismatch.doc.getElementById('gw-kcg-routing-banner')
  );

  const level4 = await mountRoute('1159900001', '第四層決行');
  const l4Banner = level4.doc.getElementById('gw-kcg-routing-banner');
  check('P1-1 & P1-2：AOSDA062F_s08.jsp 支援第四層決行(-4) 並顯示 coUnits 會辦提醒',
    level4.doc.querySelector('select[name="oddf09Id"]').value === '-4' &&
    !!l4Banner && l4Banner.textContent.includes('流程變更') && l4Banner.textContent.includes('人事室')
  );
}

// P1-2：{活動}/{時間} 替換、殘留攔截 autoSend、coUnits 標示、主管選單過濾變數與會辦範本
async function testTemplateVarsAndReviewFilter() {
  const objJson = JSON.stringify({ id: '990010', doDeptno: '0901', doSno: '1159900010', folderId: '02' }).replace(/"/g, '&quot;');
  const makeListDom = (url, subjectText, isReviewList) => {
    const btnHtml = isReviewList
      ? '<button type="button" class="btn btn-primary">決行</button>'
      : '<button type="button" class="btn btn-primary" onclick="gbActionButtonFireEvent(this.name,{&quot;subActionName&quot;:&quot;送陳/會&quot;})">送陳/會</button>';
    const dom = new JSDOM(`<!doctype html><html><body>
      <div class="panel btnLine nowrap">${btnHtml}</div>
      <table><tbody><tr class="highLight">
        <td data-th="序號">1<input type="hidden" name="gbDocflowObj" value="${objJson}"></td>
        <td data-th="狀態">${isReviewList ? '陳核中' : '承辦中'}</td>
        <td data-th="公文文號"><span id="doSnoSpan">1159900010</span></td>
        <td data-th="主旨摘要"><span id="mainSpan"><p title="${subjectText}">${subjectText}</p></span></td>
      </tr></tbody></table>
    </body></html>`, { runScripts: 'outside-only', pretendToBeVisual: true, url });
    const w = dom.window;
    Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    const stored = {};
    w.chrome = {
      storage: {
        local: {
          get: (k, cb) => { const r = { ...stored }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
          set: (o) => { Object.assign(stored, o); return Promise.resolve(); },
          remove: (k) => { delete stored[k]; return Promise.resolve(); },
        },
        onChanged: { addListener() {} },
      },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
    };
    w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
    w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
    w.GW_APPLY_CONFIG({
      office: '教務處',
      title: '資訊組長',
      classes: [{ cls: '1499', name: '其他', caseNo: '1' }],
      templates: [
        { label: '研習報名', text: '擬報名「{活動}」，時間為{時間}，敬會人事。', level: '第一層決行', coUnits: [{ unit: '人事室', parent: '' }], coMethod: '1' },
        { label: '含未知變數', text: '擬請於{自訂截止}前辦理。', level: '第二層決行' },
        { label: '一般存參', text: '擬存參。', level: '第二層決行' },
        { label: '填報完成', text: '職已於{今日}完成{民國年}年度填報（{今日斜線}）。', level: '第二層決行' },
      ],
    });
    w.eval(fs.readFileSync('extension/kcg-odis.js', 'utf8'));
    w.eval(fs.readFileSync('extension/odis.js', 'utf8'));
    return { w, stored };
  };

  // (a) 簽辦選單替換 {活動}、無日期移除 {時間} 子句、標示 coUnits 並攔截殘留變數 autoSend
  const { w, stored } = makeListDom('https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1442', '檢送「資訊素養研習」簡章一案，請查照。', false);
  await sleep(60);
  w.document.querySelector('.gw-btn.sign').click();
  await sleep(40);
  const menu = w.document.querySelector('.gw-signmenu');
  const tpls = [...menu.querySelectorAll('.gw-sm-tpl')];
  check('P1-2：簽辦選單有會辦對象時提示「自動送陳/會時會排好流程，請核對」',
    tpls[0].textContent.includes('自動送陳/會時會排好流程，請核對'),
    tpls[0].textContent
  );
  tpls[0].click();
  await sleep(50);
  check('P1-2：替換 {活動} 並移除無日期之 {時間} 子句，且保留 coUnits 與會辦方式（順會）',
    stored.pendingSign &&
    stored.pendingSign.text === '擬報名「資訊素養研習」，敬會人事。' &&
    Array.isArray(stored.pendingSign.coUnits) && stored.pendingSign.coUnits.length === 1 &&
    stored.pendingSign.coMethod === '1',
    JSON.stringify(stored.pendingSign)
  );

  // 重新點開選單選「含未知變數」→ autoSend 須被強制設為 false
  w.document.querySelector('.gw-btn.sign').click();
  await sleep(40);
  w.document.querySelectorAll('.gw-signmenu .gw-sm-tpl')[1].click();
  await sleep(50);
  check('P1-2：範本仍殘留未知變數 {...} 時強制 autoSend=false 防止未補填誤送',
    stored.pendingSign && stored.pendingSign.autoSend === false && stored.pendingSign.hasUnresolvedPlaceholder === true,
    JSON.stringify(stored.pendingSign)
  );

  // 日期變數：清單上就換成今天的民國日期，不算未替換變數，自動送陳/會照常
  w.document.querySelector('.gw-btn.sign').click();
  await sleep(40);
  w.document.querySelectorAll('.gw-signmenu .gw-sm-tpl')[3].click();
  await sleep(50);
  {
    const now = new Date();
    const y = now.getFullYear() - 1911;
    const mm = now.getMonth() + 1;
    const dd = now.getDate();
    const want = `職已於${y}年${mm}月${dd}日完成${y}年度填報（${y}/${String(mm).padStart(2, '0')}/${String(dd).padStart(2, '0')}）。`;
    check('清單選範本：{今日}{民國年}{今日斜線} 換成今天的民國日期，不算未替換變數',
      stored.pendingSign && stored.pendingSign.text === want && stored.pendingSign.hasUnresolvedPlaceholder === false,
      JSON.stringify({ want, got: stored.pendingSign }));
  }

  // (b) 主管意見選單過濾含變數或 coUnits 的承辦人範本
  const rev = makeListDom('https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1453', '陳核測試', true);
  await sleep(60);
  rev.w.document.querySelector('.gw-btn.sign.review').click();
  await sleep(40);
  const revMenuTxt = rev.w.document.querySelector('.gw-signmenu').textContent;
  check('P1-2：主管核稿選單過濾含變數與會辦對象之承辦範本並保留純文字範本',
    !revMenuTxt.includes('研習報名') && !revMenuTxt.includes('含未知變數') && revMenuTxt.includes('一般存參'),
    revMenuTxt
  );
}

// P2-1：全文比對（前 6 字相同後半段不同不誤判）與送陳/會後可見 .x-msgbox 錯誤攔截
async function testFullTextMatchAndSendErrorBox() {
  // (a) 前 6 字相同但後半段不同
  {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="toolActions1"><div aria-label="送陳/會"><span class="x-button-label">送陳/會</span></div></div>
      <div id="canvas">
        <div id="KDRichTextBlock_2_context"></div>
        <div id="決行層級_title">第二層決行</div>
        <div id="檔號">115/1499/1</div>
      </div>
    </body></html>`, {
      runScripts: 'outside-only',
      url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
    });
    const w = dom.window;
    const d = w.document;
    w.postMessage = (data, origin) => setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w })), 0);
    // 刻意只寫入前 6 字
    d.execCommand = (cmd) => {
      if (cmd === 'insertText') d.getElementById('KDRichTextBlock_2_context').textContent = '擬於一一五年';
      return true;
    };
    let sentClicked = false;
    d.querySelector('#toolActions1 [aria-label="送陳/會"] .x-button-label').addEventListener('click', () => { sentClicked = true; });
    const store = { pendingSign: { docNo: '1159900001', ts: Date.now(), label: '長文', text: '擬於一一五年十二月辦理研習。', level: '第二層決行', fileClass: '1499', caseNo: '1', autoSend: true, source: 'kcg' } };
    w.chrome = {
      storage: {
        local: {
          get: (k, cb) => { const r = { ...store }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
          set: (o) => { Object.assign(store, o); return Promise.resolve(); },
          remove: (k) => { delete store[k]; return Promise.resolve(); },
        },
        onChanged: { addListener() {} },
      },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
    };
    w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
    w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
    for (let i = 0; i < 120; i++) { await sleep(80); if (store.lastSign) break; }
    check('P2-1：前 6 字相同但後半段不同時，不誤判寫入成功且不按送陳/會',
      !!store.lastSign && store.lastSign.ok === false && sentClicked === false,
      JSON.stringify({ lastSign: store.lastSign, sentClicked })
    );
  }

  // (b) 點擊「送陳/會」後出現可見 .x-msgbox 錯誤視窗 → 回報失敗 ok:false, sent:false
  {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="toolActions1"><div aria-label="送陳/會"><span class="x-button-label">送陳/會</span></div></div>
      <div id="canvas">
        <div id="KDRichTextBlock_2_context"></div>
        <div id="決行層級_title">第二層決行</div>
        <div id="檔號">115/1499/1</div>
      </div>
    </body></html>`, {
      runScripts: 'outside-only',
      url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
    });
    const w = dom.window;
    const d = w.document;
    w.postMessage = (data, origin) => setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w })), 0);
    d.execCommand = (cmd, ui, val) => {
      if (cmd === 'insertText') d.getElementById('KDRichTextBlock_2_context').textContent = val;
      return true;
    };
    d.querySelector('#toolActions1 [aria-label="送陳/會"] .x-button-label').addEventListener('click', () => {
      const box = d.createElement('div');
      box.className = 'x-msgbox';
      box.dataset.gwVisibleMock = '1';
      box.textContent = '擬辦內容不可空白！';
      d.body.appendChild(box);
    });
    const store = { pendingSign: { docNo: '1159900001', ts: Date.now(), label: '文存', text: '文存。', level: '第二層決行', fileClass: '1499', caseNo: '1', autoSend: true, source: 'kcg' } };
    w.chrome = {
      storage: {
        local: {
          get: (k, cb) => { const r = { ...store }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
          set: (o) => { Object.assign(store, o); return Promise.resolve(); },
          remove: (k) => { delete store[k]; return Promise.resolve(); },
        },
        onChanged: { addListener() {} },
      },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
    };
    w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
    w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
    for (let i = 0; i < 40; i++) { await sleep(80); if (store.lastSign) break; }
    check('P2-1：送陳/會後出現 .x-msgbox 錯誤彈窗時回報 ok:false, sent:false',
      !!store.lastSign && store.lastSign.ok === false && store.lastSign.sent === false && store.lastSign.msg.includes('送陳/會失敗'),
      JSON.stringify(store.lastSign)
    );
  }
}

// 阿凱老師第 3 點：公文已有 #listSuggest 簽核意見且 fieldNote 可輸入，但清單明確指定 mode: 'sign' 時絕不誤切進核稿模式
async function testExplicitSignModeWithSuggestAndFieldNote() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="suggestionText"><textarea name="fieldNote"></textarea></div>
    <div id="listSuggest"><div class="x-list-item">前次簽核意見紀錄</div></div>
    <div id="toolActions1"><div aria-label="送陳/會"><span class="x-button-label">送陳/會</span></div></div>
    <div id="canvas">
      <div id="KDRichTextBlock_2_context"></div>
      <div id="決行層級_title"></div>
      <div id="檔號"></div>
    </div>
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
  d.execCommand = (cmd, ui, val) => {
    if (cmd === 'insertText') {
      const node = d.getElementById('KDRichTextBlock_2_context');
      if (node) { node.textContent = val; filledText = val; }
      return true;
    }
    return true;
  };

  d.getElementById('決行層級_title').addEventListener('click', () => {
    const m = d.createElement('div');
    m.id = 'ext-FormDraftTopMark-1';
    m.innerHTML = `<div id="ext-selectfield-1"><div class="x-field-mask"></div></div><div class="x-button"><span class="x-button-label">確定</span></div>`;
    d.body.appendChild(m);
    m.querySelector('.x-field-mask').addEventListener('click', () => {
      const p = d.createElement('div');
      p.className = 'x-panel x-floating';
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

  d.getElementById('檔號').addEventListener('click', () => {
    const fm = d.createElement('div');
    fm.id = 'FormFileYear';
    fm.innerHTML = `<div id="txtKindno"><input name="分類號"></div><input name="案次號" value="1"><input name="保存年限" value="" readonly><div class="x-button"><span class="x-button-label">確定</span></div>`;
    d.body.appendChild(fm);
    const kindInp = fm.querySelector('input[name="分類號"]');
    const yearsInp = fm.querySelector('input[name="保存年限"]');
    kindInp.addEventListener('blur', () => {
      if (kindInp.value === '1499') {
        chosenClass = '1499';
        yearsInp.value = '1';
      }
    });
    const okBtn = [...fm.querySelectorAll('.x-button-label')].find((el) => el.textContent === '確定');
    okBtn.addEventListener('click', () => {
      d.getElementById('檔號').textContent = `115/${chosenClass}/1`;
      fm.remove();
    });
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
      autoSend: false,
      source: 'kcg',
      mode: 'sign',
    },
  };
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...store }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (o) => { Object.assign(store, o); return Promise.resolve(); },
        remove: (k) => { delete store[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
  };

  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));

  for (let i = 0; i < 40; i++) {
    await sleep(100);
    if (store.lastSign) break;
  }

  const noteVal = d.querySelector('textarea[name="fieldNote"]').value;
  check('明確指定 mode=sign 時，即使已有 #listSuggest 且 fieldNote 可輸入仍執行 runSign 而不切進 runReview',
    !!store.lastSign &&
    store.lastSign.ok === true &&
    filledText === '文存。' &&
    chosenLevel === '第二層決行' &&
    chosenClass === '1499' &&
    d.getElementById('檔號').textContent === '115/1499/1' &&
    noteVal === '',
    JSON.stringify({ filledText, chosenLevel, chosenClass, docFile: d.getElementById('檔號').textContent, noteVal, lastSign: store.lastSign })
  );
}

// 真實點擊座標被其他元素（如「決行」）蓋住時拒絕；同時連點兩個範本只會派出一件工作
async function testTrustedCoveredAndReentry() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="canvas"><div id="KDRichTextBlock_2_context"></div></div>
    <div class="x-button" id="decideBtn"><span class="x-button-label">決行</span></div>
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
  d.getElementById('KDRichTextBlock_2_context').getBoundingClientRect = () => ({ left: 50, top: 60, width: 100, height: 20 });
  d.elementFromPoint = () => d.querySelector('#decideBtn .x-button-label');
  let sendCount = 0;
  const store = {};
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...store }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (obj) => { Object.assign(store, obj); return Promise.resolve(); },
        remove: (k) => { delete store[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: {
      id: 'test-ext-id',
      getManifest: () => ({ version: '1.9.66' }),
      sendMessage(msg, cb) {
        if (msg && msg.type === 'GW_KCG_TRUSTED_INPUT') sendCount++;
        if (typeof cb === 'function') cb({ ok: true });
      },
    },
  };
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);
  const resList = [];
  let signCount = 0;
  let realJobId = '';
  w.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'GW_KCG_TRUSTED_RES') resList.push(e.data);
    if (e.data && e.data.type === 'GW_KCG_SIGN') { signCount++; realJobId = e.data.job.jobId; }
  });
  const hostShadow = d.getElementById('gw-kcg-sign-host').shadowRoot;
  hostShadow.getElementById('fab').click();
  await sleep(20);
  hostShadow.querySelector('#tpl-box .tpl').click();
  await sleep(20);
  hostShadow.getElementById('fab').click();
  await sleep(20);
  hostShadow.querySelector('#tpl-box .tpl').click();
  await sleep(30);
  w.postMessage({ type: 'GW_KCG_TRUSTED_REQ', reqId: 'covered', targetKind: 'draftCanvas', action: 'type', jobId: realJobId }, w.location.origin);
  await sleep(50);
  check('真實點擊座標被「決行」蓋住時拒絕，且不送出 GW_KCG_TRUSTED_INPUT',
    resList.some((r) => r.reqId === 'covered' && r.ok === false) && sendCount === 0,
    JSON.stringify({ resList, sendCount })
  );
  check('工作執行中再點範本不會派出第二件 GW_KCG_SIGN',
    signCount === 1,
    JSON.stringify({ signCount })
  );
}

// ISOLATED 逾時送出 GW_KCG_CANCEL 後，MAIN 絕不再自動按「送陳/會」
async function testCancelStopsAutoSend() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="toolActions1"><div aria-label="送陳/會"><span class="x-button-label">送陳/會</span></div></div>
    <div id="canvas">
      <div id="KDRichTextBlock_2_context">網路公告周知。</div>
      <div id="決行層級_title">第二層決行</div>
      <div id="檔號">115/1499/1</div>
    </div>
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
  let sentClicked = false;
  d.querySelector('#toolActions1 [aria-label="送陳/會"] .x-button-label').addEventListener('click', () => { sentClicked = true; });
  let done = null;
  w.addEventListener('message', (e) => {
    if (!e.data) return;
    if (e.data.type === 'GW_KCG_TRUSTED_REQ') w.postMessage({ type: 'GW_KCG_TRUSTED_RES', reqId: e.data.reqId, ok: false }, w.location.origin);
    if (e.data.type === 'GW_KCG_SIGN_DONE') done = e.data;
  });
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  const job = { jobId: 'kcgjob_00000000000000000000ca01', docNo: '1159900001', label: '網路公告周知', text: '網路公告周知。', level: '第二層決行', fileClass: '1499', caseNo: '1', autoSend: true, mode: 'sign' };
  w.postMessage({ type: 'GW_KCG_SIGN', job }, w.location.origin);
  w.postMessage({ type: 'GW_KCG_CANCEL', jobId: 'kcgjob_00000000000000000000ca01' }, w.location.origin);
  for (let i = 0; i < 60 && !done; i++) await sleep(100);
  check('逾時取消後 MAIN 回報失敗且絕不按「送陳/會」',
    !!done && done.ok === false && done.jobId === 'kcgjob_00000000000000000000ca01' && sentClicked === false,
    JSON.stringify({ done, sentClicked })
  );
}

// 覆蓋確認停留太久才按「確定」：當作不要覆蓋（擬辦與「我的意見」都一樣），完全不動手填
async function testLateOverwriteConfirm() {
  for (const mode of ['sign', 'review']) {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="toolActions1"></div>
      <div id="suggestionText"><textarea name="fieldNote">舊的意見</textarea></div>
      <div id="canvas"><div id="KDRichTextBlock_2_context">舊的擬辦</div><div id="決行層級_title">第二層決行</div><div id="檔號">115/1499/1</div></div>
    </body></html>`, { runScripts: 'outside-only', url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001' });
    const w = dom.window;
    w.postMessage = (data) => {
      setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { data, origin: w.location.origin, source: w })), 0);
    };
    const jobId = 'kcgjob_00000000000000000000de01';
    let asked = 0;
    let trusted = 0;
    let done = null;
    // 按「確定」時，這件工作的期限已經過了
    const job = { jobId, docNo: '1159900001', label: '測試', text: '新的內容', expectBlocks: ['新的內容'], level: '第二層決行', autoSend: true, confirmOverwrite: true, mode, deadline: Date.now() - 1 };
    w.confirm = () => { asked++; return true; };
    w.addEventListener('message', (e) => {
      if (e.data.type === 'GW_KCG_TRUSTED_REQ') trusted++;
      if (e.data.type === 'GW_KCG_SIGN_DONE') done = e.data;
    });
    w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
    w.postMessage({ type: 'GW_KCG_SIGN', job });
    for (let i = 0; i < 60 && !done; i++) await sleep(100);
    const kept = w.document.getElementById('KDRichTextBlock_2_context').textContent === '舊的擬辦'
      && w.document.querySelector('textarea').value === '舊的意見';
    check(`覆蓋確認逾時才按確定：當作不要覆蓋（${mode}）`,
      asked === 1 && trusted === 0 && kept && !!done && done.ok === false && done.sent === false && /當作不要覆蓋/.test(done.msg),
      JSON.stringify({ asked, trusted, kept, done }));
  }
}

// 同一個 Chrome 裝了兩份擴充功能：只能有一個「✍ 簽辦範本」，別份工作的模擬輸入請求不回應；
// 編輯器範本的 {活動}{時間} 從「來文」PDF 文字層帶入（全虛構來文）
async function testDuplicateInstallAndTemplateVars() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="canvas"><div id="KDRichTextBlock_2_context"></div></div>
    <iframe class="kd-pdf-frame"></iframe>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
  });
  const w = dom.window;
  const d = w.document;
  const pdfDoc = d.querySelector('iframe.kd-pdf-frame').contentDocument;
  pdfDoc.body.innerHTML = '<div class="textLayer">'
    + ['第 1 頁，共 1 頁', '主旨：檢送本局辦理「115年度虛構資訊研習」實施計畫，請查', '照。', '說明：', '.', '一、研習時間：115年12月10日(星期四)下午1時30分至4時30分。', '二、研習地點：虛構國小電腦教室。']
      .map((l) => `<span>${l}</span><br>`).join('') + '</div>';
  // jsdom 沒有排版，innerText 不會依 <br> 換行；用 textContent 模擬檢視器文字層每行換行的樣子
  for (const tl of pdfDoc.querySelectorAll('.textLayer')) {
    Object.defineProperty(tl, 'innerText', { get: () => [...tl.querySelectorAll('span')].map((x) => x.textContent).join('\n') });
  }
  w.postMessage = (data, origin) => {
    setTimeout(() => {
      w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w }));
    }, 0);
  };
  const store = {};
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...store }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (obj) => { Object.assign(store, obj); return Promise.resolve(); },
        remove: (k) => { delete store[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.66' }), sendMessage(msg, cb) { if (typeof cb === 'function') cb({ ok: true }); } },
  };
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.GW_SIGN_TEMPLATES = [{ label: '出差研習', text: '擬：\n1.職將報名參加「{活動}」，會議時間為{時間}，已完成線上報名登記', level: '第二層決行' }];
  w.eval(fs.readFileSync('extension/kcg-incoming.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  // 第二份擴充功能：各自的 ISOLATED world 旗標是分開的，但 DOM 共用
  w.__gwKcgEditor = false;
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);
  check('裝了兩份時只出現一個「✍ 簽辦範本」並顯示重複安裝提醒',
    d.querySelectorAll('#gw-kcg-sign-host').length === 1 && !!d.getElementById('gw-kcg-dup-warn'),
    JSON.stringify({ hosts: d.querySelectorAll('#gw-kcg-sign-host').length, warn: !!d.getElementById('gw-kcg-dup-warn') })
  );

  const signs = [];
  const resList = [];
  w.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'GW_KCG_SIGN') signs.push(e.data.job);
    if (e.data && e.data.type === 'GW_KCG_TRUSTED_RES') resList.push(e.data);
  });
  const sh = d.getElementById('gw-kcg-sign-host').shadowRoot;
  sh.getElementById('fab').click();
  await sleep(20);
  const btn = [...sh.querySelectorAll('#tpl-box .tpl')].find((b) => b.textContent.startsWith('出差研習'));
  btn.click();
  for (let i = 0; i < 50 && !signs.length; i++) await sleep(20);
  const job = signs[0] || {};
  check('編輯器範本的 {活動}{時間} 從來文 PDF 文字層帶入',
    job.text === '擬：\n1.職將報名參加「115年度虛構資訊研習」，會議時間為115年12月10日（星期四）下午1時30分至4時30分，已完成線上報名登記'
      && job.hasUnresolvedPlaceholder === false,
    JSON.stringify(job)
  );
  // 日期變數：固定日期驗算格式，單位數月日補零只用在斜線寫法
  {
    const I = w.GW_KCG_INCOMING;
    const t = '職已於{今日}完成{民國年}年度填報（{今日斜線}）';
    const a = I.fillDates(t, new Date(2026, 11, 26));
    const b = I.fillDates(t, new Date(2027, 0, 5));
    const c = I.fill('「{活動}」於{今日}報名', { name: '虛構研習', time: '' }, new Date(2026, 11, 26));
    check('高雄編輯器的 {今日}{民國年}{今日斜線} 依原專案寫法換成民國日期',
      a === '職已於115年12月26日完成115年度填報（115/12/26）' && b === '職已於116年1月5日完成116年度填報（116/01/05）'
        && c === '「虛構研習」於115年12月26日報名' && !I.hasVars('{今日}{民國年}'),
      JSON.stringify({ a, b, c }));
  }
  w.postMessage({ type: 'GW_KCG_TRUSTED_REQ', reqId: 'otherJob', targetKind: 'draftCanvas', action: 'type', jobId: 'job_of_other_copy' }, w.location.origin);
  await sleep(50);
  check('別份擴充功能的工作（jobId 不符）送來的模擬輸入請求不回應',
    !resList.some((r) => r.reqId === 'otherJob'),
    JSON.stringify(resList)
  );
}

// 畫面停在「簽」時：先切到「來文」讀 PDF 文字層帶入變數、再切回「簽」；
// MAIN 寫入畫布時，編輯器延遲重繪並換掉 SVG 文字元素也要判斷為寫入成功（全虛構來文）
async function testIncomingSwitchAndDelayedCanvas() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="segDocSelector">
      <div class="x-button" id="segIn"><span class="x-button-label">來文</span></div>
      <div class="x-button x-button-pressed" id="segSign"><span class="x-button-label">簽(1)</span></div>
    </div>
    <div id="canvas"><div id="KDRichTextBlock_2_context"></div></div>
    <iframe class="kd-pdf-frame"></iframe>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
  });
  const w = dom.window;
  const d = w.document;
  const pdfDoc = d.querySelector('iframe.kd-pdf-frame').contentDocument;
  const taps = [];
  d.querySelector('#segIn .x-button-label').addEventListener('click', () => {
    taps.push('來文');
    setTimeout(() => {
      pdfDoc.body.innerHTML = '<div class="textLayer"></div>';
      const tl = pdfDoc.querySelector('.textLayer');
      const lines = ['主旨：檢送虛構國中辦理115學年度1月「虛構領域」教師研習，請查照。', '說明：', '一、研習時間：116年1月25日(一)9時00分至12時30分', '二、研習地點：虛構國中電腦教室'];
      Object.defineProperty(tl, 'innerText', { get: () => lines.join('\n') });
    }, 150);
  });
  d.querySelector('#segSign .x-button-label').addEventListener('click', () => taps.push('簽'));
  w.postMessage = (data, origin) => {
    setTimeout(() => {
      w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w }));
    }, 0);
  };
  const store = {};
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = { ...store }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: (obj) => { Object.assign(store, obj); return Promise.resolve(); },
        remove: (k) => { delete store[k]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.66' }), sendMessage(msg, cb) { if (typeof cb === 'function') cb({ ok: true }); } },
  };
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.GW_SIGN_TEMPLATES = [{ label: '出差研習', text: '擬：\n1.職將報名參加「{活動}」，會議時間為{時間}', level: '第二層決行' }];
  w.eval(fs.readFileSync('extension/kcg-incoming.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);
  const signs = [];
  w.addEventListener('message', (e) => { if (e.data && e.data.type === 'GW_KCG_SIGN') signs.push(e.data.job); });
  const sh = d.getElementById('gw-kcg-sign-host').shadowRoot;
  sh.getElementById('fab').click();
  await sleep(20);
  [...sh.querySelectorAll('#tpl-box .tpl')].find((b) => b.textContent.startsWith('出差研習')).click();
  for (let i = 0; i < 40 && !signs.length; i++) await sleep(100);
  const job = signs[0] || {};
  check('畫面停在「簽」時先切到「來文」讀取變數、讀完切回「簽」',
    job.text === '擬：\n1.職將報名參加「115學年度1月「虛構領域」教師研習」，會議時間為116年1月25日（一）9時00分至12時30分'
      && taps.join(',') === '來文,簽',
    JSON.stringify({ text: job.text, taps })
  );

  // MAIN：模擬輸入回報成功後 0.8 秒，編輯器才把整個 SVG 文字元素換成新的
  const dom2 = new JSDOM(`<!doctype html><html><body>
    <div id="canvas">
      <div id="KDRichTextBlock_2_context"></div>
      <div id="決行層級_title">第二層決行</div>
      <div id="檔號">115/1499/1</div>
    </div>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
  });
  const w2 = dom2.window;
  const d2 = w2.document;
  w2.postMessage = (data, origin) => {
    setTimeout(() => {
      w2.dispatchEvent(new w2.MessageEvent('message', { data, origin: origin || w2.location.origin, source: w2 }));
    }, 0);
  };
  let done = null;
  w2.addEventListener('message', (e) => {
    if (!e.data) return;
    if (e.data.type === 'GW_KCG_TRUSTED_REQ') {
      w2.postMessage({ type: 'GW_KCG_TRUSTED_RES', reqId: e.data.reqId, ok: true }, w2.location.origin);
      if (e.data.targetKind === 'draftCanvas') {
        setTimeout(() => {
          const old = d2.getElementById('KDRichTextBlock_2_context');
          const fresh = d2.createElement('div');
          fresh.id = 'KDRichTextBlock_2_context';
          fresh.textContent = '網路公告周知。';
          old.replaceWith(fresh);
        }, 800);
      }
    }
    if (e.data.type === 'GW_KCG_SIGN_DONE') done = e.data;
  });
  w2.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  w2.postMessage({ type: 'GW_KCG_SIGN', job: { jobId: 'kcgjob_00000000000000000000de01', docNo: '1159900001', label: '網路公告周知', text: '網路公告周知。', level: '第二層決行', fileClass: '1499', caseNo: '1', autoSend: false, mode: 'sign' } }, w2.location.origin);
  for (let i = 0; i < 150 && !done; i++) await sleep(100);
  check('畫布延遲重繪並換掉文字元素時仍判斷為寫入成功（不誤報「未能寫入畫布」）',
    !!done && done.ok === true && !/未能寫入畫布/.test(done.msg || ''),
    JSON.stringify(done)
  );
}

// 陳會流程清單頁：依範本會辦對象自動在「流程變更」裡排會辦（一位順會、多位分會、第一層決行最後陳校長）並按「儲存」；
// 找不到對象時關閉視窗不動流程；絕不按「送出」（模擬公文系統的流程設計視窗函式，姓名皆虛構）
async function testRoutingAutoCoFlow() {
  async function run({ level, coUnits, withPrincipal = false, mode = 'sign', noPersonnel = false, vagueGuidance = false, extraBase = [], coMethod, stayCurrent = false }) {
    const dom = new JSDOM(`<!doctype html><html><body>
      <main><div>公文文號：1159900001</div><form name="form1">
        <select name="oddf09Id"><option value="-1">一層決行</option><option value="-2" selected>二層決行</option></select>
        <input type="hidden" name="workFlowXml" value="<陳核流程>預設</陳核流程>">
        <button type="button" id="doOpenWorkFlow">流程變更</button>
        <button type="submit" id="updateSubmit">送出</button>
      </form></main>
    </body></html>`, { runScripts: 'outside-only', url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s08.jsp' });
    const w = dom.window;
    const d = w.document;
    Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    w.postMessage = (data, origin) => {
      setTimeout(() => { w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w })); }, 0);
    };
    const log = [];
    d.getElementById('updateSubmit').addEventListener('click', (e) => { e.preventDefault(); log.push('送出'); });
    // 模擬 workFlow.js：全域 _flowArrays/_flowObjs/_flowCurrent 與 addJsonToFlow（分會連續成一組，接在組尾）
    w.eval(`
      var _flowArrays = [], _flowObjs = [], _flowCurrent = null;
      function _rebuild() { _flowObjs = _flowArrays.map(function (f) { return { f: f, setCurrent: function () { _flowCurrent = this; } }; }); }
      function addJsonToFlow(o) {
        var idx = _flowObjs.indexOf(_flowCurrent);
        var c = _flowArrays[idx];
        if (c.nodeType === '2' && c.nodeMethod === '2') {
          while (idx + 1 < _flowArrays.length && _flowArrays[idx + 1].nodeType === '2' && _flowArrays[idx + 1].nodeMethod === '2') idx++;
        }
        var keep = _flowArrays[_flowObjs.indexOf(_flowCurrent)];
        _flowArrays.splice(idx + 1, 0, o);
        _rebuild();
        // stayCurrent：模擬設計視窗加入後不移動「目前位置」（正式系統行為未確認，兩種都要排對）
        _flowCurrent = ${stayCurrent ? 'true' : 'false'} ? _flowObjs[_flowArrays.indexOf(keep)] : _flowObjs[idx + 1];
      }
      function getXmlData() {
        return '<陳核流程>' + _flowArrays.map(function (f) { return '<收件者 JobType="' + f.jobType + '"  JobNo="' + f.jobNo + '" JobName="' + f.jobName + '" NodeType="' + f.nodeType + '" NodeMethod="' + f.nodeMethod + '" />'; }).join('') + '</陳核流程>';
      }
      var _depts = { '1': [['校長室', 'D01']], '2': [['教務處', 'D02'], ['學務處', 'D03'], ['總務處', 'D04'], ['輔導室', 'D05'], ['人事室', 'D06'], ['幼兒園', 'D07'], ['教師會', 'D08']] };
      if (${noPersonnel ? 'true' : 'false'}) _depts['2'] = _depts['2'].filter(function (x) { return x[0] !== '人事室'; });
      var _members = {
        'D01': [{ empName: '王校長', jobName: '校長', jobNo: 'P01', roleName: '核稿主管' }],
        'D03': [{ empName: '陳乙', jobName: '生教組長', jobNo: 'S02', roleName: '承辦人' }, { empName: '林甲', jobName: '學務主任', jobNo: 'S01', roleName: '基層主管' }],
        'D04': [{ empName: '張丙', jobName: '總務主任', jobNo: 'G01', roleName: '基層主管' }, { empName: '鄭庚', jobName: '幹事', jobNo: 'G02', roleName: '承辦人' }],
        'D05': ${vagueGuidance ? "[{ empName: '李丁', jobName: '輔導組長', jobNo: 'C01', roleName: '基層主管' }, { empName: '趙癸', jobName: '特教組長', jobNo: 'C02', roleName: '基層主管' }]" : "[{ empName: '李丁', jobName: '輔導主任', jobNo: 'C01', roleName: '基層主管' }]"},
        'D06': [{ empName: '吳戊', jobName: '人事主任', jobNo: 'H01', roleName: '基層主管' }, { empName: '吳戊', jobName: '人事主任', jobNo: 'H01', roleName: '基層主管' }],
        'D02': [{ empName: '周己', jobName: '教務主任', jobNo: 'A01', roleName: '基層主管' }],
        'D08': [{ empName: '鄧子', jobName: '教師會長', jobNo: 'U01', roleName: '承辦人' }],
        'D07': [{ empName: '何辛', jobName: '教保員', jobNo: 'K02', roleName: '承辦人' }, { empName: '許壬', jobName: '教保員兼幼兒園主任', jobNo: 'K01', roleName: '基層主管' }],
      };
      function loadDepartment(kind) {
        return JSON.stringify([{ depName: '虛構國小', depNo: 'D00', isLink: false, jobType: '單位', children: _depts[kind].map(function (x, i) { return { depName: x[0], depNo: x[1], id: String(i + 1), isLink: true, jobType: '單位', jobNo: '*' + x[1] + '08', jobName: x[0], empName: x[0], children: [] }; }) }]);
      }
      function loadMember(node) {
        var dep = node.original;
        return (_members[dep.depNo] || []).map(function (m) { return Object.assign({ depNo: dep.depNo, depName: dep.depName }, m); });
      }
    `);
    const base = [
      { jobType: '人員', jobNo: 'T01', jobName: '資訊組長', empName: '承辦', nodeType: '1', nodeMethod: '1', flag: '目前' },
      { jobType: '人員', jobNo: 'A01', jobName: '教務主任', empName: '周己', nodeType: '1', nodeMethod: '1' },
    ];
    base.push(...extraBase);
    if (withPrincipal) base.push({ jobType: '人員', jobNo: 'P01', jobName: '校長', empName: '王校長', nodeType: '1', nodeMethod: '1' });
    d.getElementById('doOpenWorkFlow').addEventListener('click', () => {
      log.push('流程變更');
      setTimeout(() => {
        w._flowArrays = base.map((x) => ({ ...x }));
        w._rebuild();
        w._flowCurrent = w._flowObjs[0];
        const win = d.createElement('div');
        win.id = 'workflowWindow';
        win.innerHTML = '<div class="popup-workflow"><button type="button" class="btn-close">close</button><div id="workflow-body"><button name="doCommit">儲存</button></div></div>';
        d.body.appendChild(win);
        win.querySelector('button[name="doCommit"]').addEventListener('click', () => {
          log.push('儲存');
          d.querySelector('input[name="workFlowXml"]').value = w.getXmlData();
          win.remove();
        });
        win.querySelector('.btn-close').addEventListener('click', () => { log.push('關閉'); win.remove(); });
      }, 100);
    });
    const store = { kcgRoutingHint: { docNo: '1159900001', label: '研習', level, fileClass: '1499', coUnits, mode, ts: Date.now(), ...(coMethod ? { coMethod } : {}) } };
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
    w.eval(fs.readFileSync('extension/kcg-co-units.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-flow-main.js', 'utf8'));
    w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
    w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-odis.js', 'utf8'));
    w.eval(fs.readFileSync('extension/odis.js', 'utf8'));
    for (let i = 0; i < 80 && !d.getElementById('gw-kcg-routing-banner'); i++) await sleep(100);
    const xml = d.querySelector('input[name="workFlowXml"]').value;
    const nodes = [...xml.matchAll(/JobName="([^"]*)" NodeType="(\d)" NodeMethod="(\d)"/g)].map((m) => `${m[1]}:${m[2]}${m[3]}`);
    const warns = [...d.querySelectorAll('.gw-kcg-flow-warn')].map((x) => x.textContent);
    return { log, banner: (d.getElementById('gw-kcg-routing-banner') || {}).textContent || '', xml, nodes, warns };
  }
  const a = await run({ level: '第一層決行', coUnits: [{ unit: '人事主任', parent: '人事室' }] });
  check('自動排流程：只會辦人事主任時用順會並在最後陳校長，按「儲存」但不按「送出」',
    a.log.join(',') === '流程變更,儲存' && a.nodes.join('>') === '資訊組長:11>教務主任:11>人事主任:21>校長:11' &&
      a.banner.includes('已自動排好會辦流程：人事主任') && !a.banner.includes('會辦提醒'),
    JSON.stringify(a)
  );
  const b = await run({ level: '第二層決行', coUnits: [{ unit: '學務處', parent: '' }, { unit: '總務處', parent: '' }, { unit: '輔導處', parent: '' }] });
  check('自動排流程：文會多個處室時選各處主任並用「分會」，二層決行不加校長',
    b.log.join(',') === '流程變更,儲存' && b.nodes.join('>') === '資訊組長:11>教務主任:11>學務主任:22>總務主任:22>輔導主任:22' && b.banner.includes('（分會）'),
    JSON.stringify(b)
  );
  const c = await run({ level: '第一層決行', coUnits: [{ unit: '人事主任', parent: '人事室' }], withPrincipal: true });
  check('自動排流程：流程原本已有校長時，會辦插在校長之前且不重複加校長',
    c.nodes.join('>') === '資訊組長:11>教務主任:11>人事主任:21>校長:11' && !c.log.includes('送出'),
    JSON.stringify(c)
  );
  const e = await run({ level: '第二層決行', coUnits: [{ unit: '不存在處', parent: '' }] });
  check('自動排流程：找不到會辦對象時關閉視窗、流程不變並提醒手動排，不按「送出」',
    e.log.join(',') === '流程變更,關閉' && e.xml.includes('預設') && e.banner.includes('找不到「不存在處」') && e.banner.includes('會辦提醒'),
    JSON.stringify(e)
  );
  const g = await run({ level: '第二層決行', coUnits: [{ unit: '人事主任', parent: '人事室' }, { unit: '幼兒園', parent: '' }, { unit: '輔導處', parent: '' }] });
  check('自動排流程：「人事主任／人事室」會人事室主管、幼兒園靠「主管」角色找到「教保員兼幼兒園主任」、輔導處對到輔導室',
    g.nodes.join('>') === '資訊組長:11>教務主任:11>人事主任:22>教保員兼幼兒園主任:22>輔導主任:22' && !g.log.includes('送出'),
    JSON.stringify(g)
  );
  const demo = await run({ level: '第一層決行', coUnits: [{ unit: '人事主任（請改姓名）', parent: '人事室' }] });
  check('自動排流程：會辦對象還是範例字「人事主任（請改姓名）」時不排流程、不儲存，提醒到設定頁修改',
    demo.log.join(',') === '流程變更,關閉' && demo.xml.includes('預設') && demo.banner.includes('範例字「人事主任（請改姓名）」'),
    JSON.stringify(demo)
  );
  const h = await run({ level: '第二層決行', coUnits: [{ unit: '人事室', parent: '' }], noPersonnel: true });
  check('自動排流程：本校沒有人事室時依分層負責明細表改會總務處主管，並用紅框請使用者核對',
    h.nodes.join('>') === '資訊組長:11>教務主任:11>總務主任:21' && h.warns.length === 1 && h.warns[0].includes('本校沒有人事室，依分層負責明細表改會總務處'),
    JSON.stringify(h)
  );
  const k = await run({ level: '第二層決行', coUnits: [{ unit: '陳乙', parent: '學務處' }, { unit: '不在名單的人', parent: '學務處' }] });
  check('自動排流程：指定人員找得到就會本人；找不到的那位不加、也不改找處室主管，用紅框提醒自行加入',
    k.nodes.join('>') === '資訊組長:11>教務主任:11>生教組長:21' && k.log.join(',') === '流程變更,儲存' &&
      k.warns.length === 1 && k.warns[0].includes('學務處裡找不到「不在名單的人」或不只一位，沒有加入'),
    JSON.stringify(k)
  );
  const v = await run({ level: '第二層決行', coUnits: [{ unit: '學務處', parent: '' }, { unit: '輔導處', parent: '' }], vagueGuidance: true });
  check('自動排流程：處室有好幾位主管又對不到主任職稱時不猜，只加確定的學務主任並用紅框提醒',
    v.nodes.join('>') === '資訊組長:11>教務主任:11>學務主任:21' && v.warns.length === 1 && v.warns[0].includes('輔導室的主管不確定是哪一位'),
    JSON.stringify(v)
  );
  const x = await run({ level: '第二層決行', coUnits: [{ unit: '生教組長', parent: '' }, { unit: '教師會', parent: '' }, { unit: '人事', parent: '' }] });
  check('自動排流程：沒填所屬單位時只認完全相同的職稱／姓名；「教師會」「人事」這種部分相同不加，用紅框提醒',
    x.nodes.join('>') === '資訊組長:11>教務主任:11>生教組長:21' && x.warns.length === 2 &&
      x.warns.some((w) => w.includes('找不到「教師會」')) && x.warns.some((w) => w.includes('找不到「人事」')),
    JSON.stringify(x)
  );
  const dup = await run({ level: '第二層決行', coUnits: [{ unit: '學務處', parent: '' }, { unit: '總務處', parent: '' }],
    extraBase: [{ jobType: '人員', jobNo: 'S01', jobName: '學務主任', empName: '林甲', nodeType: '2', nodeMethod: '1' }] });
  check('自動排流程：範本兩個會辦、流程裡已有其中一位時，只剩一位要加就用「順會」（不能變成只有一人的分會）',
    dup.nodes.join('>') === '資訊組長:11>教務主任:11>學務主任:21>總務主任:21' && dup.log.join(',') === '流程變更,儲存' && !dup.banner.includes('分會'),
    JSON.stringify(dup)
  );
  const grp = await run({ level: '第二層決行', coUnits: [{ unit: '學務處', parent: '' }, { unit: '總務處', parent: '' }, { unit: '輔導處', parent: '' }],
    extraBase: [
      { jobType: '人員', jobNo: 'S01', jobName: '學務主任', empName: '林甲', nodeType: '2', nodeMethod: '2' },
      { jobType: '人員', jobNo: 'G01', jobName: '總務主任', empName: '張丙', nodeType: '2', nodeMethod: '2' },
    ] });
  check('自動排流程：流程最後已有一組分會時，剩下的一位併進那組分會',
    grp.nodes.join('>') === '資訊組長:11>教務主任:11>學務主任:22>總務主任:22>輔導主任:22' && grp.banner.includes('（分會）'),
    JSON.stringify(grp)
  );
  const allIn = await run({ level: '第二層決行', coUnits: [{ unit: '學務處', parent: '' }, { unit: '不存在處', parent: '' }],
    extraBase: [{ jobType: '人員', jobNo: 'S01', jobName: '學務主任', empName: '林甲', nodeType: '2', nodeMethod: '1' }] });
  check('自動排流程：找得到的對象都已在流程裡、另一位找不到時，不按儲存，但仍用紅框列出沒加入的那位',
    allIn.banner.includes('流程裡已經有這些會辦對象') && allIn.warns.some((w) => w.includes('不存在處')) && !allIn.log.includes('儲存'),
    JSON.stringify(allIn)
  );
  const three = [{ unit: '學務處', parent: '' }, { unit: '總務處', parent: '' }, { unit: '輔導處', parent: '' }];
  const sq = await run({ level: '第一層決行', coUnits: three, coMethod: '1' });
  check('自動排流程：範本選「順會」時 3 位照範本順序一位接一位排（順會），最後陳校長',
    sq.nodes.join('>') === '資訊組長:11>教務主任:11>學務主任:21>總務主任:21>輔導主任:21>校長:11' && sq.banner.includes('（順會）') && sq.log.join(',') === '流程變更,儲存',
    JSON.stringify(sq)
  );
  const sq2 = await run({ level: '第二層決行', coUnits: three, coMethod: '1', stayCurrent: true });
  check('自動排流程：設計視窗加入後不移動目前位置時，順會的順序仍照範本',
    sq2.nodes.join('>') === '資訊組長:11>教務主任:11>學務主任:21>總務主任:21>輔導主任:21',
    JSON.stringify(sq2)
  );
  const sq3 = await run({ level: '第二層決行', coUnits: three, coMethod: '2' });
  check('自動排流程：範本選「分會」（預設）時 3 位用分會',
    sq3.nodes.join('>') === '資訊組長:11>教務主任:11>學務主任:22>總務主任:22>輔導主任:22' && sq3.banner.includes('（分會）'),
    JSON.stringify(sq3)
  );
  const sqg = await run({ level: '第二層決行', coUnits: [{ unit: '輔導處', parent: '' }, { unit: '人事室', parent: '' }], coMethod: '1',
    extraBase: [
      { jobType: '人員', jobNo: 'S01', jobName: '學務主任', empName: '林甲', nodeType: '2', nodeMethod: '2' },
      { jobType: '人員', jobNo: 'G01', jobName: '總務主任', empName: '張丙', nodeType: '2', nodeMethod: '2' },
    ] });
  check('自動排流程：範本選「順會」、流程最後已有一組分會時，不併進分會，接在後面依序順會',
    sqg.nodes.join('>') === '資訊組長:11>教務主任:11>學務主任:22>總務主任:22>輔導主任:21>人事主任:21' && sqg.banner.includes('（順會）'),
    JSON.stringify(sqg)
  );
  const f = await run({ level: '第二層決行', coUnits: [{ unit: '人事主任', parent: '人事室' }], mode: 'review' });
  check('自動排流程：主管核稿／會辦意見模式不動流程',
    !f.log.length && f.xml.includes('預設'),
    JSON.stringify(f)
  );
}

// 換範本（決行層級／檔號不同）：模擬真實點擊回報成功卻沒點中「確定」時，要改用一般點擊補按，不可卡在決行層級視窗
async function testSwitchTemplateLevelWhenTrustedMisses() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="canvas">
      <div id="KDRichTextBlock_2_context">舊範本文字。</div>
      <div id="決行層級_title">第一層決行必填</div>
      <div id="檔號">115/1499/1</div>
    </div>
    <div id="ext-FormDraftTopMark-1" class="x-floating" style="display:none" data-gw-visible-mock="1">
      <div id="ext-selectfield-1" class="x-field"><input name="決行層級_title" value="第一層決行"><div class="x-field-mask" data-gw-visible-mock="1"></div></div>
      <div class="x-button"><span class="x-button-label">確定</span></div>
    </div>
    <div class="x-panel x-floating" id="lvList" style="display:none"><div class="x-list-item"><div class="x-innerhtml">第一層決行</div></div><div class="x-list-item"><div class="x-innerhtml">第二層決行</div></div></div>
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
  const modal = d.getElementById('ext-FormDraftTopMark-1');
  const inp = modal.querySelector('input');
  const list = d.getElementById('lvList');
  // jsdom 沒有排版：用 display 判斷顯示與否
  w.Element.prototype.getClientRects = function () { return this.isConnected && w.getComputedStyle(this).display !== 'none' && !(this.closest && this.closest('[style*="display:none"]')) ? [{}] : []; };
  d.getElementById('決行層級_title').addEventListener('click', () => { modal.style.display = ''; });
  modal.querySelector('.x-field-mask').addEventListener('click', () => { list.style.display = ''; });
  for (const it of list.querySelectorAll('.x-innerhtml')) it.addEventListener('click', () => { inp.value = it.textContent; list.style.display = 'none'; });
  let okSynthetic = 0;
  modal.querySelector('.x-button-label').addEventListener('click', () => {
    okSynthetic++;
    d.getElementById('決行層級_title').textContent = inp.value + '必填';
    modal.style.display = 'none';
  });
  let done = null;
  w.addEventListener('message', (e) => {
    if (!e.data) return;
    if (e.data.type === 'GW_KCG_TRUSTED_REQ') {
      // 文字照常寫入；其餘模擬點擊都「回報成功但沒點中」
      if (e.data.targetKind === 'draftCanvas') d.getElementById('KDRichTextBlock_2_context').textContent = '新範本文字。';
      w.postMessage({ type: 'GW_KCG_TRUSTED_RES', reqId: e.data.reqId, ok: true }, w.location.origin);
    }
    if (e.data.type === 'GW_KCG_SIGN_DONE') done = e.data;
  });
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  w.postMessage({ type: 'GW_KCG_SIGN', job: { jobId: 'kcgjob_000000000000000000005e01', docNo: '1159900001', label: '新範本', text: '新範本文字。', level: '第二層決行', fileClass: '1499', caseNo: '1', autoSend: false, mode: 'sign' } }, w.location.origin);
  for (let i = 0; i < 150 && !done; i++) await sleep(100);
  check('換範本時模擬點擊沒點中「確定」會改用一般點擊補按，決行層級改成功且視窗關閉',
    !!done && done.ok === true && /第二層決行/.test(d.getElementById('決行層級_title').textContent) && modal.style.display === 'none' && okSynthetic >= 1,
    JSON.stringify({ done, level: d.getElementById('決行層級_title').textContent, modal: modal.style.display, okSynthetic })
  );
}

// 擬辦多行：第一行進「擬辦：」本段、其餘各行按 Enter 成為一、二、子項（去掉範本自己的 1. 2. 編號）；
// 覆蓋時先從最後一個舊子項往回刪；MAIN 比對整個擬辦段落（全虛構文字）
async function testMultiLineDraftSteps() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="canvas">
      <div id="KDRichTextBlock_2_context">舊擬辦</div>
      <div id="KDRichTextBlock-2001_context">舊子項一</div>
      <div id="KDRichTextBlock-2002_context">舊子項二</div>
    </div>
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
  for (const id of ['KDRichTextBlock_2_context', 'KDRichTextBlock-2001_context', 'KDRichTextBlock-2002_context']) {
    d.getElementById(id).getBoundingClientRect = () => ({ left: 50, top: 60, width: 100, height: 20 });
  }
  d.elementFromPoint = () => d.getElementById('KDRichTextBlock-2002_context');
  const sent = [];
  w.confirm = () => true;
  w.chrome = {
    storage: { local: { get: (k, cb) => { if (typeof cb === 'function') cb({}); return Promise.resolve({}); }, set: () => Promise.resolve(), remove: () => Promise.resolve() }, onChanged: { addListener() {} } },
    runtime: {
      id: 'test-ext-id', getManifest: () => ({ version: '1.9.66' }),
      sendMessage(msg, cb) {
        if (msg && msg.type === 'GW_KCG_TRUSTED_INPUT') {
          sent.push(msg);
          // 模擬編輯器：清掉舊子項；Enter 之前的文字寫在「擬辦：」本段，每按一次 Enter 長出一項
          for (const e of d.querySelectorAll('[id^="KDRichTextBlock-2"]')) e.remove();
          d.getElementById('KDRichTextBlock_2_context').textContent = '';
          let cur = d.getElementById('KDRichTextBlock_2_context');
          let n = 0;
          for (const x of msg.steps || []) {
            if (x.k === 'enter') {
              cur = d.createElement('div');
              cur.id = `KDRichTextBlock-2${String(++n).padStart(3, '0')}_context`;
              d.getElementById('canvas').appendChild(cur);
            } else if (typeof x.t === 'string') cur.textContent += x.t;
          }
        }
        if (typeof cb === 'function') cb({ ok: true });
      },
    },
  };
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.GW_SIGN_TEMPLATES = [{ label: '兩點', text: '擬：\n1.職將參加虛構研習\n2.敬會人事主任', level: '第二層決行' }];
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);
  let done = null;
  w.addEventListener('message', (e) => { if (e.data && e.data.type === 'GW_KCG_SIGN_DONE') done = e.data; });
  const sh = d.getElementById('gw-kcg-sign-host').shadowRoot;
  sh.getElementById('fab').click();
  await sleep(20);
  const auto = sh.getElementById('auto-send');
  if (auto) auto.checked = false;
  [...sh.querySelectorAll('#tpl-box .tpl')].find((b) => b.textContent.startsWith('兩點')).click();
  for (let i = 0; i < 100 && !sent.length; i++) await sleep(50);
  const steps = (sent[0] && sent[0].steps) || [];
  const expect = [
    { k: 'selectAll' }, { k: 'backspace' }, { k: 'backspace' },
    { k: 'selectAll' }, { k: 'backspace' }, { k: 'backspace' },
    { k: 'selectAll' }, { k: 'backspace' },
    { k: 'enter' }, { t: '職將參加虛構研習' }, { k: 'enter' }, { t: '敬會人事主任' },
  ];
  check('擬辦多行轉成按鍵步驟：先刪 2 個舊項目、清本段；「擬：」標題行不輸入（正式系統標題固定），有編號的每一行先按 Enter（系統帶出「一、」「二、」）再輸入、去掉範本的 1. 2.',
    JSON.stringify(steps) === JSON.stringify(expect) && sent[0].text === undefined,
    JSON.stringify(sent[0])
  );
  for (let i = 0; i < 100 && !done; i++) await sleep(100);
  check('MAIN 用 ISOLATED 算好的各段文字比對（略過「擬：」標題行），本段留空、一、二、兩項，判定寫入成功',
    !!done && !/未能寫入畫布/.test(done.msg || '') && d.getElementById('KDRichTextBlock_2_context').textContent === ''
      && d.getElementById('KDRichTextBlock-2001_context').textContent === '職將參加虛構研習'
      && d.getElementById('KDRichTextBlock-2002_context').textContent === '敬會人事主任' && !d.getElementById('KDRichTextBlock-2003_context'),
    JSON.stringify(done)
  );
}

// 多層次擬辦（一、＋（一））：每項 Enter → 打字 → 再調階層（空白項目不能降階）；
// 正式系統「減少階層」＝往下一層、「增加階層」＝往上一層；找不到按鈕就停下來說明，不排成同一層
async function testMultiLevelDraftSteps(withToolbar) {
  const toolbar = withToolbar
    ? `<div id="toolEdit">
         <div class="x-button" id="bIn" role="button" aria-label="增加階層"><span class="x-button-icon fa-outdent"></span><span class="x-button-label" id="bInL">增加階層</span></div>
         <div class="x-button" id="bOut" role="button" aria-label="減少階層"><span class="x-button-icon fa-indent"></span><span class="x-button-label" id="bOutL">減少階層</span></div>
       </div>`
    : '<div id="toolEdit"></div>';
  const dom = new JSDOM(`<!doctype html><html><body>${toolbar}
    <div id="canvas"><div id="KDRichTextBlock_2_context"></div></div>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
  });
  const w = dom.window;
  const d = w.document;
  w.postMessage = (data, origin) => {
    setTimeout(() => { w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w })); }, 0);
  };
  const rects = { KDRichTextBlock_2_context: [50, 200], bInL: [300, 20], bOutL: [400, 20] };
  for (const [id, [x, y]] of Object.entries(rects)) {
    const el = d.getElementById(id);
    if (el) el.getBoundingClientRect = () => ({ left: x, top: y, width: 60, height: 20 });
  }
  d.elementFromPoint = (x, y) => {
    for (const [id, [rx, ry]] of Object.entries(rects)) if (x === rx + 30 && y === ry + 10) return d.getElementById(id);
    return null;
  };
  const sent = [];
  w.confirm = () => true;
  w.chrome = {
    storage: { local: { get: (k, cb) => { if (typeof cb === 'function') cb({}); return Promise.resolve({}); }, set: () => Promise.resolve(), remove: () => Promise.resolve() }, onChanged: { addListener() {} } },
    runtime: {
      id: 'test-ext-id', getManifest: () => ({ version: '1.9.66' }),
      sendMessage(msg, cb) {
        if (msg && msg.type === 'GW_KCG_TRUSTED_INPUT') sent.push(msg);
        if (typeof cb === 'function') cb({ ok: true });
      },
    },
  };
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.GW_SIGN_TEMPLATES = [{ label: '多層', text: '一、擬由以下虛構教師敘獎：\n（一）甲老師\n（二）乙老師\n二、文會人事主任。\n三、敬陳　鈞長鑒核。', level: '第二層決行' }];
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);
  let done = null;
  w.addEventListener('message', (e) => { if (e.data && e.data.type === 'GW_KCG_SIGN_DONE') done = e.data; });
  const sh = d.getElementById('gw-kcg-sign-host').shadowRoot;
  sh.getElementById('fab').click();
  await sleep(20);
  const auto = sh.getElementById('auto-send');
  if (auto) auto.checked = false;
  [...sh.querySelectorAll('#tpl-box .tpl')].find((b) => b.textContent.startsWith('多層')).click();
  if (withToolbar) {
    for (let i = 0; i < 100 && !sent.length; i++) await sleep(50);
    const steps = (sent[0] && sent[0].steps) || [];
    const UPPER = { k: 'click', x: 330, y: 30 }; //  增加階層（往上一層）
    const DEEPER = { k: 'click', x: 430, y: 30 }; // 減少階層（往下一層）
    const expect = [
      { k: 'selectAll' }, { k: 'backspace' },
      { k: 'enter' }, { t: '擬由以下虛構教師敘獎：' },
      { k: 'enter' }, { t: '甲老師' }, DEEPER,
      { k: 'enter' }, { t: '乙老師' },
      { k: 'enter' }, { t: '文會人事主任。' }, UPPER,
      { k: 'enter' }, { t: '敬陳　鈞長鑒核。' },
    ];
    check('多層次擬辦：每項 Enter → 打字 → 再調階層；（一）打完按「減少階層」、回到二、打完按「增加階層」（依按鈕名稱），編號都交給系統',
      JSON.stringify(steps) === JSON.stringify(expect), JSON.stringify(steps));
  } else {
    for (let i = 0; i < 150 && !done; i++) await sleep(100);
    check('多層次擬辦但找不到「增加階層／減少階層」：不送任何按鍵、不改走一般輸入，直接說明請手動輸入',
      !sent.length && !!done && !done.ok && /增加階層/.test(done.msg || '') && d.getElementById('KDRichTextBlock_2_context').textContent === '',
      JSON.stringify({ sent: sent.length, done }));
  }
}

// 正式系統第二層以下的 id 是 -2001.1、-2001.1.1…，DOM 順序跟畫面不同：舊內容要全部算進去、依編號排序
async function testNestedDraftIdsOverwrite() {
  // 故意把子項排在父項前面（跟正式系統一樣）
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="canvas">
      <div id="KDRichTextBlock-2001.1.1_context">舊孫項</div>
      <div id="KDRichTextBlock-2001.1_context">舊子項</div>
      <div id="KDRichTextBlock_2_context">　</div>
      <div id="KDRichTextBlock-2001_context">舊一</div>
      <div id="KDRichTextBlock-2002_context">舊二</div>
    </div>
  </body></html>`, {
    runScripts: 'outside-only',
    url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1',
  });
  const w = dom.window;
  const d = w.document;
  w.postMessage = (data, origin) => {
    setTimeout(() => { w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w })); }, 0);
  };
  for (const e of d.querySelectorAll('#canvas div')) e.getBoundingClientRect = () => ({ left: 50, top: 60, width: 100, height: 20 });
  let clicked = null;
  d.elementFromPoint = () => clicked;
  const sent = [];
  let confirmText = '';
  w.confirm = (t) => { confirmText = t; return true; };
  w.chrome = {
    storage: { local: { get: (k, cb) => { if (typeof cb === 'function') cb({}); return Promise.resolve({}); }, set: () => Promise.resolve(), remove: () => Promise.resolve() }, onChanged: { addListener() {} } },
    runtime: {
      id: 'test-ext-id', getManifest: () => ({ version: '1.9.66' }),
      sendMessage(msg, cb) { if (msg && msg.type === 'GW_KCG_TRUSTED_INPUT') sent.push(msg); if (typeof cb === 'function') cb({ ok: true }); },
    },
  };
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.GW_SIGN_TEMPLATES = [{ label: '單項', text: '擬：\n1.新內容', level: '第二層決行' }];
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);
  // 最後一項是畫面上最下面的 -2002（不是 DOM 最後一個）
  clicked = d.getElementById('KDRichTextBlock-2002_context');
  const sh = d.getElementById('gw-kcg-sign-host').shadowRoot;
  sh.getElementById('fab').click();
  await sleep(20);
  const auto = sh.getElementById('auto-send');
  if (auto) auto.checked = false;
  [...sh.querySelectorAll('#tpl-box .tpl')].find((b) => b.textContent.startsWith('單項')).click();
  for (let i = 0; i < 100 && !sent.length; i++) await sleep(50);
  const steps = (sent[0] && sent[0].steps) || [];
  const dels = steps.filter((x) => x.k === 'backspace').length;
  check('擬辦舊內容含子項（-2001.1、-2001.1.1，DOM 順序打亂）：覆蓋前會先問、4 項都刪（每項 2 下＋本段 1 下）、從畫面最下面那項開始',
    !!confirmText && dels === 9 && !!sent[0] && steps[steps.length - 1].t === '新內容',
    JSON.stringify({ confirmText, steps }));
}

// 分行規則模組 kcg-draft-lines.js（純函式、不分縣市；目前只有高雄載入）
function testSharedDraftLines() {
  const D = require(process.cwd() + '/extension/kcg-draft-lines.js');
  const p = D.parseDraft('一、擬由以下教師敘獎：\n（一）甲老師\n續行\n（二）乙老師\n二、文會人事主任。', { trim: true });
  check('draft-lines：一、是第 1 層、（一）是第 2 層，續行接在上一項',
    JSON.stringify(p.items.map((i) => [i.level, i.text, i.cont])) === JSON.stringify([[1, '擬由以下教師敘獎：', []], [2, '甲老師', ['續行']], [2, '乙老師', []], [1, '文會人事主任。', []]]),
    JSON.stringify(p));
  const q = D.parseDraft('擬：\n1.甲\n  (1) 子項\n2、乙', { trim: true, dropLine: /^(?:擬辦|擬)\s*[:：]?$/ });
  check('draft-lines：「1.」第 1 層、「(1)」第 2 層；dropLine 略過單獨的「擬：」',
    q.head.length === 0 && JSON.stringify(q.items.map((i) => [i.level, i.text])) === JSON.stringify([[1, '甲'], [2, '子項'], [1, '乙']]), JSON.stringify(q));
  const t = D.parseDraft('前言\n1. 第一項\n（一）照原樣\n2、第二項', { kinds: ['arabicDot'] });
  const r = D.parseDraft('1. 甲\n(1) 乙\n甲、丙\n（子）丁\n2. 戊', { trim: true });
  check('draft-lines：階層依公文順序 一、（一）1. (1) 甲、（甲）子、（子）排名次，而且不能跳級',
    JSON.stringify(r.items.map((i) => i.level)) === JSON.stringify([1, 2, 3, 4, 1]), JSON.stringify(r.items));
  const z = D.parseDraft('（一）甲\n一、乙\n（一）丙', { trim: true });
  check('draft-lines：第一項最多第 1 層（範本從（一）開始也從第 1 層排起）',
    JSON.stringify(z.items.map((i) => i.level)) === JSON.stringify([1, 1, 2]), JSON.stringify(z.items));
  check('draft-lines：只認「1.」時（例如桃園便簽只有一層），（一）當成上一項的續行文字',
    JSON.stringify(t) === JSON.stringify({ head: ['前言'], items: [{ level: 1, kind: 'arabicDot', text: '第一項', cont: ['（一）照原樣'] }, { level: 1, kind: 'arabicDot', text: '第二項', cont: [] }] }), JSON.stringify(t));
}

// 編輯器左下角範本面板：覆蓋確認要連子項一起比、上一件還在填時不可去切「來文」、多行步驟超過上限不送
async function testPanelOverwriteBusyAndStepLimit() {
  function mount(itemTexts, { hang = false, lead = '' } = {}) {
    const items = itemTexts.map((t, i) => `<div id="KDRichTextBlock-20${String(i + 1).padStart(2, '0')}_context">${t}</div>`).join('');
    const dom = new JSDOM(`<!doctype html><html><body>
      <div id="segDocSelector"><div class="x-button x-button-pressed"><span class="x-button-label">簽 (1)</span></div><div class="x-button" id="seg-in"><span class="x-button-label">來文</span></div></div>
      <div id="canvas"><div id="KDRichTextBlock_2_context">${lead}</div>${items}</div>
    </body></html>`, { runScripts: 'outside-only', url: 'https://dmedu.kcg.gov.tw/tdym/oa/index.html?app=editor&doSno=1159900001&dialogType=1' });
    const w = dom.window;
    const d = w.document;
    w.postMessage = (data, origin) => { setTimeout(() => { w.dispatchEvent(new w.MessageEvent('message', { data, origin: origin || w.location.origin, source: w })); }, 0); };
    for (const el of d.querySelectorAll('#canvas > div')) el.getBoundingClientRect = () => ({ left: 50, top: 60, width: 100, height: 20 });
    const last = d.querySelector('#canvas > div:last-child');
    d.elementFromPoint = () => last;
    const st = { confirms: 0, segClicks: 0, sent: [] };
    d.getElementById('seg-in').addEventListener('click', () => { st.segClicks++; });
    w.confirm = () => { st.confirms++; return true; };
    w.chrome = {
      storage: { local: { get: (k, cb) => { if (typeof cb === 'function') cb({}); return Promise.resolve({}); }, set: () => Promise.resolve(), remove: () => Promise.resolve() }, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.66' }), sendMessage(msg, cb) { st.sent.push(msg); if (!hang && typeof cb === 'function') cb({ ok: true }); } },
    };
    w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
    w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
    w.GW_SIGN_TEMPLATES = [
      { label: '兩點', text: '擬：\n1.職將參加虛構研習\n2.敬會人事主任', level: '第二層決行' },
      { label: '研習', text: '擬參加「{活動}」。', level: '第二層決行' },
    ];
    w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-draft-lines.js', 'utf8'));
    w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
    const sh = d.getElementById('gw-kcg-sign-host').shadowRoot;
    const auto = sh.getElementById('auto-send');
    if (auto) auto.checked = false;
    const pick = (label) => { sh.getElementById('fab').click(); [...sh.querySelectorAll('#tpl-box .tpl')].find((b) => b.textContent.startsWith(label)).click(); };
    return { w, d, sh, st, pick };
  }

  const same = mount(['敬會人事主任'], { lead: '職將參加虛構研習' });
  await sleep(60);
  same.pick('兩點');
  for (let i = 0; i < 60 && !same.st.sent.length; i++) await sleep(50);
  check('範本面板：畫面上的擬辦（一、＋其後各項）跟範本相同時不跳覆蓋確認（範本的「擬：」標題行不算）',
    same.st.confirms === 0 && same.st.sent.length > 0, JSON.stringify(same.st));

  const diff = mount(['別的內容']);  // 第一項空白、舊內容只在「二、」
  await sleep(60);
  diff.pick('兩點');
  for (let i = 0; i < 60 && !diff.st.sent.length; i++) await sleep(50);
  check('範本面板：舊內容只在「二、」以後（第一項空白）也會先問要不要覆蓋',
    diff.st.confirms === 1, JSON.stringify(diff.st));

  const busy = mount([], { hang: true });
  await sleep(60);
  busy.pick('兩點');
  await sleep(150);
  busy.pick('研習');
  await sleep(300);
  check('範本面板：上一個範本還在填時再點含 {活動} 的範本，不會切到「來文」分頁打斷',
    busy.st.segClicks === 0 && /還在填入中/.test(busy.sh.textContent + (busy.d.body.textContent || '')), JSON.stringify({ seg: busy.st.segClicks }));

  // 背景程式回報打完了，但舊的「三、四、」沒刪掉：段數不符就停手，不能當成成功
  const left = mount(['舊1', '舊2', '舊3']);
  await sleep(60);
  left.w.chrome.runtime.sendMessage = (msg, cb) => {
    left.st.sent.push(msg);
    if (msg && msg.type === 'GW_KCG_TRUSTED_INPUT') {
      left.d.getElementById('KDRichTextBlock_2_context').textContent = '職將參加虛構研習';
      left.d.getElementById('KDRichTextBlock-2001_context').textContent = '敬會人事主任';
    }
    if (typeof cb === 'function') cb({ ok: true });
  };
  let leftDone = null;
  left.w.addEventListener('message', (e) => { if (e.data && e.data.type === 'GW_KCG_SIGN_DONE') leftDone = e.data; });
  left.pick('兩點');
  for (let i = 0; i < 160 && !leftDone; i++) await sleep(50);
  check('多行擬辦：打完後畫面還留著舊項目（段數比範本多）→ 回報失敗、不送陳/會',
    !!leftDone && leftDone.ok === false && /不一致/.test(leftDone.msg) && leftDone.sent === false, JSON.stringify(leftDone));
  {
    const styleTxt = (left.sh.querySelector('style') && left.sh.querySelector('style').textContent) || '';
    const panelEl = left.sh.getElementById('panel');
    const toastEl = left.sh.getElementById('toast');
    check('編輯器面板防跳動與失敗體驗：.panel 限高可捲、.toast 採 position:fixed、手動填入失敗後重新展開面板並顯示錯誤提示',
      /\.panel\s*\{[^}]*max-height:\s*min\(520px,\s*calc\(100vh\s*-\s*96px\)\)[^}]*overflow-y:\s*auto/.test(styleTxt) &&
      /\.toast\s*\{[^}]*position:\s*fixed/.test(styleTxt) &&
      !!panelEl && panelEl.classList.contains('open') &&
      !!toastEl && toastEl.classList.contains('show') && toastEl.classList.contains('err') && toastEl.getAttribute('role') === 'alert',
      JSON.stringify({ panelOpen: panelEl && panelEl.className, toastCls: toastEl && toastEl.className, role: toastEl && toastEl.getAttribute('role') })
    );
  }

  const many = mount(Array.from({ length: 45 }, (_, i) => `舊子項${i + 1}`));
  await sleep(60);
  many.pick('兩點');
  await sleep(1500);
  const manyText = many.sh.textContent + (many.d.body.textContent || '');
  check('多行擬辦：步驟超過 120 步時明講「太長」並停手，不送模擬輸入、也不改用一般輸入把文字塞進同一格',
    !many.st.sent.some((m) => Array.isArray(m.steps)) && /太長/.test(manyText) &&
    many.d.getElementById('KDRichTextBlock-2045_context').textContent === '舊子項45',
    JSON.stringify(many.st.sent.map((m) => (m.steps || []).length)));
}

function testCleanPdfFooterStamp() {
  const dom = new JSDOM('<body></body>', { runScripts: 'outside-only' });
  dom.window.eval(fs.readFileSync('extension/kcg-incoming.js', 'utf8'));
  const clean = dom.window.GW_KCG_INCOMING.cleanPdfText;
  const out = clean('主旨：請查照。\n說明：\n一、本案聯絡電話 07 1234567\n高雄市虛構區虛構國民小學 1151221\n二、檢附名冊。');
  check('來文文字：只刪頁尾收文章（機關名＋7 碼日期），正文剛好以 7 碼數字結尾的那行保留',
    out.includes('聯絡電話 07 1234567') && !out.includes('1151221') && out.includes('二、檢附名冊。'), out);
}

Promise.resolve()
  .then(testFileClassTable)
  .then(testOptionsKcgPicker)
  .then(testOdisSignAndRouting)
  .then(() => testEditorFlow(true, true))
  .then(() => testEditorFlow(false, true))
  .then(() => testEditorFlow(false, false))
  .then(() => testReopenSavedDraftAndSwitchClass(true))
  .then(() => testReopenSavedDraftAndSwitchClass(false))
  .then(testStrictGateStopsBeforeSendWhenBlank)
  .then(testReviewListAndMenu)
  .then(() => testEditorReviewMode({ canvasLevel: '第一層決行', autoSend: true, expectSent: false, reviewKind: 'co', caseLabel: '會辦組意見：就算帶了 autoSend 也不送出' }))
  .then(() => testEditorReviewMode({ canvasLevel: '第二層決行', autoSend: false, expectSent: false, caseLabel: 'autoSend=false' }))
  .then(() => testEditorReviewMode({ canvasLevel: '第二層決行', autoSend: true, expectSent: false, caseLabel: '第二層決行+autoSend=true 攔截' }))
  .then(() => testEditorReviewMode({ canvasLevel: '第一層決行', autoSend: true, expectSent: true, caseLabel: '第一層決行+autoSend=true 送陳/會' }))
  .then(() => testEditorReviewMode({ canvasLevel: '第一層決行', autoSend: true, expectSent: false, meetDone: true, caseLabel: '受會案件（有「會畢」）+autoSend=true：不按送陳/會也不按會畢' }))
  .then(testSecurityTrustedGate)
  .then(testStrictDocNoAndRoutingLevels)
  .then(testTemplateVarsAndReviewFilter)
  .then(testFullTextMatchAndSendErrorBox)
  .then(testExplicitSignModeWithSuggestAndFieldNote)
  .then(testTrustedCoveredAndReentry)
  .then(testCancelStopsAutoSend)
  .then(testDuplicateInstallAndTemplateVars)
  .then(testIncomingSwitchAndDelayedCanvas)
  .then(testRoutingAutoCoFlow)
  .then(testSwitchTemplateLevelWhenTrustedMisses)
  .then(testMultiLineDraftSteps)
  .then(() => testMultiLevelDraftSteps(true))
  .then(() => testMultiLevelDraftSteps(false))
  .then(testNestedDraftIdsOverwrite)
  .then(testSharedDraftLines)
  .then(testPanelOverwriteBusyAndStepLimit)
  .then(testCleanPdfFooterStamp)
  .then(testLateOverwriteConfirm)
  .then(() => {
    console.log(results.join('\n'));
    process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
  })
  .catch((err) => { console.error(err); process.exit(1); });
