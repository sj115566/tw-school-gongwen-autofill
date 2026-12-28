// 桃園各校防呆優化 1～3 單元測試：
// 1. 自動偵測貴校已辦公文案次號格式（01 vs 1）與簽辦選單一鍵轉換
// 2. EDMS 全灰空白編輯區精準偵測與代碼 A05 診斷
// 3. 新校第 1 份試跑安全帶（新手不自動存檔傳送，老用戶與完成 1 份後維持預設打勾）
// 用法：node test/school-safety-guards.js extension
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const ed = process.argv[2] || 'extension';
const read = (f) => fs.readFileSync(`${ed}/${f}`, 'utf8');
const results = [];
const check = (name, ok, extra) => results.push(`${ok ? '通過' : '失敗'}：${name}${ok || !extra ? '' : '（' + extra + '）'}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makePage(url, html, initStore = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const W = dom.window;
  Object.defineProperty(W.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  W.HTMLElement.prototype.getClientRects = () => [{ width: 10, height: 10 }];
  const store = { ...initStore };
  const saved = {};
  W.chrome = {
    storage: {
      local: {
        get: (k, cb) => {
          const out = {};
          if (typeof k === 'string') { if (k in store) out[k] = store[k]; }
          else if (Array.isArray(k)) { for (const x of k) if (x in store) out[x] = store[x]; }
          else Object.assign(out, store);
          if (cb) cb(out);
          return Promise.resolve(out);
        },
        set: (v) => { Object.assign(store, v); Object.assign(saved, v); return Promise.resolve(); },
        remove: (k) => { for (const x of [].concat(k)) delete store[x]; return Promise.resolve(); },
      },
      onChanged: { addListener() {} },
    },
    runtime: { sendMessage: () => {}, getManifest: () => ({ version: '1.9.91' }) },
  };
  return { W, d: W.document, store, saved };
}

const sampleCfg = {
  office: '教務處', title: '教學組長',
  classes: [{ cls: '129', name: '教學業務', caseNo: '01' }, { cls: '019', name: '綜合業務', caseNo: '02' }],
  templates: [{ label: '公告周知', text: '擬：網路公告周知', level: '第二層決行' }],
};

async function main() {
  // ===== 優化 1：案次號格式偵測與轉換 =====
  {
    const p = makePage('https://edms.tycg.gov.tw/DocEditorHome', '<div></div>');
    p.W.eval(read('edition.js'));
    p.W.eval(read('sign-templates.js'));
    const cs = p.W.GW_CASE_STYLE;
    const incomingDoc = new JSDOM('<body><div>桃園市政府教育局 函<br>受文者：桃園市各國小<br>發文字號：桃教字第1150001234號<br>檔號：115/129/1<br>保存年限：1年</div></body>').window.document;
    const emptyMemoDoc = new JSDOM('<body><div>便簽<br>檔號：115/129/1<br>保存年限：</div></body>').window.document;
    const filedMemoUnpadded = new JSDOM('<body><ol id="檔號"><li data-bullet="檔　　號：">115/129/1</li><li data-bullet="保存年限：">1年</li></ol><div>擬辦方式編輯區</div></body>').window.document;
    const filedMemoPadded = new JSDOM('<body><div>便簽<br>檔 號：115/019/01<br>保存年限：5年</div></body>').window.document;

    check('來文正文不誤判成貴校案次號格式', cs.extractFromDocs([incomingDoc]) === null);
    check('無保存年限的空便簽不誤判', cs.extractFromDocs([emptyMemoDoc]) === null);
    const h1 = cs.extractFromDocs([incomingDoc, filedMemoUnpadded]);
    check('從已立案便簽精準辨識單碼格式（unpadded / 1）且不含檔號與文號', !!h1 && h1.style === 'unpadded' && h1.sample === '1' && Object.keys(h1).length === 2, JSON.stringify(h1));
    const h2 = cs.extractFromDocs([filedMemoPadded]);
    check('從已立案便簽精準辨識補零格式（padded / 01）', !!h2 && h2.style === 'padded' && h2.sample === '01', JSON.stringify(h2));

    const mism = cs.findMismatches(sampleCfg.classes, 'unpadded');
    check('找出與貴校單碼格式不符的設定列', mism.length === 2, JSON.stringify(mism));
    const conv = cs.applyToClasses(sampleCfg.classes, 'unpadded');
    check('批次轉換 01→1、02→2 正確', conv.map((c) => c.caseNo).join(',') === '1,2', JSON.stringify(conv));
    const back = cs.applyToClasses(conv, 'padded');
    check('反向批次轉換 1→01、2→02 正確', back.map((c) => c.caseNo).join(',') === '01,02', JSON.stringify(back));
  }

  // ===== 優化 1 + 優化 3：公文清單簽辦選單整合驗證 =====
  {
    const html = `<table><tr><td class="UltraWebTab1_2">主辦公文(1)</td></tr></table>
<input type="submit" value="查  詢"><table><tr><td>速別</td><td>公文文號</td><td>主旨</td></tr>
<tr><td><input type="image" onclick="javascript:EDMS_Open_File('x')"></td><td onclick="OpenPopMenuUser(event,'1','1150008230')"><a onclick="js_clsGDOC.EDOCWinOpen('376439751Y','376439638X')">1150008230</a></td><td onclick="OpenPopMenuUser(event,'1','1150008230')">轉知競賽</td></tr></table>`;
    // 情境 A：全新新手 + 偵測到貴校為單碼 1，但設定還寫 01
    const p = makePage('https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx', html, {
      gwConfig: sampleCfg,
      gwSchoolCaseStyle: { style: 'unpadded', sample: '1', ts: Date.now() },
    });
    p.W.eval(read('edition.js'));
    p.W.eval(read('sign-templates.js'));
    p.W.GW_APPLY_CONFIG(sampleCfg);
    p.W.eval(read('odis.js'));
    await sleep(200);
    p.d.querySelector('.gw-btn.sign').click();
    await sleep(60);
    const m = p.d.querySelector('.gw-signmenu');
    const autoCb = m.querySelector('input[name=gw-auto]');
    const fg = m.querySelector('.gw-sm-firstguard');
    const cw = m.querySelector('.gw-sm-casewarn');
    const cbtn = m.querySelector('.gw-sm-casebtn');
    check('新手第 1 份：自動傳送預設不打勾且顯示首次試跑保護提示', autoCb.checked === false && !!fg && /首次試跑保護/.test(fg.textContent), JSON.stringify({ checked: autoCb.checked, fg: fg && fg.textContent }));
    check('選單偵測貴校單碼 1 與目前 01 不符時顯示一鍵轉換卡片', !!cw && !!cbtn && /1/.test(cbtn.textContent), cw && cw.textContent);

    // 點一鍵轉換貴校格式 → 直接更新 gwConfig 並立即改好內存中的 C
    cbtn.click();
    await sleep(50);
    check('選單一鍵轉換後，gwConfig 案次號全部改成 1、2 且立刻生效',
      p.store.gwConfig.classes.map((c) => c.caseNo).join(',') === '1,2' && p.W.GW_FILE_CLASSES[0].caseNo === '1',
      JSON.stringify(p.store.gwConfig.classes));

    // 新手沒手動切開關直接按範本 → pendingSign.autoSend 為 false，帶新案次號 1，且不鎖死 signAutoSend: false
    m.querySelector('.gw-sm-tpl[data-i="0"]').click();
    await sleep(50);
    check('新手第 1 份試跑不自動傳送、帶入新案次號 1 且不永久鎖死 signAutoSend',
      p.saved.pendingSign && p.saved.pendingSign.autoSend === false && p.saved.pendingSign.caseNo === '1' && !('signAutoSend' in p.saved),
      JSON.stringify({ pending: p.saved.pendingSign, signAutoSend: p.saved.signAutoSend }));

    // 情境 B：已經成功簽辦過 1 份的老用戶（gwSignSuccessCount: 1）→ 恢復預設打勾，不顯示新手試跑提示
    const pOld = makePage('https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx', html, {
      gwConfig: { ...sampleCfg, classes: [{ cls: '129', name: '教學業務', caseNo: '1' }] },
      gwSchoolCaseStyle: { style: 'unpadded', sample: '1', ts: Date.now() },
      gwSignSuccessCount: 1,
    });
    pOld.W.eval(read('edition.js'));
    pOld.W.eval(read('sign-templates.js'));
    pOld.W.GW_APPLY_CONFIG({ ...sampleCfg, classes: [{ cls: '129', name: '教學業務', caseNo: '1' }] });
    pOld.W.eval(read('odis.js'));
    await sleep(200);
    pOld.d.querySelector('.gw-btn.sign').click();
    await sleep(60);
    const mOld = pOld.d.querySelector('.gw-signmenu');
    check('老用戶（且案次號格式已吻合）：維持自動傳送預設打勾、不顯示新手條也不顯示格式警告',
      mOld.querySelector('input[name=gw-auto]').checked === true && !mOld.querySelector('.gw-sm-firstguard') && !mOld.querySelector('.gw-sm-casewarn'));
  }

  // ===== 優化 2：EDMS 全灰空白編輯區偵測與代碼 A05 =====
  {
    const blankHtml = `<body><div class="RadMenu" id="m1">檔案 簽稿 檢視 簽核流程 傳送 意見</div><div id="ctl00_MainContent_RadToolBar_Editor"></div><div>文稿總管</div></body>`;
    const pBlank = makePage('https://edms.tycg.gov.tw/DocEditorHome', blankHtml);
    pBlank.W.eval(read('diag.js'));
    pBlank.W.eval(read('edms-main.js'));
    check('全灰空白 EDMS（有工具列與文稿總管、無來文無便簽）→ 精準辨識為空白畫面', pBlank.W.__gwIsBlankEditorScreen() === true);
    let errMsg = '';
    try { await pBlank.W.__gwEnsureSign(); } catch (e) { errMsg = e.message; }
    check('空白編輯區拋出專屬白話錯誤且對應代碼 A05',
      /編輯畫面整個空白/.test(errMsg) && pBlank.W.GW_DIAG.classify(errMsg) === 'A05',
      errMsg);

    const normalHtml = `<body><div class="RadMenu" id="m1">檔案 簽稿 檢視</div><div>主旨：測試來文</div><div>文稿總管</div></body>`;
    const pNorm = makePage('https://edms.tycg.gov.tw/DocEditorHome', normalHtml);
    pNorm.W.eval(read('edms-main.js'));
    check('正常載入來文主旨的頁面不誤判為空白畫面', pNorm.W.__gwIsBlankEditorScreen() === false);
  }

  console.log(`${ed}\n  ` + results.join('\n  '));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
}
main().catch((e) => { console.log(results.join('\n')); console.error(e); process.exit(1); });
