// 高雄市第三代公文系統（dmedu.kcg.gov.tw）「待結案」主管批核檢視與批次逐件存查單元測試（全去識別化假資料）
// 用法：node test/kaohsiung-close.js
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');

const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitUntil = async (fn, timeoutMs = 2000) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(30);
  }
  return !!fn();
};
const kcgOdisSrc = fs.readFileSync('extension/kcg-odis.js', 'utf8');
const odisSrc = fs.readFileSync('extension/odis.js', 'utf8');
const editionSrc = fs.readFileSync('extension/edition.js', 'utf8');
const tplSrc = fs.readFileSync('extension/sign-templates.js', 'utf8');

function buildRowHtml({ id, docNo, subject, agency, sendTime, statusText, warn, doSnoTitle, overdue }) {
  const objJson = JSON.stringify({ id, doDeptno: '0901', doSno: docNo, folderId: '03' }).replace(/"/g, '&quot;');
  return `<tr class="highLight">
    <td class="list-td TDhover"><div class="icheckbox_minimal-orange"><input type="checkbox" name="ids" value="${id}"><ins class="iCheck-helper"></ins></div></td>
    <td data-th="序號" class="list-td">1<input type="hidden" id="gbDocflowObj${id}" name="gbDocflowObj" value="${objJson}"></td>
    <td data-th="狀態" class="list-td"><div class="unsignTooltip"><button type="button" id="guide"></button>${statusText}${warn ? `<span class="unsignTooltip-text">${warn}</span>` : ''}</div></td>
    <td data-th="公文文號" class="list-td"><div class="doc-wrapper"><div class="status-group">${overdue ? '<span class="docStatus2 overdue2">逾期公文</span>' : ''}</div><span id="doSnoSpan"${doSnoTitle ? ` title="${doSnoTitle}"` : ''}>${docNo}</span></div></td>
    <td data-th="主旨摘要" class="list-td"><span id="mainSpan"><p title="${subject}">${subject.slice(0, 10)}...</p></span></td>
    <td data-th="送件時間" class="list-td">${sendTime}</td>
    <td data-th="來文機關" class="list-td">${agency}</td>
    <td data-th="承辦人" class="list-td">王小明</td>
  </tr>`;
}

function makeStorage(seed = {}) {
  const data = { ...seed };
  return {
    data,
    api: {
      get: (keys, cb) => {
        let out = {};
        if (typeof keys === 'string') out[keys] = data[keys];
        else if (Array.isArray(keys)) keys.forEach((k) => { out[k] = data[k]; });
        else if (keys && typeof keys === 'object') out = { ...keys, ...data };
        else out = { ...data };
        if (typeof cb === 'function') cb(out);
        return Promise.resolve(out);
      },
      set: (obj) => { Object.assign(data, obj); return Promise.resolve(); },
      remove: (keys) => {
        const arr = Array.isArray(keys) ? keys : [keys];
        arr.forEach((k) => { delete data[k]; });
        return Promise.resolve();
      },
    },
  };
}

function mountPage(html, url, { storage = makeStorage(), fetchFn = null, viewerHtmlByDocNo = null } = {}) {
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

  let iframesCreated = 0;
  let iframesLeft = () => w.document.querySelectorAll('iframe').length;
  if (viewerHtmlByDocNo) {
    const origAppend = w.document.body.appendChild.bind(w.document.body);
    w.document.body.appendChild = (node) => {
      const ret = origAppend(node);
      if (node && node.tagName === 'IFRAME' && /app=check/.test(node.src || '')) {
        iframesCreated++;
        const m = (node.src || '').match(/doSno=([^&]+)/);
        const docNo = m ? decodeURIComponent(m[1]) : '';
        const vHtml = viewerHtmlByDocNo[docNo] || '<div class="x-innerhtml"></div>';
        // 模擬 Sencha Touch 真實生命週期：先掛空的 .x-innerhtml 佔位，180ms 後才寫入實際批核內容
        const idom = new JSDOM('<!doctype html><html><body><div id="listSuggest"><div class="x-innerhtml"></div></div></body></html>');
        Object.defineProperty(node, 'contentDocument', { get: () => idom.window.document, configurable: true });
        setTimeout(() => {
          const host = idom.window.document.getElementById('listSuggest');
          if (host) host.innerHTML = `<div class="x-innerhtml"></div>${vHtml}`;
        }, 180);
      }
      return ret;
    };
  }

  if (fetchFn) w.fetch = fetchFn;
  w.chrome = {
    storage: {
      local: storage.api,
      onChanged: { addListener() {} },
    },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
  };
  w.eval(editionSrc);
  w.eval(tplSrc);
  w.eval(kcgOdisSrc);
  w.eval(odisSrc);
  return { dom, storage, getIframesCreated: () => iframesCreated, getIframesLeft: iframesLeft };
}

const row1 = buildRowHtml({
  id: '991001',
  docNo: '1159900001',
  subject: '檢送本市範例學校研習活動實施計畫，請查照。',
  agency: '高雄市範例教育局',
  sendTime: '115/12/20 09:00:00',
  statusText: '陳核決行(待結案)',
  warn: '',
  overdue: true, // 正式系統逾期時文號上方多一個「逾期公文」標籤：文號不能把它讀進去
});
const row2 = buildRowHtml({
  id: '991002',
  docNo: '1159900002',
  subject: '轉知範例資訊素養競賽簡章，請鼓勵參加。',
  agency: '高雄市範例中心',
  sendTime: '115/12/21 14:30:00',
  statusText: '陳核決行(待結案)',
  warn: '主任未補簽',
  doSnoTitle: '主任未補簽',
});

const listHtml = `<!doctype html><html><body>
  <div class="panel btnLine nowrap">
    <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
    <button type="button" class="btn btn-primary" onclick="whatButtonFireEvent('barCodeQuery');">查詢</button>
  </div>
  <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
  <tbody>${row1}${row2}</tbody></table>
</body></html>`;

const makeMockFetch = () => async (url) => {
  const s = String(url);
  if (s.includes('defaultTab=6')) {
    const isRow1 = s.includes('1159900001');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          gbOdflows: [
            {
              depName: '教務處',
              jobName: '處室主任',
              empName: '陳範例',
              procDate: '115/12/21',
              procTime: '10:00',
              actionName: '決行',
              remark: isRow1 ? '決行層級：第二層決行' : '決行層級：第二層決行（請再確認）',
            },
          ],
        },
      }),
    };
  }
  return { ok: false, status: 404, json: async () => ({ success: false }) };
};

const viewerHtmlByDocNo = {
  '1159900001': `<div class="x-list-item"><div class="x-innerhtml">
    <div style="font-size:110%;color:blue;padding:1px;"><p>如擬。</p></div>
    <p class="version-user">陳範例</p>
  </div></div>`,
  '1159900002': `<div class="x-list-item"><div class="x-innerhtml">
    <div style="font-size:110%;color:blue;padding:1px;"><p>知悉</p></div>
    <p class="version-user">陳範例</p>
  </div></div>
  <div class="x-list-item"><div class="x-innerhtml">
    <div style="font-size:110%;color:blue;padding:1px;"><p>擬辦意見</p></div>
    <p class="version-user">王小明</p>
  </div></div>`,
};

function buildConfirmHtml({ docNo = '1159900001', year = '0115', kindno = '1499', caseno = '1', yrlimit = '1' } = {}) {
  return `<!doctype html><html><body>
    <main>
      <h2>存查作業 - 公文文號：${docNo}</h2>
      <form>
        <input type="text" name="q_fsYear" value="${year}">
        <select name="q_fsKindno">
          <option value="">請選擇</option>
          <option value="1499" ${kindno === '1499' ? 'selected' : ''}>1499 其他</option>
        </select>
        <select name="q_caseno" id="q_caseno">
          <option value="">請選擇</option>
          <option value="1" ${caseno === '1' ? 'selected' : ''}>1</option>
        </select>
        <input type="text" name="q_fsYrlimit" value="${yrlimit}" readonly>
        <button type="submit" id="updateSubmit" name="updateSubmit">確定存檔</button>
        <button type="button" id="updateCancel" name="updateCancel">取消</button>
      </form>
    </main>
  </body></html>`;
}

async function run() {
  // 1–4. 待結案清單頁測試
  const storage = makeStorage();
  const mounted = mountPage(
    listHtml,
    'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452',
    { storage, fetchFn: makeMockFetch(), viewerHtmlByDocNo }
  );
  await sleep(80);
  const d = mounted.dom.window.document;
  const nativeBtn = d.getElementById('native-close');
  let nativeClicks = 0;
  let checkedSnapshot = [];
  nativeBtn.addEventListener('click', () => {
    nativeClicks++;
    checkedSnapshot = [...d.querySelectorAll('input[name="ids"]')].map((cb) => ({ val: cb.value, checked: cb.checked }));
  });

  // Test 1: 按鈕顯示且無簽辦／核稿按鈕
  const noteBtns = [...d.querySelectorAll('.gw-btn.kcg-note-btn')];
  const closeBtns = [...d.querySelectorAll('.gw-btn.archive')];
  const batchBtn = d.querySelector('.gw-btn.batch-archive');
  const signBtns = [...d.querySelectorAll('.gw-btn.sign')];
  check('待結案清單顯示「👁 批核」、「🗄 存查」、「🗄 批次存查 (2)」且不顯示簽辦／核稿按鈕',
    noteBtns.length === 2 && closeBtns.length === 2 && !!batchBtn && batchBtn.textContent.trim() === '🗄 批次存查 (2)' && signBtns.length === 0,
    `note=${noteBtns.length}, close=${closeBtns.length}, batch=${batchBtn && batchBtn.textContent}, sign=${signBtns.length}`
  );

  // Test 2: 點「👁 批核」讀取 defaultTab=6 + 隱藏 iframe #listSuggest（先空佔位再非同步渲染），並清理 iframe
  noteBtns[0].click();
  await waitUntil(() => !!d.getElementById('gw-kcg-approval-modal'), 2000);
  const approvalModal = d.getElementById('gw-kcg-approval-modal');
  check('點擊「👁 批核」等待空佔位渲染後成功顯示「如擬。」並移除隱藏檢視 iframe',
    !!approvalModal && approvalModal.textContent.includes('如擬。') && approvalModal.textContent.includes('決行層級：第二層決行') &&
    mounted.getIframesCreated() >= 1 && mounted.getIframesLeft() === 0,
    `modal=${!!approvalModal}, iframesCreated=${mounted.getIframesCreated()}, iframesLeft=${mounted.getIframesLeft()}`
  );
  if (approvalModal) approvalModal.querySelector('#gw-am-close').click();

  // Test 2b: 第 2 列有多筆意見（最新在最上面「知悉」、較舊在下面「擬辦意見」），須取最新「知悉」且標黃
  noteBtns[1].click();
  await waitUntil(() => !!d.getElementById('gw-kcg-approval-modal'), 2000);
  const approvalModal2 = d.getElementById('gw-kcg-approval-modal');
  const pill2 = approvalModal2 && approvalModal2.querySelector('.gw-note-pill');
  check('意見列表依新到舊取第 1 筆：正確抓取最新「知悉」（黃標）而非較舊的「擬辦意見」',
    !!pill2 && pill2.classList.contains('warn') && pill2.textContent.trim() === '知悉' &&
    mounted.getIframesLeft() === 0,
    `pill=${pill2 && pill2.className + ':' + pill2.textContent}, iframesLeft=${mounted.getIframesLeft()}`
  );
  if (approvalModal2) approvalModal2.querySelector('#gw-am-close').click();

  // Test 3: 單筆「🗄 存查」兩段式確認
  const cbs = [...d.querySelectorAll('input[name="ids"]')];
  cbs[1].checked = true;
  closeBtns[0].click();
  await sleep(30);
  const msg0 = closeBtns[0].closest('.gw-btns').querySelector('.gw-msg').textContent;
  check('單筆「🗄 存查」第 1 下僅顯示確認提示、不點擊系統存查',
    nativeClicks === 0 && msg0.includes('再按一次確認存查'),
    `clicks=${nativeClicks}, msg=${msg0}`
  );
  closeBtns[0].click();
  await sleep(30);
  check('單筆「🗄 存查」第 2 下只勾選該列並點擊系統「存查」',
    nativeClicks === 1 && checkedSnapshot[0].checked === true && checkedSnapshot[1].checked === false,
    JSON.stringify({ nativeClicks, checkedSnapshot })
  );

  // Test 4: 「🗄 批次存查 (2)」視窗：預設全不勾選、載入意見、只勾「如擬」、開始逐件存查
  batchBtn.click();
  await waitUntil(() => {
    const m = d.getElementById('gw-batch-modal');
    if (!m) return false;
    const ps = [...m.querySelectorAll('[data-pill]')];
    return ps.length === 2 && ps.every((p) => !p.textContent.includes('讀取批核中'));
  }, 2000);
  const bm = d.getElementById('gw-batch-modal');
  const mBoxes = [...bm.querySelectorAll('#gw-bm-list input[type="checkbox"]')];
  const goBtn = bm.querySelector('#gw-bm-go');
  const pills = [...bm.querySelectorAll('[data-pill]')];
  const onlyOkBtn = bm.querySelector('#gw-bm-only-ok');
  check('批次存查視窗開啟時預設全部不勾選、送出鈕停用且具備穩高 class (.gw-batch-modal)',
    !!bm && !!bm.querySelector('.gw-modal.gw-batch-modal') && mBoxes.length === 2 && mBoxes.every((b) => !b.checked) && goBtn.disabled === true
  );
  {
    let subjClicks = 0;
    const subjTd = d.querySelector('td[data-th="主旨摘要"]');
    subjTd.addEventListener('click', () => { subjClicks++; });
    const wrap0 = subjTd.querySelector('.gw-btns');
    wrap0.dispatchEvent(new mounted.dom.window.MouseEvent('click', { bubbles: true }));
    check('點擊主旨下方 .gw-btns 容器空白處不會冒泡誤觸主旨格點擊事件',
      !!wrap0 && subjClicks === 0,
      `hasWrap=${!!wrap0}, subjClicks=${subjClicks}`
    );
  }
  {
    const guide = d.getElementById('gw-odis-guide');
    check('高雄清單導覽條文案同步為「每列主旨下方按鈕」',
      !guide || guide.textContent.includes('每列主旨下方按鈕'),
      guide ? guide.textContent : 'no-guide'
    );
  }
  check('批次存查視窗非同步載入並標色（「如擬。」綠標、「知悉」黃標）',
    pills[0].classList.contains('good') && pills[0].textContent.includes('如擬。') &&
    pills[1].classList.contains('warn') && pills[1].textContent.trim() === '知悉' &&
    mounted.getIframesLeft() === 0,
    JSON.stringify(pills.map((p) => ({ cls: p.className, text: p.textContent })))
  );
  onlyOkBtn.click();
  check('點擊「只勾『如擬』」僅勾選批核通過的第 1 列',
    mBoxes[0].checked === true && mBoxes[1].checked === false && goBtn.disabled === false,
    JSON.stringify(mBoxes.map((b) => b.checked))
  );
  // 也勾第 2 列測試佇列，確認開始時只勾第 1 列送存查
  mBoxes[1].checked = true;
  mBoxes[1].dispatchEvent(new mounted.dom.window.Event('change', { bubbles: true }));
  goBtn.click();
  await waitUntil(() => nativeClicks === 2, 2000);
  const stAfterStart = storage.data.kcgCloseBatch;
  check('按「開始逐件存查」寫入 kcgCloseBatch 並僅勾選第 1 列點擊系統「存查」（第 1 列有「逾期公文」標籤，文號仍正確）',
    !d.getElementById('gw-batch-modal') &&
    !!stAfterStart && stAfterStart.active === true && stAfterStart.current === '1159900001' &&
    stAfterStart.queue.length === 2 &&
    stAfterStart.queue[0].doDeptno === '0901' &&
    stAfterStart.queue[0].preFlowCount === 1 &&
    stAfterStart.queue[0].preLastAction === '決行' &&
    nativeClicks === 2 && checkedSnapshot[0].checked === true && checkedSnapshot[1].checked === false,
    JSON.stringify({ stAfterStart, nativeClicks, checkedSnapshot })
  );

  // Test 4b: 帶有「未補簽」警示的列即使批核為「如擬。」，點「只勾『如擬』」也絕不勾選
  {
    const rowWarnOk = buildRowHtml({
      id: '991003',
      docNo: '1159900003',
      subject: '測試如擬但未補簽之案件，不應被自動勾選。',
      agency: '高雄市範例教育局',
      sendTime: '115/12/21 15:00:00',
      statusText: '陳核決行(待結案)',
      warn: '主任未補簽',
      doSnoTitle: '主任未補簽',
    });
    const warnHtml = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${row1}${rowWarnOk}</tbody></table>
    </body></html>`;
    const mWarn = mountPage(
      warnHtml,
      'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452',
      {
        storage: makeStorage(),
        fetchFn: makeMockFetch(),
        viewerHtmlByDocNo: { ...viewerHtmlByDocNo, '1159900003': viewerHtmlByDocNo['1159900001'] },
      }
    );
    await sleep(60);
    const dw = mWarn.dom.window.document;
    dw.querySelector('.gw-btn.batch-archive').click();
    await waitUntil(() => {
      const m = dw.getElementById('gw-batch-modal');
      if (!m) return false;
      const ps = [...m.querySelectorAll('[data-pill]')];
      return ps.length === 2 && ps.every((p) => !p.textContent.includes('讀取批核中'));
    }, 2000);
    const bmw = dw.getElementById('gw-batch-modal');
    const boxesW = [...bmw.querySelectorAll('#gw-bm-list input[type="checkbox"]')];
    bmw.querySelector('#gw-bm-only-ok').click();
    check('安全底線：帶有「主任未補簽」警示的列即使批核為「如擬。」，點「只勾『如擬』」絕不勾選',
      boxesW[0].checked === true && boxesW[1].checked === false,
      JSON.stringify(boxesW.map((b) => b.checked))
    );
    bmw.querySelector('.gw-modal-x').click();
  }

  // Test 5: AOSDA062F_s18.jsp — 啟用中批次 + 文號相符 + 4 欄齊全 → 自動點擊 #updateSubmit
  {
    const dom5 = new JSDOM(buildConfirmHtml({ docNo: '1159900001' }), { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s18.jsp' });
    let submitClicked5 = 0;
    dom5.window.document.getElementById('updateSubmit').addEventListener('click', (e) => { e.preventDefault(); submitClicked5++; });
    const st5b = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false,
        queue: [{ id: '991001', docNo: '1159900001' }, { id: '991002', docNo: '1159900002' }],
        done: [], skipped: [], current: '1159900001', submitted: '', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    dom5.window.chrome = {
      storage: { local: st5b.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom5.window.eval(editionSrc);
    dom5.window.eval(tplSrc);
    dom5.window.eval(kcgOdisSrc);
    dom5.window.eval(odisSrc);
    await sleep(60);
    check('存查確認頁：文號相符且 4 必填欄皆齊全時記錄 submitted 並點擊 #updateSubmit',
      submitClicked5 === 1 && st5b.data.kcgCloseBatch.submitted === '1159900001' && !st5b.data.kcgCloseBatch.paused,
      JSON.stringify({ submitClicked5, st: st5b.data.kcgCloseBatch })
    );
  }

  // Test 5b: AOSDA062F_s18.jsp POST-back 中繼頁（st.submitted === st.current）→ 不誤判暫停、不重複點擊 #updateSubmit
  {
    const dom5p = new JSDOM('<!doctype html><html><body><div>存查處理中，即將返回…</div></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s18.jsp' });
    const st5p = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, pausedByUser: false,
        queue: [{ id: '991001', docNo: '1159900001' }, { id: '991002', docNo: '1159900002' }],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    dom5p.window.chrome = {
      storage: { local: st5p.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom5p.window.eval(editionSrc);
    dom5p.window.eval(tplSrc);
    dom5p.window.eval(kcgOdisSrc);
    dom5p.window.eval(odisSrc);
    await sleep(80);
    check('存查確認頁 POST-back 中繼頁（已 submitted）不誤設暫停也不顯示警告',
      st5p.data.kcgCloseBatch.paused === false && !dom5p.window.document.getElementById('gw-kcg-close-warn'),
      JSON.stringify(st5p.data.kcgCloseBatch)
    );
  }

  // Test 6: AOSDA062F_s18.jsp — q_fsKindno 空白 → 立即暫停並顯示警告，不點擊 #updateSubmit
  {
    const dom6 = new JSDOM(buildConfirmHtml({ docNo: '1159900001', kindno: '' }), { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s18.jsp' });
    let submitClicked6 = 0;
    dom6.window.document.getElementById('updateSubmit').addEventListener('click', (e) => { e.preventDefault(); submitClicked6++; });
    const st6 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false,
        queue: [{ id: '991001', docNo: '1159900001' }],
        done: [], skipped: [], current: '1159900001', submitted: '', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    dom6.window.chrome = {
      storage: { local: st6.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom6.window.eval(editionSrc);
    dom6.window.eval(tplSrc);
    dom6.window.eval(kcgOdisSrc);
    dom6.window.eval(odisSrc);
    await waitUntil(() => st6.data.kcgCloseBatch.paused === true, 2500);
    const warnBar = dom6.window.document.getElementById('gw-kcg-close-warn');
    check('存查確認頁：分類號空白時暫停批次、顯示警告且不點擊 #updateSubmit',
      submitClicked6 === 0 && st6.data.kcgCloseBatch.paused === true && !!warnBar && warnBar.textContent.includes('分類號'),
      JSON.stringify({ submitClicked6, st: st6.data.kcgCloseBatch, warn: warnBar && warnBar.textContent })
    );
  }

  // Test 6b: 分類號停在預設選項（value="-1"「請選擇」）不算填好 → 暫停，不點擊 #updateSubmit
  {
    const html6b = buildConfirmHtml({ docNo: '1159900001', kindno: '' })
      .replace('<select name="q_fsKindno">\n          <option value="">請選擇</option>', '<select name="q_fsKindno">\n          <option value="-1" selected>請選擇</option>');
    const dom6b = new JSDOM(html6b, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s18.jsp' });
    let clicked6b = 0;
    dom6b.window.document.getElementById('updateSubmit').addEventListener('click', (e) => { e.preventDefault(); clicked6b++; });
    const st6b = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false,
        queue: [{ id: '991001', docNo: '1159900001' }],
        done: [], skipped: [], current: '1159900001', submitted: '', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    dom6b.window.chrome = {
      storage: { local: st6b.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom6b.window.eval(editionSrc);
    dom6b.window.eval(tplSrc);
    dom6b.window.eval(kcgOdisSrc);
    dom6b.window.eval(odisSrc);
    await waitUntil(() => st6b.data.kcgCloseBatch.paused === true, 2500);
    check('存查確認頁：分類號停在「請選擇」（value=-1）時也算空白，暫停且不點擊 #updateSubmit',
      dom6b.window.document.querySelector('select[name="q_fsKindno"]').value === '-1' &&
      clicked6b === 0 && st6b.data.kcgCloseBatch.paused === true && /分類號/.test(st6b.data.kcgCloseBatch.reason),
      JSON.stringify({ clicked6b, st: st6b.data.kcgCloseBatch }));
  }

  // Test 7: AOSDA062F_s18.jsp — 無啟用批次（單筆手動存查）→ 絕不自動點擊 #updateSubmit
  {
    const dom7 = new JSDOM(buildConfirmHtml({ docNo: '1159900001' }), { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s18.jsp' });
    let submitClicked7 = 0;
    dom7.window.document.getElementById('updateSubmit').addEventListener('click', (e) => { e.preventDefault(); submitClicked7++; });
    const st7 = makeStorage({});
    dom7.window.chrome = {
      storage: { local: st7.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom7.window.eval(editionSrc);
    dom7.window.eval(tplSrc);
    dom7.window.eval(kcgOdisSrc);
    dom7.window.eval(odisSrc);
    await sleep(60);
    check('存查確認頁：無啟用批次時（單筆手動存查）不自動點擊 #updateSubmit',
      submitClicked7 === 0 && !dom7.window.document.getElementById('gw-kcg-close-warn')
    );
  }

  // 系統查詢回報這件已存查（isClosed=Y）
  const closedFetch = async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { isClosed: 'Y', gbOdflows: [] } }) });

  // Test 8: 返回待結案清單時，submitted 文號已消失且查到存查紀錄 → 標記 done 並自動推進下一件
  {
    const listOnlyRow2 = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${row2}</tbody></table>
    </body></html>`;
    const dom8 = new JSDOM(listOnlyRow2, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452' });
    Object.defineProperty(dom8.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    let nextCloseClicked = 0;
    let nextChecked = false;
    dom8.window.document.getElementById('native-close').addEventListener('click', () => {
      nextCloseClicked++;
      nextChecked = dom8.window.document.querySelector('input[name="ids"]').checked;
    });
    const st8 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: true, pausedByUser: false,
        queue: [{ id: '991001', docNo: '1159900001' }, { id: '991002', docNo: '1159900002' }],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '中繼頁誤暫停測試', ts: Date.now(), stepTs: Date.now(),
      },
    });
    dom8.window.chrome = {
      storage: { local: st8.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom8.window.fetch = closedFetch; // 系統查詢回報「已存查」才算完成
    dom8.window.eval(editionSrc);
    dom8.window.eval(tplSrc);
    dom8.window.eval(kcgOdisSrc);
    dom8.window.eval(odisSrc);
    await waitUntil(() => nextCloseClicked === 1, 2000);
    check('返回待結案清單後自動完成第 1 件、清除非手動暫停並推進第 2 件存查',
      st8.data.kcgCloseBatch.done.includes('1159900001') &&
      st8.data.kcgCloseBatch.paused === false &&
      st8.data.kcgCloseBatch.current === '1159900002' &&
      nextCloseClicked === 1 && nextChecked === true,
      JSON.stringify({ st: st8.data.kcgCloseBatch, nextCloseClicked, nextChecked })
    );
  }

  // Test 8b: 若使用者手動按了暫停（pausedByUser: true），返回清單後完成第 1 件但維持暫停不推進第 2 件
  {
    const listOnlyRow2 = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${row2}</tbody></table>
    </body></html>`;
    const dom8b = new JSDOM(listOnlyRow2, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452' });
    Object.defineProperty(dom8b.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    let nextCloseClicked8b = 0;
    dom8b.window.document.getElementById('native-close').addEventListener('click', () => { nextCloseClicked8b++; });
    const st8b = makeStorage({
      kcgCloseBatch: {
        active: true, paused: true, pausedByUser: true,
        queue: [{ id: '991001', docNo: '1159900001' }, { id: '991002', docNo: '1159900002' }],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '已由使用者手動暫停', ts: Date.now(), stepTs: Date.now(),
      },
    });
    dom8b.window.chrome = {
      storage: { local: st8b.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom8b.window.fetch = closedFetch; // 系統查詢回報「已存查」才算完成
    dom8b.window.eval(editionSrc);
    dom8b.window.eval(tplSrc);
    dom8b.window.eval(kcgOdisSrc);
    dom8b.window.eval(odisSrc);
    await sleep(800);
    check('使用者手動暫停（pausedByUser）時：完成第 1 件但維持暫停不自動推進第 2 件',
      st8b.data.kcgCloseBatch.done.includes('1159900001') &&
      st8b.data.kcgCloseBatch.paused === true &&
      nextCloseClicked8b === 0,
      JSON.stringify({ st: st8b.data.kcgCloseBatch, nextCloseClicked8b })
    );
  }

  // Test 8c: 文號已不在清單上，但系統查詢失敗（unknown）→ 不能當成完成，要暫停請使用者確認
  {
    const listOnlyRow2c = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${row2}</tbody></table>
    </body></html>`;
    const dom8c = new JSDOM(listOnlyRow2c, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452' });
    Object.defineProperty(dom8c.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    let clicked8c = 0;
    dom8c.window.document.getElementById('native-close').addEventListener('click', () => { clicked8c++; });
    const st8c = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, pausedByUser: false,
        queue: [{ id: '991001', doDeptno: '0901', docNo: '1159900001' }, { id: '991002', doDeptno: '0901', docNo: '1159900002' }],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    dom8c.window.chrome = {
      storage: { local: st8c.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom8c.window.fetch = async () => { throw new Error('網路中斷'); };
    dom8c.window.eval(editionSrc);
    dom8c.window.eval(tplSrc);
    dom8c.window.eval(kcgOdisSrc);
    dom8c.window.eval(odisSrc);
    await waitUntil(() => st8c.data.kcgCloseBatch && st8c.data.kcgCloseBatch.paused, 2000);
    await sleep(300);
    const s8c = st8c.data.kcgCloseBatch;
    const bar8c = dom8c.window.document.getElementById('gw-kcg-close-bar');
    check('文號已離開清單但查詢失敗（無分頁／篩選）：不當成完成，暫停並請使用者確認，也不推進下一件',
      s8c.paused === true && !s8c.done.includes('1159900001') && /查不到存查紀錄/.test(s8c.reason) &&
      clicked8c === 0 && !!bar8c && bar8c.textContent.includes('請手動確認是否已存查'),
      JSON.stringify({ st: s8c, clicked8c })
    );
  }

  // Test 9: 工具列延遲掛載（init 時尚無 #toDoBtnLine）→ MutationObserver/decorateList 補齊後自動顯示進度列在 #toDoBtnLine 前並推進下一件
  {
    const lateHtml = `<!doctype html><html><body>
      <header class="header">頂部固定列</header>
      <main id="content"><form id="form1"><div id="slot"></div>
        <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
        <tbody>${row2}</tbody></table>
      </form></main>
    </body></html>`;
    const dom9 = new JSDOM(lateHtml, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp' });
    Object.defineProperty(dom9.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    let lateCloseClicked = 0;
    const st9 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, pausedByUser: false,
        queue: [{ id: '991001', docNo: '1159900001' }, { id: '991002', docNo: '1159900002' }],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    dom9.window.chrome = {
      storage: { local: st9.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.60' }), sendMessage() {} },
    };
    dom9.window.fetch = closedFetch; // 系統查詢回報「已存查」才算完成
    dom9.window.eval(editionSrc);
    dom9.window.eval(tplSrc);
    dom9.window.eval(kcgOdisSrc);
    dom9.window.eval(odisSrc);
    await sleep(60);
    // 模擬延遲掛載 #toDoBtnLine（不需手動 F5）
    const slot = dom9.window.document.getElementById('slot');
    slot.innerHTML = `<div id="toDoBtnLine" class="panel btnLine nowrap">
      <button type="button" class="btn btn-primary" name="000011803" id="native-close-late" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
    </div>`;
    dom9.window.document.getElementById('native-close-late').addEventListener('click', () => { lateCloseClicked++; });
    await waitUntil(() => lateCloseClicked === 1, 2200);
    const bar9 = dom9.window.document.getElementById('gw-kcg-close-bar');
    const btnLine9 = dom9.window.document.getElementById('toDoBtnLine');
    check('工具列延遲出現時自動觸發續跑（不需 F5），且進度列掛載在 #toDoBtnLine 正上方',
      lateCloseClicked === 1 && !!bar9 && bar9.nextElementSibling === btnLine9 && st9.data.kcgCloseBatch.current === '1159900002',
      JSON.stringify({ lateCloseClicked, hasBar: !!bar9, nextIsBtnLine: bar9 && bar9.nextElementSibling === btnLine9, st: st9.data.kcgCloseBatch })
    );
  }

  // Test 10 (P0-3): 否定/條件詞白名單（「不可」「不同意」「礙難同意」「未准」「可否再議」「如擬，但請補件」）全標黃不被「只勾如擬」自動勾選，且純承辦人意見不標綠
  {
    const negOps = ['不可', '不同意', '礙難同意', '未准', '可否再議', '如擬，但請補件'];
    const negRows = negOps.map((op, i) => buildRowHtml({
      id: `99200${i}`,
      docNo: `115990200${i}`,
      subject: `測試批核否定條件意見 ${op}`,
      agency: '高雄市範例局',
      sendTime: '115/12/22 10:00:00',
      statusText: '陳核決行(待結案)',
    })).join('');
    const ownerOnlyRow = buildRowHtml({
      id: '992009',
      docNo: '1159902009',
      subject: '測試只有承辦人自己意見時不標綠',
      agency: '高雄市範例局',
      sendTime: '115/12/22 10:00:00',
      statusText: '陳核決行(待結案)',
    });
    const negHtml = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close-p03" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${negRows}${ownerOnlyRow}</tbody></table>
    </body></html>`;
    const vMap = {
      '1159902009': `<div class="x-list-item"><div class="x-innerhtml"><div style="color:blue;"><p>如擬</p></div><p class="version-user">王小明</p></div></div>`,
    };
    negOps.forEach((op, i) => {
      vMap[`115990200${i}`] = `<div class="x-list-item"><div class="x-innerhtml"><div style="color:blue;"><p>${op}</p></div><p class="version-user">陳範例</p></div></div>`;
    });
    const m10 = mountPage(negHtml, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', {
      storage: makeStorage(),
      fetchFn: makeMockFetch(),
      viewerHtmlByDocNo: vMap,
    });
    await sleep(60);
    const d10 = m10.dom.window.document;
    d10.querySelector('.gw-btn.batch-archive').click();
    await waitUntil(() => {
      const m = d10.getElementById('gw-batch-modal');
      if (!m) return false;
      const ps = [...m.querySelectorAll('[data-pill]')];
      return ps.length === 7 && ps.every((p) => !p.textContent.includes('讀取批核中'));
    }, 3000);
    const bm10 = d10.getElementById('gw-batch-modal');
    const pills10 = [...bm10.querySelectorAll('[data-pill]')];
    const boxes10 = [...bm10.querySelectorAll('#gw-bm-list input[type="checkbox"]')];
    const onlyOk10 = bm10.querySelector('#gw-bm-only-ok');
    onlyOk10.click();
    check('P0-3：「不可」「不同意」「礙難同意」「未准」「可否再議」「如擬，但請補件」及「僅承辦人意見」全標黃且不被自動勾選',
      pills10.every((p) => p.classList.contains('warn')) &&
      pills10[6].textContent.includes('承辦備註') &&
      onlyOk10.disabled === true &&
      boxes10.every((b) => !b.checked),
      JSON.stringify({ pills: pills10.map((p) => p.className + ':' + p.textContent), disabled: onlyOk10.disabled })
    );
    bm10.querySelector('.gw-modal-x').click();
  }

  // Test 10b: 決行者是「陳範例」：「陳範例哲」寫的如擬不算決行者批示；「陳範例（處室主任）」算；署名空白不算
  {
    const specs = [
      { docNo: '1159903001', author: '陳範例哲', expectOk: false },
      { docNo: '1159903002', author: '陳範例（處室主任）', expectOk: true },
      { docNo: '1159903003', author: '', expectOk: false },
    ];
    const rows = specs.map((s, i) => buildRowHtml({
      id: `99300${i + 1}`, docNo: s.docNo, subject: `測試批示者比對 ${i + 1}`, agency: '高雄市範例局',
      sendTime: '115/12/22 10:00:00', statusText: '陳核決行(待結案)',
    })).join('');
    const html = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${rows}</tbody></table>
    </body></html>`;
    const vMap = {};
    for (const s of specs) {
      vMap[s.docNo] = `<div class="x-list-item"><div class="x-innerhtml"><div style="color:blue;"><p>如擬</p></div><p class="version-user">${s.author}</p></div></div>`;
    }
    const mA = mountPage(html, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', {
      storage: makeStorage(), fetchFn: makeMockFetch(), viewerHtmlByDocNo: vMap,
    });
    await sleep(60);
    const dA = mA.dom.window.document;
    dA.querySelector('.gw-btn.batch-archive').click();
    await waitUntil(() => {
      const m = dA.getElementById('gw-batch-modal');
      if (!m) return false;
      const ps = [...m.querySelectorAll('[data-pill]')];
      return ps.length === 3 && ps.every((p) => !p.textContent.includes('讀取批核中'));
    }, 3000);
    const bmA = dA.getElementById('gw-batch-modal');
    const pillsA = [...bmA.querySelectorAll('[data-pill]')];
    const okA = bmA.querySelector('#gw-bm-only-ok');
    if (!okA.disabled) okA.click();
    const boxesA = [...bmA.querySelectorAll('#gw-bm-list input[type="checkbox"]')];
    check('批示者比對：「陳明」不會配到「陳明哲」、帶職稱括號的署名可以、署名空白不自動勾',
      specs.every((s, i) => pillsA[i].classList.contains(s.expectOk ? 'good' : 'warn') && boxesA[i].checked === s.expectOk),
      JSON.stringify({ pills: pillsA.map((p) => p.className + ':' + p.textContent), checked: boxesA.map((b) => b.checked) }));
    bmA.querySelector('.gw-modal-x').click();
  }

  // Test 11 (P2-5): 無「決行」流程紀錄時顯示「最新簽核紀錄：」而非「決行紀錄：」
  {
    const nonDecFetch = async (url) => {
      if (String(url).includes('defaultTab=6')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              gbOdflows: [
                { depName: '教務處', jobName: '處室主任', empName: '陳範例', procDate: '115/12/21', procTime: '10:00', actionName: '陳核', remark: '呈閱' },
              ],
            },
          }),
        };
      }
      return { ok: false, status: 404 };
    };
    const m11 = mountPage(listHtml, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', {
      storage: makeStorage(),
      fetchFn: nonDecFetch,
      viewerHtmlByDocNo,
    });
    await sleep(60);
    const d11 = m11.dom.window.document;
    d11.querySelector('.gw-btn.kcg-note-btn').click();
    await waitUntil(() => !!d11.getElementById('gw-kcg-approval-modal'), 2000);
    const modal11 = d11.getElementById('gw-kcg-approval-modal');
    check('P2-5：流程無決行紀錄時顯示「最新簽核紀錄：」而非「決行紀錄：」',
      !!modal11 && modal11.textContent.includes('最新簽核紀錄：') && !modal11.textContent.includes('決行紀錄：')
    );
    if (modal11) modal11.querySelector('#gw-am-close').click();
  }

  // Test 12 (P1-3): 單分頁鎖（不同 ownerId 不重複執行、確認頁不送出）＋ 暫停按鈕不覆蓋最新進度
  {
    const stOther = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, ownerId: 'other_tab_locked', rev: 1,
        queue: [{ id: '991001', docNo: '1159900001' }],
        done: [], skipped: [], current: '', submitted: '', reason: '', ts: Date.now(), stepTs: 0,
      },
    });
    const m12 = mountPage(listHtml, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', { storage: stOther });
    let clicked12 = 0;
    m12.dom.window.document.getElementById('native-close').addEventListener('click', () => { clicked12++; });
    await sleep(800);
    const bar12 = m12.dom.window.document.getElementById('gw-kcg-close-bar');
    check('P1-3：不同 ownerId 分頁僅顯示唯讀「另一分頁進行中」，不自動點擊系統存查',
      clicked12 === 0 && !!bar12 && bar12.textContent.includes('另一分頁進行中') && !bar12.querySelector('#gw-kcb-pause'),
      JSON.stringify({ clicked12, barText: bar12 && bar12.textContent })
    );

    // 確認頁不同 ownerId 也不送出
    const domConfirmLock = new JSDOM(buildConfirmHtml({ docNo: '1159900001' }), { runScripts: 'outside-only', url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s18.jsp' });
    let sub12 = 0;
    domConfirmLock.window.document.getElementById('updateSubmit').addEventListener('click', (e) => { e.preventDefault(); sub12++; });
    const stC12 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, ownerId: 'other_tab_locked', rev: 1,
        queue: [{ id: '991001', docNo: '1159900001' }],
        done: [], skipped: [], current: '1159900001', submitted: '', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    domConfirmLock.window.chrome = {
      storage: { local: stC12.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
    };
    domConfirmLock.window.eval(editionSrc);
    domConfirmLock.window.eval(tplSrc);
    domConfirmLock.window.eval(kcgOdisSrc);
    domConfirmLock.window.eval(odisSrc);
    await sleep(60);
    check('P1-3：確認頁不同 ownerId 絕不自動點擊 #updateSubmit', sub12 === 0);

    // 暫停按鈕重讀最新 storage 不覆蓋最新進度 (done)
    const domPause = new JSDOM(listHtml, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452' });
    Object.defineProperty(domPause.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    domPause.window.sessionStorage.setItem('gwKcgTabOwnerId', 'tab_pause_test');
    const stPause = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, ownerId: 'tab_pause_test', rev: 1,
        queue: [{ id: '991001', docNo: '1159900001' }, { id: '991002', docNo: '1159900002' }],
        done: [], skipped: [], current: '1159900001', submitted: '', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    domPause.window.chrome = {
      storage: { local: stPause.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
    };
    domPause.window.eval(editionSrc);
    domPause.window.eval(tplSrc);
    domPause.window.eval(kcgOdisSrc);
    domPause.window.eval(odisSrc);
    await waitUntil(() => !!domPause.window.document.getElementById('gw-kcb-pause'), 1500);
    // 模擬儲存中進度已往前（done 多了 1159900001）後才點暫停鈕
    stPause.data.kcgCloseBatch = {
      active: true, paused: false, ownerId: 'tab_pause_test', rev: 2,
      queue: [{ id: '991002', docNo: '1159900002' }],
      done: ['1159900001'], skipped: [], current: '', submitted: '', reason: '', ts: Date.now(), stepTs: Date.now(),
    };
    domPause.window.document.getElementById('gw-kcb-pause').click();
    await waitUntil(() => stPause.data.kcgCloseBatch.paused === true, 1500);
    check('P1-3：點擊暫停按鈕重讀最新 storage 再寫回，不覆蓋最新 done 進度且遞增 rev',
      stPause.data.kcgCloseBatch.done.includes('1159900001') && stPause.data.kcgCloseBatch.rev === 3,
      JSON.stringify(stPause.data.kcgCloseBatch)
    );
  }

  // Test 13 (P1-4): iCheck 未連動時不點擊系統存查並暫停批次
  {
    const dom13 = new JSDOM(listHtml, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452' });
    Object.defineProperty(dom13.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
    dom13.window.sessionStorage.setItem('gwKcgTabOwnerId', 'tab_icheck_fail');
    // 鎖死第一個 checkbox 永遠無法被勾選，模擬 iCheck 異常未連動
    const firstCb = dom13.window.document.querySelector('input[name="ids"]');
    Object.defineProperty(firstCb, 'checked', { get: () => false, set: () => {}, configurable: true });
    let clicked13 = 0;
    dom13.window.document.getElementById('native-close').addEventListener('click', () => { clicked13++; });
    const st13 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, ownerId: 'tab_icheck_fail', rev: 1,
        queue: [{ id: '991001', docNo: '1159900001' }],
        done: [], skipped: [], current: '', submitted: '', reason: '', ts: Date.now(), stepTs: 0,
      },
    });
    dom13.window.chrome = {
      storage: { local: st13.api, onChanged: { addListener() {} } },
      runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.63' }), sendMessage() {} },
    };
    dom13.window.eval(editionSrc);
    dom13.window.eval(tplSrc);
    dom13.window.eval(kcgOdisSrc);
    dom13.window.eval(odisSrc);
    await waitUntil(() => st13.data.kcgCloseBatch.paused === true, 2200);
    check('P1-4：核取方塊未連動時絕不點擊系統「存查」，並暫停批次提示勾選驗證失敗',
      clicked13 === 0 && st13.data.kcgCloseBatch.paused === true && st13.data.kcgCloseBatch.reason.includes('勾選驗證失敗'),
      JSON.stringify({ clicked13, st: st13.data.kcgCloseBatch })
    );
  }

  // Test 14: !stillThere 但 defaultTab=6 查到狀態仍為決行未存查（公文在別頁）→ 不標記 done、保留 queue、暫停且不顯示「批次存查完成」
  {
    const listOnlyRow2 = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${row2}</tbody></table>
    </body></html>`;
    const stillNotClosedFetch = async (url) => {
      if (String(url).includes('defaultTab=6')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              folderId: '03',
              isClosed: 'N',
              statusName: '陳核決行(待結案)',
              gbOdflows: [
                { depName: '教務處', jobName: '處室主任', empName: '陳範例', procDate: '115/12/21', procTime: '10:00', actionName: '決行' },
              ],
            },
          }),
        };
      }
      return { ok: false, status: 404 };
    };
    const st14 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, pausedByUser: false,
        queue: [
          { id: '991001', docNo: '1159900001', doDeptno: '0901', preFlowCount: 1, preLastAction: '決行' },
          { id: '991002', docNo: '1159900002', doDeptno: '0901', preFlowCount: 1, preLastAction: '決行' },
        ],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    const m14 = mountPage(listOnlyRow2, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', {
      storage: st14,
      fetchFn: stillNotClosedFetch,
    });
    let clicked14 = 0;
    m14.dom.window.document.getElementById('native-close').addEventListener('click', () => { clicked14++; });
    await waitUntil(() => st14.data.kcgCloseBatch.paused === true, 2000);
    await sleep(100);
    const bodyTxt14 = m14.dom.window.document.body.textContent || '';
    const bar14 = m14.dom.window.document.getElementById('gw-kcg-close-bar');
    check('公文仍在別頁（!stillThere 但 defaultTab=6 查到仍為決行未存查）：不標記 done、保留 queue、暫停且不顯示完成',
      clicked14 === 0 &&
      st14.data.kcgCloseBatch.done.length === 0 &&
      st14.data.kcgCloseBatch.queue.some((q) => q.docNo === '1159900001') &&
      st14.data.kcgCloseBatch.paused === true &&
      st14.data.kcgCloseBatch.reason.includes('尚未查到存查／結案紀錄') &&
      !!bar14 &&
      !bodyTxt14.includes('批次存查完成'),
      JSON.stringify({ clicked14, st: st14.data.kcgCloseBatch, bar: bar14 && bar14.textContent })
    );
  }

  // Test 15: !stillThere 且 defaultTab=6 查到 isClosed='Y' 或 '存查送件' → 標記 done 並自動推進第 2 件
  for (const spec of [
    { label: "isClosed='Y'", payload: { isClosed: 'Y', folderId: '07', gbOdflows: [{ actionName: '決行' }] } },
    { label: '存查送件', payload: { isClosed: 'N', folderId: '03', gbOdflows: [{ actionName: '決行' }, { actionName: '存查送件' }] } },
  ]) {
    const listOnlyRow2 = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${row2}</tbody></table>
    </body></html>`;
    const closedFetch = async (url) => {
      if (String(url).includes('defaultTab=6')) {
        return { ok: true, status: 200, json: async () => ({ success: true, data: spec.payload }) };
      }
      return { ok: false, status: 404 };
    };
    const st15 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, pausedByUser: false,
        queue: [
          { id: '991001', docNo: '1159900001', doDeptno: '0901', preFlowCount: 1, preLastAction: '決行' },
          { id: '991002', docNo: '1159900002', doDeptno: '0901', preFlowCount: 1, preLastAction: '決行' },
        ],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    const m15 = mountPage(listOnlyRow2, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', {
      storage: st15,
      fetchFn: closedFetch,
    });
    let nextClicked15 = 0;
    m15.dom.window.document.getElementById('native-close').addEventListener('click', () => { nextClicked15++; });
    await waitUntil(() => nextClicked15 === 1, 2000);
    check(`!stillThere 且 defaultTab=6 查到 ${spec.label}：標記 done 並自動推進第 2 件`,
      st15.data.kcgCloseBatch.done.includes('1159900001') &&
      !st15.data.kcgCloseBatch.queue.some((q) => q.docNo === '1159900001') &&
      st15.data.kcgCloseBatch.current === '1159900002' &&
      st15.data.kcgCloseBatch.paused === false &&
      nextClicked15 === 1,
      JSON.stringify({ st: st15.data.kcgCloseBatch, nextClicked15 })
    );
  }

  // Test 15b: 流程筆數變多、狀態含「退回／不予」都不能當成已存查 → 暫停，不推進下一件
  for (const spec of [
    { label: '流程多了一筆「退文」', payload: { isClosed: 'N', folderId: '03', statusName: '承辦中', gbOdflows: [{ actionName: '決行' }, { actionName: '退文' }] } },
    { label: '狀態「不予存查」', payload: { isClosed: 'N', folderId: '03', statusName: '不予存查', gbOdflows: [{ actionName: '決行' }] } },
    { label: '狀態「存查退回」', payload: { isClosed: 'N', folderId: '03', statusName: '存查退回', gbOdflows: [{ actionName: '決行' }, { actionName: '存查退回' }] } },
  ]) {
    const listOnlyRow2b = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${row2}</tbody></table>
    </body></html>`;
    const fetchB = async (url) => (String(url).includes('defaultTab=6')
      ? { ok: true, status: 200, json: async () => ({ success: true, data: spec.payload }) }
      : { ok: false, status: 404 });
    const stB = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, pausedByUser: false,
        queue: [
          { id: '991001', docNo: '1159900001', doDeptno: '0901', preFlowCount: 1, preLastAction: '決行' },
          { id: '991002', docNo: '1159900002', doDeptno: '0901', preFlowCount: 1, preLastAction: '決行' },
        ],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    const mB = mountPage(listOnlyRow2b, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', { storage: stB, fetchFn: fetchB });
    let clickedB = 0;
    mB.dom.window.document.getElementById('native-close').addEventListener('click', () => { clickedB++; });
    await waitUntil(() => stB.data.kcgCloseBatch.paused === true, 2000);
    await sleep(100);
    check(`${spec.label}：不算已存查，暫停且不推進下一件`,
      clickedB === 0 && stB.data.kcgCloseBatch.paused === true && !stB.data.kcgCloseBatch.done.includes('1159900001'),
      JSON.stringify({ clickedB, st: stB.data.kcgCloseBatch })
    );
  }

  // Test 16: 無 fetch 但清單頁含 .pagination 多頁分頁 → 不盲目判定完成而暫停
  {
    const pagedListOnlyRow2 = `<!doctype html><html><body>
      <div class="panel btnLine nowrap">
        <button type="button" class="btn btn-primary" name="000011803" id="native-close" onclick="gbActionButtonFireEvent(this.name,eval({&quot;subId&quot;:&quot;1609&quot;,&quot;subActionName&quot;:&quot;存查&quot;,&quot;subActionUrl&quot;:&quot;../../tbkn/aosda/AOSDA062F_s18.jsp&quot;}))">存查</button>
      </div>
      <table><thead><tr><th>勾選</th><th>序號</th><th>狀態</th><th>公文文號</th><th>主旨摘要</th><th>送件時間</th><th>來文機關</th><th>承辦人</th></tr></thead>
      <tbody>${row2}</tbody></table>
      <ul class="pagination"><li><a href="#">1</a></li><li><a href="#">2</a></li></ul>
    </body></html>`;
    const st16 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, pausedByUser: false,
        queue: [
          { id: '991001', docNo: '1159900001', doDeptno: '0901', preFlowCount: 1, preLastAction: '決行' },
          { id: '991002', docNo: '1159900002', doDeptno: '0901', preFlowCount: 1, preLastAction: '決行' },
        ],
        done: [], skipped: [], current: '1159900001', submitted: '1159900001', reason: '', ts: Date.now(), stepTs: Date.now(),
      },
    });
    const m16 = mountPage(pagedListOnlyRow2, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', {
      storage: st16,
    });
    let clicked16 = 0;
    m16.dom.window.document.getElementById('native-close').addEventListener('click', () => { clicked16++; });
    await waitUntil(() => st16.data.kcgCloseBatch.paused === true, 2000);
    await sleep(100);
    const bodyTxt16 = m16.dom.window.document.body.textContent || '';
    check('無 fetch 但清單頁含 .pagination 多頁分頁：不盲目判定完成而暫停',
      clicked16 === 0 &&
      st16.data.kcgCloseBatch.done.length === 0 &&
      st16.data.kcgCloseBatch.queue.some((q) => q.docNo === '1159900001') &&
      st16.data.kcgCloseBatch.paused === true &&
      st16.data.kcgCloseBatch.reason.includes('無法確認是否已存查') &&
      !bodyTxt16.includes('批次存查完成'),
      JSON.stringify({ clicked16, st: st16.data.kcgCloseBatch })
    );
  }

  // Test 17: 按了「存查」但確認頁一直沒開：沒有任何頁面事件，時間到也要自己暫停，而且不再按一次
  {
    const st17 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, ownerId: '', rev: 1,
        queue: [{ id: '991001', docNo: '1159900001' }, { id: '991002', docNo: '1159900002' }],
        done: [], skipped: [], current: '1159900001', submitted: '', reason: '', ts: Date.now(), stepTs: Date.now() - 11000,
      },
    });
    const m17 = mountPage(listHtml, 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA006F_s02.jsp?id=1452', { storage: st17 });
    let clicked17 = 0;
    m17.dom.window.document.getElementById('native-close').addEventListener('click', () => { clicked17++; });
    await sleep(600);
    const early17 = st17.data.kcgCloseBatch.paused;
    await waitUntil(() => st17.data.kcgCloseBatch.paused === true, 8000);
    check('確認頁沒開起來：滿 15 秒自動暫停，不重按「存查」、不跳到下一件',
      early17 === false && st17.data.kcgCloseBatch.paused === true && st17.data.kcgCloseBatch.reason.includes('逾時') &&
      clicked17 === 0 && st17.data.kcgCloseBatch.done.length === 0 && st17.data.kcgCloseBatch.queue.length === 2,
      JSON.stringify({ early17, clicked17, st: st17.data.kcgCloseBatch })
    );
  }

  // Test 18: 確認頁超過 15 秒才出現 → 暫停，不自動按「確定存檔」
  {
    const st18 = makeStorage({
      kcgCloseBatch: {
        active: true, paused: false, ownerId: '', rev: 1,
        queue: [{ id: '991001', docNo: '1159900001' }],
        done: [], skipped: [], current: '1159900001', submitted: '', reason: '', ts: Date.now(), stepTs: Date.now() - 60000,
      },
    });
    const m18 = mountPage(buildConfirmHtml({ docNo: '1159900001' }), 'https://dmedu.kcg.gov.tw/tdym/tbkn/aosda/AOSDA062F_s18.jsp', { storage: st18 });
    let sub18 = 0;
    m18.dom.window.document.getElementById('updateSubmit').addEventListener('click', (e) => { e.preventDefault(); sub18++; });
    await waitUntil(() => st18.data.kcgCloseBatch.paused === true, 2000);
    await sleep(200);
    check('確認頁太晚才出現：暫停並提醒，絕不自動按「確定存檔」',
      sub18 === 0 && st18.data.kcgCloseBatch.paused === true && !!m18.dom.window.document.getElementById('gw-kcg-close-warn'),
      JSON.stringify({ sub18, st: st18.data.kcgCloseBatch })
    );
  }

  console.log(results.join('\n'));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
}

run().catch((err) => { console.error(err); process.exit(1); });
