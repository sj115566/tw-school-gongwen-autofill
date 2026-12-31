/*
 * 高雄市第三代公文整合系統（dmedu.kcg.gov.tw）清單轉接模組（kcg-odis.js）
 * 透過 globalThis.GW_ODIS_ADAPTER 掛載到共用的 odis.js，讓桃園版完全不需載入或執行任何高雄程式碼。
 *
 * 遵守專案四大安全原則：
 *   1. 純本機運行、零外部 AI
 *   2. 絕不碰自然人憑證 PIN 碼或密碼
 *   3. 關鍵關卡保留人工確認（批次核對預設全不勾選、流程頁不自動送出、決行絕不自動按）
 *   4. 最小權限原則（僅在 kcg.gov.tw 網域執行）
 */
(function (root) {
  'use strict';
  if (!/(^|\.)kcg\.gov\.tw$/i.test((typeof location !== 'undefined' && location.hostname) || '')) return;

  const KCG_QUERY = '/tdym/rest/tbkn/aosda006fs07/query';
  const KCG_DOWNLOAD = '/tdym/rest/downloadFileSimple';
  const KCG_CLOSE_BATCH_KEY = 'kcgCloseBatch';
  const KCG_CLOSE_MAX_AGE = 15 * 60 * 1000;
  const KCG_CLOSE_STEP_TIMEOUT = 15 * 1000; // 按下系統「存查」後，等確認頁的上限
  const KCG_APPROVAL_TTL = 2 * 60 * 1000;
  const KCG_MAX_FILE_BYTES = 50 * 1024 * 1024;
  const kcgApprovalCache = new Map();
  let fallbackTabOwnerId = '';

  function getKcgTabOwnerId() {
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage) {
        let id = sessionStorage.getItem('gwKcgTabOwnerId');
        if (!id) {
          id = 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
          sessionStorage.setItem('gwKcgTabOwnerId', id);
        }
        return id;
      }
    } catch (e) { /* ignore */ }
    if (!fallbackTabOwnerId) {
      fallbackTabOwnerId = 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
    }
    return fallbackTabOwnerId;
  }

  function escapeRegExp(s) {
    return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function hasExactDocNo(text, docNo) {
    const d = String(docNo || '').trim();
    if (!d) return false;
    return new RegExp('(?<!\\d)' + escapeRegExp(d) + '(?!\\d)').test(String(text || ''));
  }
  function pageHasDocNo(doc, docNo) {
    const d = String(docNo || '').trim();
    if (!d || !doc) return false;
    const bodyText = (doc.body && doc.body.textContent) || '';
    if (hasExactDocNo(bodyText, d)) return true;
    for (const inp of doc.querySelectorAll('input, textarea')) {
      const val = inp.value || (inp.getAttribute && inp.getAttribute('value')) || '';
      if (hasExactDocNo(val, d)) return true;
    }
    return false;
  }

  // 記錄目前使用縣市為高雄市（供共用設定頁動態顯示高雄 167 項檔號速查）
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const p = chrome.storage.local.set({ gwCounty: 'kcg' });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch (e) { /* ignore */ }

  function domEl(doc, tag, attrs, kids) {
    const e = doc.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k === 'style') e.style.cssText = v;
        else if (k === 'dataset' && typeof v === 'object') {
          for (const [dk, dv] of Object.entries(v)) e.dataset[dk] = String(dv);
        } else if (k === 'checked' || k === 'disabled' || k === 'type' || k === 'value' || k === 'id' || k === 'name' || k === 'placeholder' || k === 'title') {
          e[k] = v;
        } else {
          e.setAttribute(k, v === true ? '' : String(v));
        }
      }
    }
    if (kids != null) {
      for (const c of [].concat(kids)) {
        if (c == null || c === false) continue;
        e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
      }
    }
    return e;
  }

  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  const mimeOf = (name) => (/\.pdf$/i.test(name) ? 'application/pdf'
    : /\.odt$/i.test(name) ? 'application/vnd.oasis.opendocument.text'
      : /\.ods$/i.test(name) ? 'application/vnd.oasis.opendocument.spreadsheet'
        : /\.docx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : /\.xlsx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'application/octet-stream');

  function cleanTextDefault(td) {
    if (!td) return '';
    if (!td.querySelector('.gw-btns, .gw-msg')) return (td.innerText || td.textContent || '').trim();
    const clone = td.cloneNode(true);
    clone.querySelectorAll('.gw-btns, .gw-msg').forEach((n) => n.remove());
    return (clone.textContent || '').trim();
  }

  function parseKcgRowObj(tr) {
    try {
      const inp = tr && tr.querySelector('input[name="gbDocflowObj"]');
      if (!inp || !inp.value) return null;
      return JSON.parse(inp.value);
    } catch (e) {
      return null;
    }
  }

  function kcgRowMeta(tr, cleanCellText) {
    const clean = cleanCellText || cleanTextDefault;
    const obj = parseKcgRowObj(tr) || {};
    // 文號格裡還可能有「逾期公文」之類的標籤和擴充功能的按鈕：只取文號本身
    const noTd = tr.querySelector('td[data-th="公文文號"]');
    const noSpan = noTd && noTd.querySelector('#doSnoSpan');
    const docNo = (noSpan && clean(noSpan)) || String(obj.doSno || '') ||
      ((clean(noTd) || '').match(/\d{10,}/) || [])[0] || '';
    const subjP = tr.querySelector('td[data-th="主旨摘要"] p[title]');
    const subjTitle = subjP ? String(subjP.getAttribute('title') || '').trim() : '';
    const subject = subjTitle || clean(tr.querySelector('td[data-th="主旨摘要"]')) || '';
    const dateRaw = clean(tr.querySelector('td[data-th="收文時間"]')) || clean(tr.querySelector('td[data-th="送件時間"]')) || tr.innerText || '';
    const date = (dateRaw.match(/\d{2,3}\/\d{1,2}\/\d{1,2}/) || [])[0] || '';
    const agency = clean(tr.querySelector('td[data-th="來文機關"]')) || '';
    return { docNo: docNo.trim(), subject: subject.replace(/\s+/g, ''), date, agency: agency.trim(), source: 'kcg' };
  }

  async function fetchKcgAttachments(obj) {
    const qs = `?gbDocFlowId=${encodeURIComponent(obj.id || '')}&doDeptno=${encodeURIComponent(obj.doDeptno || '')}&doSno=${encodeURIComponent(obj.doSno || '')}&odef01Id=&isClosed=&meetNo=&defaultTab=12`;
    const r = await fetch(KCG_QUERY + qs, {
      credentials: 'include',
      headers: {
        accept: 'application/json, text/javascript, */*; q=0.01',
        'x-requested-with': 'XMLHttpRequest',
      },
    });
    if (!r.ok) throw new Error('公文系統回應 ' + r.status + '（可能已登出）');
    const json = await r.json();
    if (!json || json.success === false) throw new Error((json && json.message) || '公文詳情讀取失敗');
    const data = json.data || {};
    const atts = Array.isArray(data.attachments) ? data.attachments : [];
    const rawItems = atts
      .filter((a) => a && a.fileNo)
      .map((a) => ({
        fileNo: a.fileNo,
        serverId: a.serverId || '',
        name: String(a.attchName || a.fileName || '公文檔案.pdf').trim(),
        rawFileName: String(a.fileName || ''),
        attchNo: a.attchNo,
        isMain: false,
      }));
    if (rawItems.length) {
      // 主文只標記 PDF：本文若只有 .odt/.docx，交給 panel 依內容判斷，避免走轉檔路徑
      const isPdf = (it) => /\.pdf$/i.test(it.name) || /\.pdf$/i.test(it.rawFileName);
      const mainIdx = rawItems.findIndex((it) => /本文/.test(it.rawFileName) && isPdf(it));
      const pdfIdx = mainIdx >= 0 ? mainIdx : rawItems.findIndex((it) => !it.attchNo && isPdf(it));
      if (pdfIdx >= 0) rawItems[pdfIdx].isMain = true;
    }
    const items = rawItems.map(({ fileNo, serverId, name, isMain }) => ({ fileNo, serverId, name, isMain }));
    if (!items.length && data.pdfPath) {
      return [{ fileNo: data.pdfPath, serverId: '', name: `${obj.doSno || 'gongwen'}.pdf`, isMain: true }];
    }
    return items;
  }

  async function downloadKcgFiles(items, onProgress) {
    if (!items.length) throw new Error('這份公文沒有電子檔（可能是紙本公文）');
    const files = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      onProgress && onProgress(`下載 ${i + 1}/${items.length}`);
      const url = `${KCG_DOWNLOAD}?fileNo=${encodeURIComponent(it.fileNo)}${it.serverId ? '&serverId=' + encodeURIComponent(it.serverId) : ''}`;
      const r = await fetch(url, { credentials: 'include' });
      if (!r.ok) throw new Error(`下載「${it.name}」失敗（${r.status}）`);
      if (r.headers && typeof r.headers.get === 'function') {
        const ct = String(r.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) {
          throw new Error('公文系統可能已逾時登出，請重新登入後再試');
        }
        const cl = Number(r.headers.get('content-length') || 0);
        if (cl > KCG_MAX_FILE_BYTES) {
          throw new Error(`「${it.name}」檔案大小超過 50MB 上限`);
        }
      }
      const buf = await r.arrayBuffer();
      if (!buf.byteLength) throw new Error(`「${it.name}」是空檔案`);
      if (buf.byteLength > KCG_MAX_FILE_BYTES) {
        throw new Error(`「${it.name}」檔案大小超過 50MB 上限`);
      }
      files.push({ name: it.name, type: mimeOf(it.name), size: buf.byteLength, b64: toBase64(buf), isMain: !!it.isMain });
    }
    return files;
  }

  // ---------- 高雄市「待歸檔」清單：單筆兩段式歸檔與批次歸檔核對（預設全不勾選） ----------
  function findKcgArchiveSubmitBtn(doc) {
    return [...doc.querySelectorAll('button, input[type="button"], input[type="submit"]')].find((el) => {
      const oc = el.getAttribute('onclick') || '';
      const label = (el.textContent || el.value || '').trim();
      return /AOSDA062F_s69|subActionName["']?\s*:\s*["']?送歸檔/.test(oc) || label === '送歸檔';
    }) || null;
  }

  function setKcgRowChecked(tr, want) {
    const cb = tr && tr.querySelector('input[type="checkbox"][name="ids"]');
    if (!cb) return false;
    const target = !!want;
    if (!!cb.checked === target) return true;
    const helper = tr.querySelector('.iCheck-helper');
    if (helper) helper.click();
    if (!!cb.checked !== target) {
      cb.checked = target;
      const box = cb.closest('.icheckbox_minimal-orange');
      if (box) box.classList.toggle('checked', target);
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return !!cb.checked === target;
  }

  function readKcgRowWarn(tr) {
    const statusTd = tr.querySelector('td[data-th="狀態"]');
    const warnEl = statusTd && statusTd.querySelector('.unsignTooltip-text');
    const doSnoSpan = tr.querySelector('#doSnoSpan');
    const doSnoTitle = (doSnoSpan && doSnoSpan.getAttribute('title')) || '';
    return (warnEl && warnEl.textContent.trim()) || (/未補簽/.test(doSnoTitle) ? doSnoTitle.trim() : '');
  }

  function readKcgRowStatusText(tr, fallback) {
    const statusTd = tr.querySelector('td[data-th="狀態"]');
    if (!statusTd) return fallback;
    const clone = statusTd.cloneNode(true);
    clone.querySelectorAll('.unsignTooltip-text').forEach((n) => n.remove());
    const t = (clone.textContent || '').replace(/\s+/g, ' ').trim();
    return t || fallback;
  }

  function getKcgArchiveCandidates(doc, cleanCellText) {
    const clean = cleanCellText || cleanTextDefault;
    const out = [];
    for (const inp of doc.querySelectorAll('input[name="gbDocflowObj"]')) {
      const tr = inp.closest('tr');
      if (!tr || !tr.querySelector('input[type="checkbox"][name="ids"]')) continue;
      const mt = kcgRowMeta(tr, clean);
      const sendTime = clean(tr.querySelector('td[data-th="送件時間"]'));
      out.push({
        tr,
        docNo: mt.docNo,
        subject: mt.subject,
        agency: mt.agency,
        date: mt.date,
        commitDate: sendTime || mt.date,
        statusText: readKcgRowStatusText(tr, '待歸檔'),
        warn: readKcgRowWarn(tr),
      });
    }
    return out;
  }

  function applyAndVerifyKcgRowSelection(doc, selectedTrs) {
    const picked = new Set(selectedTrs);
    if (!picked.size) return false;
    for (const cb of doc.querySelectorAll('input[type="checkbox"][name="ids"]')) {
      const tr = cb.closest('tr');
      if (tr) setKcgRowChecked(tr, picked.has(tr));
    }
    const checkedTrs = [...doc.querySelectorAll('input[type="checkbox"][name="ids"]:checked')]
      .map((cb) => cb.closest('tr'))
      .filter(Boolean);
    if (checkedTrs.length !== picked.size) return false;
    for (const tr of checkedTrs) {
      if (!picked.has(tr)) return false;
    }
    return true;
  }

  function submitKcgArchiveSelection(doc, selectedTrs) {
    const submitBtn = findKcgArchiveSubmitBtn(doc);
    if (!submitBtn) return false;
    if (!applyAndVerifyKcgRowSelection(doc, selectedTrs)) return false;
    submitBtn.click();
    return true;
  }

  function addKcgArchiveButton(doc, wrap, tr) {
    if (wrap.querySelector('.gw-btn.archive') || !tr.querySelector('input[type="checkbox"][name="ids"]')) return;
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn archive';
    b.textContent = '🗄 歸檔';
    b.title = '安全兩段式：點兩下才會勾選這件並按高雄公文系統的「送歸檔」';
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) b.addEventListener(ev, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const msg = wrap.querySelector('.gw-msg');
      const armedAt = Number(b.dataset.armed || 0);
      if (!armedAt || Date.now() - armedAt > 6000) {
        b.dataset.armed = String(Date.now());
        const warn = readKcgRowWarn(tr);
        if (msg) msg.textContent = `再按一次確認送歸檔${warn ? `（⚠ ${warn}）` : ''}`;
        return;
      }
      delete b.dataset.armed;
      const ok = submitKcgArchiveSelection(doc, [tr]);
      if (msg) msg.textContent = ok ? '✓ 已勾選並觸發「送歸檔」' : '✗ 找不到系統的「送歸檔」按鈕';
    });
    wrap.insertBefore(b, wrap.querySelector('.gw-msg'));
  }

  function openKcgBatchArchiveModal(doc, helpers) {
    const cands = getKcgArchiveCandidates(doc, helpers && helpers.cleanCellText);
    const submitBtn = findKcgArchiveSubmitBtn(doc);
    if (!cands.length || !submitBtn) return;
    const old = doc.getElementById('gw-batch-modal');
    if (old) old.remove();
    const back = doc.createElement('div');
    back.id = 'gw-batch-modal';
    back.className = 'gw-modal-back';
    back.dataset.gwEsc = '1';
    const hasWarn = cands.some((c) => !!c.warn);
    const tipKids = [
      '為確保安全，下方名單',
      domEl(doc, 'b', { text: '預設全部不勾選' }),
      '！請核對主旨、送件時間',
    ];
    if (hasWarn) tipKids.push('與', domEl(doc, 'b', { text: '未補簽提示' }));
    tipKids.push('後再勾選，按下「送歸檔」會幫您同步勾選系統核取方塊並點擊高雄公文系統的「送歸檔」。');
    const listEl = domEl(doc, 'div', { id: 'gw-bm-list' }, cands.map((c, i) => {
      const pillCls = c.warn ? 'warn' : 'good';
      const pillLabel = c.warn ? `⚠ ${c.warn}` : c.statusText;
      const metaText = [c.agency, c.commitDate ? `送件 ${c.commitDate}` : ''].filter(Boolean).join('｜');
      const hay = [c.docNo, c.subject, c.agency, c.statusText, c.warn, c.commitDate].join(' ').toLowerCase();
      return domEl(doc, 'label', { class: 'gw-batch-row', dataset: { hay } }, [
        domEl(doc, 'input', { type: 'checkbox', dataset: { i: String(i) } }),
        domEl(doc, 'div', { class: 'gw-batch-info' }, [
          domEl(doc, 'div', { class: 'gw-batch-subj' }, [
            `${c.docNo}　${c.subject || '（無主旨）'}`,
            domEl(doc, 'span', { class: `gw-note-pill ${pillCls}`, text: pillLabel }),
          ]),
          metaText ? domEl(doc, 'div', { class: 'gw-batch-meta', text: metaText }) : null,
        ]),
      ]);
    }));
    const modal = domEl(doc, 'div', { class: 'gw-modal gw-batch-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '待歸檔公文批次歸檔核對' }, [
      domEl(doc, 'div', { class: 'gw-modal-h' }, [
        domEl(doc, 'span', { text: `🗄 待歸檔・批次歸檔核對（共 ${cands.length} 件）` }),
        domEl(doc, 'button', { type: 'button', class: 'gw-modal-x', 'aria-label': '關閉', text: '✕' }),
      ]),
      domEl(doc, 'div', { class: 'gw-modal-b' }, [
        domEl(doc, 'div', { class: 'gw-batch-tip' }, tipKids),
        domEl(doc, 'div', { class: 'gw-batch-tools' }, [
          domEl(doc, 'input', { type: 'search', id: 'gw-bm-search', class: 'gw-batch-search', placeholder: '篩選文號、主旨、機關或狀態…', 'aria-label': '篩選待歸檔清單' }),
          domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-all', text: '全選（可見）' }),
          domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-none', text: '取消全選' }),
        ]),
        listEl,
      ]),
      domEl(doc, 'div', { class: 'gw-modal-f' }, [
        domEl(doc, 'span', { id: 'gw-bm-count', style: 'margin-right:auto;font-size:13px;color:#475569;', text: `已選 0 / ${cands.length} 件` }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-cancel', text: '取消' }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn pri', id: 'gw-bm-go', disabled: true, text: '送歸檔' }),
      ]),
    ]);
    back.appendChild(modal);
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    let releaseFocus = () => {};
    const close = () => { releaseFocus(); back.remove(); };
    const go = back.querySelector('#gw-bm-go');
    const count = back.querySelector('#gw-bm-count');
    const boxes = [...back.querySelectorAll('#gw-bm-list input[type=checkbox]')];
    const searchIn = back.querySelector('#gw-bm-search');
    const refresh = () => {
      const n = boxes.filter((x) => x.checked).length;
      const vis = boxes.filter((x) => { const r = x.closest('.gw-batch-row'); return !r || r.style.display !== 'none'; }).length;
      const visNote = vis < cands.length ? `（篩選顯示 ${vis} 件）` : '';
      count.textContent = `已選 ${n} / ${cands.length} 件${visNote}`;
      go.disabled = n === 0;
    };
    const applyFilter = () => {
      const q = (searchIn.value || '').trim().toLowerCase();
      back.querySelectorAll('#gw-bm-list .gw-batch-row').forEach((row) => {
        row.style.display = (!q || (row.dataset.hay || '').includes(q)) ? '' : 'none';
      });
      refresh();
    };
    searchIn.addEventListener('input', applyFilter);
    boxes.forEach((cb) => cb.addEventListener('change', refresh));
    back.querySelector('#gw-bm-all').addEventListener('click', () => {
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (!row || row.style.display !== 'none') cb.checked = true;
      });
      refresh();
    });
    back.querySelector('#gw-bm-none').addEventListener('click', () => {
      boxes.forEach((cb) => { cb.checked = false; });
      refresh();
    });
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.querySelector('#gw-bm-cancel').addEventListener('click', close);
    go.addEventListener('click', () => {
      const picked = boxes.filter((cb) => cb.checked).map((cb) => cands[Number(cb.dataset.i)]);
      if (!picked.length) return;
      // 視窗開著時清單可能已重新整理：依文號重新找回目前畫面上的列，找不到就不送
      const fresh = getKcgArchiveCandidates(doc, helpers && helpers.cleanCellText);
      const selectedTrs = [];
      const missing = [];
      for (const c of picked) {
        const hit = c.tr.isConnected ? c : fresh.find((f) => f.docNo === c.docNo);
        if (hit) selectedTrs.push(hit.tr);
        else missing.push(c.docNo);
      }
      const fail = (msg) => {
        const old = doc.getElementById('gw-kcg-archive-fail');
        if (old) old.remove();
        const bar = doc.createElement('div');
        bar.id = 'gw-kcg-archive-fail';
        bar.className = 'gw-kcg-close-warn';
        bar.setAttribute('role', 'alert');
        bar.textContent = msg;
        const target = doc.querySelector('main') || doc.body;
        if (target) target.insertBefore(bar, target.firstChild);
      };
      if (missing.length) {
        refresh();
        count.textContent = `✗ 清單已更新，找不到：${missing.join('、')}，請關閉後重新開啟批次歸檔`;
        return;
      }
      close();
      if (!submitKcgArchiveSelection(doc, selectedTrs)) {
        fail('✗ 批次歸檔未送出：勾選核對失敗或找不到系統的「送歸檔」按鈕，請重新整理清單後再試');
      }
    });
    doc.body.appendChild(back);
    if (helpers && helpers.trapFocus) releaseFocus = helpers.trapFocus(back, doc.querySelector('.gw-btn.batch-archive'));
  }

  // ---------- 高雄市「待結案」清單：👁 主管批核意見檢視 ＋ 單筆／批次逐件存查 ----------
  function findKcgCloseSubmitBtn(doc) {
    return [...doc.querySelectorAll('button, input[type="button"], input[type="submit"]')].find((el) => {
      const oc = el.getAttribute('onclick') || '';
      const label = (el.textContent || el.value || '').trim();
      return /AOSDA062F_s18|subActionName["']?\s*:\s*["']?存查/.test(oc) || label === '存查';
    }) || null;
  }

  function isKcgCloseList(doc) {
    return !!findKcgCloseSubmitBtn(doc);
  }

  function getKcgCloseCandidates(doc, cleanCellText) {
    const clean = cleanCellText || cleanTextDefault;
    const out = [];
    for (const inp of doc.querySelectorAll('input[name="gbDocflowObj"]')) {
      const tr = inp.closest('tr');
      if (!tr || !tr.querySelector('input[type="checkbox"][name="ids"]')) continue;
      const obj = parseKcgRowObj(tr);
      if (!obj || !obj.id) continue;
      const mt = kcgRowMeta(tr, clean);
      const sendTime = clean(tr.querySelector('td[data-th="送件時間"]'));
      out.push({
        tr,
        obj,
        docNo: mt.docNo || obj.doSno || '',
        subject: mt.subject,
        agency: mt.agency,
        ownerName: clean(tr.querySelector('td[data-th="承辦人"]')) || (obj && obj.doEmpName) || '',
        date: mt.date,
        commitDate: sendTime || mt.date,
        statusText: readKcgRowStatusText(tr, '待結案'),
        warn: readKcgRowWarn(tr),
      });
    }
    return out;
  }

  function submitKcgCloseSelection(doc, selectedTrs) {
    const submitBtn = findKcgCloseSubmitBtn(doc);
    if (!submitBtn) return false;
    if (!applyAndVerifyKcgRowSelection(doc, selectedTrs)) return false;
    submitBtn.click();
    return true;
  }

  function classifyKcgOpinion(opinion, decisionMeta, authorCtx) {
    const op = String(opinion || '').trim();
    if (authorCtx && authorCtx.isAuthorOwnerOnly) {
      return { cls: 'warn', label: `承辦備註（非決行者）：${op || '無'}`, isOk: false };
    }
    if (op) {
      const normalized = op.replace(/[\s　]+/g, '').replace(/^[「『（(]+|[」』）)。」．.!！,，、；;：:]+$/g, '');
      const BAD_RE = /[不未勿否非無緩再改補修退疑酌洽請另待但惟須應或？?]/;
      const GOOD_RE = /^(?:如擬|同意|照辦|准|可|照准|准予照辦|同意辦理|同意照辦|如擬辦理|敬悉如擬|擬如擬|同意存查|如擬存查|准予存查)$/;
      if (!BAD_RE.test(normalized) && GOOD_RE.test(normalized)) {
        // 確認不了是決行者寫的：黃標顯示，「只勾如擬」不自動勾
        if (authorCtx && authorCtx.authorUnsure) return { cls: 'warn', label: `${op}（無法確認是決行者的批示）`, isOk: false };
        return { cls: 'good', label: op, isOk: true };
      }
      return { cls: 'warn', label: op, isOk: false };
    }
    if (decisionMeta && /決行/.test(String(decisionMeta.actionName || ''))) {
      return { cls: 'none', label: '已決行（無批註字）', isOk: false };
    }
    return { cls: 'none', label: '無批核意見', isOk: false };
  }

  function extractKcgOpinionsFromDoc(idoc) {
    const items = [...idoc.querySelectorAll('#listSuggest .x-innerhtml')];
    const populated = items.filter((el) => !!el.querySelector('.version-user, .version-card') || (el.textContent || '').trim().length > 0);
    if (!populated.length) return { found: false, opinions: [], entries: [] };
    const opinions = [];
    const entries = [];
    for (const el of populated) {
      const author = ((el.querySelector('.version-user') || {}).textContent || '').replace(/\s+/g, ' ').trim();
      const blueDivs = [...el.querySelectorAll('div')].filter((div) => {
        const st = (div.getAttribute('style') || '').toLowerCase().replace(/\s+/g, '');
        return st.includes('color:blue') || st.includes('color:#00f') || st.includes('color:#0000ff') || st.includes('color:rgb(0,0,255)');
      });
      let pickedAny = false;
      for (const bd of blueDivs) {
        const txt = (bd.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) {
          opinions.push(txt);
          entries.push({ text: txt, author });
          pickedAny = true;
        }
      }
      if (!pickedAny) {
        const fallbackDivs = [...el.children].filter((child) => child.tagName === 'DIV' && !child.querySelector('.version-user, .version-card'));
        for (const fd of fallbackDivs) {
          const txt = (fd.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt) {
            opinions.push(txt);
            entries.push({ text: txt, author });
          }
        }
      }
    }
    return { found: true, opinions, entries };
  }

  async function fetchKcgViewerOpinion(doc, obj, signal) {
    if (!obj || !obj.doSno) return { opinions: [], entries: [], found: false };
    if (signal && signal.aborted) return { opinions: [], entries: [], found: false, aborted: true };
    const win = doc.defaultView || window;
    const iframe = doc.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.cssText = 'position:fixed;left:-9999px;top:0;width:960px;height:700px;opacity:0;pointer-events:none;border:0;';
    iframe.src = `/tdym/oa/index.html?app=check&doSno=${encodeURIComponent(obj.doSno || '')}&doDeptno=${encodeURIComponent(obj.doDeptno || '')}&dialogType=3&reload=N&epaper=Y`;
    doc.body.appendChild(iframe);
    const onAbort = () => { try { iframe.remove(); } catch (e) { /* ignore */ } };
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const deadline = Date.now() + 10000;
      let emptySince = 0;
      while (Date.now() < deadline) {
        if (signal && signal.aborted) return { opinions: [], entries: [], found: false, aborted: true };
        try {
          const idoc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
          if (idoc && idoc.getElementById('listSuggest')) {
            const parsed = extractKcgOpinionsFromDoc(idoc);
            if (parsed.found) return parsed;
            if (idoc.readyState === 'complete') {
              if (!emptySince) emptySince = Date.now();
              else if (Date.now() - emptySince >= 2500) {
                return { found: true, opinions: [], entries: [], empty: true };
              }
            }
          }
        } catch (e) { /* 尚未載入完成 */ }
        await new Promise((r) => win.setTimeout(r, 150));
      }
      return { opinions: [], entries: [], found: false };
    } finally {
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
      try { iframe.remove(); } catch (e) { /* ignore */ }
    }
  }

  // 寬鬆比對：只用來認出「承辦人自己寫的備註」——認錯的結果只是不自動勾，方向安全
  function authorMatches(a, b) {
    const sa = String(a || '').replace(/\s+/g, '');
    const sb = String(b || '').replace(/\s+/g, '');
    return !!sa && !!sb && (sa === sb || sa.includes(sb) || sb.includes(sa));
  }
  // 嚴格比對：用來認出「決行者的批示」——一定要整個姓名相同（「陳明」不會配到「陳明哲」）。
  // 署名可能帶職稱、時間或括號（例如「王小明（資訊組長）」「教務處 王小明」），所以拆成片段逐一比
  function authorIsExactly(a, b) {
    const sb = String(b || '').replace(/\s+/g, '');
    if (!sb) return false;
    const raw = String(a || '').trim();
    if (raw.replace(/\s+/g, '') === sb) return true;
    return raw.split(/[\s()（）\[\]【】<>〈〉,，、;；:：/|・·\-—]+/).some((t) => t === sb);
  }

  async function fetchKcgApprovalInfo(obj, doc, rowCtx, signal) {
    const key = String((obj && (obj.id || obj.doSno)) || '');
    if (key && kcgApprovalCache.has(key)) {
      const cached = kcgApprovalCache.get(key);
      if (cached && Date.now() - cached.ts < KCG_APPROVAL_TTL) return cached.info;
      kcgApprovalCache.delete(key);
    }
    const qs = `?gbDocFlowId=${encodeURIComponent((obj && obj.id) || '')}&doDeptno=${encodeURIComponent((obj && obj.doDeptno) || '')}&doSno=${encodeURIComponent((obj && obj.doSno) || '')}&odef01Id=&isClosed=&meetNo=&defaultTab=6`;
    const r = await fetch(KCG_QUERY + qs, {
      credentials: 'include',
      signal,
      headers: {
        accept: 'application/json, text/javascript, */*; q=0.01',
        'x-requested-with': 'XMLHttpRequest',
      },
    });
    if (!r.ok) throw new Error('批核流程回應 ' + r.status);
    const json = await r.json();
    if (!json || json.success === false) throw new Error((json && json.message) || '批核流程讀取失敗');
    const flows = Array.isArray(json.data && json.data.gbOdflows) ? json.data.gbOdflows : [];
    const isDecisionFlow = flows.some((f) => /決行/.test(String((f && f.actionName) || '')));
    let decisionMeta = null;
    for (let i = flows.length - 1; i >= 0; i--) {
      if (/決行/.test(String((flows[i] && flows[i].actionName) || ''))) {
        decisionMeta = flows[i];
        break;
      }
    }
    if (!decisionMeta && flows.length) decisionMeta = flows[flows.length - 1];
    let opinions = [];
    let entries = [];
    let viewerFound = false;
    let viewerError = '';
    try {
      const vp = await fetchKcgViewerOpinion(doc, obj, signal);
      viewerFound = !!vp.found;
      opinions = vp.opinions || [];
      entries = vp.entries || [];
    } catch (err) {
      viewerError = (err && err.message) || '意見欄讀取失敗';
    }
    const deciderName = (isDecisionFlow && decisionMeta && decisionMeta.empName) ? String(decisionMeta.empName).trim() : '';
    const ownerName = (rowCtx && rowCtx.ownerName) ? String(rowCtx.ownerName).trim() : '';
    let latestOpinion = '';
    let isAuthorOwnerOnly = false;
    let authorUnsure = false;
    if (entries.length) {
      const deciderHit = deciderName ? entries.find((e) => e.author && authorIsExactly(e.author, deciderName)) : null;
      if (deciderHit) {
        latestOpinion = deciderHit.text;
      } else if (ownerName) {
        // 署名空白的意見不知道是誰寫的：不當成主管批示
        const nonOwner = entries.find((e) => e.author && !authorMatches(e.author, ownerName));
        if (nonOwner) {
          latestOpinion = nonOwner.text;
          // 不是決行者本人的意見（例如會辦主任）：照樣顯示，但不讓「只勾如擬」自動勾
          if (deciderName) authorUnsure = true;
        } else {
          latestOpinion = entries[0].text;
          if (entries.some((e) => e.author)) isAuthorOwnerOnly = true;
          else authorUnsure = true;
        }
      } else {
        // 讀不到承辦人姓名：分不出是誰的意見，顯示但不自動勾
        latestOpinion = entries[0].text;
        authorUnsure = true;
      }
    }
    const info = {
      docNo: (obj && obj.doSno) || '',
      opinions,
      entries,
      opinion: latestOpinion,
      isDecisionFlow,
      isAuthorOwnerOnly,
      authorUnsure,
      decisionMeta,
      flows,
      badge: classifyKcgOpinion(latestOpinion, decisionMeta, { isAuthorOwnerOnly, authorUnsure }),
      viewerError,
    };
    if (key && viewerFound && !(signal && signal.aborted)) {
      kcgApprovalCache.set(key, { info, ts: Date.now() });
    }
    return info;
  }

  function openKcgApprovalModal(doc, meta, info, anchor, helpers) {
    const old = doc.getElementById('gw-kcg-approval-modal');
    if (old) old.remove();
    const back = doc.createElement('div');
    back.id = 'gw-kcg-approval-modal';
    back.className = 'gw-modal-back';
    back.dataset.gwEsc = '1';
    const dm = info.decisionMeta;
    const opinionNodes = info.opinions && info.opinions.length
      ? info.opinions.map((op) => domEl(doc, 'div', {
          style: 'padding:6px 10px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:8px;color:#1d4ed8;font-weight:700;margin-bottom:6px;',
          text: String(op || ''),
        }))
      : [domEl(doc, 'div', {
          style: 'color:#475569;font-size:13px;',
          text: info.viewerError || '（檢視頁未填寫文字批註）',
        })];
    const dmText = dm
      ? [dm.actionName, [dm.procDate, dm.procTime].filter(Boolean).join(' '), dm.jobName || dm.roleName, dm.empName].filter(Boolean).join('｜')
      : '';
    const flowNodes = (info.flows || []).length
      ? info.flows.map((f) => {
          const line = [[f.procDate, f.procTime].filter(Boolean).join(' '), f.depName, f.jobName || f.roleName, f.empName, f.actionName].filter(Boolean).join('・');
          return domEl(doc, 'div', { style: 'padding:4px 0;border-bottom:1px dashed #e2e8f0;font-size:12.5px;color:#334155;' }, [
            line,
            f.remark ? domEl(doc, 'div', { style: 'color:#64748b;margin-top:2px;', text: String(f.remark) }) : null,
          ]);
        })
      : [domEl(doc, 'div', { style: 'color:#64748b;font-size:12.5px;', text: '（無流程明細）' })];
    const badgeCls = /^(?:good|warn|none)$/.test(String(info.badge && info.badge.cls || '')) ? info.badge.cls : 'none';
    const modal = domEl(doc, 'div', { class: 'gw-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '主管批核內容' }, [
      domEl(doc, 'div', { class: 'gw-modal-h' }, [
        domEl(doc, 'span', { text: `👁 批核內容・${meta.docNo || info.docNo || ''}` }),
        domEl(doc, 'button', { type: 'button', class: 'gw-modal-x', 'aria-label': '關閉', text: '✕' }),
      ]),
      domEl(doc, 'div', { class: 'gw-modal-b' }, [
        domEl(doc, 'div', { style: 'font-weight:700;margin-bottom:8px;color:#0f172a;' }, [
          meta.subject || '（無主旨）',
          domEl(doc, 'span', { class: `gw-note-pill ${badgeCls}`, text: (info.badge && info.badge.label) || '' }),
        ]),
        domEl(doc, 'div', { style: 'margin-bottom:10px;' }, [
          domEl(doc, 'div', { style: 'font-size:13px;font-weight:700;color:#1e3a8a;margin-bottom:4px;', text: '主管批核意見' }),
          ...opinionNodes,
        ]),
        dm ? domEl(doc, 'div', { style: 'margin-bottom:10px;padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;' }, [
          domEl(doc, 'div', { style: 'font-weight:700;color:#0f172a;', text: `${info.isDecisionFlow ? '決行紀錄：' : '最新簽核紀錄：'}${dmText}` }),
          dm.remark ? domEl(doc, 'div', { style: 'color:#475569;margin-top:2px;', text: String(dm.remark) }) : null,
        ]) : null,
        domEl(doc, 'div', null, [
          domEl(doc, 'div', { style: 'font-size:13px;font-weight:700;color:#334155;margin-bottom:4px;', text: `簽核流程（共 ${(info.flows || []).length} 筆）` }),
          ...flowNodes,
        ]),
      ]),
      domEl(doc, 'div', { class: 'gw-modal-f' }, [
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn pri', id: 'gw-am-close', text: '關閉' }),
      ]),
    ]);
    back.appendChild(modal);
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    let releaseFocus = () => {};
    const close = () => { releaseFocus(); back.remove(); };
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.querySelector('#gw-am-close').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    doc.body.appendChild(back);
    if (helpers && helpers.trapFocus) releaseFocus = helpers.trapFocus(back, anchor);
  }

  function addKcgCloseButtons(doc, wrap, tr, obj, helpers) {
    if (!tr.querySelector('input[type="checkbox"][name="ids"]')) return;
    if (!wrap.querySelector('.gw-btn.kcg-note-btn')) {
      const nb = doc.createElement('button');
      nb.type = 'button';
      nb.className = 'gw-btn kcg-note-btn';
      nb.textContent = '👁 批核';
      nb.title = '讀取這件公文的主管批核意見與決行紀錄（純本機讀取，不改變公文狀態）';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) nb.addEventListener(ev, (e) => e.stopPropagation());
      nb.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const msg = wrap.querySelector('.gw-msg');
        nb.disabled = true;
        if (msg) msg.textContent = '讀取批核中…';
        try {
          const clean = (helpers && helpers.cleanCellText) || cleanTextDefault;
          const ownerName = clean(tr.querySelector('td[data-th="承辦人"]')) || (obj && obj.doEmpName) || '';
          const info = await fetchKcgApprovalInfo(obj, doc, { ownerName });
          if (msg) msg.textContent = `批核：${info.badge.label}`;
          openKcgApprovalModal(doc, kcgRowMeta(tr, helpers && helpers.cleanCellText), info, nb, helpers);
        } catch (err) {
          if (msg) msg.textContent = `✗ ${(err && err.message) || '讀取批核失敗'}`;
        } finally {
          nb.disabled = false;
        }
      });
      wrap.insertBefore(nb, wrap.querySelector('.gw-msg'));
    }
    if (!wrap.querySelector('.gw-btn.archive')) {
      const cb = doc.createElement('button');
      cb.type = 'button';
      cb.className = 'gw-btn archive';
      cb.textContent = '🗄 存查';
      cb.title = '安全兩段式：點兩下才會勾選這件並進入存查確認頁（單筆不自動送出）';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) cb.addEventListener(ev, (e) => e.stopPropagation());
      cb.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const msg = wrap.querySelector('.gw-msg');
        const armedAt = Number(cb.dataset.armed || 0);
        if (!armedAt || Date.now() - armedAt > 6000) {
          cb.dataset.armed = String(Date.now());
          const warn = readKcgRowWarn(tr);
          if (msg) msg.textContent = `再按一次確認存查${warn ? `（⚠ ${warn}）` : ''}`;
          return;
        }
        delete cb.dataset.armed;
        const ok = submitKcgCloseSelection(doc, [tr]);
        if (msg) msg.textContent = ok ? '✓ 已勾選並前往「存查」確認頁' : '✗ 找不到系統的「存查」按鈕';
      });
      wrap.insertBefore(cb, wrap.querySelector('.gw-msg'));
    }
  }

  let savedHelpers = {};
  async function stopKcgCloseBatch(doc) {
    try { await chrome.storage.local.remove(KCG_CLOSE_BATCH_KEY); } catch (e) { /* ignore */ }
    const bar = doc.getElementById('gw-kcg-close-bar');
    if (bar) bar.remove();
  }

  function renderKcgCloseBar(doc, state, otherTab = false) {
    let bar = doc.getElementById('gw-kcg-close-bar');
    if (!state || !state.active) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = doc.createElement('div');
      bar.id = 'gw-kcg-close-bar';
      const btnLine = doc.getElementById('toDoBtnLine') || doc.querySelector('.btnLine');
      const mainEl = doc.querySelector('main#content, main');
      if (btnLine && btnLine.parentNode) btnLine.parentNode.insertBefore(bar, btnLine);
      else if (mainEl) mainEl.insertBefore(bar, mainEl.firstChild);
      else doc.body.insertBefore(bar, doc.body.firstChild);
    }
    if (!bar.dataset.gwStopBound) {
      bar.dataset.gwStopBound = '1';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    }
    bar.className = 'gw-batch-bar' + ((state.paused || otherTab) ? ' paused' : '');
    const doneN = (state.done || []).length;
    const total = doneN + (state.queue || []).length + (state.skipped || []).length;
    if (otherTab) {
      bar.replaceChildren(
        domEl(doc, 'div', null, [
          domEl(doc, 'b', { text: `🔒 另一分頁進行中：批次存查已完成 ${doneN}/${total} 件（本分頁唯讀顯示，不重複操作）` }),
        ])
      );
      return;
    }
    const msg = state.paused
      ? `⏸ 批次存查已暫停（已完成 ${doneN}/${total} 件）${state.reason ? '：' + state.reason : ''}`
      : `🗄 批次存查進行中：已完成 ${doneN}/${total} 件${state.current ? '，正在處理 ' + state.current : ''}`;
    const toggleBtn = state.paused
      ? domEl(doc, 'button', { type: 'button', class: 'gw-mbtn pri', id: 'gw-kcb-resume', text: '▶ 繼續' })
      : domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-kcb-pause', text: '⏸ 暫停' });
    const stopBtn = domEl(doc, 'button', { type: 'button', class: 'gw-mbtn danger', id: 'gw-kcb-stop', text: '停止批次' });
    bar.replaceChildren(
      domEl(doc, 'div', null, [domEl(doc, 'b', { text: msg })]),
      domEl(doc, 'div', { style: 'display:flex;gap:6px;' }, [toggleBtn, stopBtn])
    );
    stopBtn.addEventListener('click', () => stopKcgCloseBatch(doc));
    const pauseBtn = state.paused ? null : toggleBtn;
    if (pauseBtn) {
      pauseBtn.addEventListener('click', async () => {
        const r = await chrome.storage.local.get(KCG_CLOSE_BATCH_KEY);
        const latest = (r && r[KCG_CLOSE_BATCH_KEY]) || state;
        if (!latest || !latest.active) return;
        const next = { ...latest, paused: true, pausedByUser: true, reason: '已由使用者手動暫停', rev: (Number(latest.rev) || 0) + 1, ts: Date.now() };
        await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: next });
        renderKcgCloseBar(doc, next);
      });
    }
    const resumeBtn = bar.querySelector('#gw-kcb-resume');
    if (resumeBtn) {
      resumeBtn.addEventListener('click', async () => {
        const r = await chrome.storage.local.get(KCG_CLOSE_BATCH_KEY);
        const latest = (r && r[KCG_CLOSE_BATCH_KEY]) || state;
        if (!latest || !latest.active) return;
        const next = { ...latest, paused: false, pausedByUser: false, reason: '', current: '', submitted: '', rev: (Number(latest.rev) || 0) + 1, ts: Date.now() };
        await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: next });
        tickKcgCloseBatch(doc, savedHelpers);
      });
    }
  }

  function hasListPaginationOrFilter(doc) {
    if (!doc) return false;
    const pageNums = new Set();
    for (const el of doc.querySelectorAll('.pagination a, .pagination li')) {
      const txt = String(el.textContent || '').trim();
      if (/^\d+$/.test(txt)) pageNums.add(txt);
    }
    if (pageNums.size >= 2) return true;
    for (const inp of doc.querySelectorAll('input[name="currentPage"]')) {
      if (Number(inp.value) > 1) return true;
    }
    const pagerSel = '.pagination, .pager, .pageInfo, .page-info, .dataTables_info, .dataTables_paginate, [class*="page" i], [id*="page" i], [class*="pagin" i], [id*="pagin" i]';
    for (const el of doc.querySelectorAll(pagerSel)) {
      const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      if (/第\s*\d+\s*\/\s*(?:[2-9]|[1-9]\d+)/.test(txt) || /共\s*(?:[2-9]\d*|[1-9]\d+)\s*頁/.test(txt)) {
        return true;
      }
    }
    const filterSel = 'input[type="search"], input[name*="search" i], input[name*="query" i], input[name*="keyword" i], input[name*="filter" i], input[name*="doSno" i], input[name*="subject" i], input[id*="search" i], input[id*="query" i], input[id*="keyword" i], input[id*="filter" i], input[placeholder*="搜尋"], input[placeholder*="篩選"], input[placeholder*="關鍵字"], input[placeholder*="查詢"]';
    for (const inp of doc.querySelectorAll(filterSel)) {
      const type = String(inp.type || '').toLowerCase();
      if (type === 'hidden' || type === 'checkbox' || type === 'radio' || type === 'button' || type === 'submit') continue;
      if (inp.closest && inp.closest('#gw-batch-modal, #gw-kcg-approval-modal, #gw-kcg-close-bar')) continue;
      if (String(inp.value || '').trim()) return true;
    }
    return false;
  }

  async function verifyKcgDocClosed(doc, submittedItem) {
    const item = submittedItem || {};
    const docNo = String(item.docNo || '').trim();
    const id = String(item.id || '').trim();
    const doDeptno = String(item.doDeptno || '').trim();
    if (typeof fetch === 'function' && docNo && (id || doDeptno)) {
      try {
        const qs = `?gbDocFlowId=${encodeURIComponent(id)}&doDeptno=${encodeURIComponent(doDeptno)}&doSno=${encodeURIComponent(docNo)}&odef01Id=&isClosed=&meetNo=&defaultTab=6`;
        const r = await fetch(KCG_QUERY + qs, {
          credentials: 'include',
          headers: {
            accept: 'application/json, text/javascript, */*; q=0.01',
            'x-requested-with': 'XMLHttpRequest',
          },
        });
        if (r && r.ok) {
          const json = await r.json();
          if (json && json.success !== false && json.data) {
            const data = json.data;
            const flows = Array.isArray(data.gbOdflows) ? data.gbOdflows : [];
            const lastAction = flows.length
              ? String((flows[flows.length - 1] && flows[flows.length - 1].actionName) || '').replace(/\s+/g, '')
              : '';
            const statusName = String(data.statusName || '').replace(/\s+/g, '');
            // 只認「真的進了待歸檔／已存查」：系統的結案旗標、待歸檔資料夾（07）、整段相符的狀態或最後動作。
            // 流程筆數變多不算（退文、續辦、後會也會變多）；含退回／不予／取消／撤回等字樣的一律不算
            const NEG = /退|不予|取消|撤|未|否|駁/;
            const statusOk = /^(?:已存查|存查|待歸檔|已歸檔|歸檔|已結案|結案)(?:[(（][^)）]*[)）])?$/.test(statusName)
              || /[(（](?:已存查|待歸檔|已歸檔|已結案)[)）]$/.test(statusName);
            if (
              data.isClosed === 'Y'
              || data.isClosed === true
              || String(data.folderId || '') === '07'
              || (statusOk && !NEG.test(statusName))
              || /^(?:存查|存查送件)$/.test(lastAction)
            ) {
              return 'closed';
            }
            if (flows.length > 0) return 'not_closed';
          }
        }
      } catch (e) { /* 查詢失敗改走分頁／篩選風險判斷 */ }
    }
    return hasListPaginationOrFilter(doc) ? 'uncertain_paged' : 'unknown';
  }

  let kcgCloseTicking = false;
  // 時間到要自己回來檢查：確認頁沒開起來時頁面不會有任何事件，不排定的話就不會暫停
  let kcgCloseStepTimer = 0;
  function scheduleKcgCloseStepCheck(doc, stepTs) {
    clearTimeout(kcgCloseStepTimer);
    const left = KCG_CLOSE_STEP_TIMEOUT - (Date.now() - Number(stepTs || 0));
    kcgCloseStepTimer = setTimeout(() => tickKcgCloseBatch(doc, savedHelpers), Math.max(0, left) + 200);
  }
  async function tickKcgCloseBatch(doc, helpers) {
    if (helpers) savedHelpers = helpers;
    if (!isKcgCloseList(doc) || kcgCloseTicking) return;
    kcgCloseTicking = true;
    try {
      const r = await chrome.storage.local.get(KCG_CLOSE_BATCH_KEY);
      const st = r && r[KCG_CLOSE_BATCH_KEY];
      if (!st || !st.active) { renderKcgCloseBar(doc, null); return; }
      if (Date.now() - (st.ts || 0) > KCG_CLOSE_MAX_AGE) {
        await stopKcgCloseBatch(doc);
        return;
      }
      const myOwnerId = getKcgTabOwnerId();
      if (st.ownerId && st.ownerId !== myOwnerId) {
        renderKcgCloseBar(doc, st, true);
        return;
      }
      const cands = getKcgCloseCandidates(doc, savedHelpers.cleanCellText);
      if (st.submitted) {
        const stillThere = cands.some((c) => c.docNo === st.submitted);
        if (!stillThere) {
          const submittedItem = (st.queue || []).find((q) => q.docNo === st.submitted) || { docNo: st.submitted };
          const verdict = await verifyKcgDocClosed(doc, submittedItem);
          // 只有查到存查／結案紀錄才算完成；查詢失敗（unknown）也一律暫停，請使用者確認
          if (verdict !== 'closed') {
            st.paused = true;
            st.reason = verdict === 'not_closed'
              ? `文號 ${st.submitted} 尚未查到存查／結案紀錄（可能仍在其他分頁或篩選清單中），請手動確認`
              : verdict === 'uncertain_paged'
                ? `文號 ${st.submitted} 無法確認是否已存查（清單含多頁或篩選條件），請手動確認`
                : `文號 ${st.submitted} 已不在清單上，但查不到存查紀錄（系統查詢沒有回應），請手動確認是否已存查`;
            st.rev = (Number(st.rev) || 0) + 1;
            st.ts = Date.now();
            await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
            renderKcgCloseBar(doc, st);
            return;
          }
          st.done = [...new Set([...(st.done || []), st.submitted])];
          st.queue = (st.queue || []).filter((q) => q.docNo !== st.submitted);
          st.current = '';
          st.submitted = '';
          st.reason = '';
          if (!st.pausedByUser) st.paused = false;
          st.rev = (Number(st.rev) || 0) + 1;
          st.ts = Date.now();
          await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
        } else {
          st.paused = true;
          st.reason = `文號 ${st.submitted} 仍在待結案清單中，請手動確認存查狀態`;
          st.rev = (Number(st.rev) || 0) + 1;
          st.ts = Date.now();
          await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
          renderKcgCloseBar(doc, st);
          return;
        }
      }
      if (!st.queue || !st.queue.length) {
        const n = (st.done || []).length;
        const skippedList = Array.isArray(st.skipped) ? st.skipped : [];
        await stopKcgCloseBatch(doc);
        const tail = skippedList.length ? `（另略過 ${skippedList.length} 件：${skippedList.join('、')}）` : '';
        if (savedHelpers.showDoneBanner) {
          savedHelpers.showDoneBanner({ ok: true, docNo: '', msg: `批次存查完成！共處理 ${n} 件待結案公文${tail}`, ts: Date.now() });
        }
        return;
      }
      renderKcgCloseBar(doc, st);
      if (st.paused) return;
      if (st.current) {
        if (Date.now() - Number(st.stepTs || 0) > KCG_CLOSE_STEP_TIMEOUT) {
          st.paused = true;
          st.reason = `文號 ${st.current} 等待存查確認頁逾時，已暫停`;
          st.rev = (Number(st.rev) || 0) + 1;
          st.ts = Date.now();
          await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
          renderKcgCloseBar(doc, st);
        } else {
          scheduleKcgCloseStepCheck(doc, st.stepTs);
        }
        return;
      }
      const next = st.queue[0];
      const hit = cands.find((c) => c.docNo === next.docNo);
      if (!hit) {
        st.skipped = [...new Set([...(st.skipped || []), next.docNo])];
        st.queue = st.queue.slice(1);
        st.rev = (Number(st.rev) || 0) + 1;
        st.ts = Date.now();
        await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
        kcgCloseTicking = false;
        setTimeout(() => tickKcgCloseBatch(doc, savedHelpers), 100);
        return;
      }
      st.current = next.docNo;
      st.submitted = '';
      st.stepTs = Date.now();
      st.rev = (Number(st.rev) || 0) + 1;
      st.ts = Date.now();
      await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st });
      renderKcgCloseBar(doc, st);
      scheduleKcgCloseStepCheck(doc, st.stepTs);
      const win = doc.defaultView || window;
      if (doc.readyState !== 'complete') {
        await new Promise((resolve) => {
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          win.addEventListener('load', finish, { once: true });
          win.setTimeout(finish, 1500);
        });
      }
      win.setTimeout(async () => {
        try {
          const latestR = await chrome.storage.local.get(KCG_CLOSE_BATCH_KEY);
          const latest = latestR && latestR[KCG_CLOSE_BATCH_KEY];
          if (!latest || !latest.active || latest.paused || latest.current !== next.docNo) return;
          if (latest.ownerId && latest.ownerId !== myOwnerId) return;
          const freshHit = getKcgCloseCandidates(doc, savedHelpers.cleanCellText).find((c) => c.docNo === next.docNo);
          if (freshHit) {
            const ok = submitKcgCloseSelection(doc, [freshHit.tr]);
            if (!ok) {
              latest.paused = true;
              latest.reason = `文號 ${next.docNo} 勾選驗證失敗，請手動確認核取方塊`;
              latest.rev = (Number(latest.rev) || 0) + 1;
              latest.ts = Date.now();
              await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: latest });
              renderKcgCloseBar(doc, latest);
            }
          }
        } catch (e) { /* ignore */ }
      }, 600);
    } catch (e) { /* ignore */ } finally { kcgCloseTicking = false; }
  }

  function openKcgBatchCloseModal(doc, helpers) {
    if (helpers) savedHelpers = helpers;
    const cands = getKcgCloseCandidates(doc, savedHelpers.cleanCellText);
    const submitBtn = findKcgCloseSubmitBtn(doc);
    if (!cands.length || !submitBtn) return;
    const old = doc.getElementById('gw-batch-modal');
    if (old) old.remove();
    const back = doc.createElement('div');
    back.id = 'gw-batch-modal';
    back.className = 'gw-modal-back';
    back.dataset.gwEsc = '1';
    const listEl = domEl(doc, 'div', { id: 'gw-bm-list' }, cands.map((c, i) => {
      const metaText = [c.agency, c.commitDate ? `送件 ${c.commitDate}` : '', c.warn ? `⚠ ${c.warn}` : ''].filter(Boolean).join('｜');
      const hay = [c.docNo, c.subject, c.agency, c.statusText, c.warn, c.commitDate].join(' ').toLowerCase();
      return domEl(doc, 'label', { class: 'gw-batch-row', dataset: { hay, i: String(i) } }, [
        domEl(doc, 'input', { type: 'checkbox', dataset: { i: String(i), ok: '0' } }),
        domEl(doc, 'div', { class: 'gw-batch-info' }, [
          domEl(doc, 'div', { class: 'gw-batch-subj' }, [
            `${c.docNo}　${c.subject || '（無主旨）'}`,
            domEl(doc, 'span', { class: 'gw-note-pill none', dataset: { pill: String(i) }, text: '讀取批核中…' }),
          ]),
          metaText ? domEl(doc, 'div', { class: 'gw-batch-meta', text: metaText }) : null,
          domEl(doc, 'div', { class: 'gw-batch-meta', dataset: { dm: String(i) }, style: 'display:none;' }),
        ]),
      ]);
    }));
    const modal = domEl(doc, 'div', { class: 'gw-modal gw-batch-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '待結案批次存查核對' }, [
      domEl(doc, 'div', { class: 'gw-modal-h' }, [
        domEl(doc, 'span', { text: `🗄 待結案・批次存查核對（共 ${cands.length} 件）` }),
        domEl(doc, 'button', { type: 'button', class: 'gw-modal-x', 'aria-label': '關閉', text: '✕' }),
      ]),
      domEl(doc, 'div', { class: 'gw-modal-b' }, [
        domEl(doc, 'p', { style: 'margin:0 0 10px;font-size:13px;color:#334155;' }, [
          '為確保安全，下方名單',
          domEl(doc, 'b', { text: '預設全部不勾選' }),
          '！系統會自動讀取每件主管批核意見（',
          domEl(doc, 'span', { class: 'gw-note-pill good', text: '如擬' }),
          ' 綠標、其他意見黃標）；若含',
          domEl(doc, 'b', { text: '未補簽' }),
          '警示則不會被「只勾如擬」自動勾選。開始後會',
          domEl(doc, 'b', { text: '逐件依序' }),
          '前往存查確認頁，自動檢查文號與四個必填檔號欄位皆已填妥才按確定存檔；若任一欄空白或異常會立即暫停。',
        ]),
        domEl(doc, 'div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;' }, [
          domEl(doc, 'input', {
            type: 'search',
            id: 'gw-bm-search',
            placeholder: '🔍 篩選文號、主旨、機關或批核意見…',
            'aria-label': '篩選待結案清單',
            style: 'flex:1;min-width:160px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-size:13px;',
          }),
          domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-all', text: '全選（可見）' }),
          domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-only-ok', disabled: true, text: '只勾「如擬」' }),
          domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-none', text: '取消全選' }),
        ]),
        domEl(doc, 'div', { id: 'gw-bm-progress', style: 'font-size:12.5px;color:#475569;margin-bottom:8px;', text: `讀取批核意見中（0/${cands.length}）…` }),
        listEl,
      ]),
      domEl(doc, 'div', { class: 'gw-modal-f' }, [
        domEl(doc, 'span', { id: 'gw-bm-count', style: 'margin-right:auto;font-size:13px;color:#475569;', text: `已選 0 / ${cands.length} 件` }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn', id: 'gw-bm-cancel', text: '取消' }),
        domEl(doc, 'button', { type: 'button', class: 'gw-mbtn pri', id: 'gw-bm-go', disabled: true, text: '開始逐件存查' }),
      ]),
    ]);
    back.appendChild(modal);
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    let closed = false;
    const ac = typeof AbortController === 'function' ? new AbortController() : { signal: undefined, abort() {} };
    let releaseFocus = () => {};
    const close = () => { closed = true; ac.abort(); releaseFocus(); back.remove(); };
    const go = back.querySelector('#gw-bm-go');
    const count = back.querySelector('#gw-bm-count');
    const progressEl = back.querySelector('#gw-bm-progress');
    const onlyOkBtn = back.querySelector('#gw-bm-only-ok');
    const boxes = [...back.querySelectorAll('#gw-bm-list input[type=checkbox]')];
    const searchIn = back.querySelector('#gw-bm-search');
    const refresh = () => {
      const n = boxes.filter((x) => x.checked).length;
      const vis = boxes.filter((x) => { const r = x.closest('.gw-batch-row'); return !r || r.style.display !== 'none'; }).length;
      const visNote = vis < cands.length ? `（篩選顯示 ${vis} 件）` : '';
      count.textContent = `已選 ${n} / ${cands.length} 件${visNote}`;
      go.disabled = n === 0;
    };
    const applyFilter = () => {
      const q = (searchIn.value || '').trim().toLowerCase();
      back.querySelectorAll('#gw-bm-list .gw-batch-row').forEach((row) => {
        row.style.display = (!q || (row.dataset.hay || '').includes(q)) ? '' : 'none';
      });
      refresh();
    };
    searchIn.addEventListener('input', applyFilter);
    boxes.forEach((cb) => cb.addEventListener('change', refresh));
    back.querySelector('#gw-bm-all').addEventListener('click', () => {
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (!row || row.style.display !== 'none') cb.checked = true;
      });
      refresh();
    });
    onlyOkBtn.addEventListener('click', () => {
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (!row || row.style.display !== 'none') cb.checked = cb.dataset.ok === '1';
      });
      refresh();
    });
    back.querySelector('#gw-bm-none').addEventListener('click', () => {
      boxes.forEach((cb) => { cb.checked = false; });
      refresh();
    });
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.querySelector('#gw-bm-cancel').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    go.addEventListener('click', async () => {
      const queue = boxes.filter((cb) => cb.checked).map((cb) => {
        const c = cands[Number(cb.dataset.i)];
        return {
          id: c.obj.id,
          docNo: c.docNo,
          subject: c.subject,
          doDeptno: (c.obj && c.obj.doDeptno) || '',
          preFlowCount: Number(c.preFlowCount) || 0,
          preLastAction: c.preLastAction || '',
        };
      });
      if (!queue.length) return;
      close();
      await chrome.storage.local.set({
        [KCG_CLOSE_BATCH_KEY]: { active: true, paused: false, pausedByUser: false, ownerId: getKcgTabOwnerId(), rev: 1, queue, done: [], skipped: [], current: '', submitted: '', reason: '', ts: Date.now(), stepTs: 0 },
      });
      tickKcgCloseBatch(doc, savedHelpers);
    });
    doc.body.appendChild(back);
    if (savedHelpers.trapFocus) releaseFocus = savedHelpers.trapFocus(back, doc.querySelector('.gw-btn.batch-archive'));

    // 依序背景讀取每件批核意見（關窗即中止）
    (async () => {
      let hasOk = false;
      for (let i = 0; i < cands.length; i++) {
        if (closed) break;
        const c = cands[i];
        const pill = back.querySelector(`[data-pill="${i}"]`);
        const dmEl = back.querySelector(`[data-dm="${i}"]`);
        const cb = boxes[i];
        const row = cb && cb.closest('.gw-batch-row');
        if (progressEl) progressEl.textContent = `讀取批核意見中（${i + 1}/${cands.length}）…`;
        try {
          const info = await fetchKcgApprovalInfo(c.obj, doc, { ownerName: c.ownerName }, ac.signal);
          if (closed) break;
          c.preFlowCount = Array.isArray(info.flows) ? info.flows.length : 0;
          c.preLastAction = (info.flows && info.flows.length)
            ? String((info.flows[info.flows.length - 1] && info.flows[info.flows.length - 1].actionName) || '')
            : '';
          if (pill) {
            pill.className = `gw-note-pill ${info.badge.cls}`;
            pill.textContent = info.badge.label;
          }
          // 含「未補簽」警示的公文絕不被「只勾如擬」自動選取
          const isSafeOk = !!(info.badge.isOk && !c.warn);
          if (cb) cb.dataset.ok = isSafeOk ? '1' : '0';
          if (isSafeOk) {
            hasOk = true;
            onlyOkBtn.disabled = false;
          }
          const dm = info.decisionMeta;
          if (dm && dmEl) {
            const txt = [dm.actionName, [dm.procDate, dm.procTime].filter(Boolean).join(' '), dm.remark].filter(Boolean).join('｜');
            if (txt) {
              dmEl.textContent = txt;
              dmEl.style.display = '';
            }
          }
          if (row) {
            const extra = [info.badge.label, ...(info.opinions || []), dm && dm.remark].filter(Boolean).join(' ').toLowerCase();
            row.dataset.hay = `${row.dataset.hay || ''} ${extra}`;
            if ((searchIn.value || '').trim()) applyFilter();
          }
        } catch (err) {
          if (closed) break;
          if (pill) {
            pill.className = 'gw-note-pill none';
            pill.textContent = '讀取批核失敗';
          }
        }
      }
      if (!closed) {
        if (!hasOk) onlyOkBtn.disabled = true;
        if (progressEl) progressEl.textContent = `已完成讀取（${cands.length}/${cands.length} 件），請核對後勾選。`;
      }
    })();
  }

  async function handleKcgCloseConfirmPage(doc) {
    if (!/AOSDA062F_s18\.jsp/i.test(location.pathname || '')) return;
    let st = null;
    try {
      const r = await chrome.storage.local.get(KCG_CLOSE_BATCH_KEY);
      st = r && r[KCG_CLOSE_BATCH_KEY];
    } catch (e) { return; }
    if (!st || !st.active || st.paused || !st.current) return;
    if (st.ownerId && st.ownerId !== getKcgTabOwnerId()) return;
    if (st.submitted && st.submitted === st.current) return;
    if (Date.now() - (st.ts || 0) > KCG_CLOSE_MAX_AGE) return;

    const pauseWithWarn = async (reason) => {
      st.paused = true;
      st.reason = reason;
      st.rev = (Number(st.rev) || 0) + 1;
      st.ts = Date.now();
      try { await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st }); } catch (e) { /* ignore */ }
      if (doc.getElementById('gw-kcg-close-warn')) return;
      const bar = doc.createElement('div');
      bar.id = 'gw-kcg-close-warn';
      bar.className = 'gw-kcg-close-warn';
      bar.setAttribute('role', 'alert');
      bar.textContent = `⏸ 批次存查已暫停：${reason}。請確認欄位後手動按「確定存檔」，或返回待結案清單繼續。`;
      const target = doc.querySelector('main') || doc.body;
      if (target) target.insertBefore(bar, target.firstChild);
    };

    // 確認頁太晚才出現（例如中途離開、之後自己點開）：不再自動按「確定存檔」
    if (Date.now() - Number(st.stepTs || 0) > KCG_CLOSE_STEP_TIMEOUT) {
      await pauseWithWarn(`文號 ${st.current} 等待存查確認頁逾時`);
      return;
    }
    if (!pageHasDocNo(doc, st.current)) {
      await pauseWithWarn(`此確認頁文號與批次目標 ${st.current} 不符`);
      return;
    }
    const headItem = Array.isArray(st.queue) && st.queue.find((q) => q && q.docNo === st.current);
    const expectedId = headItem ? String(headItem.id || '').trim() : '';
    if (expectedId) {
      const idVals = [...doc.querySelectorAll('input[name="ids"], input[name="gbDocFlowId"], input[name="id"]')]
        .map((i) => String(i.value || '').trim())
        .filter(Boolean);
      if (idVals.length && !idVals.includes(expectedId)) {
        await pauseWithWarn(`此確認頁序號與批次目標 ${st.current} 不符`);
        return;
      }
    }
    const reqFields = [
      { sel: 'input[name="q_fsYear"]', label: '年度' },
      { sel: 'select[name="q_fsKindno"]', label: '分類號' },
      { sel: 'select[name="q_caseno"]', label: '案次號' },
      { sel: 'input[name="q_fsYrlimit"]', label: '保存年限' },
    ];
    // 「請選擇」「-1」「0」這類預設選項不算填好（正式系統的實際值格式未核對，不另外猜格式）
    const findMissingField = () => reqFields.find((f) => {
      const el = doc.querySelector(f.sel);
      const v = el ? String(el.value || '').trim() : '';
      if (!v || /^(?:-1|0|null|undefined)$/i.test(v)) return true;
      if (el.tagName === 'SELECT') {
        const opt = el.options && el.options[el.selectedIndex];
        if (!opt || /請選擇|--/.test(String(opt.textContent || ''))) return true;
      }
      return false;
    });
    let missing = findMissingField();
    if (missing) {
      const win = doc.defaultView || window;
      const deadline = Date.now() + 1500;
      while (missing && Date.now() < deadline) {
        await new Promise((r) => win.setTimeout(r, 150));
        missing = findMissingField();
      }
    }
    if (missing) {
      await pauseWithWarn(`文號 ${st.current} 的必填欄位「${missing.label}」空白或還是預設值（請選擇）`);
      return;
    }
    const submitBtn = doc.getElementById('updateSubmit');
    if (!submitBtn) {
      await pauseWithWarn(`找不到文號 ${st.current} 的「確定存檔」按鈕`);
      return;
    }
    st.submitted = st.current;
    st.stepTs = Date.now();
    st.ts = Date.now();
    try { await chrome.storage.local.set({ [KCG_CLOSE_BATCH_KEY]: st }); } catch (e) { /* ignore */ }
    submitBtn.click();
  }

  // ---------- 高雄市「承辦中」與「陳核／受會」清單：✍ 一鍵簽辦／主管核稿會辦 ＋ 會辦流程清單提示 ----------
  const KCG_DIRECTOR_TPLS = [
    { label: '如擬', text: '如擬。', level: '' },
    { label: '陳 鈞長 核示', text: '陳 鈞長 核示。', level: '' },
  ];
  const KCG_EVENT_KW = /活動|研習|會議|課程|說明會|講座|工作坊|研討會|論壇|營隊|典禮|比賽|競賽|座談|觀摩|培訓|訓練|發表|分享|交流|參訪|說明|大會|年會/;

  function isKcgReviewEligibleTpl(t) {
    if (!t || !t.label) return false;
    if (/\{[^}]+\}/.test(String(t.text || ''))) return false;
    if (Array.isArray(t.coUnits) && t.coUnits.some((x) => x && String(x.unit || '').trim())) return false;
    if (String(t.coUnit || '').trim()) return false;
    return true;
  }

  // 今天的民國日期，寫法和原專案相同：{今日}（115年12月26日）、{今日斜線}（115/12/26）、{民國年}（115）
  function kcgFillDates(text, now) {
    const s = String(text || '');
    if (!/\{(?:今日|今日斜線|民國年)\}/.test(s)) return s;
    const dt = now && typeof now.getFullYear === 'function' ? now : new Date();
    const rocY = String(dt.getFullYear() - 1911);
    const m = dt.getMonth() + 1;
    const d = dt.getDate();
    return s
      .replace(/\{今日\}/g, `${rocY}年${m}月${d}日`)
      .replace(/\{今日斜線\}/g, `${rocY}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`)
      .replace(/\{民國年\}/g, rocY);
  }

  function resolveKcgTemplateText(rawText, subject) {
    let text = kcgFillDates(rawText);
    if (!/\{[^}]+\}/.test(text)) return { text, hasUnresolved: false };
    const subj = String(subject || '').replace(/[ \t　]+/g, '');
    let actName = (subj.match(/[「『]([^「」『』]+)[」』]/) || [])[1] || '';
    if (!actName && subj) {
      const m = subj.match(/(?:辦理|舉辦|召開|主辦)(?:之|的)?(.+?)(?:一案|乙案|事宜|，|。|$)/);
      const cand = m ? m[1] : subj.replace(/^(?:轉知|檢送|函轉|檢附|有關|關於|惠請|敬請|請|為)+/, '').split(/一案|乙案|事宜|，|。/)[0];
      if (cand && cand.length <= 50 && KCG_EVENT_KW.test(cand)) actName = cand.replace(/[，,。]$/, '');
    }
    const timeMatch = subj.match(/(\d{2,3}年\d{1,2}月\d{1,2}日(?:\s*[（(][^）)]{1,4}[）)])?(?:\s*(?:上午|下午|中午|晚上)?\d{1,2}[時:點](?:\d{1,2}分?)?(?:起?(?:至|到|~|～|-|—|–)(?:上午|下午|中午|晚上)?\d{1,2}[時:點](?:\d{1,2}分?)?止?)?)?)/)
      || subj.match(/((?:\d{2,3}\/)?\d{1,2}\/\d{1,2}(?:\s*[（(][一二三四五六日][）)])?(?:\s*\d{1,2}:\d{2}(?:[–—\-~～至到]+\d{1,2}:\d{2})?)?)/);
    const actTime = timeMatch ? timeMatch[1].replace(/\(/g, '（').replace(/\)/g, '）') : '';
    if (actName) text = text.replace(/\{活動\}/g, actName);
    if (actTime) {
      text = text.replace(/\{時間\}/g, actTime);
    } else {
      text = text.replace(/[，,；;][^，,；;。\n]*\{時間\}/g, '')
        .replace(/^((?:\d+[.、]|[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）)?)[^，,；;。\n]*\{時間\}[，,；;]?/gm, '$1');
    }
    const hasUnresolved = /\{[^}]+\}/.test(text);
    return { text, hasUnresolved };
  }

  function isKcgReviewList(doc) {
    const id = new URLSearchParams(location.search || '').get('id') || '';
    if (id === '1452' || findKcgCloseSubmitBtn(doc)) return false;
    if (id === '1453' || id === '1456') return true;
    if (id === '1442' || id === '1459' || id === '1439') return false;
    if (findKcgArchiveSubmitBtn(doc)) return false;
    const btns = [...doc.querySelectorAll('button, input[type="button"], input[type="submit"]')];
    if (btns.some((el) => /subFolderId["']?\s*:\s*["']?02["']?/.test(el.getAttribute('onclick') || ''))) return false;
    if (btns.some((el) => /^(決行|會畢|核稿)$/.test((el.textContent || el.value || '').trim()))) return true;
    return [...doc.querySelectorAll('td[data-th="狀態"]')].some((td) => /陳核|受會|核稿|會辦/.test(td.textContent || ''));
  }

  function isKcgSignList(doc) {
    const id = new URLSearchParams(location.search || '').get('id') || '';
    if (id === '1452' || findKcgCloseSubmitBtn(doc)) return false;
    if (isKcgReviewList(doc) || findKcgArchiveSubmitBtn(doc)) return false;
    if (id === '1442') return true;
    return [...doc.querySelectorAll('button, input[type="button"], input[type="submit"]')].some((el) => {
      const oc = el.getAttribute('onclick') || '';
      const label = (el.textContent || el.value || '').trim();
      return /subFolderId["']?\s*:\s*["']?02["']?|subActionName["']?\s*:\s*["']?開啟公文|AOSDA062F_s08/.test(oc) || label === '開啟公文' || label === '送陳/會';
    });
  }

  function addKcgSignButton(doc, wrap, tr, isReview, openSignMenu) {
    if (wrap.querySelector('.gw-btn.sign') || !tr.querySelector('#mainSpan')) return;
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn sign' + (isReview ? ' review' : '');
    b.textContent = isReview ? '✍ 核稿／會辦' : '✍ 簽辦';
    b.title = isReview
      ? '核稿／會辦：陳核、受會案件都能用。只填入右上角「我的意見」，絕不修改組長擬辦，也絕不自動按「決行」'
      : '選擬辦範本與檔號，自動開啟高雄公文編輯器填入（可選自動進送陳/會，絕不自動送出）';
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) b.addEventListener(ev, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openSignMenu(doc, b, tr, isReview); });
    wrap.insertBefore(b, wrap.querySelector('.gw-msg'));
  }

  const KCG_ROUTING_LEVEL_MAP = {
    '第一層決行': { val: '-1', textRe: /一層|第一層/ },
    '第二層決行': { val: '-2', textRe: /二層|第二層/ },
    '第三層決行': { val: '-3', textRe: /三層|第三層/ },
    '第四層決行': { val: '-4', textRe: /四層|第四層/ },
  };

  // 依範本的會辦對象自動排「流程變更」：開視窗 → 請 kcg-flow-main.js（MAIN）用公文系統自己的函式加會辦關卡
  // （一位用順會、兩位以上用分會；第一層決行再接校長陳核）→ 按「儲存」。
  // 「儲存」只把流程寫回本頁（workFlowXml）並關閉視窗，不會送出；最後的「送出」永遠留給使用者。
  const kcgSleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function kcgWaitFor(fn, timeout = 8000, step = 150) {
    const end = Date.now() + timeout;
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await kcgSleep(step);
    }
  }
  function kcgFlowXml(doc) {
    const inp = doc.querySelector('input[name="workFlowXml"]');
    return inp ? String(inp.value || '') : '';
  }
  function kcgAskFlowBuild(coUnits, addPrincipal, coMethod, timeoutMs = 20000) {
    const jobId = 'flow_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return new Promise((resolve) => {
      const off = () => { clearTimeout(timer); window.removeEventListener('message', on); };
      const timer = setTimeout(() => { off(); resolve({ ok: false, msg: '「流程變更」視窗沒有回應' }); }, timeoutMs);
      function on(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GW_KCG_FLOW_BUILT' || e.data.jobId !== jobId) return;
        off();
        resolve(e.data);
      }
      window.addEventListener('message', on);
      window.postMessage({ type: 'GW_KCG_FLOW_BUILD', jobId, coUnits, addPrincipal: !!addPrincipal, coMethod: coMethod === '1' ? '1' : '2' }, location.origin);
    });
  }
  async function applyKcgAutoRoute(doc, coList, addPrincipal, coMethod) {
    const openBtn = doc.getElementById('doOpenWorkFlow');
    if (!openBtn) return { ok: false, msg: '找不到「流程變更」按鈕' };
    openBtn.click();
    const body = await kcgWaitFor(() => {
      const b = doc.getElementById('workflow-body');
      return b && b.querySelector('button[name="doCommit"]') ? b : null;
    }, 10000);
    const closeWin = () => {
      const x = doc.querySelector('#workflowWindow .btn-close');
      if (x) x.click();
    };
    if (!body) return { ok: false, msg: '「流程變更」視窗沒有開啟' };
    const res = await kcgAskFlowBuild(coList.map((c) => ({ unit: String(c.unit || '').trim(), parent: String(c.parent || '').trim() })), addPrincipal, coMethod);
    if (!res || !res.ok) {
      closeWin();
      return { ok: false, msg: `沒辦法自動排會辦流程（${(res && res.msg) || '未知原因'}），流程維持原樣` };
    }
    const jobNos = Array.isArray(res.jobNos) ? res.jobNos : [];
    // 自動改變（沒有人事室改會總務處）與沒加入的對象，都要使用者自行核對
    const warns = [
      ...(Array.isArray(res.notes) ? res.notes : []),
      ...(Array.isArray(res.skipped) ? res.skipped.map((x) => `${x}，沒有加入，請自行到「流程變更」加入`) : []),
    ];
    if (!jobNos.length) {
      closeWin();
      // 找得到的對象都已經在流程裡，但仍可能有找不到、沒加入的：一樣列出來請使用者核對
      return { ok: true, warns, msg: '流程裡已經有這些會辦對象' };
    }
    const commit = body.querySelector('button[name="doCommit"]');
    if (!commit || !commit.isConnected) {
      closeWin();
      return { ok: false, msg: '找不到「流程變更」視窗的「儲存」按鈕' };
    }
    commit.click();
    const closed = await kcgWaitFor(() => {
      const win = doc.getElementById('workflowWindow');
      return !win || !win.isConnected || win.style.display === 'none' ? true : null;
    }, 5000);
    const after = kcgFlowXml(doc);
    if (!closed || !jobNos.every((no) => after.includes(`"${no}"`))) {
      return { ok: false, msg: '按「儲存」時公文系統跳出提示，請看畫面訊息後自行調整流程' };
    }
    const names = (res.added || []).filter(Boolean).join('、');
    // 跟 kcg-flow-main.js 同一個基準：實際加入的方式（併進既有分會時只加一位也是分會）
    const how = res.method === '2' ? '分會' : ((res.added || []).length >= 2 ? '順會' : '');
    const tail = res.principal ? `，最後陳${res.principal}` : '';
    return { ok: true, warns, msg: `已自動排好會辦流程：${names}${how ? `（${how}）` : ''}${tail}` };
  }

  function handleKcgRoutingPage(doc) {
    if (!/AOSDA062F_s08\.jsp/i.test(location.pathname || '')) return;
    try {
      chrome.storage.local.get('kcgRoutingHint', async (r) => {
        const hint = r && r.kcgRoutingHint;
        if (!hint) return;
        if (!hint.ts || Date.now() - hint.ts > 3 * 60 * 1000 || !hint.docNo) {
          chrome.storage.local.remove('kcgRoutingHint').catch(() => {});
          return;
        }
        if (!pageHasDocNo(doc, hint.docNo)) return;
        chrome.storage.local.remove('kcgRoutingHint').catch(() => {});
        const sel = doc.querySelector('select[name="oddf09Id"]');
        const spec = KCG_ROUTING_LEVEL_MAP[hint.level];
        let levelChanged = false;
        const xmlBefore = kcgFlowXml(doc);
        if (sel && spec) {
          const opt = [...(sel.options || [])].find((o) => o.value === spec.val || spec.textRe.test((o.textContent || '').trim()));
          if (opt && sel.value !== opt.value) {
            sel.value = opt.value;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            levelChanged = true;
          }
        }
        if (doc.getElementById('gw-kcg-routing-banner')) return;
        const coList = Array.isArray(hint.coUnits) ? hint.coUnits.filter((x) => x && String(x.unit || '').trim()) : [];
        let flow = null;
        if (coList.length && hint.mode !== 'review' && doc.getElementById('doOpenWorkFlow')) {
          // 換決行層級會讓公文系統重載預設流程：等它換好再排會辦，免得被蓋掉
          if (levelChanged) {
            await kcgWaitFor(() => kcgFlowXml(doc) !== xmlBefore, 2500);
            await kcgSleep(300);
          }
          flow = await applyKcgAutoRoute(doc, coList, hint.level === '第一層決行', hint.coMethod);
        }
        const bar = doc.createElement('div');
        bar.id = 'gw-kcg-routing-banner';
        bar.className = 'gw-odis-guide';
        bar.setAttribute('role', 'status');
        const detail = [hint.level, hint.fileClass ? `檔號 ${hint.fileClass}` : ''].filter(Boolean).join('、');
        const strong = doc.createElement('b');
        strong.textContent = `✓ 已自動填好擬辦「${hint.label || '範本'}」${detail ? `（${detail}）` : ''}並進入會辦流程清單！`;
        const span = doc.createElement('span');
        span.textContent = ' 請核對流程（可點「流程變更」調整）後，親自按下「送出」。';
        bar.append(strong, span);
        const redBox = 'width:100%;margin-top:4px;padding:4px 8px;background:#fef2f2;border:2px solid #ef4444;border-radius:6px;color:#991b1b;font-weight:700;';
        if (flow) {
          const fl = doc.createElement('div');
          fl.style.cssText = flow.ok
            ? 'width:100%;margin-top:4px;padding:4px 8px;background:#ecfdf5;border:1px solid #10b981;border-radius:6px;color:#065f46;font-weight:700;'
            : redBox;
          fl.textContent = flow.ok ? `✓ ${flow.msg}，請核對下方流程後再按「送出」` : `⚠ ${flow.msg}`;
          bar.appendChild(fl);
          for (const wmsg of (flow.ok && flow.warns) || []) {
            const wl = doc.createElement('div');
            wl.className = 'gw-kcg-flow-warn';
            wl.style.cssText = redBox;
            wl.textContent = `⚠ 請自行核對：${wmsg}`;
            bar.appendChild(wl);
          }
        }
        if (coList.length && !(flow && flow.ok)) {
          const coNames = coList.map((x) => (x.parent ? `${x.unit}（${x.parent}）` : x.unit)).join('、');
          const coWarn = doc.createElement('div');
          coWarn.style.cssText = 'width:100%;margin-top:4px;padding:4px 8px;background:#fef2f2;border:1px solid #ef4444;border-radius:6px;color:#991b1b;font-weight:700;';
          coWarn.textContent = `⚠ 會辦提醒：請點「流程變更」加入會辦對象（${coNames}）後再按「送出」！`;
          bar.appendChild(coWarn);
        }
        const target = doc.querySelector('main') || doc.body;
        if (target) target.insertBefore(bar, target.firstChild);
      });
    } catch (e) { /* ignore */ }
  }

  function placeKcgBatchBtn(doc, helpers) {
    if (helpers) savedHelpers = helpers;
    const kcgClose = isKcgCloseList(doc);
    if (!kcgClose && !findKcgArchiveSubmitBtn(doc)) return true;
    const cands = kcgClose
      ? getKcgCloseCandidates(doc, savedHelpers.cleanCellText)
      : getKcgArchiveCandidates(doc, savedHelpers.cleanCellText);
    let btn = doc.querySelector('.gw-btn.batch-archive');
    if (!cands.length || (globalThis.GW_UI_BUTTONS && globalThis.GW_UI_BUTTONS.archive === false)) {
      if (btn) btn.remove();
      return true;
    }
    const anchor = doc.querySelector('.gw-opt-btn') || doc.querySelector('.gw-toggle');
    if (!anchor) return true;
    if (!btn) {
      btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'gw-btn batch-archive';
      btn.title = kcgClose
        ? '讀取主管批核意見並核對勾選，逐件依序執行存查（預設全不勾選）'
        : '一次核對並批次歸檔本頁勾選的待歸檔公文';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) btn.addEventListener(ev, (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (kcgClose) openKcgBatchCloseModal(doc, savedHelpers);
        else openKcgBatchArchiveModal(doc, savedHelpers);
      });
      anchor.insertAdjacentElement('afterend', btn);
    }
    btn.textContent = kcgClose ? `🗄 批次存查 (${cands.length})` : `🗄 批次歸檔 (${cands.length})`;
    return true;
  }

  // ---------- 清單頁的高雄版說明文字：共用 odis.js 的桃園字樣，在畫面出現時換成高雄版（不改共用檔） ----------
  const KCG_REPO_URL = 'https://github.com/sj115566/tw-school-gongwen-autofill';
  function localizeKcgListUi(doc) {
    const fix = (root) => {
      if (!root || !root.querySelectorAll) return;
      root.querySelectorAll('.gw-og-chip').forEach((c) => {
        if (c.textContent === '✍ 簽辦（一鍵填便簽）') c.textContent = '✍ 簽辦（一鍵填擬辦）';
        else if (c.textContent === '🗄 歸檔（決行存查一鍵送出）') c.textContent = '🗄 存查／歸檔（逐件核對）';
      });
      root.querySelectorAll('a.gw-og-btn[href*="cagoooo.github.io/Akai/wish"]').forEach((a) => {
        a.href = KCG_REPO_URL + '/issues';
        a.textContent = '💬 問題回報';
      });
      root.querySelectorAll('#gw-em-to').forEach((i) => { if (/tyc\.edu\.tw/.test(i.placeholder)) i.placeholder = '例：a@example.kh.edu.tw, b@example.kh.edu.tw'; });
      root.querySelectorAll('#gw-em-a11y').forEach((b) => { if (/XOOPS/.test(b.title)) b.title = '複製符合 AA/AAA 無障礙規範的 HTML 原始碼，可貼到其他校網公告'; });
      root.querySelectorAll('.gw-sm-setup small').forEach((sm) => {
        if (sm.textContent.includes('（遇 306 未立案點這裡改）')) sm.textContent = sm.textContent.replace('（遇 306 未立案點這裡改）', '');
      });
      root.querySelectorAll('.gw-btn.sign:not(.review)').forEach((b) => {
        if (/填好便簽/.test(b.title)) b.title = '選簽辦範本，自動打開公文編輯器並填好擬辦、決行層級與檔號；送出由您自己按';
      });
      root.querySelectorAll('#gw-odis-updated span').forEach((sp) => {
        if (/近期亮點/.test(sp.textContent) && !sp.dataset.kcg) {
          sp.dataset.kcg = '1';
          sp.textContent = '近期亮點：多層次擬辦、送陳/會自動排會辦、待結案「👁 批核」與批次存查、SWeb 送校網。';
        }
      });
    };
    fix(doc);
    try {
      new MutationObserver((muts) => {
        for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) fix(n.parentNode || n);
      }).observe(doc.documentElement, { childList: true, subtree: true });
    } catch (e) { /* ignore */ }
  }

  root.GW_ODIS_ADAPTER = {
    id: 'kcg',
    extraCss: `
      .gw-btn.kcg-note-btn { background: #fff; color: #1d4ed8; border-color: #1d4ed8; }
      .gw-btn.kcg-note-btn:hover { background: #eff6ff; }
      /* 單列快捷按鈕預設掛在主旨摘要正下方：放寬寬度讓 4～5 顆按鈕寬敞單排展開（小視窗自然折行），
         上方留清楚間距與細虛線分隔，降低誤點上方 #mainSpan 直接開啟公文的風險 */
      td[data-th="主旨摘要"] > .gw-btns {
        display: flex; flex-wrap: wrap; align-items: center; gap: 4px; white-space: normal;
        max-width: none; width: 100%; box-sizing: border-box; cursor: default;
        margin-top: 8px; padding-top: 6px; border-top: 1px dashed rgba(148, 163, 184, .55); }
      /* 退回掛在公文文號欄時仍維持 200px 寬度與換行，避免擠到主旨欄 */
      td[data-th="公文文號"] > .gw-btns {
        display: flex; flex-wrap: wrap; white-space: normal; max-width: 200px; margin-top: 4px; cursor: default; }
      .gw-batch-tip { margin: 0 0 10px; font-size: 13px; color: #334155; }
      .gw-batch-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
      .gw-batch-search { flex: 1; min-width: 160px; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; }
      .gw-kcg-close-warn { margin: 0 0 10px; padding: 10px 14px; background: #fef3c7; border: 2px solid #d97706; border-radius: 8px;
        font: 13.5px/1.5 "Microsoft JhengHei", sans-serif; color: #78350f; text-align: left; }`,
    guideBtnPos: '每列主旨下方按鈕',
    postTitle: '取得本文與附件，打開高雄市 SWeb 校網管理系統並自動帶入新增公告',
    emailTitle: '純本機讀取本文與附件：複製無障礙校網 HTML、轉寄 Email、加入 Google 日曆',
    isAdapterGov: (gov) => gov === '__KCG__',
    downloadFiles: downloadKcgFiles,
    rowMeta: kcgRowMeta,
    findDueCell: (tr) => tr.querySelector('td[data-th="限辦日期"]'),
    placeBatchBtn: placeKcgBatchBtn,
    getSignMenuSpec: ({ doc, tr, meta, docNo, isReview, baseT, mine, defaultReviewT, C, isCtxInvalid, showReloadCard, closeSignMenu }) => {
      const kcgReviewMode = !!isReview;
      let templates;
      if (kcgReviewMode && mine) {
        // 設定過「我的會辦／核稿意見」：只顯示那一區（會辦、核稿兩組）
        templates = [...mine.co, ...mine.check];
      } else if (kcgReviewMode) {
        const seen = new Set();
        templates = [];
        for (const t of [...KCG_DIRECTOR_TPLS, ...defaultReviewT, ...baseT.filter(isKcgReviewEligibleTpl)]) {
          if (!t || !t.label || seen.has(t.label)) continue;
          seen.add(t.label);
          templates.push(t);
        }
      } else {
        templates = baseT;
      }
      return {
        templates,
        ready: kcgReviewMode || (!!globalThis.GW_CONFIGURED && baseT.length && C.length),
        headerText: kcgReviewMode ? '核稿／會辦意見（只填「我的意見」）' : '簽辦（自動填擬辦）',
        autoText: kcgReviewMode
          ? '只會打開公文、填入「我的意見」：看完擬辦後，陳核案件請自己按「送陳/會」、受會案件請自己按「會畢」'
          : '填好後自動按「送陳/會」（停在流程頁由您確認送出）',
        // 核稿／會辦從清單選意見時還沒看過承辦人的擬辦：一律只填意見、不自動按任何送出鍵
        hideAutoSend: kcgReviewMode,
        hideClassRadios: kcgReviewMode,
        itemSubText: (t, coTag) => {
          if (kcgReviewMode) return '我的意見';
          const co = coTag(t);
          return co ? `${t.level}${co}（自動送陳/會時會排好流程，請核對）` : `${t.level}`;
        },
        onPick: async ({ t, c, autoSend, btn }) => {
          const opener = tr.querySelector('#mainSpan') || tr.querySelector('#mainSpan p');
          if (!opener) { btn.textContent = '找不到這列的開啟公文連結'; return; }
          const coUnits = Array.isArray(t.coUnits) ? t.coUnits : (t.coUnit ? [{ unit: t.coUnit, parent: t.coUnitParent || '' }] : []);
          const resolved = kcgReviewMode ? { text: kcgFillDates(t.text), hasUnresolved: false } : resolveKcgTemplateText(t.text, (meta && meta.subject) || '');
          const finalAutoSend = kcgReviewMode || resolved.hasUnresolved ? false : autoSend;
          const pending = kcgReviewMode
            ? { docNo, ts: Date.now(), label: t.label, text: kcgFillDates(t.text), reviewKind: t.kind || '', autoSend: finalAutoSend, source: 'kcg', mode: 'review' }
            : { docNo, ts: Date.now(), label: t.label, text: resolved.text, rawText: t.text, level: t.level, fileClass: c.cls, caseNo: c.caseNo || '1', coUnits, coMethod: t.coMethod === '1' ? '1' : '2', autoSend: finalAutoSend, wantAutoSend: !!autoSend, hasUnresolvedPlaceholder: resolved.hasUnresolved, source: 'kcg', mode: 'sign' };
          try {
            await chrome.storage.local.set(kcgReviewMode ? { pendingSign: pending } : { signAutoSend: autoSend, pendingSign: pending });
          } catch (err) {
            if (isCtxInvalid(err)) { showReloadCard(doc); closeSignMenu(); return; }
            btn.textContent = '擴充功能已更新，請重新整理公文系統'; return;
          }
          closeSignMenu();
          const msg = tr.querySelector('.gw-msg');
          if (msg) {
            if (kcgReviewMode) {
              msg.textContent = `✍ 開啟公文，於「我的意見」填入「${t.label}」（不會自動送出，看完擬辦後請自己按「送陳/會」或「會畢」）…`;
            } else if (resolved.hasUnresolved) {
              msg.textContent = `✍ 開啟公文編輯器，填入「${t.label}」（含未替換變數，已取消自動送陳/會，請手動補填）…`;
            } else {
              msg.textContent = `✍ 開啟公文編輯器，填入「${t.label}」${finalAutoSend ? '並進送陳/會' : ''}…`;
            }
          }
          opener.click();
        },
      };
    },
    decorateList: (doc, helpers) => {
      savedHelpers = helpers;
      const kcgArchive = !!findKcgArchiveSubmitBtn(doc);
      const kcgClose = isKcgCloseList(doc);
      const kcgReview = !kcgClose && isKcgReviewList(doc);
      const kcgSign = !kcgClose && !kcgReview && isKcgSignList(doc);
      const inputs = [...doc.querySelectorAll('input[name="gbDocflowObj"]')];
      for (const inp of inputs) {
        const tr = inp.closest('tr');
        if (!tr) continue;
        const obj = parseKcgRowObj(tr);
        if (!tr.dataset.gwDone) {
          if (!obj || !obj.id) continue;
          tr.dataset.gwDone = '1';
          const hostCell = tr.querySelector('td[data-th="主旨摘要"]') || tr.querySelector('td[data-th="公文文號"]') || inp.closest('td');
          if (!hostCell) continue;
          const wrap = helpers.makeButtons(doc, async () => {
            const meta = helpers.rowMeta(tr);
            const items = await fetchKcgAttachments(obj);
            return { meta, gov: '__KCG__', items };
          });
          for (const ev of ['click', 'mousedown', 'mouseup', 'dblclick']) wrap.addEventListener(ev, (e) => e.stopPropagation());
          hostCell.appendChild(wrap);
        }
        const wrap = tr.querySelector('.gw-btns');
        if (kcgSign && wrap) addKcgSignButton(doc, wrap, tr, false, helpers.openSignMenu);
        if (kcgReview && wrap) addKcgSignButton(doc, wrap, tr, true, helpers.openSignMenu);
        if (kcgArchive && wrap) addKcgArchiveButton(doc, wrap, tr);
        if (kcgClose && wrap && obj) addKcgCloseButtons(doc, wrap, tr, obj, helpers);
      }
      helpers.markDueDates(doc);
      helpers.placeToggle(doc);
      helpers.placeBatchArchiveBtn(doc);
      helpers.placeOdisGuide(doc);
      if (kcgClose && inputs.length && !doc.getElementById('gw-kcg-close-bar')) tickKcgCloseBatch(doc, helpers);
    },
    onInit: (doc, helpers) => {
      savedHelpers = helpers;
      localizeKcgListUi(doc);
      try {
        chrome.storage.onChanged.addListener((ch, area) => {
          if (area === 'local' && ch[KCG_CLOSE_BATCH_KEY] && isKcgCloseList(doc)) {
            setTimeout(() => tickKcgCloseBatch(doc, savedHelpers), 250);
          }
        });
      } catch (e) { /* ignore */ }
      handleKcgRoutingPage(doc);
      handleKcgCloseConfirmPage(doc);
      const tryKcgCloseTick = () => { if (isKcgCloseList(doc)) tickKcgCloseBatch(doc, savedHelpers); };
      tryKcgCloseTick();
      window.addEventListener('pageshow', tryKcgCloseTick);
      window.addEventListener('load', tryKcgCloseTick, { once: true });
      doc.addEventListener('visibilitychange', () => { if (!doc.hidden) tryKcgCloseTick(); });
      setTimeout(tryKcgCloseTick, 450);
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
