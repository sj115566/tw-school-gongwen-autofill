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

async function testReopenSavedDraftAndSwitchClass() {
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
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));

  for (let i = 0; i < 60; i++) {
    await sleep(100);
    if (store.lastSign) break;
  }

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

  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/sign-templates.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-editor-main.js', 'utf8'));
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
    store.lastSign.msg.includes('未能寫入畫布'),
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
  check('主管選單隱藏檔號選項、自動送陳/會預設不勾選',
    !!menu && !menu.querySelector('.gw-sm-cls') && !!autoCb && autoCb.checked === false
  );
  menu.querySelector('.gw-sm-tpl').click();
  await sleep(60);
  check('點擊主管意見「如擬」寫入 mode=review 且不含檔號並開啟公文',
    opened && stored.pendingSign && stored.pendingSign.mode === 'review' && stored.pendingSign.label === '如擬' && !stored.pendingSign.fileClass,
    JSON.stringify(stored.pendingSign)
  );
}

async function testEditorReviewMode({ canvasLevel, autoSend, expectSent, caseLabel }) {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="suggestionText"><textarea name="fieldNote"></textarea></div>
    <div id="listSuggest"><div class="x-list-item">組長意見</div></div>
    <div id="toolActions1">
      <div aria-label="送陳/會"><span class="x-button-label">送陳/會</span></div>
      <div aria-label="決行"><span class="x-button-label">決行</span></div>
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
    sendClicked === expectSent,
    JSON.stringify({ noteVal, svgVal, svgTouched, decisionClicked, sendClicked, lastSign: store.lastSign })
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
  w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
  await sleep(60);

  const resList = [];
  w.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'GW_KCG_TRUSTED_RES') resList.push(e.data);
  });

  // 1) 無 activeJob 偽造 GW_KCG_TRUSTED_REQ 與 GW_KCG_PREPARE_ROUTE
  w.postMessage({ type: 'GW_KCG_TRUSTED_REQ', reqId: 'forge1', targetKind: 'draftCanvas', action: 'type', payload: { x: 10, y: 10, text: 'hacked' } }, w.location.origin);
  w.postMessage({ type: 'GW_KCG_PREPARE_ROUTE', hint: { docNo: '1159900001', label: 'hacked' } }, w.location.origin);
  await sleep(50);
  check('P0-2：無 activeJob 時偽造 GW_KCG_TRUSTED_REQ 與 GW_KCG_PREPARE_ROUTE 皆被拒絕且不觸發 debugger',
    resList.some((r) => r.reqId === 'forge1' && r.ok === false) && sendCount === 0 && !store.kcgRoutingHint,
    JSON.stringify({ resList, sendCount, hasHint: !!store.kcgRoutingHint })
  );

  // 2) activeJob 執行中送出非法 targetKind（如 decisionSubmit）
  const hostShadow = d.getElementById('gw-kcg-sign-host').shadowRoot;
  hostShadow.getElementById('fab').click();
  await sleep(20);
  const firstTpl = hostShadow.querySelector('#tpl-box .tpl');
  firstTpl.click();
  await sleep(30);
  w.postMessage({ type: 'GW_KCG_TRUSTED_REQ', reqId: 'badKind', targetKind: 'decisionSubmit', action: 'click' }, w.location.origin);
  await sleep(50);
  w.postMessage({ type: 'GW_KCG_SIGN_DONE', ok: true, sent: false, msg: 'done' }, w.location.origin);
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
        { label: '研習報名', text: '擬報名「{活動}」，時間為{時間}，敬會人事。', level: '第一層決行', coUnits: [{ unit: '人事室', parent: '' }] },
        { label: '含未知變數', text: '擬請於{自訂截止}前辦理。', level: '第二層決行' },
        { label: '一般存參', text: '擬存參。', level: '第二層決行' },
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
  check('P1-2：簽辦選單有會辦對象時提示「請於流程變更手動加會」',
    tpls[0].textContent.includes('請於流程變更手動加會'),
    tpls[0].textContent
  );
  tpls[0].click();
  await sleep(50);
  check('P1-2：替換 {活動} 並移除無日期之 {時間} 子句，且保留 coUnits',
    stored.pendingSign &&
    stored.pendingSign.text === '擬報名「資訊素養研習」，敬會人事。' &&
    Array.isArray(stored.pendingSign.coUnits) && stored.pendingSign.coUnits.length === 1,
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
    w.eval(fs.readFileSync('extension/kcg-editor.js', 'utf8'));
    for (let i = 0; i < 40; i++) { await sleep(80); if (store.lastSign) break; }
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

Promise.resolve()
  .then(testFileClassTable)
  .then(testOptionsKcgPicker)
  .then(testOdisSignAndRouting)
  .then(() => testEditorFlow(true, true))
  .then(() => testEditorFlow(false, true))
  .then(() => testEditorFlow(false, false))
  .then(testReopenSavedDraftAndSwitchClass)
  .then(testStrictGateStopsBeforeSendWhenBlank)
  .then(testReviewListAndMenu)
  .then(() => testEditorReviewMode({ canvasLevel: '第二層決行', autoSend: false, expectSent: false, caseLabel: 'autoSend=false' }))
  .then(() => testEditorReviewMode({ canvasLevel: '第二層決行', autoSend: true, expectSent: false, caseLabel: '第二層決行+autoSend=true 攔截' }))
  .then(() => testEditorReviewMode({ canvasLevel: '第一層決行', autoSend: true, expectSent: true, caseLabel: '第一層決行+autoSend=true 送陳/會' }))
  .then(testSecurityTrustedGate)
  .then(testStrictDocNoAndRoutingLevels)
  .then(testTemplateVarsAndReviewFilter)
  .then(testFullTextMatchAndSendErrorBox)
  .then(testExplicitSignModeWithSuggestAndFieldNote)
  .then(() => {
    console.log(results.join('\n'));
    process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
  })
  .catch((err) => { console.error(err); process.exit(1); });
