// 批次歸檔分頁擴充：自動偵測「每頁顯示」分頁並一鍵展開最大筆數、展開後自動重開核對窗、跑完還有剩自動提示續批
// 用法：node test/odis-batch-pagination.js extension/odis.js
const { JSDOM, VirtualConsole } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');

const target = process.argv[2] || 'extension/odis.js';
const ed = target.includes('extension-office') ? 'extension-office' : 'extension';
let bad = 0;
const check = (name, cond, info = '') => {
  if (!cond) bad++;
  console.log(`${cond ? '通過' : '失敗'}：${name}${cond || !info ? '' : `（${info}）`}`);
};

function makeStore(initial = {}) {
  const store = JSON.parse(JSON.stringify(initial));
  const subs = [];
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const local = {
    get: (k, cb) => {
      const o = {};
      for (const x of [].concat(k)) if (x in store) o[x] = copy(store[x]);
      if (cb) cb(o);
      return Promise.resolve(o);
    },
    set: (o) => {
      const ch = {};
      for (const x in o) {
        ch[x] = { newValue: copy(o[x]) };
        store[x] = copy(o[x]);
      }
      subs.forEach((f) => f(ch, 'local'));
      return Promise.resolve();
    },
    remove: (k) => {
      for (const x of [].concat(k)) delete store[x];
      return Promise.resolve();
    },
  };
  return { store, subs, local };
}

function buildHtml({ total = 43, curPage = 1, totalPages = 5, pageSize = 10, options = [10, 20, 30, 50, 100], rows = [] }) {
  const rowHtml = rows.map((r) => `<tr>
    <td onclick="OpenPopMenuUser(event,'a','${r.no}')">${r.no}<a onclick="EDOCWinOpen('1','g')">檢視</a></td>
    <td>${r.agency || '測試機關'}</td>
    <td>${r.subject || '測試主旨' + r.no}</td>
    <td>${r.how || '存查'}</td>
    <td><input type="button" value="傳送" onclick="GDMS_Message('${r.no}')"></td>
  </tr>`).join('');
  const optHtml = options.map((n) => `<option value="${n}"${n === pageSize ? ' selected' : ''}>${n}</option>`).join('');
  const infoBlock = total > 0 ? `<table><tr><td></td><td>
    目前資料共${total} 筆 | 目前資料位置 ${curPage}/${totalPages} 頁<br>
    每頁顯示 <select id="ddlPageSize">${optHtml}</select> 筆 友善列印
  </td></tr></table>` : `<input type="button" value="查 詢">`;
  return `<!doctype html><html><body>${infoBlock}
    <table id="list"><tr><th>文號</th><th>機關</th><th>主旨</th><th>結案方式</th><th>動作</th></tr>${rowHtml}</table>
  </body></html>`;
}

async function mountPage(pageOpts, sharedStore = null, startNow = 1800000000000) {
  const stObj = sharedStore || makeStore();
  const vc = new VirtualConsole();
  vc.on('error', () => {}); // 忽略 jsdom 未實作 location.assign/reload 的訊息
  const dom = new JSDOM(buildHtml(pageOpts), {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'https://odis.tycg.gov.tw/USER/USER_LIST_WORK_Commit.aspx',
    virtualConsole: vc,
  });
  const w = dom.window;
  const d = w.document;
  let now = startNow;
  let seq = 0;
  const timers = new Map();
  w.Date.now = () => now;
  w.setTimeout = (fn, ms = 0) => { timers.set(++seq, { fn, at: now + ms }); return seq; };
  w.setInterval = (fn, ms) => { timers.set(++seq, { fn, at: now + ms, every: ms }); return seq; };
  w.clearTimeout = w.clearInterval = (id) => { timers.delete(id); };
  const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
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
  w.chrome = {
    storage: { local: stObj.local, onChanged: { addListener: (f) => stObj.subs.push(f) } },
    runtime: { sendMessage() {} },
  };
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  const sent = [];
  for (const b of d.querySelectorAll('#list input')) {
    b.addEventListener('click', () => sent.push(b.closest('tr').cells[0].firstChild.textContent));
  }
  const changeEvents = [];
  const sel = d.querySelector('#ddlPageSize');
  if (sel) {
    sel.addEventListener('change', () => {
      changeEvents.push({
        value: sel.value,
        hasReopenFlag: !!stObj.store.batchExpandReopen,
      });
    });
  }
  for (const f of [`${ed}/edition.js`, `${ed}/sign-templates.js`, target]) {
    w.eval(fs.readFileSync(f, 'utf8'));
  }
  await flush();
  return {
    w, d, stObj, store: stObj.store, sent, changeEvents, flush, wait,
    getNow: () => now,
    result: (docNo, ok, msg = '') => stObj.local.set({ lastArchive: { docNo, ok, msg, ts: now } }),
  };
}

const R = (nos) => nos.map((no) => ({ no }));

(async () => {
  // 1. 多頁偵測：按鈕顯示 (2／共43)，彈窗出現一鍵展開每頁 100 筆
  let p = await mountPage({ total: 43, curPage: 1, totalPages: 5, pageSize: 10, rows: R(['1150002001', '1150002002']) });
  const btn1 = p.d.querySelector('.gw-btn.batch-archive');
  check('多頁時按鈕標示本頁與總筆數', btn1 && /2／共43/.test(btn1.textContent), btn1 && btn1.textContent);
  btn1.click();
  await p.flush();
  const expBtn = p.d.querySelector('#gw-bm-expand');
  check('多頁且未達上限時彈窗顯示「一鍵展開每頁 100 筆」', !!expBtn && /100/.test(expBtn.textContent), expBtn && expBtn.textContent);
  const expBox = p.d.querySelector('#gw-bm-expand-box');
  check('展開提示卡顯示總筆數與頁次', !!expBox && /43/.test(expBox.textContent) && /1\/5/.test(expBox.textContent), expBox && expBox.textContent);

  // 2. 單頁全顯示（total=8, 1/1 頁, pageSize=10）→ 不顯示「／共」也不顯示展開按鈕
  p = await mountPage({ total: 8, curPage: 1, totalPages: 1, pageSize: 10, rows: R(['1150002001', '1150002002']) });
  const btn2 = p.d.querySelector('.gw-btn.batch-archive');
  check('單頁已全顯示時按鈕維持純筆數', btn2 && /批次歸檔 \(2\)$/.test(btn2.textContent.trim()), btn2 && btn2.textContent);
  btn2.click();
  await p.flush();
  check('單頁已全顯示時不出現展開按鈕', !p.d.querySelector('#gw-bm-expand'));

  // 3. 已切換至最大 100 筆但仍有第 2 頁（total=150, 1/2 頁）→ 不顯示展開鍵，但顯示續批說明
  p = await mountPage({ total: 150, curPage: 1, totalPages: 2, pageSize: 100, rows: R(['1150002001', '1150002002']) });
  const btn3 = p.d.querySelector('.gw-btn.batch-archive');
  check('破百多頁時按鈕標示總筆數', btn3 && /2／共150/.test(btn3.textContent), btn3 && btn3.textContent);
  btn3.click();
  await p.flush();
  const box3 = p.d.querySelector('#gw-bm-expand-box');
  check('已達單頁最大筆數時不出現展開按鈕，改顯示續批提示', !p.d.querySelector('#gw-bm-expand') && !!box3 && /100/.test(box3.textContent) && /續批/.test(box3.textContent), box3 && box3.textContent);

  // 4. 點擊「一鍵展開每頁 100 筆」：先存旗標再改下拉並觸發 change；重新載入後自動重開核對彈窗
  const shared4 = makeStore();
  p = await mountPage({ total: 43, curPage: 1, totalPages: 5, pageSize: 10, rows: R(['1150002001', '1150002002']) }, shared4);
  p.d.querySelector('.gw-btn.batch-archive').click();
  await p.flush();
  p.d.querySelector('#gw-bm-expand').click();
  await p.flush();
  check('點展開後關閉原彈窗、切到 100 並觸發 change（且旗標已先寫入）',
    !p.d.querySelector('#gw-batch-modal') && p.changeEvents.length === 1 && p.changeEvents[0].value === '100' && p.changeEvents[0].hasReopenFlag,
    JSON.stringify(p.changeEvents));
  // 模擬整頁重新載入成 100 筆、1/1 頁
  const p4b = await mountPage({
    total: 43, curPage: 1, totalPages: 1, pageSize: 100,
    rows: R(['1150002001', '1150002002', '1150002003']),
  }, shared4, p.getNow() + 1000);
  await p4b.wait(300);
  const modal4 = p4b.d.querySelector('#gw-batch-modal');
  const boxes4 = [...p4b.d.querySelectorAll('#gw-bm-list input[type=checkbox]')];
  check('展開重載後自動重開批次核對彈窗且維持預設全不勾選',
    !!modal4 && boxes4.length === 3 && boxes4.every((cb) => !cb.checked) && !shared4.store.batchExpandReopen,
    `modal=${!!modal4}, boxes=${boxes4.length}, flag=${JSON.stringify(shared4.store.batchExpandReopen)}`);
  check('重開彈窗顯示已展開至每頁 100 筆確認提示',
    !!modal4 && /已展開至每頁\s*100\s*筆/.test(modal4.textContent),
    modal4 && modal4.textContent.slice(0, 200));

  // 5. AJAX UpdatePanel 局部更新（未整頁重載）：列表尚未替換前絕不搶先重開，替換表格後自動重開
  const shared5 = makeStore();
  p = await mountPage({ total: 43, curPage: 1, totalPages: 5, pageSize: 10, rows: R(['1150002001', '1150002002']) }, shared5);
  p.d.querySelector('.gw-btn.batch-archive').click();
  await p.flush();
  p.d.querySelector('#gw-bm-expand').click();
  await p.wait(300);
  check('UpdatePanel 尚未替換列表前不搶先重開舊彈窗', !p.d.querySelector('#gw-batch-modal'));
  // 模擬局部 DOM 替換新表格與 1/1 頁資訊
  const infoTd = [...p.d.querySelectorAll('td')].find((td) => /目前資料共/.test(td.textContent));
  infoTd.firstChild.textContent = '目前資料共43 筆 | 目前資料位置 1/1 頁';
  const oldTbl = p.d.querySelector('#list');
  const newTbl = p.d.createElement('table');
  newTbl.id = 'list';
  newTbl.innerHTML = `<tr><th>文號</th><th>機關</th><th>主旨</th><th>結案方式</th><th>動作</th></tr>`
    + R(['1150002001', '1150002002', '1150002003', '1150002004']).map((r) => `<tr>
      <td onclick="OpenPopMenuUser(event,'a','${r.no}')">${r.no}<a onclick="EDOCWinOpen('1','g')">檢視</a></td>
      <td>測試機關</td><td>測試主旨${r.no}</td><td>存查</td>
      <td><input type="button" value="傳送" onclick="GDMS_Message('${r.no}')"></td></tr>`).join('');
  oldTbl.replaceWith(newTbl);
  await p.wait(300);
  check('UpdatePanel 替換清單後自動重開核對彈窗（4 件）',
    !!p.d.querySelector('#gw-batch-modal') && p.d.querySelectorAll('#gw-bm-list input[type=checkbox]').length === 4);

  // 6. 跑完本頁但還有其他頁（43 筆第 1/5 頁）→ 寫入 batchFollowup；重整後跳出常駐續批條（含展開與續批鍵）且不被 lastArchive 蓋掉
  const shared6 = makeStore();
  p = await mountPage({ total: 43, curPage: 1, totalPages: 5, pageSize: 10, rows: R(['1150003001', '1150003002']) }, shared6);
  p.d.querySelector('.gw-btn.batch-archive').click();
  await p.flush();
  p.d.querySelector('#gw-bm-all').click();
  p.d.querySelector('#gw-bm-go').click();
  await p.wait(3000);
  await p.result('1150003001', true);
  await p.wait(5000);
  await p.result('1150003002', true);
  await p.wait(5000);
  check('多頁批次結束後寫入續批狀態 batchFollowup',
    !!shared6.store.batchFollowup && shared6.store.batchFollowup.done === 2,
    JSON.stringify(shared6.store.batchFollowup));
  // 模擬重載後的決行清單（剩 41 筆、1/5 頁、仍在每頁 10 筆）
  const p6b = await mountPage({
    total: 41, curPage: 1, totalPages: 5, pageSize: 10,
    rows: R(['1150003003', '1150003004']),
  }, shared6, p.getNow() + 2000);
  await p6b.wait(300);
  const fuBar = p6b.d.querySelector('#gw-odis-done');
  const fuExpand = p6b.d.querySelector('#gw-fu-expand');
  const fuNext = p6b.d.querySelector('#gw-fu-next');
  check('重整後顯示續批提示條（含已送 2 件、展開鍵與續批鍵）且消費掉 batchFollowup',
    !!fuBar && /已送出 2 件/.test(fuBar.textContent) && !!fuExpand && /100/.test(fuExpand.textContent) && !!fuNext && !shared6.store.batchFollowup,
    fuBar && fuBar.textContent);
  // 確認不會在 8 秒後自動消失（老師可能離開一下再回來）
  await p6b.wait(20000);
  check('續批提示條不會 8 秒自動消失', !!p6b.d.querySelector('#gw-odis-done'));
  // 點「續批本頁」直接開核對窗
  p6b.d.querySelector('#gw-fu-next').click();
  await p6b.flush();
  check('點續批條的「續批本頁」直接關條並開啟批次核對彈窗',
    !p6b.d.querySelector('#gw-odis-done') && !!p6b.d.querySelector('#gw-batch-modal'));

  // 7. 續批條點「展開每頁 100 筆並續批」→ 切換下拉並重載自動開彈窗
  const shared7 = makeStore({ batchFollowup: { done: 10, unsure: [], skipped: [], ts: 1800000000000 } });
  const p7 = await mountPage({ total: 33, curPage: 1, totalPages: 4, pageSize: 10, rows: R(['1150004001', '1150004002']) }, shared7, 1800000001000);
  await p7.wait(300);
  p7.d.querySelector('#gw-fu-expand').click();
  await p7.flush();
  check('續批條點一鍵展開會切到 100 並設好重開旗標',
    p7.changeEvents.length === 1 && p7.changeEvents[0].value === '100' && p7.changeEvents[0].hasReopenFlag,
    JSON.stringify(p7.changeEvents));

  // 8. 重整後已達單頁最大 100 筆（無需展開）→ 顯示「繼續下一批核對」，不顯示展開鍵
  const shared8 = makeStore({ batchFollowup: { done: 100, unsure: [], skipped: [], ts: 1800000000000 } });
  const p8 = await mountPage({ total: 50, curPage: 1, totalPages: 1, pageSize: 100, rows: R(['1150005001', '1150005002']) }, shared8, 1800000001000);
  await p8.wait(300);
  check('已展開狀態續批條只顯示「繼續下一批核對 (2)」、不顯示展開鍵',
    !p8.d.querySelector('#gw-fu-expand') && !!p8.d.querySelector('#gw-fu-next') && /繼續下一批核對 \(2\)/.test(p8.d.querySelector('#gw-fu-next').textContent),
    p8.d.querySelector('#gw-odis-done') && p8.d.querySelector('#gw-odis-done').textContent);

  // 9. 單頁含 1 件「發文」＋ 2 件「存查」：歸檔完 2 件存查後不誤判有剩餘、不建 batchFollowup
  const shared9 = makeStore();
  p = await mountPage({
    total: 3, curPage: 1, totalPages: 1, pageSize: 10,
    rows: [{ no: '1150006001', how: '存查' }, { no: '1150006002', how: '存查' }, { no: '1150006003', how: '發文' }],
  }, shared9);
  p.d.querySelector('.gw-btn.batch-archive').click();
  await p.flush();
  p.d.querySelector('#gw-bm-all').click();
  p.d.querySelector('#gw-bm-go').click();
  await p.wait(3000);
  await p.result('1150006001', true);
  await p.wait(5000);
  await p.result('1150006002', true);
  await p.wait(5000);
  check('單頁存查全數歸檔完（只剩發文）→ 不誤建續批提示',
    !shared9.store.batchFollowup && /批次歸檔完成！共送出 2 件/.test(p.d.body.textContent),
    `followup=${JSON.stringify(shared9.store.batchFollowup)}`);

  // 10. 單頁有 3 件存查、老師只勾選其中 2 件歸檔 → 建 batchFollowup 提醒還有剩
  const shared10 = makeStore();
  p = await mountPage({
    total: 3, curPage: 1, totalPages: 1, pageSize: 10,
    rows: R(['1150007001', '1150007002', '1150007003']),
  }, shared10);
  p.d.querySelector('.gw-btn.batch-archive').click();
  await p.flush();
  const cbs10 = [...p.d.querySelectorAll('#gw-bm-list input[type=checkbox]')];
  cbs10[0].click();
  cbs10[1].click();
  p.d.querySelector('#gw-bm-go').click();
  await p.wait(3000);
  await p.result('1150007001', true);
  await p.wait(5000);
  await p.result('1150007002', true);
  await p.wait(5000);
  check('單頁只送部分存查公文 → 建立 batchFollowup 提示剩餘待歸檔',
    !!shared10.store.batchFollowup && shared10.store.batchFollowup.done === 2,
    JSON.stringify(shared10.store.batchFollowup));

  // 11. 續批重載後剩下的公文全是「發文」（0 件存查）→ 顯示已無其他存查公文，無續批鍵
  const shared11 = makeStore({ batchFollowup: { done: 10, unsure: [], skipped: [], ts: 1800000000000 } });
  const p11 = await mountPage({
    total: 2, curPage: 1, totalPages: 1, pageSize: 10,
    rows: [{ no: '1150008001', how: '發文' }, { no: '1150008002', how: '發文' }],
  }, shared11, 1800000001000);
  await p11.wait(300);
  const b11 = p11.d.querySelector('#gw-odis-done');
  check('重整後無剩餘存查公文 → 顯示已無其他存查公文且無續批鍵',
    !!b11 && /已無其他存查公文/.test(b11.textContent) && !p11.d.querySelector('#gw-fu-next'),
    b11 && b11.textContent);

  // 12. 批次跑一半公文系統把「每頁顯示」打回 10 筆，下一件在第 2 頁找不到 → 絕不誤判略過，應自動重新展開回 100 筆！
  const shared12 = makeStore({
    archiveBatch: {
      active: true, paused: false, hadMorePages: false,
      queue: [{ docNo: '1150009099', subject: '在第2頁的公文' }],
      done: ['1150009001'], current: '', reason: '', ts: 1800000000000, stepTs: 0,
    },
  });
  const p12 = await mountPage({
    total: 36, curPage: 1, totalPages: 4, pageSize: 10,
    rows: R(['1150009002', '1150009003']),
  }, shared12, 1800000001000);
  await p12.wait(1000);
  check('批次中途被系統打回每頁 10 筆、下一件不在本頁 → 不誤略過，自動展開回 100 筆',
    shared12.store.archiveBatch
      && shared12.store.archiveBatch.queue.length === 1
      && !(shared12.store.archiveBatch.skipped || []).includes('1150009099')
      && p12.changeEvents.length === 1 && p12.changeEvents[0].value === '100'
      && !shared12.store.batchExpandReopen,
    `batch=${JSON.stringify(shared12.store.archiveBatch)}, changes=${JSON.stringify(p12.changeEvents)}`);

  // 13. 批次中途關窗確認（confirmedByExit）時若清單剛好被系統打回每頁 10 筆且該筆不在本頁 → 先展開回 100 筆查核，不可誤算完成
  const shared13 = makeStore({
    archiveBatch: {
      active: true, paused: false, hadMorePages: false,
      queue: [{ docNo: '1150009199', subject: '待核對的第2頁公文' }],
      done: [], current: '1150009199', reason: '', ts: 1800000000000, stepTs: 1800000000000,
    },
    archiveSubmitted: { docNo: '1150009199', tabId: 77, ts: 1800000000500, closed: true, closedTs: 1800000000800 },
  });
  const p13 = await mountPage({
    total: 36, curPage: 1, totalPages: 4, pageSize: 10,
    rows: R(['1150009101', '1150009102']),
  }, shared13, 1800000001000);
  await p13.wait(1000);
  check('關窗核對時若清單已縮回每頁 10 筆 → 先展開回 100 筆再確認，不可誤把第 2 頁文號當成已消失完成',
    shared13.store.archiveBatch
      && !(shared13.store.archiveBatch.done || []).includes('1150009199')
      && p13.changeEvents.length === 1 && p13.changeEvents[0].value === '100',
    `batch=${JSON.stringify(shared13.store.archiveBatch)}, changes=${JSON.stringify(p13.changeEvents)}`);

  console.log(bad ? `✗ 共 ${bad} 項失敗` : '✓ 批次歸檔分頁展開與續批測試全部通過');
  process.exit(bad ? 1 : 0);
})();
