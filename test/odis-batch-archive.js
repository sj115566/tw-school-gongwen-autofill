// 批次歸檔：編輯視窗回報「歸檔成功」才算完成；公文只是從這一頁消失（清單載入中、換頁、換分頁）不可以算完成
// 用法：node test/odis-batch-archive.js extension/odis.js
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const target = process.argv[2] || 'extension/odis.js';
const ed = target.includes('extension-office') ? 'extension-office' : 'extension';
const A = '1150001010', B = '1150001011';
let bad = 0;
const check = (name, cond, info = '') => { if (!cond) bad++; console.log(`${cond ? '通過' : '失敗'}：${name}${cond || !info ? '' : `（${info}）`}`); };

async function start() {
  const row = (no) => `<tr><td onclick="OpenPopMenuUser(event,'a','${no}')">${no}<a onclick="EDOCWinOpen('1','g')">檢視</a></td><td>測試機關</td><td>測試主旨</td><td>存查</td><td><input type="button" value="傳送" onclick="GDMS_Message('${no}')"></td></tr>`;
  const html = `<input type="button" value="查 詢"><table id="list"><tr><th>文號</th><th>機關</th><th>主旨</th><th>結案方式</th><th>動作</th></tr>${row(A)}${row(B)}</table>`;
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx' });
  const w = dom.window, d = w.document;
  // 假時鐘：不用真的等 90 秒
  let now = 1800000000000, seq = 0;
  const timers = new Map();
  w.Date.now = () => now;
  w.setTimeout = (fn, ms = 0) => { timers.set(++seq, { fn, at: now + ms }); return seq; };
  w.setInterval = (fn, ms) => { timers.set(++seq, { fn, at: now + ms, every: ms }); return seq; };
  w.clearTimeout = w.clearInterval = (id) => { timers.delete(id); };
  const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
  const wait = async (ms) => {
    await flush();
    const end = now + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
      if (!due) break;
      const [id, t] = due;
      now = Math.max(now, t.at);
      if (t.every) t.at = now + t.every; else timers.delete(id);
      t.fn();
      await flush();
    }
    now = end;
    await flush();
  };
  // 假儲存空間：set 會通知 onChanged
  const store = {}, subs = [];
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const local = {
    get: (k, cb) => { const o = {}; for (const x of [].concat(k)) if (x in store) o[x] = copy(store[x]); if (cb) cb(o); return Promise.resolve(o); },
    set: (o) => { const ch = {}; for (const x in o) { ch[x] = { newValue: copy(o[x]) }; store[x] = copy(o[x]); } subs.forEach((f) => f(ch, 'local')); return Promise.resolve(); },
    remove: (k) => { for (const x of [].concat(k)) delete store[x]; return Promise.resolve(); },
  };
  w.chrome = { storage: { local, onChanged: { addListener: (f) => subs.push(f) } }, runtime: { sendMessage() {} } };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const sent = [];
  for (const b of d.querySelectorAll('#list input')) b.addEventListener('click', () => sent.push(b.closest('tr').cells[0].firstChild.textContent));
  for (const f of [`${ed}/edition.js`, `${ed}/sign-templates.js`, target]) w.eval(fs.readFileSync(f, 'utf8'));
  await flush();
  d.querySelector('.gw-btn.batch-archive').click();
  d.querySelector('#gw-bm-all').click();
  d.querySelector('#gw-bm-go').click();
  await wait(3000);
  return {
    d, store, sent, wait,
    st: () => store.archiveBatch,
    bar: () => (d.querySelector('#gw-batch-bar') || { textContent: '' }).textContent,
    text: () => d.body.textContent,
    hide: (no) => { for (const tr of [...d.querySelectorAll('#list tr')]) if (tr.textContent.includes(no)) tr.remove(); },
    result: (docNo, ok, msg = '') => local.set({ lastArchive: { docNo, ok, msg, ts: now } }),
    submitted: (docNo, closed, closedTs = now) => local.set({ archiveSubmitted: { docNo, tabId: 99, ts: now, closed, closedTs } }),
    resume: async () => { d.querySelector('#gw-bb-resume').click(); await flush(); },
  };
}

(async () => {
  let t = await start();
  check('開始後只送出第一件', t.sent.join() === A, t.sent.join());
  t.hide(A);
  await t.wait(20000);
  check('第一件從清單消失、還沒收到結果 → 不算完成', !(t.st().done || []).includes(A), t.bar());
  check('　也不會搶著送第二件（第一件可能還在簽章）', t.sent.join() === A, t.sent.join());
  await t.result(A, true);
  await t.wait(5000);
  check('收到歸檔成功 → 算完成並接著送第二件', (t.st().done || []).join() === A && t.sent.join() === `${A},${B}`, t.bar());
  await t.result(B, true);
  await t.wait(5000);
  check('兩件都成功 → 顯示完成、共送出 2 件', !t.st() && /批次歸檔完成！共送出 2 件/.test(t.text()));

  t = await start();
  t.hide(A);
  await t.wait(120000);
  check('一直沒收到結果 → 暫停請老師看，不算完成', !!t.st() && t.st().paused === true && !(t.st().done || []).length && t.sent.join() === A, t.bar() || '批次已結束');
  if (t.st() && t.st().paused) {
    await t.result(A, true);
    await t.wait(5000);
    check('暫停後才收到成功 → 自動算完成並繼續', (t.st().done || []).join() === A && t.sent.join() === `${A},${B}`, t.bar());
  } else check('暫停後才收到成功 → 自動算完成並繼續', false, '沒有暫停');

  t = await start();
  await t.wait(120000);
  check('還在清單上但一直沒結果（視窗沒開出來）→ 暫停，不重送', !!t.st() && t.st().paused === true && t.sent.join() === A, t.bar());

  t = await start();
  await t.result(A, false, '憑證 PIN 碼沒有記住');
  await t.wait(5000);
  check('歸檔失敗 → 暫停', t.st().paused === true && !(t.st().done || []).length, t.bar());
  await t.resume();
  await t.wait(5000);
  check('按繼續 → 送第二件，第一件不重送', t.sent.join() === `${A},${B}`, t.sent.join() + '｜' + t.bar());
  check('　第一件不算完成', !((t.st() || {}).done || []).includes(A));
  await t.result(B, true);
  await t.wait(5000);
  check('結束訊息：共送出 1 件，並列出待確認的文號', !t.st() && /共送出 1 件/.test(t.text()) && new RegExp(`1 件[^。]*確認[^。]*${A}`).test(t.text()) && !/批次歸檔完成！/.test(t.text()));

  // 新情境 5：已按歸檔確定但公文系統直接關窗沒來得及送 GW_ARCHIVE_DONE → 編輯視窗關閉＋該筆已從決行清單消失 → 自動算完成並送第二件
  t = await start();
  await t.submitted(A, false, 0);
  t.hide(A);
  await t.wait(8000);
  check('已按確定但編輯視窗尚未關閉 → 不搶先算完成、不中斷簽章', !(t.st().done || []).includes(A) && t.sent.join() === A, t.bar());
  await t.submitted(A, true);
  await t.wait(6000);
  check('已按確定且編輯視窗關閉＋清單已移除 → 自動算完成並續送第二件', (t.st().done || []).join() === A && t.sent.join() === `${A},${B}`, t.bar());
  await t.result(B, true);
  await t.wait(5000);
  check('第二件也完成 → 顯示批次歸檔完成！共送出 2 件', !t.st() && /批次歸檔完成！共送出 2 件/.test(t.text()));

  // 新情境 6：已按確定且編輯視窗關閉，但重整後該筆仍在清單上 → 立刻暫停提示未歸檔，不乾等 90 秒
  t = await start();
  t.store.archiveBatch.reloadedFor = A;
  await t.submitted(A, true);
  await t.wait(6000);
  check('編輯視窗已關但公文仍在清單上 → 立即暫停並提示尚未歸檔', !!t.st() && t.st().paused === true && /還在決行清單上/.test(t.bar()) && t.sent.join() === A, t.bar());

  // 新情境 7：進行中（未暫停）且清單已看不到第一件、沒收到回報時，點「▶ 檢查並續送」立刻轉暫停給提示，不再毫無反應
  t = await start();
  t.hide(A);
  await t.resume();
  await t.wait(500);
  check('進行中按「檢查並續送」若公文已不在清單 → 立即提示並可按繼續送第二件', !!t.st() && t.st().paused === true && /已不在清單上/.test(t.bar()), t.bar());
  await t.resume();
  await t.wait(5000);
  check('　接著按「看過了，繼續下一件」→ 立刻送出第二件', t.sent.join() === `${A},${B}`, t.sent.join());

  // 新情境 8：第 1 件剛歸檔成功、排程等待送第 2 件期間按下「停止批次」→ 立即取消排程與 pendingArchive，第 2 件絕不送出
  t = await start();
  await t.result(A, true);
  await t.wait(2900); // 推進 tickArchiveBatch 並排入下一次送件 timer（尚未到期）
  const stopBtn = t.d.querySelector('#gw-bb-stop');
  if (stopBtn) stopBtn.click();
  await t.wait(10000);
  check('排程等待下一件時按「停止批次」→ 取消計時器且清掉 pendingArchive，絕不送出第二件',
    !t.st() && !t.store.pendingArchive && t.sent.join() === A,
    `sent=${t.sent.join()}, pending=${JSON.stringify(t.store.pendingArchive)}`);

  console.log(bad ? `✗ 共 ${bad} 項失敗` : '✓ 批次歸檔測試全部通過');
  process.exit(bad ? 1 : 0);
})();
