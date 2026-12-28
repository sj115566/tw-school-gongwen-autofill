// 自動傳送時跳「『檔號』不可為空白」要認得出來，去重填檔號，不能乾等「線上簽核傳送」視窗（2026-12-01 實例）
// 當時上方本來就有「傳送」，舊版跳過存檔直接按傳送，傳送自動存檔跳出訊息，程式停在「視窗沒有開出來」
// 用法：node test/edms-send.js extension/edms-main.js
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const target = process.argv[2] || 'extension/edms-main.js';

// when：'save' 存檔時跳訊息；'send' 按傳送（自動存檔）才跳
async function run(when) {
  const dom = new JSDOM('<body><div class="RadMenu" id="menu"></div></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  const log = { closed: 0, sendClicks: 0 };
  const showError = () => {
    const box = w.document.createElement('div');
    box.innerHTML = '<div class="rwTitle">系統訊息</div><div class="msg">『檔號』不可為空白<br>狀態碼：406</div><span class="ok">確定</span>';
    box.querySelector('.ok').addEventListener('click', () => { log.closed++; box.remove(); });
    w.document.body.appendChild(box);
  };
  const item = (text) => ({ get_visible: () => true, get_enabled: () => true,
    click: () => { if (text === '儲存' && when === 'save') showError(); if (text === '傳送') { log.sendClicks++; if (when === 'send') showError(); } } });
  w.$find = () => ({ findItemByText: (t) => (t === '傳送' || t === '儲存' ? item(t) : null) });
  w.eval(fs.readFileSync(target, 'utf8'));
  let err = null;
  try { await w.__gwSendSign({ fileClass: '019/01', caseNo: '01' }); } catch (e) { err = e.message; }
  return { err, ...log };
}

async function run306Guard() {
  const dom = new JSDOM('<body><div class="RadMenu" id="menu"></div><div class="contentFormat">檔號</div></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  const log = { saveClicks: 0, fileNoClicks: 0, closed: 0 };
  w.document.querySelector('.contentFormat').addEventListener('click', () => { log.fileNoClicks++; });
  const show306 = () => {
    const box = w.document.createElement('div');
    box.className = 'rwDialog';
    box.innerHTML = '<div class="rwTitle">系統訊息</div><div class="rwContent"><div class="msg">儲存失敗!<br>分類號未立案，請洽詢機關檔案管理人員立案!<br>狀態碼：306</div></div><span class="ok">確定</span>';
    box.querySelector('.ok').addEventListener('click', () => { log.closed++; box.remove(); });
    w.document.body.appendChild(box);
  };
  const item = (text) => ({ get_visible: () => true, get_enabled: () => true,
    click: () => { if (text === '儲存') { log.saveClicks++; show306(); } } });
  w.$find = () => ({ findItemByText: (t) => (t === '傳送' || t === '儲存' ? item(t) : null) });
  w.eval(fs.readFileSync(target, 'utf8'));
  let err = null;
  let fix = null;
  try { await w.__gwSendSign({ fileClass: '119', caseNo: '01' }); } catch (e) { err = e.message; fix = e.gwFix; }
  return { err, fix, ...log };
}

// 2026-12-28 DevTools 實機驗證回歸測試：
// 畫面上已經有「傳送」按鈕時，若 api/DocService/saveDoc 還在請求中或回報 rejected（例如 306 晚一點才跳窗），
// 絕不可提早誤判存檔成功而搶按「傳送」造成雙重存檔競態！
async function runSaveRaceGuard() {
  const dom = new JSDOM('<body><div class="RadMenu" id="menu"></div><div id="ctl00_MainContent_RadToolBar_Editor"></div></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  const log = { saveDocCalls: 0, sendClicks: 0, menuSaveClicks: 0, toolbarSaveClicks: 0 };
  // 模擬畫面上已經有「傳送」與「儲存」選單（代表已存過草稿的便簽）
  const menuItem = (text) => ({
    get_visible: () => true,
    get_enabled: () => true,
    click: () => {
      if (text === '儲存') log.menuSaveClicks++;
      if (text === '傳送') log.sendClicks++;
    },
  });
  w.$find = (id) => {
    if (id === 'ctl00_MainContent_RadToolBar_Editor') {
      return {
        get_items: () => ({
          get_count: () => 1,
          getItem: () => ({
            get_value: () => 'Doc_Save',
            get_visible: () => true,
            get_enabled: () => true,
            click: () => { log.toolbarSaveClicks++; },
          }),
        }),
      };
    }
    return { findItemByText: (t) => (t === '傳送' || t === '儲存' ? menuItem(t) : null) };
  };
  // 模擬 jQuery.Deferred + docFileManage.saveDoc(1, d) 耗時 500ms 後 reject 並彈出 306
  w.jQuery = {
    Deferred: (fn) => {
      let okCb = null;
      let failCb = null;
      const d = {
        resolve: () => okCb && okCb(),
        reject: () => failCb && failCb(),
        then: (a, b) => { okCb = a; failCb = b; },
      };
      fn(d);
      return d;
    },
    when: (d) => d,
  };
  w.docFileManage = {
    Edit_Mode: 'Edit',
    Open_Mode: 'DOC_Edit',
    saveDoc: (mode, def) => {
      log.saveDocCalls++;
      setTimeout(() => {
        const box = w.document.createElement('div');
        box.className = 'rwDialog';
        box.innerHTML = '<div class="rwTitle">系統訊息</div><div class="rwContent"><div class="msg">儲存失敗!<br>分類號未立案!<br>狀態碼：306</div></div>';
        w.document.body.appendChild(box);
        if (def && def.reject) def.reject();
      }, 500);
    },
  };
  w.eval(fs.readFileSync(target, 'utf8'));
  let err = '';
  try { await w.__gwSendSign({ fileClass: '129', caseNo: '01' }); } catch (e) { err = e.message; }

  // 另測：沒有 docFileManage.saveDoc 時，優先點藍色工具列磁片鈕（Doc_Save）而不是上排文字選單
  delete w.docFileManage;
  const dom2 = new JSDOM('<body><div class="RadMenu" id="menu"></div><div id="ctl00_MainContent_RadToolBar_Editor"></div></body>', { runScripts: 'outside-only' });
  const w2 = dom2.window;
  w2.Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  let tbClicked = 0;
  let mnClicked = 0;
  w2.$find = (id) => {
    if (id === 'ctl00_MainContent_RadToolBar_Editor') {
      return {
        get_items: () => ({
          get_count: () => 1,
          getItem: () => ({
            get_value: () => 'Doc_Save',
            get_visible: () => true,
            get_enabled: () => true,
            click: () => {
              tbClicked++;
              const box = w2.document.createElement('div');
              box.className = 'rwDialog';
              box.innerHTML = '<div class="rwTitle">系統訊息</div><div class="rwContent"><div class="msg">儲存失敗!<br>分類號未立案!<br>狀態碼：306</div></div>';
              w2.document.body.appendChild(box);
            },
          }),
        }),
      };
    }
    return { findItemByText: (t) => (t === '儲存' ? { get_visible: () => true, get_enabled: () => true, click: () => { mnClicked++; } } : null) };
  };
  w2.eval(fs.readFileSync(target, 'utf8'));
  try { await w2.__gwSendSign({ fileClass: '129', caseNo: '01' }); } catch (e) { /* expected 306 */ }
  return { err, ...log, tbClicked, mnClicked };
}

function runPreflightGuard() {
  const dom404 = new JSDOM('<body><div class="rwDialog"><div class="rwTitle">系統訊息</div><div class="rwContent"><div class="msg">檔案不存在!開啟失敗，檔案[]<br>狀態碼：404</div></div></div></body>', { runScripts: 'outside-only' });
  dom404.window.Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  dom404.window.eval(fs.readFileSync(target, 'utf8'));
  let err404 = '';
  try { dom404.window.__gwPreflightGuard(); } catch (e) { err404 = e.message; }

  const domTok = new JSDOM('<body><div class="rwDialog"><div class="rwTitle">系統訊息</div><div class="rwContent"><div class="msg">Token()已失效，請按F5重新整理畫面！</div></div></div></body>', { runScripts: 'outside-only' });
  domTok.window.Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  domTok.window.eval(fs.readFileSync(target, 'utf8'));
  let errTok = '';
  try { domTok.window.__gwPreflightGuard(); } catch (e) { errTok = e.message; }
  return { err404, errTok };
}

function runVerticalSplitGuard() {
  // 模擬垂直分割檢視：#DocPromptArea 被公文系統設為 .docPrompt-hide（display:none）
  // 1. 還沒開便簽前：prom_fileNo 帶有 contentNone，不應誤判便簽已開啟
  const domBefore = new JSDOM(`<body>
    <div id="DocPromptArea" class="docPrompt-hide" style="display:none">
      <div id="prom_fileNo" class="contentFormat color_Red contentNone">檔號</div>
      <div id="prom_decisivenss" class="contentFormat color_Red contentNone">決行層級</div>
    </div>
  </body>`, { runScripts: 'outside-only' });
  domBefore.window.Element.prototype.getClientRects = function () { return []; };
  domBefore.window.eval(fs.readFileSync(target, 'utf8'));
  const beforeBtn = domBefore.window.__gwSideBtn(/^檔\s*號$/);

  // 2. 開便簽後（仍處於垂直分割窄寬度 docPrompt-hide）：prom_fileNo 與 prom_decisivenss 已移除 contentNone 並帶 textButtonMode
  const domAfter = new JSDOM(`<body>
    <div id="DocPromptArea" class="docPrompt-hide" style="display:none">
      <div id="prom_fileNo" class="contentFormat color_Red textButtonMode">檔號</div>
      <div id="prom_decisivenss" class="contentFormat color_Red textButtonMode">決行層級</div>
    </div>
    <ol id="檔號"><li data-bullet="檔　　號：">115/019/01</li><li data-bullet="保存年限：">5年</li></ol>
  </body>`, { runScripts: 'outside-only' });
  domAfter.window.Element.prototype.getClientRects = function () { return []; };
  domAfter.window.eval(fs.readFileSync(target, 'utf8'));
  const afterFileBtn = domAfter.window.__gwSideBtn(/^檔\s*號$/);
  const afterDecBtn = domAfter.window.__gwSideBtn(/^決行層級$/);
  const keep = domAfter.window.__gwKeepYear();
  return {
    beforeNull: !beforeBtn,
    afterFileId: afterFileBtn && afterFileBtn.id,
    afterDecId: afterDecBtn && afterDecBtn.id,
    keep,
  };
}

function runDecisionGateGuard() {
  const dom = new JSDOM('<body></body>', { runScripts: 'outside-only' });
  dom.window.eval(fs.readFileSync(target, 'utf8'));
  const chk = dom.window.__gwCheckSendSign;
  return {
    offBlocks: !!chk('決行', '', { allowDecisionSend: false, level: '第二層決行' }, '第二層決行'),
    l2Allows: chk('決行', '', { allowDecisionSend: true, level: '第二層決行' }, '第二層決行') === '',
    l1Blocks: /不是「第二層決行」/.test(chk('決行', '', { allowDecisionSend: true, level: '第一層決行' }, '第一層決行')),
    pageL1Blocks: /不是「第二層決行」/.test(chk('決行', '', { allowDecisionSend: true, level: '第二層決行' }, '第一層決行')),
    coReviewBlocks: /會辦意見/.test(chk('決行', '', { allowDecisionSend: true, level: '第二層決行', reviewKind: 'co' }, '第二層決行')),
    sendDocBlocks: /誤發文/.test(chk('決行並發文', '', { allowDecisionSend: true, level: '第二層決行' }, '第二層決行')),
    returnBlocks: /退回/.test(chk('退回承辦人', '王小明', { allowDecisionSend: true, level: '第二層決行' }, '第二層決行')),
  };
}

async function runCoUnitsExactMatch() {
  const dom = new JSDOM('<body><div class="textButtonMode">會辦單位</div><iframe id="coFrame"></iframe></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  const fd = w.frames[0].document;
  fd.body.innerHTML = '<div id="RadTreeView_Unit"></div><table class="RadGrid"><tbody><tr class="rgRow"><td>人事室王小明</td></tr></tbody></table><input type="radio" id="rdoParallel"><button id="ribSelect"></button><button id="RadButtonOK"></button>';
  w.frames[0].Element.prototype.getClientRects = function () { return [{ width: 1, height: 1 }]; };
  const selected = [];
  const mkNode = (text, children = []) => ({
    get_text: () => text,
    get_expanded: () => true,
    expand: () => {},
    select: () => { selected.push(text); },
    get_nodes: () => ({ get_count: () => children.length, getItem: (i) => children[i] }),
  });
  const chPerson = mkNode('王大明');
  const nHr = mkNode('人事室', [chPerson]);
  const nAc = mkNode('會計室', [mkNode('王大明')]);
  const allNodes = [nHr, chPerson, nAc, nAc.get_nodes().getItem(0)];
  w.frames[0].$find = (id) => {
    if (id === 'RadTreeView_Unit') return { get_allNodes: () => allNodes };
    if (id === 'ribSelect') return { click: () => {
      const tr = fd.createElement('tr');
      tr.className = 'rgRow';
      tr.innerHTML = '<td>' + selected[selected.length - 1] + '</td>';
      fd.querySelector('.RadGrid tbody').appendChild(tr);
    } };
    if (id === 'RadButtonOK') return { click: () => { fd.getElementById('RadTreeView_Unit').remove(); } };
    return null;
  };
  w.eval(fs.readFileSync(target, 'utf8'));
  await w.__gwSetCoUnits([{ unit: '人事室', parent: '' }]);
  return selected;
}

// 回歸測試（2026-12-26 實機案例）：按下「確定」後 localhost:61161 憑證簽章小窗還開著（或 RadWindow 還在 PostBack）時，
// 就算 iframe 裡的 rtbcPIN_CODE 先消失，也絕不可提前判定歸檔成功並關閉公文製作視窗！
async function runArchiveWaitForSigning() {
  const dom = new JSDOM(`<body>
    <div class="RadMenu" id="menu"></div>
    <div class="RadWindow" id="rwSend"><iframe id="sendFrame"></iframe></div>
  </body>`, { runScripts: 'outside-only' });
  const w = dom.window;
  const d = w.document;
  w.Element.prototype.getClientRects = function () {
    return this.style && this.style.display === 'none' ? [] : [{ width: 100, height: 40 }];
  };
  let menuActive = true;
  const sendItem = { get_visible: () => menuActive, get_enabled: () => menuActive, click: () => {} };
  w.$find = () => ({ findItemByText: (t) => (t === '傳送歸檔' ? sendItem : null) });

  const rw = d.getElementById('rwSend');
  const iframe = d.getElementById('sendFrame');
  const fw = iframe.contentWindow;
  const fd = iframe.contentDocument;
  fw.Element.prototype.getClientRects = function () {
    return this.style && this.style.display === 'none' ? [] : [{ width: 80, height: 24 }];
  };
  fw.$find = () => ({});
  fd.body.innerHTML = `
    <input id="rcbcEVN_NAME_Input" value="存查歸檔">
    <input id="rcbcUSER_NAME_Input" value="檔管人員">
    <input id="rtbcPIN_CODE" value="******">
    <button id="RadButtonOK" type="button">確定</button>
  `;
  const okBtn = fd.getElementById('RadButtonOK');
  d.elementFromPoint = () => iframe;
  fd.elementFromPoint = () => okBtn;
  const fakePopup = { closed: false };
  fw.open = () => fakePopup;
  // 模擬按下「確定」後公文系統立刻開 localhost:61161 並把 iframe 裡的 rtbcPIN_CODE 藏起來（或 PostBack 重載）
  okBtn.addEventListener('click', () => {
    fw.open('http://localhost:61161/popupForm');
    fd.getElementById('rtbcPIN_CODE').style.display = 'none';
  });
  // 模擬背景 trustedClick 真的點擊 #RadButtonOK
  w.addEventListener('message', (ev) => {
    if (ev.data && ev.data.type === 'GW_TRUSTED_CLICK') {
      okBtn.click();
      w.dispatchEvent(new w.MessageEvent('message', { source: w, data: { type: 'GW_TRUSTED_CLICK_RESULT', ok: true } }));
    }
  });
  w.eval(fs.readFileSync(target, 'utf8'));

  let done = false;
  let err = null;
  const p = new Promise((resolve) => {
    w.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'GW_ARCHIVE_DONE') {
        if (ev.data.ok) done = true;
        else err = ev.data.msg || 'failed';
        resolve();
      }
    });
  });
  w.dispatchEvent(new w.MessageEvent('message', { source: w, data: { type: 'GW_ARCHIVE', docNo: '1150007851' } }));
  await new Promise((r) => setTimeout(r, 3400));
  const prematureWhilePopupOpen = done;

  // 1) 關掉 localhost:61161 簽章小窗，但 RadWindow 仍開著 → 仍不可判定完成
  fakePopup.closed = true;
  await new Promise((r) => setTimeout(r, 900));
  const prematureWhileDialogOpen = done;

  // 2) RadWindow 關閉，但頁面上「傳送歸檔」選單還在（表示編輯器尚未完成送出轉空白頁）→ 仍不可判定完成
  rw.style.display = 'none';
  await new Promise((r) => setTimeout(r, 900));
  const prematureWhileMenuStillOn = done;

  // 3) 真正歸檔完成：頁面切為空白首頁（「傳送歸檔」選單消失）→ 此時才應順利完成！
  menuActive = false;
  await Promise.race([p, new Promise((r) => setTimeout(r, 3000))]);
  return { prematureWhilePopupOpen, prematureWhileDialogOpen, prematureWhileMenuStillOn, done, err };
}

(async () => {
  const results = [];
  for (const when of ['save', 'send']) {
    const r = await run(when);
    // 測試頁沒有「檔號」按鈕，所以走到重填檔號那一步就會停在「找不到「檔號」按鈕」＝有認出訊息、有去重填
    const ok = r.closed === 1 && /找不到「檔號」按鈕/.test(r.err || '');
    results.push(`${ok ? '通過' : '失敗'}：${when === 'save' ? '存檔' : '按傳送'}時跳檔號訊息 → 關掉訊息並重填檔號${ok ? '' : '\n      ' + JSON.stringify(r)}`);
  }
  const r306 = await run306Guard();
  const ok306 = r306.saveClicks === 1 && r306.fileNoClicks === 0 && r306.closed === 0
    && r306.fix && r306.fix.field === 'cls' && r306.fix.fileClass === '119' && r306.fix.caseNo === '01' && r306.fix.altCaseNo === '1'
    && /可能是 1/.test(r306.err || '') && /已安全暫停/.test(r306.err || '');
  results.push(`${ok306 ? '通過' : '失敗'}：遇 306 分類號未立案立即安全煞車、絕不連撞第 2 次存檔，並附結構化建議案次號${ok306 ? '' : '\n      ' + JSON.stringify(r306)}`);

  const sr = await runSaveRaceGuard();
  const okSr = sr.saveDocCalls === 1 && sr.sendClicks === 0 && sr.menuSaveClicks === 0 && /306/.test(sr.err || '') && sr.tbClicked === 1 && sr.mnClicked === 0;
  results.push(`${okSr ? '通過' : '失敗'}：存檔精準等待 saveDoc 完成防競態（失敗時就算已有傳送鈕也絕不搶按），無 API 時優先點工具列磁片鈕 Doc_Save${okSr ? '' : '\n      ' + JSON.stringify(sr)}`);

  const pf = runPreflightGuard();
  const okPf = /404/.test(pf.err404) && /文稿總管/.test(pf.err404) && /Token 失效/.test(pf.errTok) && /重新打開/.test(pf.errTok);
  results.push(`${okPf ? '通過' : '失敗'}：開工前健康檢查可攔截 404 檔案不存在與 Token 失效並安全停手${okPf ? '' : '\n      ' + JSON.stringify(pf)}`);

  const vs = runVerticalSplitGuard();
  const okVs = vs.beforeNull && vs.afterFileId === 'prom_fileNo' && vs.afterDecId === 'prom_decisivenss' && vs.keep === '5年';
  results.push(`${okVs ? '通過' : '失敗'}：垂直分割檢視隱藏 DocPromptArea 時仍可辨識已開啟的檔號／決行層級按鈕並讀取保存年限${okVs ? '' : '\n      ' + JSON.stringify(vs)}`);

  const dg = runDecisionGateGuard();
  const okDg = dg.offBlocks && dg.l2Allows && dg.l1Blocks && dg.pageL1Blocks && dg.coReviewBlocks && dg.sendDocBlocks && dg.returnBlocks;
  results.push(`${okDg ? '通過' : '失敗'}：自動決行安全閘門嚴格核對第二層決行，會辦意見／第一層／決行並發文／退回一律攔截${okDg ? '' : '\n      ' + JSON.stringify(dg)}`);

  const coSel = await runCoUnitsExactMatch();
  const okCo = coSel.length === 1 && coSel[0] === '人事室';
  results.push(`${okCo ? '通過' : '失敗'}：已選清單有「人事室王小明」時，仍會正確加入「人事室」不被子字串誤跳過${okCo ? '' : '\n      ' + JSON.stringify(coSel)}`);

  const archWait = await runArchiveWaitForSigning();
  const okArch = !archWait.prematureWhilePopupOpen && !archWait.prematureWhileDialogOpen
    && !archWait.prematureWhileMenuStillOn && archWait.done && !archWait.err;
  results.push(`${okArch ? '通過' : '失敗'}：歸檔按確定後，憑證簽章小窗／傳送框／傳送歸檔選單未結束前絕不提前判定成功${okArch ? '' : '\n      ' + JSON.stringify(archWait)}`);

  console.log(target + '\n  ' + results.join('\n  '));
  process.exit(results.every((x) => x.startsWith('通過')) ? 0 : 1);
})();
