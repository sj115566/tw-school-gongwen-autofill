// 高雄市第三代公文系統（dmedu.kcg.gov.tw）「待歸檔」單筆與批次歸檔核對單元測試（全去識別化假資料）
// 用法：node test/kaohsiung-archive.js
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');

const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kcgOdisSrc = fs.readFileSync('extension/kcg-odis.js', 'utf8');
const odisSrc = fs.readFileSync('extension/odis.js', 'utf8');
const editionSrc = fs.readFileSync('extension/edition.js', 'utf8');
const tplSrc = fs.readFileSync('extension/sign-templates.js', 'utf8');

function buildRowHtml({ id, docNo, subject, agency, sendTime, statusText, warn, doSnoTitle }) {
  const objJson = JSON.stringify({ id, doDeptno: '0901', doSno: docNo, folderId: '07' }).replace(/"/g, '&quot;');
  return `<tr class="highLight">
    <td class="list-td TDhover"><div class="icheckbox_minimal-orange"><input type="checkbox" name="ids" value="${id}"><ins class="iCheck-helper"></ins></div></td>
    <td data-th="序號" class="list-td">1<input type="hidden" id="gbDocflowObj${id}" name="gbDocflowObj" value="${objJson}"></td>
    <td data-th="狀態" class="list-td"><div class="unsignTooltip"><button type="button" id="guide"></button>${statusText}${warn ? `<span class="unsignTooltip-text">${warn}</span>` : ''}</div></td>
    <td data-th="公文文號" class="list-td"><span id="doSnoSpan"${doSnoTitle ? ` title="${doSnoTitle}"` : ''}>${docNo}</span></td>
    <td data-th="主旨摘要" class="list-td"><span id="mainSpan"><p title="${subject}">${subject.slice(0, 10)}...</p></span></td>
    <td data-th="送件時間" class="list-td">${sendTime}</td>
    <td data-th="來文機關" class="list-td">${agency}</td>
    <td data-th="承辦人" class="list-td">王小明</td>
  </tr>`;
}

function mountPage(html, url) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url });
  const w = dom.window;
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  // 模擬 iCheck helper 點擊連動 checkbox
  w.document.querySelectorAll('.iCheck-helper').forEach((ins) => {
    ins.addEventListener('click', () => {
      const box = ins.closest('.icheckbox_minimal-orange');
      const cb = box && box.querySelector('input[type="checkbox"]');
      if (cb) {
        cb.checked = !cb.checked;
        box.classList.toggle('checked', cb.checked);
      }
    });
  });
  w.chrome = {
    storage: {
      local: {
        get: (k, cb) => { const r = {}; if (typeof cb === 'function') cb(r); return Promise.resolve(r); },
        set: () => Promise.resolve(),
      },
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
  };
  w.eval(editionSrc);
  w.eval(tplSrc);
  w.eval(kcgOdisSrc);
  w.eval(odisSrc);
  return dom;
}

const row1 = buildRowHtml({
  id: '990001',
  docNo: '1159900001',
  subject: '檢送本市範例學校研習活動實施計畫，請查照。',
  agency: '高雄市範例教育局',
  sendTime: '115/12/20 09:00:00',
  statusText: '存查送件(待歸檔)',
  warn: '',
});
const row2 = buildRowHtml({
  id: '990002',
  docNo: '1159900002',
  subject: '轉知範例資訊素養競賽簡章，請鼓勵參加。',
  agency: '高雄市範例中心',
  sendTime: '115/12/21 14:30:00',
  statusText: '存查送件(待歸檔)',
  warn: '主任未補簽',
  doSnoTitle: '主任未補簽',
});

async function run() {
  // 1. 負向測試：承辦中清單（沒有「送歸檔」按鈕）不可出現歸檔按鈕
  {
    const dom = mountPage(
      `<!doctype html><html><body>
        <div class="toolbar"><button type="button" onclick="whatButtonFireEvent('barCodeQuery');">查詢</button></div>
        <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
        <tbody>${row1}</tbody></table>
      </body></html>`,
      'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1442'
    );
    await sleep(80);
    const d = dom.window.document;
    check('非待歸檔清單（無「送歸檔」按鈕）不顯示單筆或批次歸檔按鈕',
      !d.querySelector('.gw-btn.archive') && !d.querySelector('.gw-btn.batch-archive')
    );
  }

  // 2–4. 待歸檔清單測試
  const archiveHtml = `<!doctype html><html><body>
    <div class="panel btnLine nowrap">
      <button type="button" class="btn btn-primary" name="000011807" id="native-archive" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1611&quot;,&quot;subActionName&quot;:&quot;送歸檔&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s69.jsp&quot;}))">送歸檔</button>
      <button type="button" class="btn btn-primary" onclick="whatButtonFireEvent('barCodeQuery');">查詢</button>
    </div>
    <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
    <tbody>${row1}${row2}</tbody></table>
  </body></html>`;
  const dom = mountPage(archiveHtml, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1459');
  await sleep(80);
  const d = dom.window.document;
  const nativeBtn = d.getElementById('native-archive');
  let nativeClicks = 0;
  let checkedSnapshot = [];
  nativeBtn.addEventListener('click', () => {
    nativeClicks++;
    checkedSnapshot = [...d.querySelectorAll('input[name="ids"]')].map((cb) => ({ val: cb.value, checked: cb.checked }));
  });

  // Test 2: 按鈕顯示
  const rowBtns = [...d.querySelectorAll('.gw-btn.archive')];
  const batchBtn = d.querySelector('.gw-btn.batch-archive');
  check('待歸檔清單每列顯示「🗄 歸檔」且工具列顯示「🗄 批次歸檔 (2)」',
    rowBtns.length === 2 && !!batchBtn && batchBtn.textContent.trim() === '🗄 批次歸檔 (2)',
    `rowBtns=${rowBtns.length}, batch=${batchBtn && batchBtn.textContent}`
  );

  // Test 3: 單筆兩段式確認
  // 先預勾第 2 列，確認第 1 列歸檔時會清掉別列的勾選
  const cbs = [...d.querySelectorAll('input[name="ids"]')];
  cbs[1].checked = true;
  rowBtns[0].click();
  await sleep(30);
  const msg0 = rowBtns[0].closest('.gw-btns').querySelector('.gw-msg').textContent;
  check('單筆「🗄 歸檔」第 1 下僅顯示確認提示、不送歸檔',
    nativeClicks === 0 && msg0.includes('再按一次'),
    `clicks=${nativeClicks}, msg=${msg0}`
  );
  rowBtns[0].click();
  await sleep(30);
  check('單筆「🗄 歸檔」第 2 下只勾選該列並點擊系統「送歸檔」',
    nativeClicks === 1 && checkedSnapshot[0].checked === true && checkedSnapshot[1].checked === false,
    JSON.stringify({ nativeClicks, checkedSnapshot })
  );

  // Test 4: 批次歸檔核對視窗
  batchBtn.click();
  await sleep(40);
  const modal = d.getElementById('gw-batch-modal');
  const mBoxes = [...modal.querySelectorAll('#gw-bm-list input[type="checkbox"]')];
  const goBtn = modal.querySelector('#gw-bm-go');
  check('批次歸檔視窗開啟時預設全部不勾選且送出鈕停用',
    !!modal && mBoxes.length === 2 && mBoxes.every((b) => !b.checked) && goBtn.disabled === true
  );
  check('批次歸檔視窗顯示「主任未補簽」提醒膠囊',
    modal.textContent.includes('主任未補簽')
  );

  // 篩選只留第 2 列（競賽）→ 全選（可見）只會勾選第 2 列
  const search = modal.querySelector('#gw-bm-search');
  search.value = '競賽';
  search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  modal.querySelector('#gw-bm-all').click();
  check('批次歸檔即時篩選後「全選（可見）」僅勾選可見列',
    mBoxes[0].checked === false && mBoxes[1].checked === true && goBtn.disabled === false,
    JSON.stringify(mBoxes.map((b) => b.checked))
  );

  // 按送歸檔 → 同步原生核取方塊並點擊系統「送歸檔」
  goBtn.click();
  await sleep(30);
  check('批次歸檔送出後同步原生核取方塊並點擊「送歸檔」',
    !d.getElementById('gw-batch-modal') &&
    nativeClicks === 2 &&
    checkedSnapshot[0].checked === false &&
    checkedSnapshot[1].checked === true,
    JSON.stringify({ nativeClicks, checkedSnapshot })
  );

  console.log(results.join('\n'));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
}

run().catch((err) => { console.error(err); process.exit(1); });
