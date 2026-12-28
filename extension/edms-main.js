/*
 * 文書編輯（edms.tycg.gov.tw/DocEditorHome）頁面世界的程式：實際操作公文系統自己的編輯器。
 * 簽辦：新增便簽 → 檔號 → 決行層級 → 內容 →（會辦）→（勾「自動傳送」時）傳送：系統先自動儲存，核對陳核／會辦對象後自動按確定。
 * 歸檔：使用者在決行公文按兩下「🗄 歸檔」後，決行模式點「傳送歸檔」並核對三項才按確定（不填 PIN）。
 * 由 edms.js（擴充功能世界）用 postMessage 叫用。
 */
(function () {
  'use strict';
  if (window.__gwEdmsMain) return;
  window.__gwEdmsMain = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 右下角「稿／簽」是 position: fixed，offsetParent 會是 null，改用實際有沒有畫在畫面上判斷
  const visible = (el) => {
    if (!el || !el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  async function waitFor(fn, timeout = 15000, step = 200) {
    const end = Date.now() + timeout;
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(step);
    }
  }
  // 設定填錯造成的錯誤：附上「要改哪一格」，讓擴充功能帶老師過去
  const needFix = (message, field, unit, extra) => Object.assign(new Error(message), { gwFix: { field, unit: unit || '', msg: message, ...(extra || {}) } });
  const byText = (root, sel, re) => [...root.querySelectorAll(sel)].find((e) => re.test((e.textContent || e.value || '').trim()));
  // 2026-12-23：垂直分割檢視（左右並排）在一般螢幕寬度或展開文稿總管時，公文系統會把 #DocPromptArea 設成 .docPrompt-hide（display:none），
  // 但開啟便簽後裡面的 .contentFormat 已移除 contentNone 並切為 textButtonMode，呼叫 .click() 仍可正常開出「檔號設定」與「決行層級」。
  const sideBtn = (re) => {
    const items = [...document.querySelectorAll('.contentFormat')];
    return items.find((e) => visible(e) && re.test(e.textContent.trim()))
      || items.find((e) => !e.classList.contains('contentNone') && re.test(e.textContent.trim()));
  };
  function hasSignEditable() {
    try {
      const e = window.CKEDITOR && window.CKEDITOR.instances && window.CKEDITOR.instances.editor1;
      return !!(e && e.editable && e.editable() && e.editable().findOne && e.editable().findOne('[id="不分段有項次"]'));
    } catch (err) { return false; }
  }
  const hasSignReady = () => !!(sideBtn(/^檔\s*號$/) || hasSignEditable());
  function triggerToolbarField(value) {
    try {
      const tb = window.$find && window.$find('ctl00_MainContent_RadToolBar_Editor');
      if (!tb || !tb.get_items) return false;
      const col = tb.get_items();
      for (let i = 0; i < col.get_count(); i++) {
        const it = col.getItem(i);
        if (!it || !it.get_buttons) continue;
        const bc = it.get_buttons();
        for (let j = 0; j < bc.get_count(); j++) {
          const b = bc.getItem(j);
          if (b && b.get_value && b.get_value() === value && (!b.get_enabled || b.get_enabled() !== false)) {
            if (b.click) { b.click(); return true; }
            const el = b.get_element && b.get_element();
            if (el) { el.click(); return true; }
          }
        }
      }
    } catch (e) { /* ignore */ }
    return false;
  }
  function triggerFieldDirect(selector, actionText) {
    try {
      if (typeof window.doClickAction !== 'function') return false;
      const el = document.querySelector(selector);
      if (!el) return false;
      window.doClickAction(el, actionText);
      return true;
    } catch (e) { return false; }
  }

  // 偵測公文系統載入成「全灰空白編輯區」（上方有選單／工具列／文稿總管，但主頁與所有同源框架都沒有來文也沒有便簽）
  function isBlankEditorScreen() {
    if (hasSignReady() || hasTopMenu('傳送歸檔')) return false;
    const docs = [document];
    for (let i = 0; i < window.frames.length; i++) {
      try { docs.push(window.frames[i].document); } catch (e) { /* 跨網域略過 */ }
    }
    const CONTENT_RE = /主\s*旨\s*[：:]|受\s*文\s*者\s*[：:]|發\s*文\s*字\s*號\s*[：:]|擬\s*辦|便\s*簽|開會通知單/;
    for (const d of docs) {
      const t = String((d.body && (d.body.innerText || d.body.textContent)) || '');
      if (CONTENT_RE.test(t)) return false;
    }
    const topText = String((document.body && (document.body.innerText || document.body.textContent)) || '');
    const hasShell = !!(document.querySelector('.RadMenu, #ctl00_MainContent_RadToolBar_Editor')
      || /文稿總管/.test(topText)
      || (hasTopMenu('簽稿') || hasTopMenu('檔案') || hasTopMenu('檢視')));
    return hasShell;
  }
  window.__gwIsBlankEditorScreen = isBlankEditorScreen; // 給測試用

  // 1. 便簽：還沒有就按右下角的「簽」
  async function ensureSign() {
    if (hasSignReady()) return true;
    const sign = await waitFor(() => [...document.querySelectorAll('span, a, div, button')]
      .find((e) => e.children.length === 0 && e.textContent.trim() === '簽' && visible(e)), 10000);
    if (!sign) {
      if (hasTopMenu('傳送歸檔')) throw new Error('這份公文已經在「決行」階段，不能再簽辦（請改點左下角藍色「🗄 一鍵歸檔」）');
      if (isBlankEditorScreen()) {
        throw new Error('這份公文的編輯畫面整個空白（沒有載入來文也沒有便簽，常見於前次存檔中斷或公文系統後端暫存卡檔）');
      }
      throw new Error('找不到右下角的「簽」按鈕（請確認這份是否為主辦公文，受會／決行／唯讀公文沒有新增便簽按鈕）');
    }
    sign.click();
    const got = await waitFor(() => hasSignReady() || anySystemAlert(), 12000);
    if (got && got.alertText) {
      throw new Error('公文系統提示「' + got.alertText + '」，因此沒有開啟便簽');
    }
    if (!got) {
      throw new Error('便簽沒有開出來（請先手動點一下右下角「簽」，或確認這份公文是否為「受會／已送出／唯讀」狀態）');
    }
    await sleep(500);
    return true;
  }

  // 2. 檔號：開「檔號設定」→ 點分類號那一列 → 案次號 → 確定
  function fileFrame() {
    // window.frames 不能用 for…of 逐一取，要用索引
    for (let i = 0; i < window.frames.length; i++) {
      const f = window.frames[i];
      try {
        const d = f.document;
        const el = d.getElementById('rtbcFILE_FK');
        if (el && visible(el)) return f;
      } catch (e) { /* 跨網域框架略過 */ }
    }
    return null;
  }
  // 在「檔號設定」視窗頂端加入「📥 存進我的設定」一鍵抓取條，避免手打分類號與案次號（01 vs 1）踩 306
  function readSelectedClass(f) {
    const d = f.document;
    const fkObj = f.$find && f.$find('rtbcFILE_FK');
    const cnObj = f.$find && f.$find('rtbcCASE_NO');
    const cls = String((fkObj && fkObj.get_value ? fkObj.get_value() : (d.getElementById('rtbcFILE_FK') || {}).value) || '').trim();
    const caseNo = String((cnObj && cnObj.get_value ? cnObj.get_value() : (d.getElementById('rtbcCASE_NO') || {}).value) || '').trim() || '01';
    let name = '';
    const selRow = d.querySelector('tr.rgSelectedRow');
    if (selRow && selRow.cells && selRow.cells[0] && selRow.cells[0].textContent.trim() === cls) {
      name = (selRow.cells[1] ? selRow.cells[1].textContent : '').trim();
    }
    if (!name && cls) {
      const hit = [...d.querySelectorAll('tr.rgRow, tr.rgAltRow')]
        .find((tr) => tr.cells && tr.cells[0] && tr.cells[0].textContent.trim() === cls);
      if (hit && hit.cells[1]) name = hit.cells[1].textContent.trim();
    }
    return { cls, name, caseNo };
  }
  function mountGrabClassBar() {
    const f = fileFrame();
    if (!f) return;
    const d = f.document;
    if (!d.body || d.getElementById('gw-grab-cls-bar')) return;
    const bar = d.createElement('div');
    bar.id = 'gw-grab-cls-bar';
    bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:8px 12px;margin:0 0 8px;background:#eef7f0;border:2px solid #2f6f3e;border-radius:8px;font:13px/1.4 "Microsoft JhengHei",sans-serif;color:#143d22;';
    const txt = d.createElement('span');
    txt.textContent = '📥 點好下方常用檔號後，可直接存進「公文自動填入」：';
    const btn = d.createElement('button');
    btn.type = 'button';
    btn.id = 'gw-grab-cls-btn';
    btn.textContent = '存進我的設定';
    btn.style.cssText = 'border:0;border-radius:999px;padding:5px 14px;background:#167942;color:#fff;font:700 13px/1.3 "Microsoft JhengHei",sans-serif;cursor:pointer;';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const info = readSelectedClass(f);
      if (!info.cls) {
        txt.textContent = '⚠ 請先點選下方任一列分類號，再按「存進我的設定」';
        return;
      }
      txt.textContent = `⏳ 正在儲存「${info.cls} ${info.name}（案次 ${info.caseNo}）」…`;
      window.postMessage({ type: 'GW_GRAB_CLASS', ...info }, '*');
    });
    bar.append(txt, btn);
    d.body.insertBefore(bar, d.body.firstChild);
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_GRAB_CLASS_DONE') return;
    const f = fileFrame();
    const bar = f && f.document.getElementById('gw-grab-cls-bar');
    const txt = bar && bar.querySelector('span');
    if (txt) txt.textContent = ev.data.ok ? `✓ ${ev.data.msg}` : `⚠ ${ev.data.msg}`;
  });
  setInterval(mountGrabClassBar, 800);
  async function setFileNo(cls, caseNo, retry = false) {
    const btn = sideBtn(/^檔\s*號$/);
    let openedBy = false;
    if (btn) {
      btn.click();
      openedBy = true;
    } else if (triggerToolbarField('Archives') || triggerFieldDirect('ol#檔號>li[data-bullet^="檔"], ol#檔號', '檔號')) {
      openedBy = true;
    }
    if (!openedBy) throw new Error('找不到「檔號」按鈕');
    let f = await waitFor(fileFrame, 4000);
    if (!f && btn && (triggerToolbarField('Archives') || triggerFieldDirect('ol#檔號>li[data-bullet^="檔"], ol#檔號', '檔號'))) {
      f = await waitFor(fileFrame, 6000);
    } else if (!f) {
      f = await waitFor(fileFrame, 6000);
    }
    if (!f) throw new Error('檔號設定視窗沒有開出來');
    const d = f.document;
    await waitFor(() => d.querySelector('tr.rgRow, tr.rgAltRow'), 8000);
    const row = [...d.querySelectorAll('tr.rgRow, tr.rgAltRow')]
      .find((tr) => tr.cells[0] && tr.cells[0].textContent.trim() === cls);
    const fk = f.$find && f.$find('rtbcFILE_FK');
    if (row) {
      const td = row.cells[1] || row.cells[0];
      for (const t of ['mousedown', 'mouseup', 'click']) td.dispatchEvent(new f.MouseEvent(t, { bubbles: true, cancelable: true, view: f }));
      // 點分類那一列才會帶入保存年限；太快按確定，保存年限會是空的，存檔時系統回「保存年限(檔號)不可為空白」
      if (fk) await waitFor(() => fk.get_value() === cls, 3000);
      await sleep(retry ? 1500 : 700);
      // 點分類列會回伺服器帶資料（ASP.NET 非同步回傳）；還在回傳中就按確定，系統存檔時會說「檔號不可為空白」
      await waitFor(() => !inPostBack(f), retry ? 10000 : 6000);
    }
    if (fk && fk.get_value() !== cls) fk.set_value(cls); // 不在第一頁時直接輸入分類號
    const cn = f.$find && f.$find('rtbcCASE_NO');
    if (cn) cn.set_value(caseNo);
    else {
      const i = d.getElementById('rtbcCASE_NO');
      i.value = caseNo;
      i.dispatchEvent(new f.Event('change', { bubbles: true }));
    }
    await sleep(200);
    await waitFor(() => !inPostBack(f), 6000);
    const ok = (f.$find && f.$find('RadButtonOK')) || null;
    if (ok && ok.click) ok.click(); else d.getElementById('RadButtonOK').click();
    await waitFor(() => !fileFrame(), 8000);
    await sleep(300);
    // 確認便簽上的「保存年限：」真的有值；若此時跳出系統警告就立刻停手，否則最多重選一次
    const keep = await waitFor(() => keepYear() !== '' || anySystemAlert(), 5000);
    if (keep && keep.alertText) {
      throw new Error('設定檔號時公文系統提示「' + keep.alertText + '」，已安全暫停');
    }
    if (!keep && keepYear() === '') {
      if (!retry) return setFileNo(cls, caseNo, true);
      throw new Error('保存年限沒有帶入，請自己按「檔號」重新點一次分類號 ' + cls);
    }
  }
  function inPostBack(f) {
    try {
      const prm = f.Sys && f.Sys.WebForms && f.Sys.WebForms.PageRequestManager.getInstance();
      return !!(prm && prm.get_isInAsyncPostBack());
    } catch (e) { return false; }
  }
  // 存檔時系統跳出的「『檔號』不可為空白」「分類號未立案（狀態碼：306）」「儲存失敗！」訊息；回傳 { text, fatal, fixField, close() }
  function fileNoError() {
    const docs = [document];
    for (let i = 0; i < window.frames.length; i++) {
      try { docs.push(window.frames[i].document); } catch (e) { /* 跨網域略過 */ }
    }
    const RE_BLANK = /(檔號|保存年限)[^。\n]{0,8}不可為空白/;
    const RE_UNFILED = /分類號未立案|狀態碼\s*[：:]\s*306/;
    const RE_SAVE_FAIL = /儲存失敗\s*[!！]/;
    for (const d of docs) {
      // 取最裡面那一層（外層容器的文字也會包含這句）
      const hit = [...d.querySelectorAll('div, td, span, p')].filter((e) => e.children.length <= 2 && visible(e) &&
        (RE_BLANK.test(e.textContent || '') || RE_UNFILED.test(e.textContent || '') || RE_SAVE_FAIL.test(e.textContent || ''))).pop();
      if (!hit) continue;
      const text = (hit.textContent || '').replace(/\s+/g, ' ').trim();
      let box = hit;
      let btn = null;
      while (box && box !== d.body && !(btn = [...box.querySelectorAll('button, input[type=button], a, span')]
        .find((b) => /^確\s*定$/.test((b.textContent || b.value || '').trim()) && visible(b)))) box = box.parentElement;
      const unfiled = RE_UNFILED.test(text);
      const fatal = unfiled || (RE_SAVE_FAIL.test(text) && !RE_BLANK.test(text));
      return { text, fatal, fixField: unfiled ? 'cls' : '', close: () => btn && btn.click() };
    }
    return null;
  }
  // 便簽上「保存年限：」後面的字；找不到這個欄位回傳 null（不擋），有欄位但空白回傳 ''
  function keepYear() {
    const docs = [document];
    for (let i = 0; i < window.frames.length; i++) {
      try { docs.push(window.frames[i].document); } catch (e) { /* 跨網域略過 */ }
    }
    let found = null;
    for (const d of docs) {
      // 便簽紙張的「保存年限：」標籤放在 li[data-bullet] 偽元素裡，直接讀 li 內容最準確
      const li = d.querySelector && d.querySelector('ol#檔號 li[data-bullet*="保存年限"]');
      if (li) {
        const v = (li.textContent || '').trim();
        if (v) return v;
        found = '';
      }
      const t = (d.body && d.body.innerText) || '';
      if (/受\s*文\s*者|發\s*文\s*字\s*號/.test(t)) continue; // 來文本身也有「保存年限：」（常是空白），不看
      const m = t.match(/保存年限[：:][ \t　]*([^\s　]*)/);
      if (m) { if (m[1]) return m[1]; found = ''; }
    }
    return found;
  }

  // 3. 決行層級：jQuery UI 下拉選單 → 完成
  async function setLevel(levelText) {
    const btn = sideBtn(/^決行層級$/);
    let openedBy = false;
    if (btn) {
      btn.click();
      openedBy = true;
    } else if (triggerFieldDirect('div#決行層級', '決行層級')) {
      openedBy = true;
    }
    if (!openedBy) throw new Error('找不到「決行層級」按鈕');
    const findSel = () => {
      const s = document.getElementById('decisionSelector');
      return s && s.parentElement && visible(s.parentElement.querySelector('.ui-selectmenu-button')) ? s : null;
    };
    let sel = await waitFor(findSel, 4000);
    if (!sel && btn && triggerFieldDirect('div#決行層級', '決行層級')) {
      sel = await waitFor(findSel, 4000);
    } else if (!sel) {
      sel = await waitFor(findSel, 4000);
    }
    if (!sel) throw new Error('決行層級視窗沒有開出來');
    if (sel.value !== levelText) {
      const ui = sel.parentElement.querySelector('.ui-selectmenu-button');
      ui.click();
      await sleep(250);
      const lis = sel.parentElement.querySelectorAll('.ui-selectmenu-menu li');
      const allLis = lis.length ? [...lis] : [...document.querySelectorAll('.ui-selectmenu-menu li')];
      const li = allLis.find((x) => x.textContent.trim() === levelText);
      if (!li) throw new Error('決行層級沒有「' + levelText + '」');
      const tgt = li.querySelector('div') || li;
      for (const t of ['mouseover', 'mousemove']) tgt.dispatchEvent(new MouseEvent(t, { bubbles: true }));
      tgt.click();
      await sleep(250);
    }
    const done = byText(document, 'button', /^完成$/);
    if (done && visible(done)) done.click();
    await sleep(400);
    if (sel.value !== levelText) throw new Error('決行層級沒有切換成功');
  }

  // 來文的活動名稱與時間（給「出差研習」範本的 {活動}{時間}）
  // 時間要的是「活動／會議當天」，不是「申請、報名期限」。2026-11-16 來文：
  //   （一）申請時間：即日起至115年12月31日（星期四）   ← 期限，不要
  //   四、推動中心訂於115年11月30日(星期一)辦理…甄選說明會 ← 要這個
  // 作法：把有日期的地方都列成候選、給分，取最高分。
  //   有標題的「研習時間：」「會議日期：」最可信；「訂於／將於 日期 辦理／舉辦…」次之；
  //   標題或前後文有申請、報名、截止…，或寫「即日起」「…前」「…止」的，當成期限不採用。
  const DEADLINE = /申請|報名|收件|截止|繳交|繳件|徵件|受理|投稿|上傳|填報|送件|期限|填寫|回覆|回傳|公告/;
  const EVENT = /活動|研習|會議|課程|說明會|講座|工作坊|研討會|論壇|營隊|典禮|比賽|競賽|座談|觀摩|培訓|訓練|發表|分享|交流|參訪|說明|大會|年會/;
  const DATE_RE = /\d{2,3}年\d{1,2}月\d{1,2}日/g;
  const tidyTime = (s) => s.replace(/[，,。、；]+$/, '').replace(/\(/g, '（').replace(/\)/g, '）');
  function pickTime(body) {
    const cands = [];
    // 公文會在時間中間換行（「下午1時30分至3時30」＋「分。」、「（星期」＋「三）」）：
    //   下一行開頭是時間的一部分才接回去；「詳細資訊請參閱…」這種新句子不接
    const joined = body.replace(/\n(?=(?:\d+[時分日月]|[分時日至起止期]|[一二三四五六日][）)]|上午|下午|中午|晚上))/g, '');
    // 1. 有標題的：「研習時間：…」「日期：…」
    // （「１、時間：12/16（三）14:10–16:00；」結尾是分號，以前整行抓不到）
    for (const m of joined.matchAll(/([^\n：:，。；、]{0,12}?)(?:時間|日期)[：:]([^\n；]+?)(?=。|；|\n|$)/g)) {
      const label = m[1];
      // 同一行後面接著別的欄位（「，地點：本校」）就切掉
      const val = tidyTime(m[2].replace(/[，,][^，,]{1,8}[：:].*$/, ''));
      if (!/\d/.test(val)) continue;
      let score = 50;
      if (DEADLINE.test(label)) score -= 100;
      else if (EVENT.test(label)) score += 30;
      if (/即日起|截止|[前止]$/.test(val)) score -= 60;
      cands.push({ score, val, pos: m.index });
    }
    // 2. 敘述句：「訂於115年11月30日(星期一)下午2時假本校辦理…說明會」（公文換行會把句子切開，先接回去）
    const flat = body.replace(/\n/g, '');
    for (const m of flat.matchAll(DATE_RE)) {
      const before = flat.slice(Math.max(0, m.index - 8), m.index);
      const lead = before.match(/(請|務必|並|擬|預計|訂|定|將|謹訂)?於$/);
      if (!lead) continue;
      const rest = flat.slice(m.index);
      const stop = rest.search(/假|在|於(?!\d)|辦理|舉辦|召開|進行|[，。；]/);
      if (stop < 0) continue;
      const val = tidyTime(rest.slice(0, stop));
      const after = rest.slice(stop);
      const clause = after.slice(0, Math.max(0, after.search(/[。；]/)) || 60);
      const head = clause.split('，')[0];
      const seg = val + head;
      // 後面要接「辦理／舉辦／召開／假…」才算活動日；「本局於10月1日函送…」這種不算
      if (!/^(?:辦理|舉辦|召開|進行|[假在於])/.test(after)) continue;
      let score;
      if (EVENT.test(head)) score = 70;
      else if (/^(訂|定|謹訂)$/.test(lead[1] || '')) score = 40;
      else continue;
      if (lead[1] === '請' || lead[1] === '務必' || lead[1] === '並') score -= 100;
      if (/即日起|日(?:（[^）]*）)?[前止]/.test(val) || DEADLINE.test(seg)) score -= 100;
      cands.push({ score, val, pos: 100000 + m.index });
    }
    // 3. 多場次句子：「研習場次115年11月25日(星期三)及同年月30日(星期一)，時間下午1時30分起至4時30止，…請擇一場次參加」
    //    （2026-11-19 弱點掃描教育訓練來文：沒有「時間：」也沒有「訂於」，以前抓不到，便簽變成「會議時間為，」）
    //    把每個日期都帶進來，後面若有「下午…時…至…時」一起接上
    for (const s of flat.split(/[。；]/)) {
      const d = s.match(DATE_RE);
      if (!d || DEADLINE.test(s) || /依據|字第|函/.test(s)) continue;
      const at = s.search(DATE_RE);
      const chain = s.slice(at).match(DATE_CHAIN)[0];
      const rest = s.slice(at + chain.length);
      const clock = (rest.match(CLOCK) || [''])[0];
      if (!/場次|梯次|擇一/.test(s) && !(EVENT.test(s) && clock)) continue;
      if (/即日起|日(?:[（(][^）)]*[）)])?[前止]/.test(chain)) continue;
      cands.push({ score: 45, val: tidyTime(chain + clock), pos: 200000 + at });
    }
    // 4. 斜線寫法的多場次：「場次一…時間：12/16（三）14:10–16:00」「場次二…1/13（三）14:10–16:00」
    //    （2026-12-01 山腳國中 AI 研習來文：第二場沒有「時間：」標題）→ 每一場都帶進來
    if (/場次|梯次|擇一/.test(flat)) {
      const slash = [];
      for (const s of flat.split(/[。；]/)) {
        if (DEADLINE.test(s)) continue;
        for (const m of s.matchAll(SLASH_TIME)) slash.push(tidyTime(m[0]));
      }
      const uniq = [...new Set(slash)];
      if (uniq.length >= 2) cands.push({ score: 55, val: uniq.join('、'), pos: 300000 });
    }
    const best = cands.filter((c) => c.score > 0).sort((a, b) => b.score - a.score || a.pos - b.pos)[0];
    return best ? fullDates(best.val) : '';
  }
  // 斜線日期＋24 小時制時段：12/16（三）14:10–16:00、115/1/13(三)9:00~12:00（一定要有「起–迄」時段，避免抓到簽收章「115/12/01 09:58」）
  const SLASH_TIME = /(?<![\d/])(?:\d{2,3}\/)?\d{1,2}\/\d{1,2}(?:[（(][一二三四五六日][）)])?\d{1,2}:\d{2}[–—\-~～至到]+\d{1,2}:\d{2}/g;
  // 一串日期：115年11月25日(星期三)及同年月30日(星期一)、12月2日…
  const WEEK = '(?:[（(][^）)]{1,4}[）)])?';
  const DATE_CHAIN = new RegExp('^\\d{2,3}年\\d{1,2}月\\d{1,2}日' + WEEK +
    '(?:(?:及|、|或|和|與|暨)(?:同年同?月|同月|同年)?(?:\\d{1,2}月)?\\d{1,2}日' + WEEK + ')*');
  // 時段：下午1時30分起至4時30分止、上午9時至12時
  const CLOCK = /(?:上午|下午|中午|晚上)?\d{1,2}時(?:\d{1,2}分)?(?:起?(?:至|到|~|～|－|-)(?:上午|下午|中午|晚上)?\d{1,2}時(?:\d{1,2}分?)?止?)?/;
  // 「同年月30日」「同月30日」換成完整日期；「4時30止」補成「4時30分止」
  function fullDates(v) {
    let y = '', mo = '';
    v = v.replace(/(\d{2,3})年(\d{1,2})月(?=\d{1,2}日)|(同年同?月|同月|同年)(\d{1,2}月)?(?=\d{1,2}日)/g, (all, yy, mm, rel, m2) => {
      if (yy) { y = yy; mo = mm; return all; }
      if (!y) return all;
      return y + '年' + (m2 || mo + '月');
    });
    return v.replace(/(\d時\d{1,2})(?=止|$)/, '$1分');
  }
  function parseIncoming(txt) {
    const one = txt.replace(/[ \t　]+/g, '');
    const subj = ((one.match(/主旨[：:]([\s\S]*?)說明[：:]/) || [])[1] || '').replace(/\n/g, '');
    const body = one.slice(Math.max(0, one.search(/說明[：:]/)));
    const name = ((body.match(/(?:活動|研習|工作坊|會議|課程|講座|營隊|研討會|論壇)名稱[：:]([^\n。；]+)/) || [])[1] ||
      (subj.match(/「([^」]+)」/) || [])[1] || nameFromSubject(subj)).replace(/[，,。]$/, '');
    return { name, time: pickTime(body) };
  }
  // 主旨沒有「」時（例：「國立臺北教育大學辦理教育部學習載具管理系統(MOEMDM)教育訓練一案，請…」），
  // 取「辦理／舉辦」後面到「一案／事宜／，」的那段；看起來不像活動名稱就留空
  function nameFromSubject(subj) {
    const s = subj.replace(/\s/g, '');
    let m = s.match(/(?:辦理|舉辦|召開|主辦)(?:之|的)?(.+?)(?:一案|乙案|事宜|，|。|$)/);
    let n = m ? m[1] : s.replace(/^(?:轉知|檢送|函轉|檢附|有關|關於|惠請|敬請|請|為)+/, '').split(/一案|乙案|事宜|，|。/)[0];
    n = n.replace(/^(?:轉知|檢送|有關)/, '');
    // 太長的（「…整合性計畫：子計畫ㄧ：行政整合－AI教學創新與智慧應用系列研習活動」）取最後一段冒號後面的
    if (n && n.length > 50) {
      const last = n.split(/[：:]/).pop();
      if (last.length >= 4 && last.length <= 50 && EVENT.test(last)) return last;
    }
    return n && n.length <= 50 && EVENT.test(n) ? n : '';
  }
  window.__gwParseIncoming = parseIncoming; // 給測試用
  window.__gwFileNoError = () => fileNoError(); // 給測試用
  window.__gwSendSign = (job) => sendSign(job); // 給測試用
  window.__gwSideBtn = sideBtn; // 給測試用
  window.__gwEnsureSign = ensureSign; // 給測試用
  window.__gwSetLevel = setLevel; // 給測試用
  window.__gwKeepYear = keepYear; // 給測試用
  function incomingInfo() {
    let txt = '';
    for (let i = 0; i < window.frames.length; i++) {
      try {
        const t = window.frames[i].document.body.innerText;
        if (/主\s*旨/.test(t) && /說\s*明/.test(t)) { txt = t; break; }
      } catch (e) { /* 跨網域略過 */ }
    }
    return parseIncoming(txt);
  }
  function fillPlaceholders(text) {
    if (!/\{(?:活動|時間|今日|今日斜線|民國年)\}/.test(text)) return text;
    const info = /\{活動\}|\{時間\}/.test(text) ? incomingInfo() : { name: '', time: '' };
    return fillWith(text, info);
  }
  // 抓不到時間時，把含 {時間} 的那一小句整句拿掉，不留下「會議時間為，」這種不通順的句子
  //   「…「{活動}」，會議時間為{時間}，已完成…」→「…「{活動}」，已完成…」
  // 另支援日期變數：{今日}（115年12月26日）、{今日斜線}（115/12/26）、{民國年}（115）
  function fillWith(text, info, now) {
    const safeInfo = info || { name: '', time: '' };
    if (!safeInfo.time) {
      text = text.replace(/[，,；;][^，,；;。\n]*\{時間\}/g, '')
        // 句首就是時間的（「1.會議時間為{時間}，已完成…」）：保留編號，拿掉到下一個逗號
        .replace(/^((?:\d+[.、]|[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）)?)[^，,；;。\n]*\{時間\}[，,；;]?/gm, '$1');
    }
    const dt = now && typeof now.getFullYear === 'function' ? now : new Date();
    const rocY = String(dt.getFullYear() - 1911);
    const m = dt.getMonth() + 1;
    const d = dt.getDate();
    const todayZh = `${rocY}年${m}月${d}日`;
    const todaySlash = `${rocY}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
    return text
      .replace(/\{活動\}/g, safeInfo.name || '')
      .replace(/\{時間\}/g, safeInfo.time || '')
      .replace(/\{今日\}/g, todayZh)
      .replace(/\{今日斜線\}/g, todaySlash)
      .replace(/\{民國年\}/g, rocY);
  }
  window.__gwFillWith = fillWith; // 給測試用
  window.__gwSetCoUnits = (items) => setCoUnits(items); // 給測試用

  // 5. 會辦單位：開一次「會辦單位設定」→ 依序加入全部會辦對象（支援 2 個以上）→ 平行會辦 → 確定
  //    注意：公文系統開這個視窗時會自動把便簽存成草稿（不會傳送）
  function coUnitFrame() {
    for (let i = 0; i < window.frames.length; i++) {
      const f = window.frames[i];
      try {
        const el = f.document.getElementById('RadTreeView_Unit');
        if (el && visible(el) && f.$find) return f;
      } catch (e) { /* ignore */ }
    }
    return null;
  }
  async function setCoUnits(items) {
    const targets = (items || [])
      .map((x) => ({ unit: String(x && x.unit || '').trim(), parent: String(x && x.parent || '').trim() }))
      .filter((x) => x.unit);
    if (!targets.length) return;
    for (const { unit } of targets) {
      if (/^(曾主任|人事主任（請改姓名）)$/.test(unit)) {
        throw needFix(`「${unit}」是示範名稱，請先到「⚙ 我的設定」改成貴校實際會辦對象姓名`, 'unit', unit);
      }
    }
    const heads = [...document.querySelectorAll('div.textButtonMode')];
    const head = heads.find((e) => /會辦單位/.test(e.textContent) && visible(e))
      || heads.find((e) => /會辦單位/.test(e.textContent) && !e.classList.contains('contentNone'));
    if (head) head.click();
    else if (!triggerToolbarField('Support')) throw new Error('找不到便簽上的「會辦單位」');
    const firstFrame = await waitFor(coUnitFrame, 15000);
    if (!firstFrame) throw new Error('會辦單位設定視窗沒有開出來');
    await sleep(300);
    const curFrame = () => coUnitFrame() || firstFrame;
    const normTxt = (s) => String(s || '').replace(/[\s\u00a0\u3000]+/g, '');
    // 右邊已選清單（RadGrid1）；個人會顯示成「人事室王小明（範例）」，每次重抓最新 DOM（避免 PostBack 後舊參考失效）
    // 沒指定所屬單位時用完整相等比對，避免先加了「人事室王小明」後再加「人事室」被子字串誤判成已加入
    const inGrid = (u, parent) => {
      const d = curFrame().document;
      const want = normTxt(u);
      const wantParent = normTxt(parent);
      return [...d.querySelectorAll('.RadGrid tr.rgRow, .RadGrid tr.rgAltRow')]
        .some((tr) => [...tr.cells].some((td) => {
          const txt = normTxt(td.textContent);
          if (!txt) return false;
          if (txt === want) return true;
          if (wantParent && (txt === wantParent + want || (txt.includes(wantParent) && txt.endsWith(want)))) return true;
          return false;
        }));
    };
    const getTree = () => {
      const c = curFrame();
      try { return (c && c.$find && c.$find('RadTreeView_Unit')) || null; } catch (e) { return null; }
    };
    // 每次都重新抓最新的 RadTreeView_Unit 與節點（加入第 1 位對象觸發 ASP.NET 非同步 PostBack 後，舊的 tree 物件會失效）
    const waitTreeReady = () => waitFor(() => {
      const c = curFrame();
      if (inPostBack(c)) return null;
      const t = getTree();
      return (t && t.get_allNodes && t.get_allNodes().length > 0) ? t : null;
    }, 10000);
    if (!(await waitTreeReady())) throw new Error('找不到單位清單');
    const findNode = (targetText) => {
      const t = getTree();
      if (!t || !t.get_allNodes) return null;
      const want = normTxt(targetText);
      const nodes = t.get_allNodes();
      return nodes.find((n) => normTxt(n.get_text && n.get_text()) === want) || null;
    };
    // 有指定所屬單位時，優先在該處室節點底下的子節點找，避免跨處室同名人員／職稱選錯人
    const findNodeUnder = (parentText, targetText) => {
      const p = findNode(parentText);
      if (!p) return null;
      const want = normTxt(targetText);
      const walk = (node) => {
        const sub = node && node.get_nodes && node.get_nodes();
        if (!sub || !sub.get_count) return null;
        for (let i = 0; i < sub.get_count(); i++) {
          const ch = sub.getItem(i);
          if (normTxt(ch && ch.get_text && ch.get_text()) === want) return ch;
          const deep = walk(ch);
          if (deep) return deep;
        }
        return null;
      };
      return walk(p);
    };
    for (const { unit, parent } of targets) {
      if (inGrid(unit, parent)) continue;
      await waitTreeReady();
      let node = parent ? findNodeUnder(parent, unit) : findNode(unit);
      if (!node && parent) {
        // 個人掛在處室底下，要先展開處室（PostBack 後可能正在重建樹，等它就緒再找）
        const p = await waitFor(() => {
          if (inPostBack(curFrame())) return null;
          return findNode(parent);
        }, 8000);
        if (!p) throw needFix('單位清單裡找不到「' + parent + '」', 'parent', unit);
        if (!p.get_expanded || !p.get_expanded()) p.expand();
        node = await waitFor(() => {
          if (inPostBack(curFrame())) return null;
          return findNodeUnder(parent, unit) || findNode(unit);
        }, 8000);
        if (!node) {
          // 有些學校樹狀節點第一次展開未觸發伺服器載入，重新抓最新處室節點再補點展開箭頭（.rtPlus）
          try {
            const pFresh = findNode(parent) || p;
            const pEl = pFresh && pFresh.get_element && pFresh.get_element();
            const plus = pEl && pEl.querySelector('.rtPlus');
            if (plus) plus.click();
          } catch (e) { /* ignore */ }
          node = await waitFor(() => !inPostBack(curFrame()) && (findNodeUnder(parent, unit) || findNode(unit)), 5000);
        }
      }
      if (!node) throw needFix('單位清單裡找不到「' + unit + '」，請填清單上一模一樣的名稱（會辦個人要填全名和所屬單位）', 'unit', unit);
      node.select();
      await sleep(200);
      const c = curFrame();
      const d = c.document;
      const add = c.$find && c.$find('ribSelect');
      if (add && add.click) add.click(); else d.getElementById('ribSelect').click();
      const ok = await waitFor(() => inGrid(unit, parent), 8000);
      if (!ok) throw new Error('「' + unit + '」沒有加進會辦單位');
      await sleep(250);
      // 等這次加入觸發的 PostBack 完全結束、左邊樹重建完成，再處理下一個會辦對象
      await waitTreeReady();
    }
    // 會辦方式：平行會辦（依序會辦會讓公文往來太久）。視窗每次打開都預設「依序」，所以每次都要點
    const cEnd = curFrame();
    const dEnd = cEnd.document;
    const mode = [...dEnd.querySelectorAll('button.RadRadioButton, button')].find((b) => b.textContent.trim() === '平行會辦');
    if (mode) {
      mode.click();
      await sleep(200);
    }
    const list = cEnd.$find && cEnd.$find('rrbliSUPP_TYPE');
    if (list && list.get_selectedIndex() !== 1 && list.set_selectedIndex) list.set_selectedIndex(1);
    if (list && list.get_selectedIndex() !== 1) throw new Error('沒有切換成「平行會辦」');
    const btn = cEnd.$find && cEnd.$find('RadButtonOK');
    if (btn && btn.click) btn.click(); else dEnd.getElementById('RadButtonOK').click();
    await waitFor(() => !coUnitFrame(), 10000);
    await sleep(500);
  }
  window.__gwSetCoUnits = setCoUnits; // 給測試用

  /*
   * 多行內容 → 公文系統自己的項次結構（跟在欄位裡按 Enter 產生的一樣，會有「一、」懸掛縮排）：
   *   擬：<ol class="rootlist" item-level="1"><li class="item-1" data-bullet="一、" data-ordinal="1">…</li>…</ol>
   * 範本裡用「1.」「2.」開頭的行當項次，其他行照原樣（用 <br> 換行）。
   */
  const CN_ORD = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五'];
  function contentHtml(text) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const lines = text.split('\n');
    const head = [];
    const items = [];
    for (const line of lines) {
      const m = line.match(/^\s*\d+\s*[.．、]\s*(.*)$/);
      if (m) items.push(esc(m[1]));
      else if (items.length) items[items.length - 1] += '<br>' + esc(line); // 項次後面的續行
      else head.push(esc(line));
    }
    if (!items.length) return head.join('<br>');
    const lis = items.map((t, i) => `<li class="item-1" data-bullet="${CN_ORD[i] || String(i + 1)}、" data-ordinal="${i + 1}">${t}</li>`).join('');
    return head.join('<br>') + `<ol class="rootlist" contenteditable="true" item-level="1" unselectable="off">${lis}</ol>`;
  }

  // 便簽上已經寫了什麼：空白便簽只有一個 &nbsp;；按 Enter 會多出沒有 id 的同名段落，要一起看（2026-11 實機）
  const squash = (s) => String(s || '').replace(/[\s\u00a0\u200b-\u200d\ufeff]+/g, '');
  function signParas() {
    try {
      const first = window.CKEDITOR.instances.editor1.editable().$.querySelector('[id="不分段有項次"]');
      // 只看同一份便簽裡可以編輯的段落，畫面上別人寫的意見不算、也不能動到
      return [...first.parentElement.children].filter((p) => p === first || (p.getAttribute('prngroup') === '不分段有項次' && p.getAttribute('contenteditable') === 'true'));
    } catch (e) { return []; }
  }
  const signText = () => squash(signParas().map((p) => p.textContent).join(''));
  // 範本填好後的樣子：項次「一、」有時是樣式畫出來的、有時存成文字，兩種都算同一份
  function templateLooks(text) {
    if (!text.includes('\n')) return [squash(text)];
    const box = new DOMParser().parseFromString(contentHtml(text), 'text/html').body;
    const plain = squash(box.textContent);
    for (const li of box.querySelectorAll('li[data-bullet]')) li.prepend(li.getAttribute('data-bullet'));
    return [plain, squash(box.textContent)];
  }
  let lastFilled = ''; // 這一頁最後一次由範本填的內容；老師沒改過就換範本，不用再問
  // 便簽已經有不一樣的內容就先問；approved 是這次已經同意換掉的內容，沒有變就不重複問
  function confirmOverwrite(job, approved, steps) {
    const old = signText();
    if (!old || old === lastFilled || old === approved || templateLooks(fillPlaceholders(job.text || '')).includes(old)) return approved;
    const yes = window.confirm('這份公文的便簽已經寫了內容：\n「' + (old.length > 60 ? old.slice(0, 60) + '…' : old) + '」\n\n確定要用範本「' + (job.label || '範本') + '」換掉嗎？'
      + (job.autoSend ? '\n換掉後會接著自動傳送' : '') + '\n\n按「取消」會保留原本的內容，也不會送出');
    if (yes) return old;
    throw Object.assign(new Error('已取消：便簽原本的內容沒有改動，也沒有送出' + (steps.includes('決行層級') ? `（${steps.includes('檔號') ? '檔號和' : ''}決行層級已經換成範本的設定，請核對）` : '')), { gwCancelled: true });
  }

  // 4. 內容：便簽的「不分段有項次」段落
  async function setContent(text) {
    const e = window.CKEDITOR && window.CKEDITOR.instances && window.CKEDITOR.instances.editor1;
    if (!e) throw new Error('找不到便簽編輯器');
    const el = e.editable().findOne('[id="不分段有項次"]');
    if (!el) throw new Error('便簽沒有內容欄位');
    e.focus();
    e.fire('saveSnapshot');
    // 換掉整份內容：換行多出來的段落也要清掉，不然會和範本混在一起
    for (const p of signParas()) if (p.id !== '不分段有項次' && squash(p.textContent)) p.remove();
    if (text.includes('\n')) {
      el.setHtml(contentHtml(text));
    } else {
      el.setText(text);
    }
    const r = e.createRange();
    r.moveToElementEditEnd(el);
    r.select();
    e.fire('saveSnapshot');
    e.fire('change');
    await sleep(200);
    // 左側「內容」打勾是公文系統綁在這個欄位 blur 事件上的檢查（DocPromptControl），直接觸發它
    e.focusManager.blur(true);
    if (window.jQuery) window.jQuery(el.$).triggerHandler('blur');
    lastFilled = signText();
  }

  // ---------- 存查歸檔（決行模式的「傳送歸檔」） ----------
  function sendNextFrame() {
    for (let i = 0; i < window.frames.length; i++) {
      const f = window.frames[i];
      try {
        const el = f.document.getElementById('rtbcPIN_CODE');
        if (el && visible(el) && f.$find) return f;
      } catch (e) { /* ignore */ }
    }
    return null;
  }
  // 上方選單是 Telerik RadMenu：確認 client 物件已經初始化且項目可點，避免頁面剛開就點而被吃掉
  function hasTopMenuReady(text) {
    for (const el of document.querySelectorAll('.RadMenu[id]')) {
      const m = window.$find && window.$find(el.id);
      const it = m && m.findItemByText && m.findItemByText(text);
      if (it && it.get_visible && it.get_visible() !== false && it.get_enabled && it.get_enabled() !== false) return true;
    }
    return false;
  }
  // 偵測公文系統彈出的其他警告視窗（RadAlert / RadConfirm / 系統訊息），避免乾等 20 秒只報「視窗沒有開出來」
  function anySystemAlert() {
    const docs = [document];
    for (let i = 0; i < window.frames.length; i++) {
      try { docs.push(window.frames[i].document); } catch (e) { /* 跨網域略過 */ }
    }
    for (const d of docs) {
      const el = [...d.querySelectorAll('.rwDialogText, .rwDialogPopup .rwDialogText, [id*="RadAlert"] .rwDialogText')]
        .find((e) => visible(e) && (e.textContent || '').trim());
      if (el) return { alertText: el.textContent.replace(/\s+/g, ' ').trim() };
      // 部分系統訊息窗把文字放在 .rwDialog .msg 或 .rwContent 裡（如狀態碼 306）
      for (const dlg of d.querySelectorAll('.rwDialog, .rwTable')) {
        if (!visible(dlg)) continue;
        const titleEl = dlg.querySelector('.rwTitlebar em, .rwTitle');
        const title = titleEl ? (titleEl.textContent || '').trim() : '';
        if (!/系統訊息|警示|提醒|錯誤/.test(title)) continue;
        const body = dlg.querySelector('.rwDialogContent, .rwContent, .msg');
        const txt = body ? (body.textContent || '').replace(/\s+/g, ' ').trim() : '';
        const okBtn = [...dlg.querySelectorAll('button, input[type=button], a, span')]
          .find((b) => /^確\s*定$/.test((b.textContent || b.value || '').trim()) && visible(b));
        if (txt) return { alertText: txt, close: () => okBtn && okBtn.click() };
      }
    }
    return null;
  }
  // 上方選單是 Telerik RadMenu：直接 .click() 外框 li 不會觸發，要用選單物件自己的 click()
  function clickTopMenu(text) {
    for (const el of document.querySelectorAll('.RadMenu[id]')) {
      const m = window.$find && window.$find(el.id);
      const it = m && m.findItemByText && m.findItemByText(text);
      if (it && it.get_visible && it.get_visible() !== false && it.get_enabled() !== false) { it.click(); return true; }
    }
    const link = [...document.querySelectorAll('.rmLink')].find((e) => e.textContent.trim() === text && visible(e));
    if (!link) return false;
    for (const type of ['mouseover', 'mousedown', 'mouseup', 'click']) {
      link.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
    return true;
  }

  // 「線上簽核傳送」共用流程：等選單就緒 → 開視窗（沒開出時補點一次）→ 核對 → 自動按確定（真實點擊）→ 等視窗關掉
  // check(evn, user) 回傳錯誤訊息字串（不對就停），或空字串（可以送）
  async function sendNext(menuText, check, note) {
    // 2026-12-15：決行模式剛開啟時，readyState 雖為 complete，但 RadMenu 與 ASP.NET PostBack 常還沒就緒，
    // 太早點擊會被系統吃掉而卡住；先等系統閒置＋選單物件就緒，若第一次沒開出再自動補點一次。
    await waitFor(() => !inPostBack(window), 8000, 200);
    await waitFor(() => hasTopMenuReady(menuText), 10000, 200);
    await sleep(400);
    if (!clickTopMenu(menuText)) throw new Error('這個畫面沒有「' + menuText + '」');
    // 「傳送」會先自動儲存再開視窗，等久一點；存檔失敗（檔號空白）或其他系統警告就不會開視窗，要一起看
    let got = await waitFor(() => sendNextFrame() || fileNoError() || anySystemAlert(), 8000, 300);
    if (!got) {
      await waitFor(() => !inPostBack(window), 5000, 200);
      got = sendNextFrame() || fileNoError() || anySystemAlert();
      if (!got && clickTopMenu(menuText)) {
        got = await waitFor(() => sendNextFrame() || fileNoError() || anySystemAlert(), 15000, 300);
      }
    }
    if (got && !got.document) {
      if (got.alertText) {
        throw new Error('系統提示「' + got.alertText + '」，因此沒有開出「線上簽核傳送」視窗');
      }
      const e = new Error('傳送前自動存檔時系統說「' + got.text + '」');
      e.fileNoErr = got;
      throw e;
    }
    const f = got;
    if (!f) throw new Error('「線上簽核傳送」視窗沒有開出來（公文系統可能忙碌中，請手動按上方「' + menuText + '」）');
    await sleep(600);
    const d = f.document;
    const val = (id) => ((d.getElementById(id) || {}).value || '').trim();
    const evn = val('rcbcEVN_NAME_Input');
    const user = val('rcbcUSER_NAME_Input');
    const bad = check(evn, user);
    if (bad) throw new Error(bad);
    // PIN 只檢查有沒有被公文系統記住，擴充功能絕不填寫
    if (!d.getElementById('rtbcPIN_CODE').value) throw new Error('憑證 PIN 碼沒有記住，請在視窗裡自己輸入後按確定');
    // 「確定」按下後公文系統要開 localhost:61161 的簽章小視窗讀憑證卡；
    // 程式 .click() 代按（沒有真人點擊身分）會跳「初始化卡片及讀卡機等硬體發生錯誤(P11錯誤)」，
    // 所以改由背景用 chrome.debugger 送真的滑鼠點擊（2026-11-06 實測成功）；失敗才框紅請使用者按。
    // 記下使用者按的是「確定」還是「離開」，視窗關掉後才知道是送出還是取消；
    // 按下「確定」當下立刻通知背景程式記錄送出，避免公文系統歸檔成功後直接關窗或轉跳空白首頁，導致來不及回報 GW_ARCHIVE_DONE
    let pressedOk = false;
    let submittingNotified = false;
    const markSubmitting = () => {
      pressedOk = true;
      if (!submittingNotified && menuText === '傳送歸檔') {
        submittingNotified = true;
        window.postMessage({ type: 'GW_ARCHIVE_SUBMITTING' }, '*');
      }
    };
    const closestEl = (t, sel) => {
      const el = t && (t.closest ? t : t.parentElement);
      return el && el.closest ? el.closest(sel) : null;
    };
    d.addEventListener('click', (e) => {
      if (closestEl(e.target, '#RadButtonOK')) markSubmitting();
      else if (closestEl(e.target, '#RadButtonCancel, [id*="Cancel"], [id*="Exit"]') || /^(?:離開|取消)$/.test((e.target && e.target.textContent || '').trim())) {
        pressedOk = false;
        if (submittingNotified) {
          submittingNotified = false;
          window.postMessage({ type: 'GW_ARCHIVE_CANCELLED' }, '*');
        }
      }
    }, true);
    await sleep(1500); // 讓簽核視窗初始化完
    const prevAlert = anySystemAlert();
    const prevAlertText = prevAlert ? prevAlert.alertText : '';
    const hadMenuBefore = hasTopMenu(menuText);
    const frameEl = f.frameElement || null;
    const frameWrap = (frameEl && frameEl.closest && frameEl.closest('.RadWindow')) || frameEl;
    // 2026-12-26 實機案例：按「確定」後公文系統開 localhost:61161 憑證簽章小窗時，iframe 裡的 rtbcPIN_CODE 常先隱藏或重載，
    // 不可只看 !sendNextFrame() 就提早判定完成並關掉公文製作視窗，否則 localhost:61161 會失去 opener 永久卡在「簽章中 請稍候」。
    const signPopups = [];
    const restores = [];
    const wrapOpen = (win) => {
      if (!win || typeof win.open !== 'function') return;
      const orig = win.open;
      try {
        win.open = function (...args) {
          const opened = orig.apply(this, args);
          if (opened) signPopups.push(opened);
          return opened;
        };
        restores.push(() => { try { if (win.open !== orig) win.open = orig; } catch (e) { /* ignore */ } });
      } catch (e) { /* ignore */ }
    };
    wrapOpen(window);
    wrapOpen(f);
    try {
      for (let i = 0; i < f.frames.length; i++) wrapOpen(f.frames[i]);
    } catch (e) { /* ignore */ }
    const hasOpenSignPopup = () => signPopups.some((p) => { try { return !!(p && !p.closed); } catch (e) { return false; } });
    const isSendDialogOpen = () => {
      if (sendNextFrame()) return true;
      if (frameWrap && frameWrap.isConnected && visible(frameWrap)) return true;
      return false;
    };
    let waitRes = null;
    const what = `${evn} → ${user}`;
    try {
      const auto = await trustedClickOk(f);
      if (auto.ok) markSubmitting();
      if (!auto.ok) {
        const btn = d.getElementById('RadButtonOK');
        if (btn) {
          const st = d.createElement('style');
          st.textContent = '#RadButtonOK{outline:4px solid #c0392b!important;outline-offset:3px;animation:gwPulse 1s ease-in-out infinite}'
            + '@keyframes gwPulse{50%{outline-color:#f1c40f}}';
          d.head.appendChild(st);
          try { btn.focus(); } catch (e) { /* ignore */ }
        }
        window.postMessage({ type: 'GW_ARCHIVE_ASK', msg: `已核對：${what}、PIN 已記住。自動按確定沒成功（${auto.error}），請按紅框的「確定」完成簽章送出。` }, '*');
      } else {
        window.postMessage({ type: 'GW_ARCHIVE_ASK', msg: `${note}已核對（${what}）並自動按下「確定」，憑證簽章送出中…` }, '*');
      }
      // 同時偵測按下確定後公文系統跳出的錯誤提示窗（如 P11 讀卡失敗、憑證錯誤），並等到憑證簽章小窗、傳送框、PostBack 與本頁送出選單都真正結束才算完成
      let settledSince = 0;
      let menuStillSince = 0;
      waitRes = await waitFor(() => {
        const al = anySystemAlert();
        if (al && al.alertText && al.alertText !== prevAlertText) return { alert: al.alertText };
        if (hasOpenSignPopup()) { settledSince = 0; menuStillSince = 0; return null; }
        if (isSendDialogOpen()) { settledSince = 0; menuStillSince = 0; return null; }
        if (!pressedOk) return { done: true };
        if (inPostBack(window)) { settledSince = 0; return null; }
        if (hadMenuBefore && hasTopMenu(menuText)) {
          settledSince = 0;
          if (!menuStillSince) menuStillSince = Date.now();
          if (Date.now() - menuStillSince >= 60 * 1000) return { stuck: true };
          return null;
        }
        menuStillSince = 0;
        if (!settledSince) settledSince = Date.now();
        if (Date.now() - settledSince >= 450) return { done: true };
        return null;
      }, 5 * 60 * 1000, 150);
    } finally {
      for (const restore of restores) restore();
    }
    if (waitRes && waitRes.alert) {
      if (submittingNotified) {
        submittingNotified = false;
        window.postMessage({ type: 'GW_ARCHIVE_CANCELLED' }, '*');
      }
      throw new Error('傳送時公文系統說「' + waitRes.alert + '」，已安全暫停');
    }
    if (waitRes && waitRes.stuck) {
      if (submittingNotified) {
        submittingNotified = false;
        window.postMessage({ type: 'GW_ARCHIVE_CANCELLED' }, '*');
      }
      throw new Error('已按確定，但公文系統尚未完成「' + menuText + '」（請確認憑證簽章小窗是否已完成）');
    }
    if (!waitRes) throw new Error('「線上簽核傳送」還開著，沒有送出。要送出請按「確定」；不要就按「離開」');
    if (!pressedOk) throw new Error('已離開「線上簽核傳送」，這份公文沒有送出');
    return what;
  }

  async function archive() {
    return sendNext('傳送歸檔', (evn, user) => (evn !== '存查歸檔' ? '傳送方式不是「存查歸檔」（是「' + evn + '」），請自己確認'
      : user !== '檔管人員' ? '傳送對象不是「檔管人員」，請自己確認' : ''), '歸檔：');
  }

  // 上方選單有沒有這一項（新增、還沒存過的便簽，選單只有「檔案／簽稿／檢視」，存檔後才出現「傳送」）
  function hasTopMenu(text) {
    for (const el of document.querySelectorAll('.RadMenu[id]')) {
      const m = window.$find && window.$find(el.id);
      const it = m && m.findItemByText && m.findItemByText(text);
      if (it && it.get_visible && it.get_visible() !== false && it.get_enabled() !== false) return true;
    }
    return false;
  }
  // 檢查或觸發藍色工具列（ctl00_MainContent_RadToolBar_Editor）上的頂層按鈕（如磁片鈕 value="Doc_Save"）或子按鈕
  function findToolbarButton(value) {
    try {
      const tb = window.$find && window.$find('ctl00_MainContent_RadToolBar_Editor');
      if (!tb || !tb.get_items) return null;
      const col = tb.get_items();
      for (let i = 0; i < col.get_count(); i++) {
        const it = col.getItem(i);
        if (!it) continue;
        if (it.get_value && it.get_value() === value && (!it.get_visible || it.get_visible() !== false) && (!it.get_enabled || it.get_enabled() !== false)) {
          return it;
        }
        if (it.get_buttons) {
          const bc = it.get_buttons();
          for (let j = 0; j < bc.get_count(); j++) {
            const b = bc.getItem(j);
            if (b && b.get_value && b.get_value() === value && (!b.get_visible || b.get_visible() !== false) && (!b.get_enabled || b.get_enabled() !== false)) {
              return b;
            }
          }
        }
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function clickToolbarButton(value) {
    const b = findToolbarButton(value);
    if (!b) return false;
    if (b.click) { b.click(); return true; }
    const el = b.get_element && b.get_element();
    if (el) { el.click(); return true; }
    return false;
  }
  // 2026-12-28 DevTools 實機驗證：藍色工具列磁片鈕與上方「簽稿→儲存」（value="Doc_Save"）底層皆直接呼叫 docFileManage.saveDoc(1)。
  // 若直接 click 選單並立刻 resolve，當畫面上本來就有「傳送」時會不等 api/DocService/saveDoc 回傳就搶按「傳送」，造成併發存檔競態。
  // 因此有 docFileManage.saveDoc + jQuery.Deferred 時，先確認處於可編輯狀態（非 ReadOnly 且 Doc_Save 已啟用或無工具列），
  // 並傳入 Deferred 精準等待 API 完成或失敗（rejected 絕不誤判為成功）；沒有 saveDoc API 時才依序點藍色工具列磁片鈕 → 上方選單「儲存」。
  function saveDocNow() {
    const fm = window.docFileManage;
    const $j = window.jQuery;
    if (fm && fm.Edit_Mode === 'ReadOnly' && fm.Open_Mode !== 'ReSend') {
      return Promise.resolve({ ok: false, readonly: true });
    }
    if (fm && typeof fm.saveDoc === 'function' && $j && typeof $j.Deferred === 'function') {
      return new Promise((resolve) => {
        let settled = false;
        const finish = (res) => { if (!settled) { settled = true; resolve(res); } };
        try {
          const d = $j.Deferred((x) => fm.saveDoc(1, x));
          $j.when(d).then(
            () => finish({ ok: true, via: 'saveDoc' }),
            () => finish({ ok: false, rejected: true, via: 'saveDoc' }),
          );
        } catch (e) {
          finish({ ok: false, rejected: true, via: 'saveDoc' });
        }
        setTimeout(() => finish({ ok: false, timeout: true, via: 'saveDoc' }), 30000);
      });
    }
    if (clickToolbarButton('Doc_Save')) {
      return Promise.resolve({ ok: true, via: 'toolbar' });
    }
    if (hasTopMenuReady('儲存') && clickTopMenu('儲存')) {
      return Promise.resolve({ ok: true, via: 'menu' });
    }
    return Promise.resolve({ ok: !!clickTopMenu('儲存'), via: 'menu' });
  }

  // 畫面健康檢查：開工前若公文系統已跳 404／Token 失效／錯誤警告，立刻安全停手，絕不硬點或硬存檔
  function preflightGuard() {
    const al = anySystemAlert() || fileNoError();
    if (!al) return;
    const txt = al.alertText || al.text || '';
    if (/Token\s*\(\)\s*已失效|已失效.*F5/i.test(txt)) {
      throw new Error('公文編輯視窗的登入憑證已過期（Token 失效），已安全停止。請關掉這個編輯視窗，回公文清單重新打開即可');
    }
    if (/狀態碼\s*[：:]\s*404|檔案不存在/i.test(txt)) {
      throw new Error('公文系統回報此份公文的編輯檔找不到（' + txt + '），已安全停止。可試點右側「文稿總管」或報文號與 404 訊息給公文系統客服重建');
    }
    throw new Error('公文系統已顯示提示「' + txt + '」，為保護公文已安全暫停');
  }
  window.__gwPreflightGuard = preflightGuard; // 給測試用

  // 各校案次號格式不同（有的學校建「01」、有的建「1」沒有前面的 0），用來在 306 提示中給出明確修改建議
  function altCaseNo(c) {
    const s = String(c || '').trim();
    if (/^0\d+$/.test(s)) return s.replace(/^0+/, '') || '1';
    if (/^\d$/.test(s)) return '0' + s;
    return '';
  }
  window.__gwAltCaseNo = altCaseNo; // 給測試用

  // 讀取便簽目前的決行層級文字（第一層決行／第二層決行／第三層決行），給自動決行安全閘門核對
  function readCurrentLevel() {
    try {
      const sel = document.getElementById('decisionSelector');
      if (sel && /第[一二三]層決行/.test(String(sel.value || ''))) return String(sel.value).trim();
    } catch (e) { /* ignore */ }
    const docs = [document];
    for (let i = 0; i < window.frames.length; i++) {
      try { docs.push(window.frames[i].document); } catch (e) { /* ignore */ }
    }
    for (const d of docs) {
      const el = d.querySelector && d.querySelector('#決行層級, [id*="決行層級"]');
      const m = el && (el.textContent || '').match(/第[一二三]層決行/);
      if (m) return m[0];
    }
    return '';
  }
  function checkSendSignTarget(evn, user, job, pageLevel) {
    const allowDecision = !!(job && job.allowDecisionSend);
    if (/^退回/.test(evn)) return '傳送方式是「退回」，為安全起見請自己確認後再按確定';
    if (/^決行/.test(evn)) {
      if (job && job.reviewKind === 'co') return '傳送方式是「決行」，但這筆用的是會辦意見，為安全起見請自己確認後再按確定';
      if (/發文/.test(evn)) return '傳送方式是「' + evn + '」，為避免誤發文請自己確認後再按確定';
      if (!allowDecision) return '傳送方式是「決行」：為避免誤決行，請自己確認按確定（處室主任若常做第二層決行，可在「我的設定」勾選「允許第二層自動決行」）';
      const curLevel = String(pageLevel || (job && job.level) || '').trim();
      if (curLevel && curLevel !== '第二層決行') {
        return '傳送方式是「決行」，但這份公文不是「第二層決行」（目前為「' + curLevel + '」），為避免誤決行請自己確認後再按確定';
      }
      return '';
    }
    if (!/^(陳核|會辦|核稿)/.test(evn)) return '傳送方式是「' + (evn || '空白') + '」，不是陳核／會辦／核稿，請自己確認後傳送';
    return !user ? '傳送對象是空的，請自己選好後傳送' : '';
  }
  window.__gwCheckSendSign = checkSendSignTarget; // 給測試用

  // 簽辦填好後的「傳送」：系統預設的陳核／會辦對象，對象不能空白
  // 2026-12-22 安全護欄：遇 306 分類號未立案或任何「儲存失敗」立刻安全煞車，絕不自動重填案次號連續撞擊第 2 次存檔，
  // 避免踩到公文系統後端交易競態；僅「檔號不可為空白（406）」尚未寫入伺服器時允許安全重填檔號 1 次。
  async function sendSign(job) {
    let retried = false;
    const curCaseNo = (job && job.caseNo) || '01';
    const fixFileNo = async (err, where) => {
      const text = err.text || err.alertText || '';
      const isUnfiled = err.fixField === 'cls' || /分類號未立案|狀態碼\s*[：:]\s*306/.test(text);
      if (isUnfiled) {
        const alt = altCaseNo(curCaseNo);
        const hint = alt ? `（目前案次號 ${curCaseNo}，貴校立案格式可能是 ${alt}）` : '';
        throw needFix(
          '公文系統說「' + text + '」：分類號 ' + ((job && job.fileClass) || '') + hint +
          '在貴校今年可能尚未立案或案次號位數不同。為保護公文不重複存檔，已安全暫停！請到「⚙ 我的設定」調整案次號或改用貴校已立案檔號後再試',
          'cls',
          '',
          { fileClass: String((job && job.fileClass) || '').trim(), caseNo: String(curCaseNo || '').trim(), altCaseNo: alt }
        );
      }
      if (err.fatal || err.alertText) {
        throw new Error(where + '時公文系統說「' + text + '」，已安全暫停');
      }
      if (err.close) err.close();
      await sleep(600);
      await waitFor(() => !inPostBack(window), 8000);
      if (retried || !job || !job.fileClass) {
        throw new Error(where + '時系統說「' + text + '」：請自己按「檔號」點一下分類號 ' + ((job && job.fileClass) || '（選貴校已立案的）') + '，按確定後再按「儲存」「傳送」');
      }
      retried = true;
      await setFileNo(job.fileClass, curCaseNo, true);
      await waitFor(() => !inPostBack(window), 8000);
      await sleep(1000);
    };
    const check = (evn, user) => checkSendSignTarget(evn, user, job, readCurrentLevel());
    for (;;) {
      // 前面幾步（會辦單位、檔號）可能還在跟伺服器來回，等系統完全閒置再存，避免競態
      await waitFor(() => !inPostBack(window), 8000);
      preflightGuard();
      await sleep(800);
      const saveRes = await saveDocNow();
      if (saveRes && saveRes.readonly) {
        throw new Error('這份公文目前是唯讀模式（不能存檔），已安全暫停');
      }
      await waitFor(() => !inPostBack(window), 10000);
      // 若 saveDoc API 明確回報失敗（rejected，如 306／406），絕不可因畫面上原本就有「傳送」按鈕而誤判成功並搶按傳送！
      const saveRejected = !!(saveRes && (saveRes.rejected || saveRes.timeout));
      // 錯誤訊息會晚一點才跳；「傳送」本來就在時也要等一下看有沒有訊息（含任何系統訊息彈窗）
      const done = saveRejected
        ? await waitFor(() => fileNoError() || anySystemAlert(), 8000, 200)
        : await waitFor(() => fileNoError() || anySystemAlert() || (hasTopMenu('傳送') && 'ok'), 20000, 300);
      const late = done === 'ok' ? await waitFor(() => fileNoError() || anySystemAlert(), 2000, 250) : null;
      const err = (done && done !== 'ok' && done) || late || fileNoError() || anySystemAlert();
      if (err) {
        await fixFileNo(err, '存檔');
        continue;
      }
      if (saveRejected) {
        throw new Error('存檔未成功（公文系統回報錯誤或逾時），為避免草稿異常已安全暫停，請手動確認畫面後再存');
      }
      if (!done) throw new Error('存檔後還沒有出現「傳送」按鈕（內容都已幫您填好，請切到「便簽」分頁確認有無系統提示窗，或手動按上方「儲存」→「傳送」）');
      await waitFor(() => !inPostBack(window), 8000);
      await sleep(1000);
      const postErr = fileNoError() || anySystemAlert();
      if (postErr) {
        await fixFileNo(postErr, '存檔');
        continue;
      }
      try {
        return await sendNext('傳送', check, '傳送：');
      } catch (e) {
        if (!e.fileNoErr) throw e;
        await fixFileNo(e.fileNoErr, '傳送');
      }
    }
  }
  // 「確定」在最上層視窗中的位置（CSS 像素，含 iframe 位移），交給擴充功能點
  function okPoint(f) {
    const btn = f.document.getElementById('RadButtonOK');
    if (!btn || !visible(btn)) return null;
    const fe = f.frameElement;
    const b = btn.getBoundingClientRect();
    const r = fe.getBoundingClientRect();
    const x = r.left + fe.clientLeft + b.left + b.width / 2;
    const y = r.top + fe.clientTop + b.top + b.height / 2;
    // 點的位置真的是確定按鈕才點（避免被別的視窗蓋住而點錯）
    const hitFrame = document.elementFromPoint(x, y);
    if (hitFrame !== fe) return null;
    const hit = f.document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    if (!hit || !(hit === btn || btn.contains(hit))) return null;
    return { x, y };
  }
  function trustedClickOk(f) {
    const p = okPoint(f);
    if (!p) return Promise.resolve({ ok: false, error: '確定按鈕被擋住或看不到' });
    return new Promise((resolve) => {
      const on = (ev) => {
        if (ev.source !== window || !ev.data || ev.data.type !== 'GW_TRUSTED_CLICK_RESULT') return;
        window.removeEventListener('message', on);
        clearTimeout(t);
        resolve({ ok: ev.data.ok, error: ev.data.error });
      };
      const t = setTimeout(() => { window.removeEventListener('message', on); resolve({ ok: false, error: '擴充功能沒有回應' }); }, 10000);
      window.addEventListener('message', on);
      window.postMessage({ type: 'GW_TRUSTED_CLICK', x: p.x, y: p.y }, '*');
    });
  }
  let busy = false;
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_ARCHIVE' || busy) return;
    busy = true;
    try {
      await waitFor(() => document.readyState === 'complete' && !inPostBack(window), 20000, 200);
      preflightGuard();
      await waitFor(() => hasTopMenuReady('傳送歸檔'), 10000, 200);
      await archive();
      window.postMessage({ type: 'GW_ARCHIVE_DONE', ok: true, msg: '' }, '*');
    } catch (err) {
      window.postMessage({ type: 'GW_ARCHIVE_DONE', ok: false, msg: String(err && err.message || err) }, '*');
    } finally {
      busy = false;
    }
  });
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_SIGN_FILL' || busy) return;
    busy = true;
    const job = ev.data.job || {};
    const steps = [];
    const reply = (ok, msg, fix, cancelled) => window.postMessage({ type: 'GW_SIGN_DONE', ok, msg, steps, fix, cancelled: !!cancelled }, '*');
    try {
      preflightGuard();
      await waitFor(() => window.CKEDITOR && document.readyState === 'complete', 20000);
      preflightGuard();
      if (job.sendOnly) {
        steps.push('便簽', '檔號', '決行層級', '內容'); // 頁面存檔後重新載入，接著只做傳送
      } else {
        await ensureSign(); steps.push('便簽');
        // 會辦／核稿只填意見，沒設定常用檔號也能用（不去動檔號）；主辦簽辦一定要有
        if (!job.fileClass && !job.review) throw needFix('還沒設定檔號：請到擴充功能「我的設定」填寫', 'cls');
        // 先問再動手：按「取消」時連檔號、決行層級都不會被改到
        await waitFor(() => signParas().length, 5000);
        const approved = confirmOverwrite(job, '', steps);
        if (job.fileClass) { await setFileNo(job.fileClass, job.caseNo || '01'); steps.push('檔號'); }
        else steps.push(keepYear() ? '檔號未更動' : '檔號未填');
        await setLevel(job.level || '第二層決行'); steps.push('決行層級');
        confirmOverwrite(job, approved, steps); // 草稿比較晚載入，或這段時間老師又打了字
        await setContent(fillPlaceholders(job.text || '')); steps.push('內容');
        const coList = (Array.isArray(job.coUnits) && job.coUnits.length)
          ? job.coUnits
          : (job.coUnit ? [{ unit: job.coUnit, parent: job.coUnitParent || '' }] : []);
        if (coList.length) { await setCoUnits(coList); steps.push('會辦單位'); }
      }
      // 沒有檔號時公文系統不讓存檔（406），停在填好就好，不去撞
      if (job.autoSend && !steps.includes('檔號未填')) {
        await sleep(800);
        const to = await sendSign(job); steps.push('傳送');
        reply(true, to);
      } else reply(true, '');
    } catch (err) {
      reply(false, String(err && err.message || err), err && err.gwFix, err && err.gwCancelled);
    } finally {
      busy = false;
    }
  });
  // 純本機從編輯頁擷取目前來文欄位與右側文稿總管附件名稱（供 Alt+Shift+E 轉寄 Email 使用）
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_EXTRACT_EMAIL_INFO') return;
    const docs = [document];
    for (let i = 0; i < window.frames.length; i++) {
      try { docs.push(window.frames[i].document); } catch (e) { /* ignore */ }
    }
    let subject = '';
    let agency = '';
    let date = '';
    let speed = '';
    let bodyText = '';
    for (const d of docs) {
      const t = (d.body && d.body.innerText) || '';
      if (!t || !/主\s*旨\s*[：:]/.test(t)) continue;
      if (!subject) {
        const ms = t.match(/主\s*旨\s*[：:]\s*([^\n]+(?:\n(?!說\s*明|正\s*本|副\s*本|開\s*會)[^\n]+){0,3})/);
        if (ms) subject = ms[1].replace(/\s+/g, ' ').trim();
      }
      if (!speed) {
        const mp = t.match(/速\s*別\s*[：:]\s*(最速件|速件|普通件)/);
        if (mp) speed = mp[1];
      }
      if (!date) {
        const md = t.match(/發\s*文\s*日\s*期\s*[：:]\s*([^\n]{6,26})/);
        if (md) date = md[1].replace(/\s+/g, ' ').trim();
      }
      if (!agency) {
        const ma = t.split(/\n/).slice(0, 8).map((x) => x.trim()).find((x) => /(函|書函|開會通知單|公告)$/.test(x) && !/主\s*旨|受文者/.test(x));
        if (ma) agency = ma.replace(/\s*(函|書函|開會通知單|公告)$/, '').trim();
      }
      if (!bodyText) {
        const mb = t.match(/說\s*明\s*[：:]\s*([\s\S]{1,1800}?)(?=\n(?:正\s*本|副\s*本|抄\s*本|擬\s*辦|決行)|$)/);
        if (mb) bodyText = mb[1].trim();
      }
    }
    const attachmentNames = [];
    for (const d of docs) {
      for (const el of d.querySelectorAll('[id*="RadTreeView_ManageID"] .rtIn, .RadTreeView .rtIn')) {
        const nm = (el.textContent || '').trim();
        if (nm && !/^(來文|本文|簽稿|附件|參考附件)/.test(nm) && !attachmentNames.includes(nm)) {
          attachmentNames.push(nm);
        }
      }
    }
    window.postMessage({ type: 'GW_EMAIL_INFO_RESULT', info: { subject, agency, date, speed, bodyText, attachmentNames } }, '*');
  });
  window.postMessage({ type: 'GW_SIGN_READY' }, '*');
})();
