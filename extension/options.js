/*
 * 我的設定（兩版共用）：職稱、檔號、擬辦範本 → chrome.storage.local.gwConfig
 * 還沒存過時顯示 edition.js 的預設（資訊組長版＝阿凱老師的範本與檔號；各處室版＝建議範本、空白檔號）
 * 公文系統（odis.js）、公文製作（edms.js）、校網面板（panel.js）都讀這份設定，存檔後立即生效。
 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const BASE_LEVELS = ['第一層決行', '第二層決行', '第三層決行'];
  const KEY = 'gwConfig';
  const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  // 不在擴充功能裡（本機預覽）時用 localStorage，方便測試版面
  const store = {
    async get() {
      try {
        if (hasChrome) return (await chrome.storage.local.get(KEY))[KEY] || null;
        return JSON.parse(localStorage.getItem(KEY) || 'null');
      } catch (e) { return null; }
    },
    async getAutoCreateUrl() {
      try {
        if (hasChrome) return (await chrome.storage.local.get('createUrl')).createUrl || '';
        return '';
      } catch (e) { return ''; }
    },
    async set(v) {
      if (hasChrome) return chrome.storage.local.set({ [KEY]: v });
      localStorage.setItem(KEY, JSON.stringify(v));
    },
  };
  const SUGGESTED = (globalThis.GW_SUGGESTED_TEMPLATES || []).map((t) => ({ ...t }));

  let cfg = null; // 畫面上的工作副本
  let autoCreateUrl = ''; // 曾開過支援的校網新增公告頁時自動記住的網址
  let schoolCaseStyle = null; // 從已辦公文自動偵測到的貴校案次號格式 { style, sample }
  let caseStyleDismissed = '';
  let lastSavedOffice = '';
  let lastSavedCreateUrl = '';
  let dirty = false;
  const ED = globalThis.GW_EDITION || {};
  const DEF = ED.defaults || {};
  let activeCountyCatalog = null;
  const getCatalog = (countyId) => {
    const map = globalThis.GW_COUNTY_CATALOGS || {};
    return countyId && map[countyId] ? map[countyId] : null;
  };
  const getLevels = () => (activeCountyCatalog && Array.isArray(activeCountyCatalog.decisionLevels) && activeCountyCatalog.decisionLevels.length)
    ? activeCountyCatalog.decisionLevels
    : BASE_LEVELS;
  const getDefaultCaseNo = () => (activeCountyCatalog && activeCountyCatalog.defaultCaseNo) || ED.defaultCaseNo || '01';
  const getOdisHomeUrl = () => (activeCountyCatalog && activeCountyCatalog.odisHomeUrl) || ED.odisHomeUrl || 'https://odis.tycg.gov.tw/';
  // 縣市目錄設了 coMethodChoice（高雄）時，範本可選 2 位以上會辦用分會或順會；桃園版不顯示、也不存這個欄位
  const coMethodChoice = () => !!(activeCountyCatalog && activeCountyCatalog.coMethodChoice);
  function normCoUnits(t) {
    if (t && Array.isArray(t.coUnits)) {
      return t.coUnits.map((x) => ({ unit: String(x && x.unit || '').trim(), parent: String(x && x.parent || '').trim() }));
    }
    const u = String(t && t.coUnit || '').trim();
    const p = String(t && t.coUnitParent || '').trim();
    return u ? [{ unit: u, parent: p }] : [];
  }
  function normTpl(t) {
    const coUnits = normCoUnits(t);
    const first = coUnits.find((x) => x.unit) || { unit: '', parent: '' };
    const levels = getLevels();
    return {
      label: String(t && t.label || ''),
      text: String(t && t.text || ''),
      level: levels.includes(t && t.level) ? t.level : '第二層決行',
      coUnits,
      coUnit: first.unit,
      coUnitParent: first.parent,
      ...(coMethodChoice() ? { coMethod: t && t.coMethod === '1' ? '1' : '2' } : {}),
    };
  }
  function coSummary(t) {
    const list = normCoUnits(t).filter((x) => x.unit);
    if (!list.length) return '';
    // 會辦對象是個人（有所屬單位）時只顯示單位，不顯示個人姓名
    const names = [...new Set(list.map((x) => x.parent || x.unit))];
    return '＋會辦' + names.join('、');
  }
  const DEF_UI_BTNS = { post: true, save: true, email: true, sign: true, archive: true };
  function normUiBtns(u) {
    const out = { ...DEF_UI_BTNS };
    if (u && typeof u === 'object') {
      for (const k of Object.keys(DEF_UI_BTNS)) if (typeof u[k] === 'boolean') out[k] = u[k];
    }
    return out;
  }
  function normEmailGroups(arr) {
    if (globalThis.GW_NORM_EMAIL_GROUPS) return globalThis.GW_NORM_EMAIL_GROUPS(arr);
    if (!Array.isArray(arr)) return [];
    return arr
      .map((g) => ({ name: String((g && g.name) || '').trim(), to: String((g && g.to) || '').trim() }))
      .filter((g) => g.name || g.to)
      .slice(0, 10);
  }
  function rawEmailGroups(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map((g) => ({ name: String((g && g.name) || ''), to: String((g && g.to) || '') })).slice(0, 10);
  }
  // 「我的會辦／核稿意見」：null 代表從沒設定過（紫色選單維持原樣，存別的設定也不會寫進去）
  const RV_GROUPS = [
    { key: 'co', name: '會辦意見', eg: '知悉', egText: '知悉，配合辦理' },
    { key: 'check', name: '核稿意見', eg: '如擬', egText: '如擬' },
  ];
  function rawReview(r) {
    if (!r || typeof r !== 'object') return null;
    const list = (a) => (Array.isArray(a) ? a : []).map((t) => ({
      label: String(t && t.label || ''), text: String(t && t.text || ''), level: getLevels().includes(t && t.level) ? t.level : '第二層決行',
    }));
    return { on: r.on === true, co: list(r.co), check: list(r.check) };
  }
  function cleanReview(r) {
    const v = rawReview(r);
    if (!v) return null;
    for (const g of RV_GROUPS) v[g.key] = v[g.key].map((t) => ({ ...t, label: t.label.trim(), text: t.text.replace(/\s+$/, '') })).filter((t) => t.label || t.text);
    return v;
  }
  const SAVE_FOLDER_FORMATS = ['docno_title', 'date_title', 'date_subject', 'date_docno_title'];
  function normSaveFolderFormat(v) {
    return SAVE_FOLDER_FORMATS.includes(v) ? v : 'docno_title';
  }
  const blank = () => ({
    version: 1, office: DEF.office || '', title: DEF.title || '', createUrl: DEF.createUrl || '',
    appendFileType: !!DEF.appendFileType, includeDocNoInMain: !!DEF.includeDocNoInMain,
    saveFolderFormat: normSaveFolderFormat(DEF.saveFolderFormat),
    allowDecisionSend: !!DEF.allowDecisionSend,
    uiButtons: normUiBtns(DEF.uiButtons),
    emailGroups: rawEmailGroups(DEF.emailGroups),
    classes: (DEF.classes && DEF.classes.length ? DEF.classes : [{ cls: '', name: '', caseNo: getDefaultCaseNo() }]).map((c) => ({ ...c })),
    templates: (DEF.templates || SUGGESTED).map((t) => normTpl(t)),
    reviewTemplates: null,
  });
  function shortSchoolUrl(u) {
    const raw = String(u || '').trim();
    if (!raw) return '';
    try {
      const s = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
      const p = new URL(s);
      const tilde = p.pathname.match(/^\/(~[^/]+)/);
      return `https://${p.host}${tilde ? '/' + tilde[1] : ''}`;
    } catch (e) { return raw; }
  }
  function getUrlDeptId(u) {
    try {
      const s = /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : 'https://' + String(u || '').trim();
      const d = (new URL(s).searchParams.get('department_id') || '').trim();
      return /^\d+$/.test(d) ? d : '';
    } catch (e) { return ''; }
  }
  function hasFullNewsParams(u) {
    try {
      const p = new URL(u);
      if (/\/nss\//i.test(p.pathname)) return true;
      const t = (p.searchParams.get('type') || '').toLowerCase();
      return /op=school_content_create/i.test(p.search) && !!p.searchParams.get('department_id') && !!p.searchParams.get('page_id') && (!t || t === 'news');
    } catch (e) { return false; }
  }
  function normalizeCreateUrl(u) {
    const raw = String(u || '').trim();
    if (!raw) return '';
    try {
      const s = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
      const p = new URL(s);
      if (p.protocol !== 'https:' && p.protocol !== 'http:') return null;
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.tyc\.edu\.tw$/i.test(p.hostname)) return null;
      const tilde = p.pathname.match(/^\/(~[^/]+)/);
      const prefix = tilde ? '/' + tilde[1] : '';
      const t = (p.searchParams.get('type') || '').toLowerCase();
      // NSS（New SiteServer）校網：公告頁網址原樣保留（例如 /nss/s/main/p/staff1）
      if (/\/nss\//i.test(p.pathname)) return `https://${p.host}${p.pathname}${p.search}`;
      if (/\/modules\/school\//i.test(p.pathname) && /op=school_content_create/i.test(p.search)) {
        if (!t || t === 'news') return `https://${p.host}${p.pathname}${p.search}`;
      } else if (/\/modules\/school\//i.test(p.pathname)) {
        const d = (p.searchParams.get('department_id') || '').trim();
        const pg = (p.searchParams.get('page_id') || '').trim();
        if (/^\d+$/.test(d) && (!t || t === 'news')) {
          const qp = new URLSearchParams();
          qp.set('op', 'school_content_create');
          qp.set('department_id', d);
          if (/^\d+$/.test(pg)) qp.set('page_id', pg);
          qp.set('type', 'news');
          return `https://${p.host}${p.pathname}?${qp.toString()}`;
        }
      }
      return `https://${p.host}${prefix}/modules/school/index.php?op=school_content_create&type=news`;
    } catch (e) { return null; }
  }
  // NSS 首頁（/nss、/nss/p/index、/nss/s/main/p/index）通常沒有「新增公告」，只提醒、不擋
  function isNssHome(u) {
    try { return /\/nss\/(?:(?:s\/[^/]+\/)?p\/index\/?)?$/i.test(new URL(u).pathname); } catch (e) { return false; }
  }
  function refreshCreateUrlHint() {
    const h = $('#create-url-hint');
    if (!h) return;
    const cur = String((cfg && cfg.createUrl) || '').trim();
    const norm = cur ? normalizeCreateUrl(cur) : '';
    const dept = norm ? getUrlDeptId(norm) : '';
    const fallback = autoCreateUrl || ED.defaultCreateUrl || '';
    if (cur && norm) {
      h.textContent = isNssHome(norm)
        ? '這是 NSS 校網的首頁，通常沒有「新增公告」。請打開處室公告頁，把整串網址貼過來（如 https://貴校網址/nss/s/main/p/staff1）'
        : /\/nss\//i.test(norm)
        ? `已指定 NSS 校網公告頁：${norm}（點下方「儲存並套用」生效，送校網將直接開啟此 NSS 公告頁）`
        : dept
        ? `已指定處室校網：${shortSchoolUrl(cur)}（處室編號 ${dept}，點下方「儲存並套用」生效，送校網將直接開啟此處室新增公告頁）`
        : `已指定校網：${shortSchoolUrl(cur)}（點下方「儲存並套用」生效，送校網時會依您的處室開啟新增公告頁）`;
    } else if (cur && !norm) {
      h.textContent = '請輸入桃園市學校的 *.tyc.edu.tw 網址（例如 https://www.ltes.tyc.edu.tw、處室公告頁或 NSS 公告頁網址），或先留空。';
    } else if (fallback) {
      h.textContent = `目前留空，按「📤 送校網」會使用${autoCreateUrl ? '上次自動記住的校網' : '本版預設校網'}：${shortSchoolUrl(fallback)}`;
    } else if (activeCountyCatalog && activeCountyCatalog.cmsUrlHint) {
      h.textContent = activeCountyCatalog.cmsUrlHint;
    } else {
      h.textContent = 'XOOPS 校網貼首頁就好（如 https://www.ltes.tyc.edu.tw）；NSS 校網（網址裡有 /nss/）請貼處室公告頁的整串網址（如 https://貴校網址/nss/s/main/p/staff1）。不確定是哪一種，先貼首頁再按下方按鈕，小幫手會幫您認；其他校網可留空，不影響簽辦、存檔與歸檔。';
    }
  }

  // ---------- 畫面 ----------
  function el(tag, attrs = {}, kids = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const c of [].concat(kids)) if (c != null) e.append(c);
    return e;
  }
  function field(label, input, small) {
    return el('label', { class: 'f' }, [label, small ? el('small', { text: small }) : null, input]);
  }
  function touch() { dirty = true; setMsg('有修改還沒儲存。', ''); refreshSide(); }

  // 縣市目錄設了 clsPickOnly（例如高雄：公文系統只接受分類表上的檔號）時，檔號改成只能從分類表選，避免打錯字；桃園版沒有縣市目錄，仍是輸入框
  const pickOnlyList = () => (activeCountyCatalog && activeCountyCatalog.clsPickOnly && Array.isArray(activeCountyCatalog.list) && activeCountyCatalog.list.length)
    ? activeCountyCatalog.list : null;
  const clsFieldOf = (row) => row && row.querySelector('select, input');
  function clsPicker(c, i, nameInput) {
    const list = pickOnlyList();
    const known = list.find((it) => it.cls === String(c.cls || '').trim());
    const sel = el('select', {
      'data-role': 'cls',
      'aria-label': `第 ${i + 1} 個檔號`,
      onchange: (e) => {
        const it = list.find((x) => x.cls === e.target.value);
        c.cls = e.target.value; // 選回「不在分類表」那一項時保留原號碼，存檔時會被擋下來提醒
        c.name = it ? it.name : (c.cls ? c.name : '');
        nameInput.value = c.name;
        e.target.classList.toggle('bad', !!c.cls && !it);
        touch();
        renderSchoolStyleTip();
      },
    });
    sel.append(el('option', { value: '', text: '請選擇檔號…' }));
    if (c.cls && !known) {
      // 匯入或舊設定裡不在分類表的號碼：留著讓使用者看到，但標紅請重選
      sel.append(el('option', { value: c.cls, text: `${c.cls}（不在分類表，請重新選擇）` }));
      sel.classList.add('bad');
    }
    const groups = Array.isArray(activeCountyCatalog.groups) ? activeCountyCatalog.groups : [];
    for (const g of groups) {
      const og = el('optgroup', { label: `${g.code} ${g.name}` });
      for (const it of list.filter((x) => x.group === g.code)) og.append(el('option', { value: it.cls, text: `${it.cls} ${it.name}` }));
      if (og.children.length) sel.append(og);
    }
    sel.value = String(c.cls || '');
    return sel;
  }

  function renderSchoolStyleTip() {
    const box = $('#school-style-tip');
    if (!box) return;
    const cs = globalThis.GW_CASE_STYLE;
    const st = schoolCaseStyle && schoolCaseStyle.style;
    if (!cs || !st || caseStyleDismissed === st || (fixing && fixing.field === 'cls')) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    const bad = cs.findMismatches(cfg && cfg.classes, st);
    if (!bad.length) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    const sample = cs.sampleOf(st);
    box.textContent = '';
    box.append(
      el('p', { text: `💡 偵測到貴校已辦公文的案次號格式為${cs.labelOf(st)}，目前下方有 ${bad.length} 組檔號案次號不同，簽辦可能跳出 306 未立案` }),
      el('div', { class: 'row-act' }, [
        el('button', {
          type: 'button',
          class: 'btn pri sm',
          id: 'apply-school-case-style',
          text: `✨ 一鍵全部改為 ${sample} 並儲存`,
          onclick: async () => {
            cfg.classes = cs.applyToClasses(cfg.classes, st);
            renderClasses();
            dirty = true;
            refreshSide();
            await save(`✓ 已將所有檔號的案次號改為貴校格式（${sample}）並儲存！`);
            renderSchoolStyleTip();
          },
        }),
        el('button', {
          type: 'button',
          class: 'btn sm ghost',
          text: '先略過',
          onclick: () => {
            caseStyleDismissed = st;
            if (hasChrome) chrome.storage.local.set({ gwCaseStyleDismissed: st }).catch(() => {});
            renderSchoolStyleTip();
          },
        }),
      ]),
    );
    box.hidden = false;
  }

  function renderClasses() {
    const box = $('#cls-list');
    box.textContent = '';
    const n = cfg.classes.length;
    const defCase = getDefaultCaseNo();
    const pickOnly = !!pickOnlyList();
    cfg.classes.forEach((c, i) => {
      const move = (d) => { const j = i + d; [cfg.classes[i], cfg.classes[j]] = [cfg.classes[j], cfg.classes[i]]; renderClasses(); touch(); clsFieldOf(box.children[j]).focus(); };
      let cls = el('input', { type: 'text', value: c.cls, 'data-role': 'cls', inputmode: 'numeric', placeholder: (activeCountyCatalog && activeCountyCatalog.clsPlaceholder) || '例如 019', 'aria-label': `第 ${i + 1} 個檔號`, oninput: (e) => { c.cls = e.target.value.trim(); e.target.classList.remove('bad'); touch(); renderSchoolStyleTip(); } });
      const name = el('input', { type: 'text', value: c.name, placeholder: (activeCountyCatalog && activeCountyCatalog.clsNamePlaceholder) || '例如 綜合業務', 'aria-label': `第 ${i + 1} 個檔號名稱`, oninput: (e) => { c.name = e.target.value; touch(); } });
      if (pickOnly) {
        const known = pickOnlyList().find((it) => it.cls === String(c.cls || '').trim());
        if (known && !String(c.name || '').trim()) { c.name = known.name; name.value = known.name; }
        cls = clsPicker(c, i, name);
        name.readOnly = true;
        name.placeholder = '選好檔號會自動帶入';
      }
      const caseNo = el('input', { type: 'text', value: c.caseNo || defCase, 'data-role': 'case-no', placeholder: (activeCountyCatalog && activeCountyCatalog.caseNoPlaceholder) || '01 或 1', inputmode: 'numeric', 'aria-label': `第 ${i + 1} 個案次號`, oninput: (e) => { c.caseNo = e.target.value.trim(); e.target.classList.remove('bad'); touch(); renderSchoolStyleTip(); } });
      const up = el('button', { type: 'button', class: 'btn sm', text: '↑ 上移', disabled: i === 0, 'aria-label': `將第 ${i + 1} 個檔號往上移`, onclick: () => move(-1) });
      const down = el('button', { type: 'button', class: 'btn sm', text: '↓ 下移', disabled: i === n - 1, 'aria-label': `將第 ${i + 1} 個檔號往下移`, onclick: () => move(1) });
      const del = el('button', { type: 'button', class: 'btn sm danger', text: '刪除', 'aria-label': `刪除第 ${i + 1} 個檔號`, onclick: () => { cfg.classes.splice(i, 1); renderClasses(); touch(); } });
      box.append(el('div', { class: pickOnly ? 'cls-row pick' : 'cls-row' }, [
        field(i === 0 ? '檔號（預設）' : '檔號', cls),
        pickOnly ? null : el('div', { class: 'grow' }, field('名稱', name)),
        field('案次號', caseNo),
        el('div', { class: 'row-act cls-act' }, [up, down, del]),
      ]));
    });
    renderSchoolStyleTip();
  }

  function renderTemplates() {
    const box = $('#tpl-list');
    box.textContent = '';
    cfg.templates.forEach((t, i) => {
      const n = cfg.templates.length;
      const move = (d) => { const j = i + d; [cfg.templates[i], cfg.templates[j]] = [cfg.templates[j], cfg.templates[i]]; renderTemplates(); touch(); box.children[j].querySelector('input').focus(); };
      const label = el('input', { type: 'text', value: t.label, placeholder: '例如：網路公告周知', oninput: (e) => { t.label = e.target.value; e.target.classList.remove('bad'); touch(); } });
      const text = el('textarea', { placeholder: '例如：網路公告周知，請各班導師協助宣導', oninput: (e) => { t.text = e.target.value; e.target.classList.remove('bad'); touch(); } });
      text.value = t.text || '';
      const level = el('select', { onchange: (e) => { t.level = e.target.value; touch(); } }, getLevels().map((v) => el('option', { value: v, text: v, selected: v === (t.level || '第二層決行') })));
      if (!Array.isArray(t.coUnits)) t.coUnits = normCoUnits(t);
      const on = t.coUnits.length > 0;
      const syncFirstCo = () => {
        const first = t.coUnits.find((x) => String(x.unit || '').trim()) || { unit: '', parent: '' };
        t.coUnit = String(first.unit || '').trim();
        t.coUnitParent = String(first.parent || '').trim();
      };
      const co = el('div', { class: 'co' + (on ? '' : ' off') });
      const coRows = el('div', { class: 'co-rows' });
      const renderCoRows = () => {
        coRows.textContent = '';
        t.coUnits.forEach((item, ci) => {
          const uInput = el('input', {
            type: 'text', value: item.unit || '', placeholder: '例如：人事室 或 王小明',
            'aria-label': `範本 ${i + 1} 第 ${ci + 1} 個會辦對象`,
            oninput: (e) => { item.unit = e.target.value; syncFirstCo(); touch(); },
          });
          const pInput = el('input', {
            type: 'text', value: item.parent || '', placeholder: '會辦個人才填，例如：人事室',
            'aria-label': `範本 ${i + 1} 第 ${ci + 1} 個會辦所屬單位`,
            oninput: (e) => { item.parent = e.target.value; syncFirstCo(); touch(); },
          });
          const delCo = el('button', {
            type: 'button', class: 'btn sm danger', text: '刪除',
            'aria-label': `刪除第 ${ci + 1} 個會辦對象`,
            onclick: () => {
              t.coUnits.splice(ci, 1);
              syncFirstCo();
              if (!t.coUnits.length) { chk.checked = false; co.classList.add('off'); }
              renderCoRows();
              touch();
            },
          });
          coRows.append(el('div', { class: 'co-row' }, [
            field(ci === 0 ? '會辦對象' : `會辦對象 ${ci + 1}`, uInput),
            field('所屬單位', pInput, '會辦單位時免填'),
            delCo,
          ]));
        });
      };
      const chk = el('input', { type: 'checkbox', checked: on, onchange: (e) => {
        const v = e.target.checked;
        co.classList.toggle('off', !v);
        if (v) {
          if (!t.coUnits.length) t.coUnits.push({ unit: '', parent: '' });
          // 有會辦時預設自動切換成「第一層決行」，避免老師忘記改層級（之後仍可手動調整）
          if (t.level !== '第一層決行') {
            t.level = '第一層決行';
            level.value = '第一層決行';
          }
          renderCoRows();
          const firstInput = coRows.querySelector('input');
          if (firstInput) firstInput.focus();
        } else {
          t.coUnits = [];
          syncFirstCo();
          renderCoRows();
        }
        touch();
      } });
      const addCo = el('button', {
        type: 'button', class: 'btn sm', text: '＋ 新增會辦對象',
        onclick: () => {
          t.coUnits.push({ unit: '', parent: '' });
          if (t.level !== '第一層決行') { t.level = '第一層決行'; level.value = '第一層決行'; }
          renderCoRows();
          touch();
          const rows = coRows.querySelectorAll('.co-row');
          if (rows.length) rows[rows.length - 1].querySelector('input').focus();
        },
      });
      renderCoRows();
      const coMethodRow = coMethodChoice()
        ? field('會辦方式（2 位以上時）', el('select', {
          class: 'co-method',
          'aria-label': `範本 ${i + 1} 的會辦方式`,
          onchange: (e) => { t.coMethod = e.target.value === '1' ? '1' : '2'; touch(); },
        }, [
          el('option', { value: '2', text: '分會：同時送給每一位會辦', selected: t.coMethod !== '1' }),
          el('option', { value: '1', text: '順會：照上面的順序一位接一位', selected: t.coMethod === '1' }),
        ]), '只有 1 位會辦時一定是順會')
        : null;
      co.append(
        el('div', { class: 'co-head' }, [
          el('label', { class: 'chk' }, [chk, '要會辦', el('small', { text: '（勾選會自動切為「第一層決行」，可加多個會辦單位）' })]),
        ]),
        coRows,
        el('div', { class: 'row-act co-act' }, coMethodRow ? [addCo, coMethodRow] : [addCo]),
      );
      const insertVar = (token) => {
        const start = typeof text.selectionStart === 'number' ? text.selectionStart : text.value.length;
        const end = typeof text.selectionEnd === 'number' ? text.selectionEnd : text.value.length;
        text.value = text.value.slice(0, start) + token + text.value.slice(end);
        t.text = text.value;
        text.classList.remove('bad');
        text.focus();
        text.setSelectionRange(start + token.length, start + token.length);
        touch();
      };
      const dupTpl = () => {
        const copy = normTpl(t);
        copy.label = (copy.label || '範本') + '（複製）';
        cfg.templates.splice(i + 1, 0, copy);
        renderTemplates();
        touch();
        const cards = box.querySelectorAll('.tpl');
        if (cards[i + 1]) {
          cards[i + 1].scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          const inp = cards[i + 1].querySelector('input');
          if (inp) { inp.focus({ preventScroll: true }); inp.select(); }
        }
      };
      box.append(el('div', { class: 'tpl' }, [
        el('div', { class: 'tpl-h' }, [
          el('b', { text: `範本 ${i + 1}` }),
          el('div', { class: 'row-act' }, [
            el('button', { type: 'button', class: 'btn sm', text: '📋 複製', onclick: dupTpl }),
            el('button', { type: 'button', class: 'btn sm', text: '↑ 上移', disabled: i === 0, onclick: () => move(-1) }),
            el('button', { type: 'button', class: 'btn sm', text: '↓ 下移', disabled: i === n - 1, onclick: () => move(1) }),
            el('button', { type: 'button', class: 'btn sm danger', text: '刪除', onclick: () => { cfg.templates.splice(i, 1); renderTemplates(); touch(); } }),
          ]),
        ]),
        el('div', { class: 'grid-lv' }, [field('按鈕名稱', label), field('決行層級', level)]),
        field('填入內容', text, (activeCountyCatalog && activeCountyCatalog.tplTextHint) || '寫進便簽「擬辦」的字，可以分行'),
        el('div', { class: 'var-chips' }, [
          el('span', { text: '點一下插入自動帶入：' }),
          el('button', { type: 'button', class: 'var-chip', text: '＋{活動}', onclick: () => insertVar('{活動}') }),
          el('button', { type: 'button', class: 'var-chip', text: '＋{時間}', onclick: () => insertVar('{時間}') }),
          el('button', { type: 'button', class: 'var-chip', text: '＋{今日}', title: '自動帶入今天民國日期（例：115年12月26日）', onclick: () => insertVar('{今日}') }),
          el('button', { type: 'button', class: 'var-chip', text: '＋{民國年}', title: '自動帶入今年民國年（例：115）', onclick: () => insertVar('{民國年}') }),
        ]),
        co,
      ]));
    });
  }

  function renderReview() {
    const rv = cfg.reviewTemplates;
    const on = !!(rv && rv.on);
    $('#review-on').checked = on;
    $('#rv-body').hidden = !on;
    $('#rv-off-hint').hidden = on;
    for (const g of RV_GROUPS) {
      const box = $('#rv-' + g.key);
      box.textContent = '';
      const list = (rv && rv[g.key]) || [];
      if (!list.length) box.append(el('p', { class: 'hint', text: `還沒有${g.name}，按下面的「＋」新增，例如「${g.eg}」` }));
      list.forEach((t, i) => {
        const who = `${g.name} ${i + 1}`;
        const move = (d) => { [list[i], list[i + d]] = [list[i + d], list[i]]; renderReview(); touch(); box.children[i + d].querySelector('input').focus(); };
        const label = el('input', { type: 'text', value: t.label, placeholder: `例如：${g.eg}`, oninput: (e) => { t.label = e.target.value; e.target.classList.remove('bad'); touch(); } });
        const text = el('textarea', { rows: '2', placeholder: `例如：${g.egText}`, oninput: (e) => { t.text = e.target.value; e.target.classList.remove('bad'); touch(); } });
        text.value = t.text;
        const level = el('select', { onchange: (e) => { t.level = e.target.value; touch(); } }, getLevels().map((v) => el('option', { value: v, text: v, selected: v === t.level })));
        box.append(el('div', { class: 'tpl rv-row' }, [
          el('div', { class: 'tpl-h' }, [
            el('b', { text: who }),
            el('div', { class: 'row-act' }, [
              el('button', { type: 'button', class: 'btn sm', text: '↑ 上移', 'aria-label': `${who} 上移`, disabled: i === 0, onclick: () => move(-1) }),
              el('button', { type: 'button', class: 'btn sm', text: '↓ 下移', 'aria-label': `${who} 下移`, disabled: i === list.length - 1, onclick: () => move(1) }),
              el('button', { type: 'button', class: 'btn sm danger', text: '刪除', 'aria-label': `${who} 刪除`, onclick: () => { list.splice(i, 1); renderReview(); touch(); } }),
            ]),
          ]),
          el('div', { class: 'grid-lv' }, [field('按鈕名稱', label), ...(activeCountyCatalog && activeCountyCatalog.reviewNoLevel ? [] : [field('決行層級', level)])]),
          field('填入內容', text),
        ]));
      });
    }
  }

  const PLACEHOLDER_CO_RE = /^(曾主任|人事主任（請改姓名）)$/;
  function findPlaceholderCo() {
    for (const t of (cfg && cfg.templates) || []) {
      const hit = normCoUnits(t).find((x) => PLACEHOLDER_CO_RE.test(x.unit));
      if (hit) return { tpl: t.label || '未命名範本', unit: hit.unit };
    }
    return null;
  }

  function refreshSide() {
    const curUrl = String((cfg && cfg.createUrl) || '').trim();
    const hasValidUrl = !!(curUrl && normalizeCreateUrl(curUrl)) || !!(autoCreateUrl || ED.defaultCreateUrl || (activeCountyCatalog && activeCountyCatalog.cmsUrlHint));
    const ok = {
      me: !!cfg.title.trim(),
      cls: cfg.classes.some((c) => /^\d{1,6}$/.test(c.cls)),
      tpl: cfg.templates.some((t) => t.label.trim() && String(t.text || '').trim()),
      url: hasValidUrl,
    };
    document.querySelectorAll('#check li').forEach((li) => li.classList.toggle('ok', ok[li.dataset.k]));
    // 主動偵測示範會辦姓名，避免新手第一次簽辦踩雷失敗
    const coWarnBox = $('#co-warn-box');
    const coWarnText = $('#co-warn-text');
    if (coWarnBox && coWarnText) {
      const ph = findPlaceholderCo();
      if (ph) {
        coWarnText.textContent = `⚠ 「${ph.tpl}」的會辦對象還是示範字「${ph.unit}」，請改成貴校實際姓名（或取消勾選會辦），避免第一次簽辦被擋下。`;
        coWarnBox.hidden = false;
      } else {
        coWarnBox.hidden = true;
      }
    }
    // 預覽：跟公文系統上的簽辦選單長得一樣
    const p = $('#preview');
    p.textContent = '';
    const pvCat = activeCountyCatalog || {};
    p.append(el('div', { class: 'gw-sm-h', text: '✍ 1159900000 ' + (pvCat.previewHeader || '簽辦（自動填便簽）') }));
    p.append(el('label', { class: 'gw-sm-auto' }, [el('input', { type: 'checkbox', checked: true, tabindex: '-1' }), ' ' + (pvCat.previewAutoText || '填好後自動傳送（陳核／會辦）')]));
    const cl = cfg.classes.filter((c) => c.cls);
    p.append(el('div', { class: 'gw-sm-cls' }, cl.length ? cl.map((c, i) => el('label', {}, [el('input', { type: 'radio', name: 'pv', checked: i === 0, tabindex: '-1' }), ` ${c.cls} ${c.name}`])) : [el('span', { text: '（還沒有檔號）' })]));
    cfg.templates.filter((t) => t.label.trim()).forEach((t) => p.append(el('div', { class: 'gw-sm-tpl' }, [t.label, el('small', { text: (t.level || '第二層決行') + coSummary(t) })])));
  }

  function renderEmailGroups() {
    const box = $('#emgrp-list');
    if (!box) return;
    box.textContent = '';
    if (!Array.isArray(cfg.emailGroups)) cfg.emailGroups = [];
    cfg.emailGroups.forEach((g, i) => {
      const nameIn = el('input', { type: 'text', value: g.name || '', placeholder: '群組名稱（如：學年主任）', 'aria-label': `第 ${i + 1} 個轉寄群組名稱`, oninput: (e) => { g.name = e.target.value; touch(); } });
      const toIn = el('input', {
        type: 'text', value: g.to || '', placeholder: (activeCountyCatalog && activeCountyCatalog.emailPlaceholder) || 'a@school.tyc.edu.tw, b@school.tyc.edu.tw',
        'aria-label': `第 ${i + 1} 個轉寄群組信箱`,
        oninput: (e) => { g.to = e.target.value; e.target.classList.remove('bad'); touch(); },
        onblur: (e) => {
          const fixed = globalThis.GW_NORM_EMAIL_LIST ? globalThis.GW_NORM_EMAIL_LIST(e.target.value) : e.target.value.replace(/[，、；;]+/g, ', ').trim();
          if (fixed !== e.target.value) { e.target.value = fixed; g.to = fixed; touch(); }
        },
      });
      const del = el('button', { type: 'button', class: 'btn sm danger', text: '刪除', onclick: () => { cfg.emailGroups.splice(i, 1); renderEmailGroups(); touch(); } });
      box.append(el('div', { class: 'emgrp-row' }, [nameIn, toIn, del]));
    });
  }
  function currentMonthKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  function renderStats(st) {
    const mk = currentMonthKey();
    const s = (st && st.month === mk) ? st : { sign: 0, archive: 0, post: 0, save: 0, email: 0 };
    const sign = Number(s.sign) || 0;
    const arch = Number(s.archive) || 0;
    const post = Number(s.post) || 0;
    const em = (Number(s.email) || 0) + (Number(s.save) || 0);
    if ($('#st-sign')) $('#st-sign').textContent = String(sign);
    if ($('#st-archive')) $('#st-archive').textContent = String(arch);
    if ($('#st-post')) $('#st-post').textContent = String(post);
    if ($('#st-email')) $('#st-email').textContent = String(em);
    const min = Math.round(sign * 2 + arch * 1.5 + post * 5 + (Number(s.email) || 0) * 2 + (Number(s.save) || 0) * 1);
    const elMin = $('#st-min');
    if (elMin) {
      elMin.textContent = min > 0 ? `本月估計已幫你省下約 ${min} 分鐘！` : '本月還沒開始累積，開工後自動幫你計算～';
    }
  }
  async function loadStats() {
    if (!hasChrome) { renderStats(null); return; }
    try {
      const r = await chrome.storage.local.get('gwStats');
      renderStats(r && r.gwStats);
    } catch (e) { renderStats(null); }
  }
  function renderAll() {
    $('#office').value = cfg.office || '';
    $('#title').value = cfg.title || '';
    if ($('#create-url')) $('#create-url').value = cfg.createUrl || '';
    if ($('#append-file-type')) $('#append-file-type').checked = !!cfg.appendFileType;
    if ($('#include-docno-main')) $('#include-docno-main').checked = !!cfg.includeDocNoInMain;
    if ($('#save-folder-format')) $('#save-folder-format').value = normSaveFolderFormat(cfg.saveFolderFormat);
    if ($('#allow-decision-send')) $('#allow-decision-send').checked = !!cfg.allowDecisionSend;
    const btns = normUiBtns(cfg.uiButtons);
    for (const k of Object.keys(DEF_UI_BTNS)) {
      const box = $('#btn-show-' + k);
      if (box) box.checked = btns[k];
    }
    refreshCreateUrlHint();
    renderClasses();
    renderTemplates();
    renderReview();
    renderEmailGroups();
    refreshSide();
  }

  function setMsg(t, kind) {
    const m = $('#msg');
    m.textContent = t;
    m.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function setBadge(saved) {
    const b = $('#state-badge');
    // 資訊組長版沒存過也能用（edition.js 有預設），不顯示新手說明
    const usingDefault = !saved && !!DEF.configured;
    b.textContent = saved ? '✓ 已設定' : usingDefault ? '✓ 使用預設設定' : '尚未設定';
    $('#welcome').hidden = !!saved || usingDefault;
  }

  // ---------- 公文系統那邊出錯帶過來的：停在要改的那一格 ----------
  let fixing = null; // { field, tpl, unit, msg, fileClass?, wasCaseNo?, altCaseNo? }
  const tplHasUnit = (t, unit) => !!t && normCoUnits(t).some((c) => c.unit === unit);
  // 解析 306 未立案的案次號建議（優先讀結構化欄位，也相容舊訊息文字）
  function parseAltCaseFix(fix) {
    if (!fix || fix.field !== 'cls') return null;
    const num = (v) => (/^\d{1,6}$/.test(String(v || '').trim()) ? String(v).trim() : '');
    let fileClass = num(fix.fileClass);
    let caseNo = num(fix.caseNo);
    let altCaseNo = num(fix.altCaseNo);
    const msg = String(fix.msg || '');
    if (!fileClass) {
      const mc = msg.match(/分類號\s*(\d{1,6})/);
      if (mc) fileClass = mc[1];
    }
    if (!caseNo || !altCaseNo) {
      const ma = msg.match(/目前案次號\s*(\d{1,6})[^）]*可能是\s*(\d{1,6})/);
      if (ma) {
        if (!caseNo) caseNo = ma[1];
        if (!altCaseNo) altCaseNo = ma[2];
      }
    }
    if (!altCaseNo) return null;
    return { fileClass, caseNo, altCaseNo };
  }
  // 存檔後紅框那一格是不是原封不動
  function stillWrong(v) {
    if (fixing.field === 'cls') {
      if (!fixing.altCaseNo || !fixing.fileClass) return false;
      return v.classes.some((c) => c.cls === fixing.fileClass && c.caseNo === fixing.wasCaseNo);
    }
    const key = fixing.field === 'parent' ? 'parent' : 'unit';
    return v.templates.some((t) => t.label === fixing.tpl
      && t.coUnits.some((c) => (key === 'unit' || c.unit === fixing.unit) && c[key] === fixing.was));
  }
  function clearFixTip() {
    document.querySelectorAll('.fix-tip').forEach((e) => e.remove());
  }
  // 找出要改的輸入框：檔號優先對準報錯的分類號列（有案次號建議時框紅案次號那一格）；會辦則找報錯範本
  function fixTarget(fix) {
    if (fix.field === 'cls') {
      const rows = [...document.querySelectorAll('#cls-list .cls-row')];
      if (!rows.length) return null;
      const altInfo = parseAltCaseFix(fix);
      let rowIdx = 0;
      if (altInfo && altInfo.fileClass) {
        let found = cfg.classes.findIndex((c) => c.cls.trim() === altInfo.fileClass && ((c.caseNo || '01').trim() || '01') === (altInfo.caseNo || '01'));
        if (found < 0) found = cfg.classes.findIndex((c) => c.cls.trim() === altInfo.fileClass);
        if (found >= 0 && rows[found]) rowIdx = found;
      }
      const row = rows[rowIdx];
      const clsInput = row.querySelector('[data-role="cls"]') || row.querySelector('input');
      const caseInput = row.querySelector('[data-role="case-no"]');
      const curCls = String((cfg.classes[rowIdx] && cfg.classes[rowIdx].cls) || '').trim();
      const curCase = String((cfg.classes[rowIdx] && cfg.classes[rowIdx].caseNo) || '01').trim() || '01';
      const canQuickCase = !!(altInfo && caseInput && curCls && curCase !== altInfo.altCaseNo);
      const input = canQuickCase ? caseInput : clsInput;
      return input ? { input, row, rowIdx, clsInput, caseInput, altInfo, canQuickCase, curCls, curCase } : null;
    }
    let ti = cfg.templates.findIndex((t) => t.label.trim() === fix.tpl && tplHasUnit(t, fix.unit));
    if (ti < 0) ti = cfg.templates.findIndex((t) => tplHasUnit(t, fix.unit));
    if (ti < 0) return null;
    const ci = cfg.templates[ti].coUnits.findIndex((c) => String(c.unit || '').trim() === fix.unit);
    const card = document.querySelectorAll('#tpl-list .tpl')[ti];
    const row = card && card.querySelectorAll('.co-row')[ci];
    const input = row && row.querySelectorAll('input')[fix.field === 'parent' ? 1 : 0];
    return input ? { input, row, tpl: cfg.templates[ti].label.trim() } : null;
  }
  function applyFix(fix) {
    if (tourIdx >= 0) closeTour(false);
    document.querySelectorAll('.bad').forEach((e) => e.classList.remove('bad'));
    clearFixTip();
    const hit = fixTarget(fix);
    if (!hit) {
      fixing = null;
      setMsg(`設定裡已經沒有「${fix.unit || fix.tpl}」了，回公文系統再按一次範本即可。`, '');
      return;
    }
    fixing = {
      ...fix,
      tpl: hit.tpl || fix.tpl,
      was: String(hit.input.value || '').trim(),
      ...(hit.canQuickCase ? { fileClass: hit.curCls, wasCaseNo: hit.curCase, altCaseNo: hit.altInfo.altCaseNo } : {}),
    };
    const text = fix.msg || '請修改紅框這一格';
    const tipKids = [el('p', { class: 'fix-tip-text', text: `👉 ${text}。改好按下面的「💾 儲存並套用」` })];
    if (hit.canQuickCase) {
      const targetCls = hit.curCls;
      const oldCase = hit.curCase;
      const nextCase = hit.altInfo.altCaseNo;
      const quickBtn = el('button', {
        type: 'button',
        class: 'btn pri sm fix-tip-btn',
        id: 'quick-fix-caseno',
        text: `✨ 一鍵把案次號改為 ${nextCase} 並儲存`,
        onclick: async () => {
          let idx = cfg.classes.findIndex((c) => c.cls.trim() === targetCls && ((c.caseNo || '01').trim() || '01') === oldCase);
          if (idx < 0) idx = cfg.classes.findIndex((c) => c.cls.trim() === targetCls);
          if (idx < 0 && cfg.classes[hit.rowIdx]) idx = hit.rowIdx;
          if (idx < 0) {
            setMsg('⚠ 清單裡找不到這組檔號，請先確認「我的檔號」再按儲存。', 'err');
            return;
          }
          cfg.classes[idx].caseNo = nextCase;
          const liveRows = document.querySelectorAll('#cls-list .cls-row');
          const liveCase = liveRows[idx] && liveRows[idx].querySelector('[data-role="case-no"]');
          if (liveCase) {
            liveCase.value = nextCase;
            liveCase.classList.remove('bad');
          }
          dirty = true;
          refreshSide();
          const tplHint = fixing && fixing.tpl ? `（下次簽辦按「${fixing.tpl}」就會自動帶入新案次號）` : '（下次簽辦就會自動帶入新案次號）';
          await save(`✓ 已把檔號 ${targetCls} 的案次號改為 ${nextCase} 並儲存！回這份公文關掉 306 視窗、點左側「檔號」重選後再存即可${tplHint}`);
        },
      });
      tipKids.push(el('div', { class: 'fix-tip-act' }, [quickBtn]));
    }
    hit.row.before(el('div', { class: 'fix-tip', role: 'alert' }, tipKids));
    renderSchoolStyleTip();
    hit.input.classList.add('bad');
    hit.input.addEventListener('input', () => hit.input.classList.remove('bad'), { once: true });
    setMsg('⚠ ' + text, 'err');
    // 等版面排好再捲過去；已經填的字先選起來，直接打字就能取代
    setTimeout(() => {
      hit.input.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      hit.input.focus({ preventScroll: true });
      hit.input.select();
    }, 250);
    // 公文製作是獨立小視窗，把設定頁所在的視窗叫到最前面
    try { chrome.tabs.getCurrent((tab) => { if (tab) { chrome.tabs.update(tab.id, { active: true }); chrome.windows.update(tab.windowId, { focused: true }); } }); } catch (e) { /* 本機預覽 */ }
  }
  // 讀出並用掉提示（只用一次，超過 1 分鐘的不算）
  async function takeFix() {
    if (!hasChrome) return null;
    try {
      const { gwFix } = await chrome.storage.local.get('gwFix');
      if (!gwFix) return null;
      await chrome.storage.local.remove('gwFix');
      return Date.now() - gwFix.ts < 60000 ? gwFix : null;
    } catch (e) { return null; }
  }
  function showUrlNeeded() {
    if (activeCountyCatalog && activeCountyCatalog.noCreateUrl) return;
    if ($('#url-needed-bar')) $('#url-needed-bar').hidden = false;
    if ($('#create-url')) {
      setTimeout(() => {
        $('#create-url').scrollIntoView({ block: 'center', behavior: 'smooth' });
        $('#create-url').focus();
      }, 250);
    }
  }
  let selfSaving = false;
  // 設定頁本來就開著時，出錯提示或從公文系統抓進來的新檔號會之後才寫進來
  if (hasChrome && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(async (ch, area) => {
      if (area !== 'local' || !cfg) return;
      if (ch.gwConfig && !selfSaving) {
        const next = ch.gwConfig.newValue;
        if (next && Array.isArray(next.classes)) {
          if (!dirty) {
            cfg = {
              version: 1, office: next.office || '', title: next.title || '', createUrl: next.createUrl || '',
              appendFileType: !!next.appendFileType, includeDocNoInMain: !!next.includeDocNoInMain,
              saveFolderFormat: normSaveFolderFormat(next.saveFolderFormat),
              allowDecisionSend: !!next.allowDecisionSend,
              uiButtons: normUiBtns(next.uiButtons),
              emailGroups: rawEmailGroups(next.emailGroups),
              classes: (next.classes || []).map((c) => ({ ...c })),
              templates: (next.templates || []).map((t) => normTpl(t)),
              reviewTemplates: rawReview(next.reviewTemplates),
            };
            if (!cfg.classes.length) cfg.classes.push({ cls: '', name: '', caseNo: getDefaultCaseNo() });
            setBadge(true);
            renderAll();
            setMsg('✓ 已同步剛從公文系統存進來的檔號／設定！', 'ok');
          } else {
            setMsg('⚠ 公文系統那邊剛剛有新增檔號；目前本頁有未儲存修改，可點「↺ 放棄修改」重載以免覆蓋。', 'err');
          }
        }
      }
      if (ch.gwCounty) {
        const nextCat = getCatalog(ED.county || ch.gwCounty.newValue || '');
        if (nextCat !== activeCountyCatalog) {
          activeCountyCatalog = nextCat;
          applyCountyCatalogUi(activeCountyCatalog);
          initCountyClassPicker(activeCountyCatalog);
          if (!dirty) {
            const defCase = getDefaultCaseNo();
            if (cfg && Array.isArray(cfg.classes)) {
              cfg.classes.forEach((c) => {
                if (!String(c.cls || '').trim() && !String(c.name || '').trim()) c.caseNo = defCase;
              });
            }
            renderAll();
          }
        }
      }
      if (ch.gwStats) renderStats(ch.gwStats.newValue);
      if (ch.gwFix && ch.gwFix.newValue) {
        const fix = await takeFix();
        if (fix) applyFix(fix);
      }
      if (ch.needCreateUrlHint && ch.needCreateUrlHint.newValue) {
        chrome.storage.local.remove('needCreateUrlHint').catch(() => {});
        showUrlNeeded();
      }
    });
  }

  // ---------- 檢查與儲存 ----------
  function clean() {
    const defCase = getDefaultCaseNo();
    return {
      version: 1,
      office: cfg.office || '',
      title: cfg.title.trim(),
      createUrl: (() => {
        // 縣市目錄標明不用校網網址（例如高雄 SWeb）：欄位已隱藏，舊值或匯入帶進來的網址一律清掉
        if (activeCountyCatalog && activeCountyCatalog.noCreateUrl) return '';
        const raw = String(cfg.createUrl || '').trim().split('#')[0];
        if (!raw) return '';
        const norm = normalizeCreateUrl(raw);
        if (!norm) return raw;
        // 只要貼的是 NSS 公告頁、XOOPS 新增公告頁，或帶有處室編號（department_id）的處室頁面，完整保留網址，避免被砍回首頁
        return (/\/nss\//i.test(norm) || /op=school_content_create/i.test(raw) || !!getUrlDeptId(norm)) ? norm : shortSchoolUrl(raw);
      })(),
      appendFileType: !!cfg.appendFileType,
      includeDocNoInMain: !!cfg.includeDocNoInMain,
      saveFolderFormat: normSaveFolderFormat(cfg.saveFolderFormat),
      allowDecisionSend: !!cfg.allowDecisionSend,
      uiButtons: normUiBtns(cfg.uiButtons),
      emailGroups: normEmailGroups(cfg.emailGroups),
      classes: cfg.classes.map((c) => ({ cls: c.cls.trim(), name: c.name.trim(), caseNo: (c.caseNo || defCase).trim() || defCase })).filter((c) => c.cls),
      templates: cfg.templates.map((t) => {
        const coUnits = normCoUnits(t).filter((x) => x.unit);
        const first = coUnits[0] || { unit: '', parent: '' };
        return {
          label: t.label.trim(), text: String(t.text || '').replace(/\s+$/, ''), level: t.level || '第二層決行',
          coUnit: first.unit, coUnitParent: first.parent, coUnits,
          ...(coMethodChoice() ? { coMethod: t.coMethod === '1' ? '1' : '2' } : {}),
        };
      }).filter((t) => t.label || t.text),
      ...(cfg.reviewTemplates ? { reviewTemplates: cleanReview(cfg.reviewTemplates) } : {}),
      updatedAt: new Date().toISOString(),
    };
  }
  function validate(v) {
    document.querySelectorAll('.bad').forEach((e) => e.classList.remove('bad'));
    const bad = (sel, msg) => { const e = typeof sel === 'string' ? $(sel) : sel; if (e) { e.classList.add('bad'); e.focus(); e.scrollIntoView({ block: 'center', behavior: 'smooth' }); } return msg; };
    if (!v.title) return bad('#title', '請填職稱（校網發布者會用它自動選你）');
    if (v.createUrl && !normalizeCreateUrl(v.createUrl)) return bad('#create-url', '校網網址格式不對：請貼上桃園市學校網址（例如 https://www.ltes.tyc.edu.tw）或「新增公告」完整網址，或先留空');
    const clsInputs = [...document.querySelectorAll('#cls-list .cls-row')].map(clsFieldOf);
    const rvOn = !!(v.reviewTemplates && v.reviewTemplates.on);
    if (!v.classes.length && !rvOn) return bad(clsInputs[0] || '#add-cls', '請至少填一個檔號（只收受會公文、用不到檔號的話，打開下面的「我的會辦／核稿意見」就可以不填）');
    const pickList = pickOnlyList();
    for (let i = 0; i < cfg.classes.length; i++) {
      const c = cfg.classes[i].cls.trim();
      if (c && !/^\d{1,6}$/.test(c)) return bad(clsInputs[i], `檔號「${c}」只能是數字`);
      if (c && pickList && !pickList.some((it) => it.cls === c)) return bad(clsInputs[i], `檔號「${c}」不在${activeCountyCatalog.label || ''}分類表，請重新選擇`);
    }
    if (!v.templates.length) return bad('#add-tpl', '請至少留一個擬辦範本');
    const cards = document.querySelectorAll('#tpl-list .tpl');
    for (let i = 0; i < v.templates.length; i++) {
      const t = v.templates[i];
      const k = cfg.templates.findIndex((x) => x.label.trim() === t.label && String(x.text || '').replace(/\s+$/, '') === t.text);
      const card = cards[k >= 0 ? k : i];
      if (!t.label) return bad(card && card.querySelector('input'), `範本 ${i + 1} 還沒有按鈕名稱`);
      if (!t.text.trim()) return bad(card && card.querySelector('textarea'), `「${t.label}」還沒有填入內容`);
    }
    const dup = v.templates.map((t) => t.label).find((l, i, a) => a.indexOf(l) !== i);
    if (dup) return `有兩個範本都叫「${dup}」，請改成不同名稱`;
    if (v.reviewTemplates && v.reviewTemplates.on) {
      if (!v.reviewTemplates.co.length && !v.reviewTemplates.check.length) return bad('#rv-add-co', '會辦／核稿意見至少要留一個，不想用這一區的話把上面的勾取消就好');
      for (const g of RV_GROUPS) {
        const rows = document.querySelectorAll(`#rv-${g.key} .rv-row`);
        const seen = new Set();
        for (let i = 0; i < rows.length; i++) {
          const t = cfg.reviewTemplates[g.key][i];
          const name = t.label.trim();
          if (!name && !t.text.trim()) continue; // 整列空白，存檔時會略過
          if (!name) return bad(rows[i].querySelector('input'), `${g.name} ${i + 1} 還沒有按鈕名稱`);
          if (!t.text.trim()) return bad(rows[i].querySelector('textarea'), `${g.name}「${name}」還沒有填入內容`);
          if (seen.has(name)) return bad(rows[i].querySelector('input'), `${g.name}有兩個都叫「${name}」，請改成不同名稱`);
          seen.add(name);
        }
      }
    }
    const emRows = document.querySelectorAll('#emgrp-list .emgrp-row');
    for (let i = 0; i < (v.emailGroups || []).length; i++) {
      const grp = v.emailGroups[i];
      const badAddr = grp.to.split(',').map((s) => s.trim()).filter(Boolean).find((s) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
      if (badAddr) return bad(emRows[i] && emRows[i].querySelectorAll('input')[1], `轉寄群組「${grp.name}」裡的信箱「${badAddr}」格式看起來不對`);
    }
    return '';
  }
  async function save(customDone) {
    const customMsg = typeof customDone === 'string' ? customDone : '';
    const v = clean();
    const err = validate(v);
    if (err) { setMsg('⚠ ' + err, 'err'); return false; }
    try {
      selfSaving = true;
      await store.set(v);
      // 同步清理或更新舊的自動記憶 createUrl，避免改了處室或換了校網網址後仍被舊處室（例如別處室記憶）蓋回
      if (hasChrome) {
        const normUrl = v.createUrl ? normalizeCreateUrl(v.createUrl) : '';
        if (normUrl && hasFullNewsParams(normUrl)) {
          await chrome.storage.local.set({ createUrl: normUrl }).catch(() => {});
          autoCreateUrl = normUrl;
        } else if (v.office !== lastSavedOffice || v.createUrl !== lastSavedCreateUrl) {
          await chrome.storage.local.remove('createUrl').catch(() => {});
          autoCreateUrl = '';
        }
      }
      lastSavedOffice = v.office || '';
      lastSavedCreateUrl = v.createUrl || '';
      cfg.createUrl = v.createUrl || '';
      if ($('#create-url')) $('#create-url').value = cfg.createUrl;
      refreshCreateUrlHint();
      dirty = false;
      setBadge(true);
      if ($('#go-odis-after-save')) $('#go-odis-after-save').hidden = false;
      const rv = v.reviewTemplates;
      const rvDone = rv && rv.on ? `、${rv.co.length + rv.check.length} 個會辦／核稿意見` : '';
      const done = !v.classes.length
        ? `✓ 已儲存並套用：${rv.co.length + rv.check.length} 個會辦／核稿意見，受會公文按「✍ 會辦」就能用。還沒填檔號，主辦公文要簽辦時再回來填。`
        : `✓ 已儲存並套用：${v.templates.length} 個範本、${v.classes.length} 個檔號${rvDone}。公文系統下次按「✍ 簽辦」就是新的設定。`;
      if (!fixing) setMsg(customMsg || done, 'ok');
      else if (stillWrong(v)) {
        setMsg(`⚠ 已儲存，但紅框那一格還沒改到`, 'err');
      } else {
        const next = fixing.tpl ? `回公文系統再按一次「${fixing.tpl}」就可以了` : '回公文系統再按一次範本就可以了';
        fixing = null;
        clearFixTip();
        document.querySelectorAll('.bad').forEach((e) => e.classList.remove('bad'));
        setMsg(customMsg || `✓ 已儲存！${next}`, 'ok');
      }
      return true;
    } catch (e) {
      setMsg('⚠ 儲存失敗：' + (e && e.message || e), 'err');
      return false;
    } finally {
      setTimeout(() => { selfSaving = false; }, 300);
    }
  }

  // ---------- 匯出／匯入 ----------
  function exportFile() {
    const v = clean();
    const withGroups = !!($('#export-with-groups') && $('#export-with-groups').checked);
    const hadGroups = Array.isArray(v.emailGroups) && v.emailGroups.length > 0;
    if (!withGroups) delete v.emailGroups;
    const blob = new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `公文自動填入設定_${v.title || '我的'}.json` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    setMsg(withGroups && hadGroups
      ? '✓ 已匯出設定檔（含常用轉寄群組信箱，請留意傳送對象）。'
      : (hadGroups ? '✓ 已匯出分享用設定檔（已自動去除轉寄群組信箱，放心傳給同事！）。' : '✓ 已匯出設定檔（在瀏覽器的下載資料夾）。'), 'ok');
  }
  function importFile(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const v = JSON.parse(r.result);
        if (!v || !Array.isArray(v.templates) || !Array.isArray(v.classes)) throw new Error('檔案格式不對');
        const defCase = getDefaultCaseNo();
        cfg = {
          version: 1, office: String(v.office || ''), title: String(v.title || ''), createUrl: String(v.createUrl || ''),
          appendFileType: !!v.appendFileType, includeDocNoInMain: !!v.includeDocNoInMain,
          saveFolderFormat: normSaveFolderFormat(v.saveFolderFormat),
          allowDecisionSend: !!v.allowDecisionSend,
          uiButtons: normUiBtns(v.uiButtons),
          emailGroups: rawEmailGroups(v.emailGroups),
          classes: v.classes.map((c) => ({ cls: String(c.cls || ''), name: String(c.name || ''), caseNo: String(c.caseNo || defCase) })),
          templates: v.templates.map((t) => normTpl(t)),
          reviewTemplates: rawReview(v.reviewTemplates),
        };
        if (!cfg.classes.length) cfg.classes.push({ cls: '', name: '', caseNo: defCase });
        renderAll();
        touch();
        setMsg('已匯入，確認沒問題後按「儲存並套用」。', '');
      } catch (e) { setMsg('⚠ 匯入失敗：' + e.message, 'err'); }
    };
    r.readAsText(file, 'utf-8');
  }

  // ---------- 複製校內同事安裝步驟 ----------
  async function copyShareGuide() {
    const v = clean();
    const ver = (() => { try { return hasChrome ? 'v' + (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version) : ''; } catch (e) { return ''; } })();
    const text = (activeCountyCatalog && activeCountyCatalog.shareGuideText)
      ? String(activeCountyCatalog.shareGuideText).replace(/\{ver\}/g, ver || '最新版')
      : [
        '公文自動填入小幫手安裝與設定步驟：',
        '⚡ 讓桃園市公文系統一鍵簽辦、決行歸檔、免下載送校網發公告！',
        '',
        '1️⃣ 點這裡安裝擴充功能' + (ver ? `（目前 ${ver}）` : ''),
        'https://chromewebstore.google.com/detail/mgngigfchifffeiajgekeeadcoglcfbe',
        '2️⃣ 點 Chrome 右上角「🧩 拼圖」圖示，把本外掛釘選到工具列',
        '3️⃣ 點進外掛「⚙ 我的設定」→ 按「⬆ 匯入設定檔」選剛剛傳給您的 .json 檔，確認處室／職稱沒問題後按「💾 儲存並套用」就完成了！',
        '🎬 第一集・5 步驟完整教學：https://youtu.be/HjLUcOu5ylQ',
        '🎬 第二集・六個省時新功能：https://youtu.be/OOhAHfDaQBc',
        '',
        v.createUrl ? `（已預先幫大家填好校網：${shortSchoolUrl(v.createUrl)}）` : '（提醒：檔號與案次號請依自己負責的業務確認，遇到 306 未立案可直接在公文系統「檔號設定」點選後按「存進我的設定」）',
        '使用上有卡關隨時跟我說～',
      ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setMsg('✓ 已複製「校內同事安裝步驟」！可直接貼到校內教師群或私訊同事。', 'ok');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); setMsg('✓ 已複製「校內同事安裝步驟」！可直接貼到校內教師群或私訊同事。', 'ok'); }
      catch (e2) { setMsg('複製失敗，請手動複製安裝連結。', 'err'); }
      ta.remove();
    }
  }

  // ---------- 聚光燈跟隨式導覽教學（參考課程計畫審查） ----------
  const TOUR_DONE_KEY = 'gwTourDone';
  const TOUR_STEPS = [
    { sel: '#sec-me', block: 'center', title: '1. 填寫處室、職稱與貴校網址', desc: '先選自己的處室與職稱（校網公告會自動選你當發布者），也能勾選公文清單要顯示哪些按鈕。桃園市 XOOPS 校網貼學校首頁網址（如 https://www.ltes.tyc.edu.tw）就好；NSS 校網（網址裡有 /nss/）請貼處室公告頁的整串網址！' },
    { sel: '#sec-cls', block: 'center', title: '2. 設定我的檔號與案次號（01 或 1）', desc: '填入自己處室常用的檔號（分類號）、名稱與案次號（桃園各校可能是 01 或單數字 1，遇 306 未立案會停下來提醒您改，不會重複存檔）。也可在公文系統「檔號設定」直接點選「存進我的設定」；排第一個就是預設檔號。' },
    { sel: '#sec-tpl', block: 'start', title: '3. 客製我的擬辦範本與會辦對象', desc: '已內建常用範本可直接修改，公文清單與編輯頁會用純本機關鍵字幫你高亮推薦！有用到「出差研習」會辦時，記得把範例會辦對象改成貴校實際姓名。處室主任可以在下一區設定紫色「✍ 會辦」選單的意見。' },
    { sel: '#sec-io', block: 'center', title: '4. 組長／六處室主任一鍵範例與備份', desc: '已提供 5 位組長＋6 位處室主任一鍵範例，還能設定常用轉寄 Email 群組、匯出分享用設定檔（預設不含私人信箱名單）給同事匯入。' },
    { sel: '#savebar', block: 'end', title: '5. 按下「儲存並套用」就開工囉！', desc: '全部確認後按綠色「💾 儲存並套用」！之後隨時可點右上角「❓ 幫助」做一鍵環境檢查，或點「💬 使用回饋」到阿凱老師許願池回報與許願。' },
  ];
  let tourIdx = -1;
  let tourTimer = null;

  function getTourSteps() {
    return (activeCountyCatalog && Array.isArray(activeCountyCatalog.tourSteps) && activeCountyCatalog.tourSteps.length)
      ? activeCountyCatalog.tourSteps
      : TOUR_STEPS;
  }

  function placeTourCard() {
    if (tourIdx < 0) return;
    const steps = getTourSteps();
    const st = steps[tourIdx];
    const target = st && $(st.sel);
    const spot = $('#tut-spotlight');
    const card = $('#tut-card');
    if (!target || !spot || !card) return;
    const r = target.getBoundingClientRect();
    const pad = st.sel === '#savebar' ? 4 : 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // 區塊太高時把聚光燈裁在視窗可視範圍內，確保畫面俐落
    const sLeft = Math.max(4, r.left - pad);
    const sTop = Math.max(4, r.top - pad);
    const sRight = Math.min(vw - 4, r.right + pad);
    const sBottom = Math.min(vh - 4, r.bottom + pad);
    const sW = Math.max(40, sRight - sLeft);
    const sH = Math.max(40, sBottom - sTop);
    spot.style.left = `${sLeft}px`;
    spot.style.top = `${sTop}px`;
    spot.style.width = `${sW}px`;
    spot.style.height = `${sH}px`;

    const cw = card.offsetWidth || Math.min(390, vw - 24);
    const ch = card.offsetHeight || 220;
    let cx;
    let cy;
    if (st.sel === '#savebar') {
      // 底部儲存列：導覽卡浮在儲存列正上方靠右
      cx = Math.max(12, Math.min(vw - cw - 16, r.right - cw - 16));
      cy = Math.max(12, sTop - ch - 16);
    } else if (sRight + 18 + cw <= vw - 12) {
      // 桌機寬版面：導覽卡浮在高亮區塊右側（不遮擋區塊內容）
      cx = sRight + 18;
      cy = Math.max(12, Math.min(vh - ch - 16, sTop));
    } else if (sLeft - 18 - cw >= 12) {
      cx = sLeft - 18 - cw;
      cy = Math.max(12, Math.min(vh - ch - 16, sTop));
    } else if (sBottom + 14 + ch <= vh - 12) {
      cx = Math.max(12, Math.min(vw - cw - 12, sLeft));
      cy = sBottom + 14;
    } else {
      cx = Math.max(12, Math.min(vw - cw - 12, sLeft));
      cy = Math.max(12, sTop - ch - 14);
    }
    card.style.left = `${Math.round(cx)}px`;
    card.style.top = `${Math.round(cy)}px`;
  }

  function closeTour(markDone, scrollTop) {
    tourIdx = -1;
    clearTimeout(tourTimer);
    const ov = $('#tut-overlay');
    if (ov) ov.classList.remove('show');
    if (markDone) {
      try { localStorage.setItem(TOUR_DONE_KEY, '1'); } catch (e) { /* ignore */ }
    }
    if (scrollTop) {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      const firstInput = $('#office') || $('#title');
      if (firstInput) setTimeout(() => firstInput.focus({ preventScroll: true }), reduced ? 0 : 350);
    }
  }

  function showTour(idx) {
    const ov = $('#tut-overlay');
    if (!ov) return;
    const steps = getTourSteps();
    if (idx < 0) { closeTour(true, false); return; }
    if (idx >= steps.length) { closeTour(true, true); return; }
    tourIdx = idx;
    const st = steps[idx];
    ov.classList.add('show');
    $('#tut-tag').textContent = `步驟 ${idx + 1} / ${steps.length}`;
    $('#tut-title').textContent = st.title;
    $('#tut-desc').textContent = st.desc;
    $('#tut-prev').disabled = idx === 0;
    $('#tut-next').textContent = idx === steps.length - 1 ? '完成 ✓' : '下一步 →';
    const dots = $('#tut-dots');
    dots.textContent = '';
    steps.forEach((_, i) => dots.append(el('span', { class: 'tut-dot' + (i === idx ? ' active' : '') })));
    const target = $(st.sel);
    if (target && st.sel !== '#savebar') {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ block: st.block || 'center', behavior: reduced ? 'auto' : 'smooth' });
    }
    placeTourCard();
    clearTimeout(tourTimer);
    tourTimer = setTimeout(placeTourCard, 420);
  }

  if ($('#tour-open')) $('#tour-open').addEventListener('click', () => showTour(0));
  if ($('#tut-prev')) $('#tut-prev').addEventListener('click', () => showTour(Math.max(0, tourIdx - 1)));
  if ($('#tut-next')) $('#tut-next').addEventListener('click', () => showTour(tourIdx + 1));
  if ($('#tut-skip')) $('#tut-skip').addEventListener('click', () => closeTour(true));
  if ($('#tut-overlay')) $('#tut-overlay').addEventListener('click', (e) => { if (e.target === $('#tut-overlay')) closeTour(true); });
  window.addEventListener('resize', placeTourCard);
  window.addEventListener('scroll', placeTourCard, { passive: true });

  // ---------- 檢查更新與一鍵立即套用（Chrome 原生 API，免開開發人員模式） ----------
  function showUpdateBanner(ver) {
    const bar = $('#upd-bar');
    const btn = $('#check-update');
    const tag = $('#upd-tag');
    if (btn) btn.classList.add('has-new');
    if (tag) tag.textContent = '有新版!';
    if (!bar) return;
    $('#upd-text').textContent = `🆕 已下載新版本${ver ? ' v' + ver : ''}，不用開開發人員模式、也不用重開 Chrome！`;
    bar.hidden = false;
  }
  async function initUpdateBanner() {
    if (!hasChrome) return;
    try {
      const curVer = chrome.runtime.getManifest().version;
      const { pendingUpdateVer } = await chrome.storage.local.get('pendingUpdateVer');
      if (pendingUpdateVer && pendingUpdateVer !== curVer) showUpdateBanner(pendingUpdateVer);
    } catch (e) { /* ignore */ }
  }
  if ($('#check-update')) {
    $('#check-update').addEventListener('click', () => {
      if (!hasChrome || !chrome.runtime || !chrome.runtime.sendMessage) {
        setMsg('本機預覽模式無法檢查商店更新。', '');
        return;
      }
      const btn = $('#check-update');
      const lbl = btn.querySelector('.upd-lbl');
      const tag = $('#upd-tag');
      btn.disabled = true;
      if (lbl) lbl.textContent = '檢查中…';
      else btn.textContent = '🔄 檢查中…';
      chrome.runtime.sendMessage({ type: 'GW_CHECK_UPDATE' }, (res) => {
        btn.disabled = false;
        if (lbl) lbl.textContent = '檢查更新';
        else btn.textContent = '🔄 檢查更新';
        if (chrome.runtime.lastError || !res || !res.ok) {
          setMsg('⚠ 檢查更新失敗：' + ((res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || '請稍後再試'), 'err');
          return;
        }
        const curVer = chrome.runtime.getManifest().version;
        const guide = $('#upd-guide');
        if (res.status === 'update_available') {
          if (guide) guide.hidden = true;
          showUpdateBanner(res.version);
          setMsg(`🆕 找到新版本 v${res.version}！請點頁面上方「⚡ 立即套用更新」（套用後會自動為您開啟公文系統分頁）。`, 'ok');
          window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        } else if (res.status === 'throttled') {
          if (guide) {
            const guideText = $('#upd-guide-text');
            if (guideText) {
              guideText.replaceChildren(
                '⏳ ',
                el('b', { text: `Chrome 正在檢查更新冷卻中（目前 v${curVer}）` }),
                '：想立刻強制更新，請點右側按鈕開啟 ',
                el('code', { text: 'chrome://extensions' }),
                ' → 右上角打開「開發人員模式」→ 點左上角「更新」（更新完可再關掉）；或重開 Chrome 也會自動更新。'
              );
            }
            guide.hidden = false;
            window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          }
          setMsg(`目前版本 v${curVer}（Chrome 冷卻時間內無法重複檢查）。想立刻強制更新：開 chrome://extensions → 打開「開發人員模式」→ 點左上角「更新」，或重開 Chrome。`, '');
        } else {
          if (guide) guide.hidden = true;
          btn.classList.remove('has-new');
          if (tag) tag.textContent = '已最新';
          setMsg(`✓ 目前已是最新版本（v${curVer}）！`, 'ok');
        }
      });
    });
  }
  if ($('#open-extensions')) {
    $('#open-extensions').addEventListener('click', () => {
      if (hasChrome && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: 'chrome://extensions/' });
      } else {
        setMsg('請在網址列輸入 chrome://extensions 後，開啟右上角「開發人員模式」並點左上角「更新」。', '');
      }
    });
  }
  if ($('#apply-update')) {
    $('#apply-update').addEventListener('click', () => {
      if (!hasChrome || !chrome.runtime || !chrome.runtime.sendMessage) return;
      $('#apply-update').disabled = true;
      $('#apply-update').textContent = '套用中…';
      chrome.runtime.sendMessage({ type: 'GW_APPLY_UPDATE' });
    });
  }

  // ---------- 一鍵套用各組長公版範例 ----------
  const ROLE_PRESETS = {
    teaching: {
      office: '教務處', title: '教學組長',
      templates: [
        { label: '公告周知，鼓勵師生報名', text: '擬網路公告周知並轉知各班導師，鼓勵有興趣之師生踴躍報名參加。', level: '第二層決行' },
        { label: '轉知學年／領域教師參閱', text: '擬轉知相關學年及領域教師參閱辦理。', level: '第二層決行' },
        { label: '陳 鈞長 參酌', text: '陳 鈞長 參酌', level: '第一層決行' },
        { label: '依說明辦理', text: '依說明辦理', level: '第二層決行' },
        { label: '擬存參', text: '擬存參', level: '第二層決行' },
      ],
    },
    student: {
      office: '學務處', title: '生教組長',
      templates: [
        { label: '利用朝會與網站加強宣導', text: '擬公告於學校網站並利用集會時間向學生加強宣導，後存查。', level: '第二層決行' },
        { label: '轉知各班導師協助宣導', text: '擬轉知各班導師協助於班級宣導周知。', level: '第二層決行' },
        { label: '陳 鈞長 參酌', text: '陳 鈞長 參酌', level: '第一層決行' },
        { label: '依說明辦理', text: '依說明辦理', level: '第二層決行' },
        { label: '擬存參', text: '擬存參', level: '第二層決行' },
      ],
    },
    general: {
      office: '總務處', title: '事務組長',
      templates: [
        { label: '依說明辦理並存查', text: '擬依來文說明事項辦理，陳閱後存查。', level: '第二層決行' },
        { label: '公告周知並轉知相關同仁', text: '擬網路公告周知並轉知相關業務同仁配合辦理。', level: '第二層決行' },
        { label: '陳 鈞長 參酌', text: '陳 鈞長 參酌', level: '第一層決行' },
        { label: '擬存參', text: '擬存參', level: '第二層決行' },
      ],
    },
    counseling: {
      office: '輔導室', title: '輔導組長',
      templates: [
        { label: '公告周知並轉知親師生', text: '擬公告於學校網站並轉知全校親師生踴躍參與。', level: '第二層決行' },
        { label: '轉知特教／輔導團隊參閱', text: '擬轉知輔導及特教團隊同仁參閱辦理。', level: '第二層決行' },
        { label: '陳 鈞長 參酌', text: '陳 鈞長 參酌', level: '第一層決行' },
        { label: '擬存參', text: '擬存參', level: '第二層決行' },
      ],
    },
  };
  // 處室主任範例：會辦（co）、核稿（check）兩組，套用時放進「我的會辦／核稿意見」，不動擬辦範本
  const DIRECTOR_PRESETS = {
    acad_dir: {
      office: '教務處', title: '教務主任',
      co: [
        { label: '本處無意見，敬悉', text: '本處無意見，敬悉。', level: '第二層決行' },
      ],
      check: [
        { label: '如擬', text: '如擬', level: '第二層決行' },
        { label: '擬如擬，陳 鈞長 核示', text: '擬如擬，陳 鈞長 核示。', level: '第一層決行' },
        { label: '依計畫辦理，請留意期程', text: '依計畫辦理，請相關組別留意辦理期程。', level: '第二層決行' },
        { label: '閱畢，擬存查', text: '閱畢，擬存查。', level: '第二層決行' },
      ],
    },
    stud_dir: {
      office: '學務處', title: '學務主任',
      co: [
        { label: '配合宣導辦理', text: '擬如擬，配合宣導辦理。', level: '第二層決行' },
        { label: '本處無意見，敬悉', text: '本處無意見，敬悉。', level: '第二層決行' },
      ],
      check: [
        { label: '如擬', text: '如擬', level: '第二層決行' },
        { label: '擬如擬，陳 鈞長 核示', text: '擬如擬，陳 鈞長 核示。', level: '第一層決行' },
        { label: '閱畢，擬存查', text: '閱畢，擬存查。', level: '第二層決行' },
      ],
    },
    gen_dir: {
      office: '總務處', title: '總務主任',
      co: [
        { label: '同意動支，請依規定核銷', text: '同意於相關經費項下動支，請依會計規定辦理核銷事宜。', level: '第一層決行' },
        { label: '本處無意見，配合辦理', text: '本處無意見，配合辦理。', level: '第二層決行' },
      ],
      check: [
        { label: '如擬', text: '如擬', level: '第二層決行' },
        { label: '擬如擬，陳 鈞長 核示', text: '擬如擬，陳 鈞長 核示。', level: '第一層決行' },
        { label: '閱畢，擬存查', text: '閱畢，擬存查。', level: '第二層決行' },
      ],
    },
    coun_dir: {
      office: '輔導室', title: '輔導主任',
      co: [
        { label: '配合輔導團隊辦理', text: '擬如擬，配合輔導室團隊辦理。', level: '第二層決行' },
        { label: '本室無意見，敬悉', text: '本室無意見，敬悉。', level: '第二層決行' },
      ],
      check: [
        { label: '如擬', text: '如擬', level: '第二層決行' },
        { label: '擬如擬，陳 鈞長 核示', text: '擬如擬，陳 鈞長 核示。', level: '第一層決行' },
        { label: '閱畢，擬存查', text: '閱畢，擬存查。', level: '第二層決行' },
      ],
    },
    hr_dir: {
      office: '人事室', title: '人事主任',
      co: [
        { label: '擬同意公（差）假登記', text: '擬同意以公（差）假登記，課務請依規定辦理。', level: '第一層決行' },
        { label: '本室無意見，敬悉', text: '本室無意見，敬悉。', level: '第二層決行' },
      ],
      check: [
        { label: '如擬', text: '如擬', level: '第二層決行' },
        { label: '擬如擬，陳 鈞長 核示', text: '擬如擬，陳 鈞長 核示。', level: '第一層決行' },
        { label: '閱畢，擬存查', text: '閱畢，擬存查。', level: '第二層決行' },
      ],
    },
    acct_dir: {
      office: '會計室', title: '會計主任',
      co: [
        { label: '同意動支，請依規定核銷', text: '同意依規定動支，並請於期限內檢據辦理核銷。', level: '第一層決行' },
        { label: '敬悉，依預算科目辦理', text: '敬悉，請依相關預算科目及經費支用規定辦理。', level: '第二層決行' },
        { label: '本室無意見', text: '本室無意見。', level: '第二層決行' },
      ],
      check: [
        { label: '擬如擬，陳 鈞長 核示', text: '擬如擬，陳 鈞長 核示。', level: '第一層決行' },
        { label: '閱畢，擬存查', text: '閱畢，擬存查。', level: '第二層決行' },
      ],
    },
  };
  // 縣市分類表可以帶自己的範例（例如高雄版用高雄檔號）；沒有就用上面的範例
  const countyPresets = (key, fallback) => (activeCountyCatalog && activeCountyCatalog[key]) || fallback;
  // 縣市範例有帶檔號時一併套用（換成該縣市分類表的檔號）；沒有帶就保留既有檔號
  const applyPresetClasses = (p) => {
    if (!Array.isArray(p.classes) || !p.classes.length) return false;
    cfg.classes = p.classes.map((c) => ({ ...c }));
    return true;
  };
  document.querySelectorAll('[data-director-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = countyPresets('directorPresets', DIRECTOR_PRESETS)[btn.dataset.directorPreset];
      if (!p) return;
      cfg.office = p.office;
      cfg.title = p.title;
      const next = rawReview({ on: true, co: p.co, check: p.check });
      const key = (r) => JSON.stringify([r.co, r.check]);
      // 這一區還是空的、內建四個或別的範例（沒改過）就整組換；老師自己改過的一律留著，只補沒有的
      const untouched = [{ co: [], check: [] }, { co: globalThis.GW_DEFAULT_REVIEW_TEMPLATES }, countyPresets('reviewStart', {}), ...Object.values(countyPresets('directorPresets', DIRECTOR_PRESETS))].map((r) => key(rawReview(r)));
      const cur = cfg.reviewTemplates;
      const keep = !!cur && !untouched.includes(key(cur));
      let added = next.co.length + next.check.length;
      if (keep) {
        added = 0;
        for (const g of RV_GROUPS) {
          const have = new Set(cur[g.key].map((t) => t.label.trim()));
          const more = next[g.key].filter((t) => !have.has(t.label));
          cur[g.key].push(...more);
          added += more.length;
        }
        cur.on = true;
      } else cfg.reviewTemplates = next;
      const withCls = applyPresetClasses(p);
      renderAll();
      touch();
      setMsg(`已套用「${p.title}」範例：${keep ? `您改過的意見都留著，另外補上 ${added} 個` : `${added} 個意見放`}在「我的會辦／核稿意見」，擬辦範本沒有動。${withCls ? `檔號換成範例檔號（${p.classes.map((c) => c.cls).join('／')}），請依貴校實際檔號調整後` : '確認檔號後'}按「💾 儲存並套用」即可！`, 'ok');
    });
  });
  document.querySelectorAll('[data-role-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = countyPresets('rolePresets', ROLE_PRESETS)[btn.dataset.rolePreset];
      if (!p) return;
      cfg.office = p.office;
      cfg.title = p.title;
      cfg.templates = p.templates.map((t) => normTpl(t));
      const withCls = applyPresetClasses(p);
      renderAll();
      touch();
      setMsg(withCls
        ? `已套用「${p.title}」常用範本與範例檔號（${p.classes.map((c) => c.cls).join('／')}）。${p.templates.some((t) => /請改姓名/.test(t.coUnit || '')) ? '範本裡的「人事主任（請改姓名）」請改成貴校實際姓名，' : '請依貴校實際檔號調整，'}確認後按「💾 儲存並套用」！`
        : `已套用「${p.title}」常用範本（保留貴校校網網址與既有檔號）。確認檔號填好後按「💾 儲存並套用」即可！`, 'ok');
    });
  });
  if ($('#co-warn-jump')) {
    $('#co-warn-jump').addEventListener('click', () => {
      const ph = findPlaceholderCo();
      if (ph) applyFix({ field: 'unit', tpl: ph.tpl, unit: ph.unit, msg: `請將示範字「${ph.unit}」改成貴校實際會辦對象姓名，或取消勾選「要會辦」` });
    });
  }
  if ($('#go-odis-after-save')) {
    $('#go-odis-after-save').addEventListener('click', () => {
      const url = getOdisHomeUrl();
      if (hasChrome && chrome.tabs && chrome.tabs.create) chrome.tabs.create({ url });
      else window.open(url, '_blank', 'noopener');
    });
  }
  if ($('#apply-chief') && ED.chiefPreset) {
    $('#apply-chief').hidden = false;
    $('#apply-chief').addEventListener('click', () => {
      const p = ED.chiefPreset;
      const hadCls = cfg.classes.some((c) => /^\d{1,6}$/.test((c.cls || '').trim()));
      cfg.office = p.office || '';
      cfg.title = p.title || '';
      if (!hadCls) cfg.classes = (p.classes || []).map((c) => ({ ...c }));
      cfg.templates = (p.templates || []).map((t) => normTpl(t));
      renderAll();
      touch();
      const fallbackChiefMsg = (activeCountyCatalog && activeCountyCatalog.chiefPresetMsg)
        || '已載入資訊組長範例（注意：範例檔號 019／141 需依貴校今年是否已立案調整，確認後再按「💾 儲存並套用」）。';
      setMsg(
        hadCls
          ? '已載入資訊組長範例（保留您原本填好的檔號與校網網址）。確認後記得按「💾 儲存並套用」。'
          : fallbackChiefMsg,
        ''
      );
    });
  }

  // ---------- 事件 ----------
  $('#office').addEventListener('change', (e) => { cfg.office = e.target.value; touch(); });
  $('#title').addEventListener('input', (e) => { cfg.title = e.target.value; e.target.classList.remove('bad'); touch(); });
  if ($('#create-url')) $('#create-url').addEventListener('input', (e) => { cfg.createUrl = e.target.value; e.target.classList.remove('bad'); refreshCreateUrlHint(); touch(); });
  if ($('#append-file-type')) $('#append-file-type').addEventListener('change', (e) => { cfg.appendFileType = e.target.checked; touch(); });
  if ($('#include-docno-main')) $('#include-docno-main').addEventListener('change', (e) => { cfg.includeDocNoInMain = e.target.checked; touch(); });
  if ($('#save-folder-format')) $('#save-folder-format').addEventListener('change', (e) => { cfg.saveFolderFormat = normSaveFolderFormat(e.target.value); touch(); });
  if ($('#allow-decision-send')) $('#allow-decision-send').addEventListener('change', (e) => { cfg.allowDecisionSend = e.target.checked; touch(); });
  for (const k of Object.keys(DEF_UI_BTNS)) {
    const elChk = $('#btn-show-' + k);
    if (elChk) {
      elChk.addEventListener('change', (e) => {
        cfg.uiButtons = normUiBtns(cfg.uiButtons);
        cfg.uiButtons[k] = e.target.checked;
        touch();
      });
    }
  }
  if ($('#test-create-url')) {
    $('#test-create-url').addEventListener('click', () => {
      if (activeCountyCatalog && activeCountyCatalog.cmsTestUrl) {
        const url = activeCountyCatalog.cmsTestUrl;
        if (hasChrome && chrome.tabs && chrome.tabs.create) chrome.tabs.create({ url });
        else window.open(url, '_blank', 'noopener');
        return;
      }
      const raw = String((cfg && cfg.createUrl) || '').trim();
      if (raw && !normalizeCreateUrl(raw)) {
        $('#create-url').classList.add('bad');
        $('#create-url').focus();
        setMsg('⚠ 校網網址格式不對：請貼上桃園市學校網址（例如 https://www.ltes.tyc.edu.tw）', 'err');
        return;
      }
      if (!raw && !autoCreateUrl && !ED.defaultCreateUrl) {
        $('#create-url').classList.add('bad');
        $('#create-url').focus();
        setMsg('⚠ 請先在上方輸入貴校首頁網址（例如 https://www.smes.tyc.edu.tw），再按前往。', 'err');
        return;
      }
      const btn = $('#test-create-url');
      if (hasChrome && chrome.runtime && chrome.runtime.sendMessage) {
        btn.disabled = true;
        btn.textContent = '🚀 正在偵測處室公告頁…';
        chrome.runtime.sendMessage({ type: 'GW_OPEN_SCHOOL_CREATE', createUrl: raw, office: cfg.office || '' }, (res) => {
          btn.disabled = false;
          btn.textContent = '🚀 前往貴校新增公告頁（確認右下角綠色按鈕）';
          if (chrome.runtime.lastError || !res || !res.ok) {
            if (res && res.needPage) { $('#create-url').classList.add('bad'); $('#create-url').focus(); }
            setMsg('⚠ ' + ((res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || '開啟失敗'), 'err');
            return;
          }
          if (res.needPick) {
            setMsg('已開啟貴校的公告頁，但還查不到公告頁編號。請先登入校網、點進貴處室的公告列表，再把那一頁的網址貼到「貴校校網網址」並儲存。', '');
            return;
          }
          setMsg('✓ 已開啟貴校「新增公告」頁！確認右下角有綠色「📄 公文自動填入」按鈕即準備完成。', 'ok');
        });
      } else {
        const u = normalizeCreateUrl(raw) || autoCreateUrl || ED.defaultCreateUrl;
        if (u) window.open(u, '_blank', 'noopener');
      }
    });
  }
  if ($('#open-odis')) {
    $('#open-odis').addEventListener('click', () => {
      const url = getOdisHomeUrl();
      if (hasChrome && chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url });
      } else {
        window.open(url, '_blank', 'noopener');
      }
    });
  }
  if ($('#add-emgrp')) {
    $('#add-emgrp').addEventListener('click', () => {
      if (!Array.isArray(cfg.emailGroups)) cfg.emailGroups = [];
      if (cfg.emailGroups.length >= 10) { setMsg('最多可設定 10 組常用收件人群組', 'err'); return; }
      cfg.emailGroups.push({ name: '', to: '' });
      renderEmailGroups();
      touch();
      const rows = document.querySelectorAll('#emgrp-list .emgrp-row input');
      if (rows.length >= 2) rows[rows.length - 2].focus();
    });
  }
  if ($('#st-copy')) {
    $('#st-copy').addEventListener('click', async () => {
      const sign = ($('#st-sign') && $('#st-sign').textContent) || '0';
      const arch = ($('#st-archive') && $('#st-archive').textContent) || '0';
      const post = ($('#st-post') && $('#st-post').textContent) || '0';
      const em = ($('#st-email') && $('#st-email').textContent) || '0';
      const minText = ($('#st-min') && $('#st-min').textContent) || '';
      const txt = `【公文自動填入｜${currentMonthKey()} 本機使用統計】\n簽辦 ${sign} 件・歸檔 ${arch} 件・送校網 ${post} 件・轉寄／存檔 ${em} 件\n${minText}`;
      try { await navigator.clipboard.writeText(txt); setMsg('✓ 已複製本月省時小報告！', 'ok'); }
      catch (e) { setMsg('複製失敗', 'err'); }
    });
  }
  if ($('#st-reset')) {
    $('#st-reset').addEventListener('click', async () => {
      if (!window.confirm('要把本月的省時統計歸零重新計算嗎？')) return;
      const blankSt = { month: currentMonthKey(), sign: 0, archive: 0, post: 0, save: 0, email: 0 };
      if (hasChrome) await chrome.storage.local.set({ gwStats: blankSt });
      renderStats(blankSt);
      setMsg('✓ 已將本月省時小統計歸零。', 'ok');
    });
  }
  if ($('#env-check-btn') && $('#env-check-result')) {
    $('#env-check-btn').addEventListener('click', async () => {
      const box = $('#env-check-result');
      box.hidden = false;
      box.textContent = '檢查中…';
      const lines = [];
      const ver = (() => { try { return hasChrome ? (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version) : ''; } catch (e) { return ''; } })();
      lines.push(`• 外掛版本：${ver ? 'v' + ver : '本機預覽'}`);
      const hasTitle = !!String((cfg && cfg.title) || '').trim();
      const hasCls = !!(cfg && cfg.classes && cfg.classes.some((c) => /^\d{1,6}$/.test((c.cls || '').trim())));
      lines.push(`${hasTitle && hasCls ? '✓' : '⚠'} 基本設定：職稱${hasTitle ? '已填' : '未填'}、檔號${hasCls ? '已填' : '未填'}`);
      const curUrl = String((cfg && cfg.createUrl) || '').trim() || autoCreateUrl || ED.defaultCreateUrl || '';
      lines.push(`${curUrl && normalizeCreateUrl(curUrl) ? '✓' : '○'} 校網網址：${curUrl ? shortSchoolUrl(curUrl) : '未設定（選填，不影響簽辦／歸檔／轉寄）'}`);
      if (hasChrome && chrome.runtime && chrome.runtime.sendMessage && !(activeCountyCatalog && activeCountyCatalog.noConverter)) {
        const conv = await new Promise((resolve) => {
          chrome.runtime.sendMessage({ type: 'GW_PROBE_CONVERT' }, (r) => resolve(chrome.runtime.lastError ? null : r));
        });
        lines.push(conv && conv.installed
          ? '✓ Word 轉 PDF 本機元件：已安裝'
          : '○ Word 轉 PDF 本機元件：未安裝（選配，一般 PDF 與簽辦完全不受影響；需要時可在下方常見問題複製一鍵安裝指令）');
      }
      box.textContent = lines.join('\n');
    });
  }
  /* @GW_CONVERTER_CMD_START */
  const copyConvBtn = $('#copy-conv-cmd');
  if (copyConvBtn) {
    const CONV_INSTALL_CMD = 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=$env:LOCALAPPDATA+\'\\GongwenConverter\'; mkdir $d -Force|Out-Null; $b=\'https://raw.githubusercontent.com/cagoooo/tw-school-gongwen-autofill/main/extension/native/\'; \'gw-convert-host.bat\',\'gw-convert-host.ps1\',\'install-converter.bat\',\'install-converter.ps1\'|%{iwr -UseBasicParsing ($b+$_) -OutFile ($d+\'\\\'+$_)}; & ($d+\'\\install-converter.ps1\')"';
    copyConvBtn.addEventListener('click', async () => {
      const msgEl = $('#copy-conv-msg');
      try {
        await navigator.clipboard.writeText(CONV_INSTALL_CMD);
        if (msgEl) msgEl.textContent = '✓ 已複製！請在老師本人 Windows 帳號開一般命令提示字元（不用系統管理員）貼上按 Enter';
      } catch (e) {
        if (msgEl) msgEl.textContent = '⚠ 複製失敗，請改用 GitHub 下載 extension/native 執行 install-converter.bat';
      }
    });
  }
  /* @GW_CONVERTER_CMD_END */
  // 幫助與更新亮點抽屜（自動帶入版本號＋Tab 鎖焦點）
  const helpModal = $('#help-modal');
  let helpLastFocus = null;
  try {
    if (hasChrome && $('#help-ver')) $('#help-ver').textContent = `（v${chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version}）`;
  } catch (e) { /* ignore */ }
  function closeHelp() {
    if (!helpModal || helpModal.hidden) return;
    helpModal.hidden = true;
    if (helpLastFocus && helpLastFocus.focus) helpLastFocus.focus();
  }
  if ($('#help-open') && helpModal) {
    $('#help-open').addEventListener('click', () => {
      helpLastFocus = document.activeElement;
      helpModal.hidden = false;
      const closeBtn = $('#help-close');
      if (closeBtn) closeBtn.focus();
    });
    if ($('#help-close')) $('#help-close').addEventListener('click', closeHelp);
    helpModal.addEventListener('click', (e) => { if (e.target === helpModal) closeHelp(); });
    helpModal.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const list = [...helpModal.querySelectorAll('button:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.getClientRects().length);
      if (!list.length) return;
      const head = list[0];
      const tail = list[list.length - 1];
      if (e.shiftKey && document.activeElement === head) { e.preventDefault(); tail.focus(); }
      else if (!e.shiftKey && document.activeElement === tail) { e.preventDefault(); head.focus(); }
    });
  }
  $('#add-cls').addEventListener('click', () => { cfg.classes.push({ cls: '', name: '', caseNo: getDefaultCaseNo() }); renderClasses(); touch(); const rows = document.querySelectorAll('#cls-list .cls-row'); clsFieldOf(rows[rows.length - 1]).focus(); });
  $('#add-tpl').addEventListener('click', () => {
    cfg.templates.push({ label: '', text: '', level: '第二層決行', coUnit: '', coUnitParent: '', coUnits: [] });
    renderTemplates(); touch();
    const cards = document.querySelectorAll('#tpl-list .tpl');
    const last = cards[cards.length - 1];
    last.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    last.querySelector('input').focus({ preventScroll: true });
  });
  $('#review-on').addEventListener('change', (e) => {
    // 第一次打開：帶出原本內建的四個會辦意見當起點，核稿組由老師自己加
    if (!cfg.reviewTemplates) cfg.reviewTemplates = rawReview(countyPresets('reviewStart', { co: globalThis.GW_DEFAULT_REVIEW_TEMPLATES }));
    cfg.reviewTemplates.on = e.target.checked;
    renderReview();
    touch();
  });
  for (const g of RV_GROUPS) {
    $('#rv-add-' + g.key).addEventListener('click', () => {
      cfg.reviewTemplates[g.key].push({ label: '', text: '', level: '第二層決行' });
      renderReview();
      touch();
      const rows = document.querySelectorAll(`#rv-${g.key} .rv-row`);
      rows[rows.length - 1].querySelector('input').focus();
    });
  }
  $('#add-suggested').addEventListener('click', () => {
    const have = new Set(cfg.templates.map((t) => t.label.trim()));
    const add = SUGGESTED.filter((t) => !have.has(t.label));
    if (!add.length) { setMsg('建議範本都已經在清單裡了。', ''); return; }
    cfg.templates.push(...add.map((t) => ({ ...t })));
    renderTemplates(); touch();
    setMsg(`已加入 ${add.length} 個建議範本，記得儲存。`, '');
  });
  $('#export').addEventListener('click', exportFile);
  $('#import').addEventListener('click', () => $('#import-file').click());
  if ($('#copy-share')) $('#copy-share').addEventListener('click', copyShareGuide);
  if ($('#copy-store-url')) {
    $('#copy-store-url').addEventListener('click', async () => {
      const storeUrl = (activeCountyCatalog && activeCountyCatalog.storeUrl) || 'https://chromewebstore.google.com/detail/mgngigfchifffeiajgekeeadcoglcfbe';
      try {
        await navigator.clipboard.writeText(storeUrl);
        setMsg('✓ 已複製 Chrome 商店安裝網址，可以直接推薦給同事！', 'ok');
      } catch (e) {
        setMsg('複製失敗，網址為：' + storeUrl, 'err');
      }
    });
  }
  if ($('#copy-feedback-tpl')) {
    $('#copy-feedback-tpl').addEventListener('click', async () => {
      const ver = (() => { try { return hasChrome ? 'v' + (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version) : ''; } catch (e) { return ''; } })();
      const role = [cfg && cfg.office, cfg && cfg.title].filter(Boolean).join(' ') || '（請填處室／職稱）';
      const tpl = [
        `【公文自動填入 使用回饋／問題回報】`,
        `外掛版本：${ver || '（請填版本號）'}（${ED.label || '通用版'}）`,
        `使用身分：${role}`,
        `所在頁面：${(activeCountyCatalog && activeCountyCatalog.feedbackPageExample) || '（例：主辦公文／受會公文／會核公文／決行公文／校網新增公告）'}`,
        `遇到狀況或許願內容：`,
        `（請描述狀況，勿貼上機密公文或真實姓名～）`,
      ].join('\n');
      try {
        await navigator.clipboard.writeText(tpl);
        setMsg((activeCountyCatalog && activeCountyCatalog.feedbackCopiedMsg) || '✓ 已複製去識別化回報模板！直接貼到「阿凱老師的許願池」即可～', 'ok');
      } catch (e) {
        setMsg((activeCountyCatalog && activeCountyCatalog.feedbackFailMsg) || '複製失敗，請直接點「前往許願池」留言。', 'err');
      }
    });
  }
  $('#import-file').addEventListener('change', (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; });
  $('#save').addEventListener('click', () => save());
  $('#reload').addEventListener('click', () => { load(); setMsg('已還原成上次儲存的設定。', ''); });
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
    if (e.key === 'Escape' && helpModal && !helpModal.hidden) closeHelp();
    if (e.key === 'Escape' && tourIdx >= 0) closeTour(true);
  });

  async function load() {
    let storedGwCounty = '';
    if (hasChrome) {
      try {
        storedGwCounty = (await chrome.storage.local.get('gwCounty')).gwCounty || '';
      } catch (e) { /* ignore */ }
    }
    const urlCounty = (() => {
      try { return new URLSearchParams(location.search || '').get('county') || ''; } catch (e) { return ''; }
    })();
    const countyId = ED.county || storedGwCounty || urlCounty || '';
    activeCountyCatalog = getCatalog(countyId);
    applyCountyCatalogUi(activeCountyCatalog);
    initCountyClassPicker(activeCountyCatalog);

    const [saved, autoUrl, styleData] = await Promise.all([
      store.get(),
      store.getAutoCreateUrl(),
      hasChrome ? chrome.storage.local.get(['gwSchoolCaseStyle', 'gwCaseStyleDismissed']).catch(() => ({})) : Promise.resolve({}),
    ]);
    autoCreateUrl = autoUrl || '';
    schoolCaseStyle = (styleData && styleData.gwSchoolCaseStyle) || null;
    caseStyleDismissed = (styleData && styleData.gwCaseStyleDismissed) || '';
    cfg = saved ? {
      version: 1, office: saved.office || '', title: saved.title || '', createUrl: saved.createUrl || '',
      appendFileType: !!saved.appendFileType, includeDocNoInMain: !!saved.includeDocNoInMain,
      saveFolderFormat: normSaveFolderFormat(saved.saveFolderFormat),
      allowDecisionSend: !!saved.allowDecisionSend,
      uiButtons: normUiBtns(saved.uiButtons),
      emailGroups: rawEmailGroups(saved.emailGroups),
      classes: (saved.classes || []).map((c) => ({ ...c })),
      templates: (saved.templates || []).map((t) => normTpl(t)),
      reviewTemplates: rawReview(saved.reviewTemplates),
    } : blank();
    if (!cfg.classes.length) cfg.classes.push({ cls: '', name: '', caseNo: getDefaultCaseNo() });
    lastSavedOffice = cfg.office || '';
    lastSavedCreateUrl = cfg.createUrl || '';
    dirty = false;
    setBadge(!!saved);
    renderAll();
    // 若是從公文系統按「📤 送校網」因尚未設定校網網址而跳過來，優先顯示顯眼橫幅並直接聚焦到校網網址欄位
    const fix = await takeFix();
    let needUrl = false;
    if (hasChrome) {
      try {
        const { needCreateUrlHint } = await chrome.storage.local.get('needCreateUrlHint');
        if (needCreateUrlHint && Date.now() - needCreateUrlHint < 60000) {
          needUrl = true;
          chrome.storage.local.remove('needCreateUrlHint').catch(() => {});
          showUrlNeeded();
        }
      } catch (e) { /* ignore */ }
    }
    const tourDone = (() => { try { return localStorage.getItem(TOUR_DONE_KEY) === '1'; } catch (e) { return false; } })();
    if (fix) applyFix(fix);
    else if (!tourDone && !needUrl) setTimeout(() => showTour(0), 400);
  }
  if (ED.label) $('#ed-label').textContent = `（${ED.label}）`;
  try { if (hasChrome) $('#ver').textContent = (ED.label || '公文自動填入') + ' v' + (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version); } catch (e) { /* ignore */ }
  // 預設一律淺色模式（default-light-theme-first），使用者手動切換才進深色
  const DEFAULT_THEME = 'light';
  function applyTheme(t) {
    const mode = t === 'dark' ? 'dark' : DEFAULT_THEME;
    document.documentElement.dataset.theme = mode;
    const btn = $('#theme-toggle');
    if (btn) btn.textContent = mode === 'dark' ? '☀️ 淺色' : '🌙 深色';
  }
  applyTheme((() => { try { return localStorage.getItem('gwTheme') || DEFAULT_THEME; } catch (e) { return DEFAULT_THEME; } })());
  if ($('#theme-toggle')) {
    $('#theme-toggle').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('gwTheme', next); } catch (e) { /* ignore */ }
      applyTheme(next);
    });
  }
  function applyCountyCatalogUi(cat) {
    const goBtn = $('#go-odis-after-save');
    if (goBtn) {
      goBtn.textContent = (cat && cat.odisHomeLabel) || ED.odisHomeLabel || '🚀 前往桃園市公文系統開工';
    }
    const openBtn = $('#open-odis');
    if (openBtn) {
      openBtn.textContent = (cat && cat.openOdisLabel) || ED.openOdisLabel || '📂 開啟桃園市公文系統查檔號';
    }
    const testUrlBtn = $('#test-create-url');
    if (testUrlBtn) {
      if (!testUrlBtn.dataset.defaultLabel) testUrlBtn.dataset.defaultLabel = testUrlBtn.textContent;
      testUrlBtn.textContent = (cat && cat.cmsTestLabel) || testUrlBtn.dataset.defaultLabel;
    }
    const allowDecCb = $('#allow-decision-send');
    const allowDecRow = allowDecCb && allowDecCb.closest('label');
    if (allowDecRow) {
      // label.opt-chk 自己有 display 樣式，只設 hidden 蓋不掉，要一併設 style.display
      const hideDec = !!(cat && cat.hideAllowDecisionSend);
      allowDecRow.hidden = hideDec;
      allowDecRow.style.display = hideDec ? 'none' : '';
    }
    const storeBtn = $('#copy-store-url');
    if (storeBtn) storeBtn.hidden = !!(cat && cat.hideStoreCopyBtn);
    applyCountyUiText(cat);
  }
  // 縣市版說明文字：縣市目錄（例如 kcg-file-classes.js）的 uiText 逐條替換設定頁文字；沒有縣市目錄時完全不動
  // 每條規則：{ sel, closest?, hide?, text?, nodes?, attr?, value?, openUrl? }；nodes 以純 DOM API 建構，不使用 innerHTML
  const UI_SPEC_TAGS = new Set(['span', 'b', 'strong', 'small', 'code', 'li', 'p', 'summary', 'a', 'br']);
  const UI_SPEC_ATTRS = new Set(['class', 'id', 'style', 'aria-hidden', 'aria-label', 'target', 'rel']);
  function buildSpecNodes(items) {
    const out = [];
    for (const item of items) {
      if (item == null || item === false) continue;
      if (typeof item === 'string') { out.push(document.createTextNode(item)); continue; }
      const tag = String(item.t || '').toLowerCase();
      if (!UI_SPEC_TAGS.has(tag)) continue;
      const node = document.createElement(tag);
      if (item.attrs && typeof item.attrs === 'object') {
        for (const [k, v] of Object.entries(item.attrs)) {
          if (v == null || v === false) continue;
          if (k === 'href' && tag === 'a') {
            try {
              const u = new URL(String(v));
              if (u.protocol === 'http:' || u.protocol === 'https:') node.setAttribute('href', u.href);
            } catch (e) { /* 略過無效連結 */ }
          } else if (UI_SPEC_ATTRS.has(k)) {
            node.setAttribute(k, String(v));
          }
        }
      }
      if (typeof item.text === 'string') node.textContent = item.text;
      if (Array.isArray(item.c)) node.append(...buildSpecNodes(item.c));
      out.push(node);
    }
    return out;
  }
  function applyCountyUiText(cat) {
    if (!cat || !Array.isArray(cat.uiText)) return;
    for (const r of cat.uiText) {
      if (!r || !r.sel) continue;
      document.querySelectorAll(r.sel).forEach((found) => {
        const node = r.closest ? (found.closest(r.closest) || found) : found;
        if (r.hide) { node.hidden = true; node.style.display = 'none'; return; } // 有些元素自己設了 display，只設 hidden 蓋不掉
        if (typeof r.text === 'string') node.textContent = r.text;
        if (Array.isArray(r.nodes)) node.replaceChildren(...buildSpecNodes(r.nodes));
        if (r.attr) node.setAttribute(r.attr, String(r.value == null ? '' : r.value));
        if (r.openUrl && !node.dataset.gwOpenUrl) {
          // 換成新的按鈕，拿掉原本向商店檢查更新等行為，改成開啟指定網址
          const btn = node.cloneNode(true);
          btn.dataset.gwOpenUrl = r.openUrl;
          btn.addEventListener('click', (e) => { e.preventDefault(); window.open(r.openUrl, '_blank', 'noopener'); });
          node.replaceWith(btn);
        }
      });
    }
  }
  // 縣市目錄設了 pickerAtOpenOdis：拿掉「開啟公文系統查檔號」按鈕，把檔號速查清單放到那個位置；沒設（桃園版）就維持原位
  let pickerHome = null;
  function placeCountyClassPicker(picker, cat) {
    const openRow = $('#open-odis') && $('#open-odis').closest('.row-act');
    if (!pickerHome) pickerHome = { parent: picker.parentNode, next: picker.nextSibling };
    const atOpen = !!(cat && cat.pickerAtOpenOdis && openRow);
    if (openRow) { openRow.hidden = atOpen; openRow.style.display = atOpen ? 'none' : ''; }
    if (atOpen) {
      if (picker.previousElementSibling !== openRow) openRow.after(picker);
    } else if (pickerHome.parent && picker.parentNode !== pickerHome.parent) {
      pickerHome.parent.insertBefore(picker, pickerHome.next);
    }
  }
  function initCountyClassPicker(cat) {
    const picker = $('#county-cls-picker');
    const summary = $('#county-cls-summary');
    const groupSel = $('#county-cls-group');
    const searchIn = $('#county-cls-search');
    const resultsBox = $('#county-cls-results');
    if (!picker) return;
    placeCountyClassPicker(picker, cat);
    const groups = (cat && Array.isArray(cat.groups)) ? cat.groups : [];
    const list = (cat && Array.isArray(cat.list)) ? cat.list : [];
    if (!cat || !groups.length || !list.length) {
      picker.hidden = true;
      if (resultsBox) resultsBox.textContent = '';
      return;
    }
    picker.hidden = false;
    if (summary && cat.summary) summary.textContent = cat.summary;
    if (!groupSel || !searchIn || !resultsBox) return;
    if (cat.groupAriaLabel) groupSel.setAttribute('aria-label', cat.groupAriaLabel);
    if (cat.searchPlaceholder) searchIn.placeholder = cat.searchPlaceholder;
    if (cat.searchAriaLabel) searchIn.setAttribute('aria-label', cat.searchAriaLabel);
    groupSel.textContent = '';
    groupSel.append(el('option', { value: '', text: `全部大類（${list.length} 項）` }));
    for (const g of groups) {
      groupSel.append(el('option', { value: g.code, text: `${g.code} ${g.name}（${g.items.length}）` }));
    }
    const catLabel = cat.label ? `${cat.label}檔號` : '檔號';
    const defCase = cat.defaultCaseNo || '1';
    const render = () => {
      const gCode = groupSel.value;
      const q = (searchIn.value || '').trim().toLowerCase();
      const matched = list.filter((it) => {
        if (gCode && it.group !== gCode) return false;
        if (!q) return true;
        return it.cls.toLowerCase().includes(q) || it.name.toLowerCase().includes(q) || it.groupName.toLowerCase().includes(q);
      });
      resultsBox.textContent = '';
      if (!matched.length) {
        resultsBox.append(el('p', { class: 'hint', text: cat.emptyHint || '找不到符合條件的檔號。' }));
        return;
      }
      matched.slice(0, 50).forEach((it) => {
        const addBtn = el('button', {
          type: 'button',
          class: 'btn sm',
          text: '＋ 加入',
          'aria-label': `加入${catLabel} ${it.cls} ${it.name}`,
          onclick: () => {
            if (!cfg) return;
            if (cfg.classes.some((c) => String(c.cls || '').trim() === it.cls)) {
              setMsg(`檔號 ${it.cls} 已在清單中。`, '');
              return;
            }
            const entry = { cls: it.cls, name: it.name, caseNo: defCase };
            if (cfg.classes.length === 1 && !String(cfg.classes[0].cls || '').trim() && !String(cfg.classes[0].name || '').trim()) {
              cfg.classes[0] = entry;
            } else {
              cfg.classes.push(entry);
            }
            renderClasses();
            touch();
            setMsg(`已加入${catLabel} ${it.cls} ${it.name}（保存 ${it.years} 年），記得按下方「儲存並套用」。`, 'ok');
          },
        });
        const row = el('div', {
          style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);font-size:var(--fs-sm);',
        }, [
          el('span', { text: `${it.cls}　${it.name}（${it.years}年）` }),
          addBtn,
        ]);
        resultsBox.append(row);
      });
      if (matched.length > 50) {
        resultsBox.append(el('p', { class: 'hint', text: `共有 ${matched.length} 項，目前顯示前 50 項，請輸入關鍵字或選擇大類縮小範圍。` }));
      }
    };
    groupSel.onchange = render;
    searchIn.oninput = render;
    render();
  }
  initUpdateBanner();
  loadStats();
  load();
})();
