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
    && r306.fix && r306.fix.field === 'cls' && /可能是 1/.test(r306.err || '') && /已安全暫停/.test(r306.err || '');
  results.push(`${ok306 ? '通過' : '失敗'}：遇 306 分類號未立案立即安全煞車、絕不連撞第 2 次存檔，並提示建議案次號${ok306 ? '' : '\n      ' + JSON.stringify(r306)}`);

  const pf = runPreflightGuard();
  const okPf = /404/.test(pf.err404) && /文稿總管/.test(pf.err404) && /Token 失效/.test(pf.errTok) && /重新打開/.test(pf.errTok);
  results.push(`${okPf ? '通過' : '失敗'}：開工前健康檢查可攔截 404 檔案不存在與 Token 失效並安全停手${okPf ? '' : '\n      ' + JSON.stringify(pf)}`);

  console.log(target + '\n  ' + results.join('\n  '));
  process.exit(results.every((x) => x.startsWith('通過')) ? 0 : 1);
})();
