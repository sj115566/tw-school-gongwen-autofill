/*
 * 便簽簽辦範本與檔號（兩版共用）
 * 預設值來自 edition.js（資訊組長版：阿凱老師的範本；各處室版：建議範本、沒有檔號）。
 * 使用者在「我的設定」存過的 gwConfig（chrome.storage.local）優先；讀到後「原地替換」陣列內容，
 * edms.js 等程式拿到的是同一個陣列，所以替換後不用重新取得。
 * 範本欄位：label 按鈕名稱、text 填入便簽的內容（可多行，{活動}{時間} 會從來文自動帶入）、
 *          level 決行層級、coUnit 會辦對象（選填）、coUnitParent 會辦對象所屬單位（會辦個人時填）
 */
(function (root) {
  'use strict';
  const E = root.GW_EDITION || {};
  const D = E.defaults || {};
  function normCoUnits(t) {
    if (t && Array.isArray(t.coUnits)) {
      return t.coUnits
        .map((x) => ({ unit: String(x && x.unit || '').trim(), parent: String(x && x.parent || '').trim() }))
        .filter((x) => x.unit);
    }
    const u = String(t && t.coUnit || '').trim();
    const p = String(t && t.coUnitParent || '').trim();
    return u ? [{ unit: u, parent: p }] : [];
  }
  function normTemplate(t) {
    const coUnits = normCoUnits(t);
    const first = coUnits[0] || { unit: '', parent: '' };
    return {
      label: String(t && t.label || '').trim(),
      text: String(t && t.text || ''),
      level: (t && t.level) || '第二層決行',
      coUnit: first.unit,
      coUnitParent: first.parent,
      coUnits,
      // 高雄版範本的「會辦方式」（'2' 分會、'1' 順會）；桃園版設定沒有這個欄位，就不加
      ...(t && (t.coMethod === '1' || t.coMethod === '2') ? { coMethod: t.coMethod } : {}),
    };
  }
  const copy = (a) => (a || []).map((x) => ({ ...x }));
  const templates = (D.templates || E.suggested || []).map((t) => normTemplate(t));
  const classes = copy(D.classes);
  root.GW_SUGGESTED_TEMPLATES = E.suggested || [];
  root.GW_SIGN_TEMPLATES = templates;
  root.GW_FILE_CLASSES = classes;
  root.GW_CONFIGURED = !!D.configured && templates.length > 0 && classes.length > 0;
  root.GW_PROFILE = { office: D.office || '', title: D.title || '' };
  // 「我的會辦／核稿意見」：處室主任在受會公文按紫色「✍ 會辦」用的意見，會辦（co）和核稿（check）分兩組存
  // 沒設定過、開關關掉或兩組都空的 → null，選單維持原本的樣子（四個內建意見＋擬辦範本）
  root.GW_DEFAULT_REVIEW_TEMPLATES = [
    { label: '敬悉', text: '敬悉。', level: '第二層決行' },
    { label: '本處室無意見', text: '本處室無意見，敬悉。', level: '第二層決行' },
    { label: '配合辦理', text: '敬悉，配合辦理。', level: '第二層決行' },
    { label: '同意會辦', text: '同意會辦。', level: '第二層決行' },
  ];
  function normReviewTemplates(r) {
    if (!r || r.on !== true) return null;
    const group = (kind) => (Array.isArray(r[kind]) ? r[kind] : []).map((t) => ({ ...normTemplate(t), kind })).filter((t) => t.label && t.text);
    const out = { co: group('co'), check: group('check') };
    return out.co.length + out.check.length ? out : null;
  }
  root.GW_REVIEW_TEMPLATES = null;
  root.GW_CO_SUMMARY = (t) => {
    const list = normCoUnits(t);
    if (!list.length) return '';
    return '＋會辦' + [...new Set(list.map((x) => x.parent || x.unit))].join('、');
  };

  // 簽辦前先檢查：會辦對象還是內建的範例字就一定送不出去。回傳「要帶老師去設定頁改哪一格」，沒問題回傳 null
  const DEMO_UNIT = /^(曾主任|人事主任（請改姓名）)$/;
  root.GW_CHECK_CO = (t) => {
    const bad = normCoUnits(t).find((x) => DEMO_UNIT.test(x.unit));
    if (!bad) return null;
    return { field: 'unit', tpl: String(t.label || ''), unit: bad.unit, msg: `「${bad.unit}」是範例字，請改成貴校實際會辦對象的全名` };
  };

  const DEFAULT_UI_BUTTONS = { post: true, save: true, email: true, sign: true, archive: true };
  function normUiButtons(u) {
    const out = { ...DEFAULT_UI_BUTTONS };
    if (u && typeof u === 'object') {
      for (const k of Object.keys(DEFAULT_UI_BUTTONS)) {
        if (typeof u[k] === 'boolean') out[k] = u[k];
      }
    }
    return out;
  }
  function normalizeEmailList(raw) {
    return String(raw || '')
      .replace(/[，、；;\r\n]+/g, ', ')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
  }
  function normEmailGroups(arr) {
    if (!Array.isArray(arr)) return [];
    return arr
      .map((g) => ({
        name: String((g && g.name) || '').trim().slice(0, 30),
        to: normalizeEmailList((g && g.to) || '').slice(0, 500),
      }))
      .filter((g) => g.name && g.to)
      .slice(0, 10);
  }
  root.GW_DEFAULT_UI_BUTTONS = DEFAULT_UI_BUTTONS;
  root.GW_UI_BUTTONS = normUiButtons(D.uiButtons);
  root.GW_EMAIL_GROUPS = normEmailGroups(D.emailGroups);
  root.GW_ALLOW_DECISION_SEND = !!D.allowDecisionSend;
  root.GW_NORM_EMAIL_GROUPS = normEmailGroups;
  root.GW_NORM_EMAIL_LIST = normalizeEmailList;

  // 純本機關鍵字推薦簽辦範本（零 AI、零外部上傳，只看主旨跟範本關鍵字比對）
  const RECOMMEND_GROUPS = [
    { tpl: /研習|開會|會議|出席|派員|公假|出差|培訓|增能|說明會/, subj: /開會|會議|說明會|研習|工作坊|講座|座談|研討|增能|培訓|觀議課|觀摩|出席|公假|派員|場次|議程/, reason: '主旨含研習／會議' },
    { tpl: /公告|周知|週知|轉知|宣導|校網|發布/, subj: /轉知|宣導|公告|週知|周知|廣為|函轉|簡章|比賽|競賽|徵選|徵文|活動|展覽|夏令營|冬令營|海報|報名/, reason: '主旨含轉知／活動公告' },
    { tpl: /填報|調查|統計|名冊|核報|回報|彙整|繳交/, subj: /填報|調查|統計|名冊|回報|彙整|檢送資料|繳交|名單|清冊/, reason: '主旨含填報／調查' },
    { tpl: /經費|補助|核銷|請款|採購|預算|動支/, subj: /經費|補助|核銷|撥款|請款|預算|採購|發票|領據|動支/, reason: '主旨含經費／核銷' },
    { tpl: /存查|閱|知悉|備查|簽核|核定/, subj: /核定|同意|備查|知悉|函復|復如/, reason: '主旨含核定／備查' },
    { tpl: /如擬|陳\s*鈞長|核示|擬同意/, subj: /簽請|核示|擬辦|陳核|同意|核准/, reason: '適合主管核示／如擬' },
    { tpl: /無意見|敬悉|配合辦理|同意會辦|會辦/, subj: /會辦|受會|配合|協辦|共同辦理|會銜/, reason: '適合受會／會核意見' },
    { tpl: /公[（(]?差[）)]?假|差勤|同意公/, subj: /公假|公差|出差|請假|差勤|研習.*假/, reason: '適合差勤／公假會核' },
  ];
  root.GW_RECOMMEND_TEMPLATE = (list, subject) => {
    const subj = String(subject || '').replace(/\s+/g, '');
    if (!subj || !Array.isArray(list) || !list.length) return null;
    let best = null;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!t || !t.label) continue;
      const hay = `${t.label} ${t.text || ''}`;
      let score = 0;
      let reason = '';
      for (const g of RECOMMEND_GROUPS) {
        if (g.tpl.test(hay) && g.subj.test(subj)) {
          score += 5;
          if (!reason) reason = g.reason;
        }
      }
      // 直接比對按鈕名稱裡的連續兩字詞
      const lbl = String(t.label).replace(/[\s（）()／/、，,]/g, '');
      for (let k = 0; k + 2 <= lbl.length; k++) {
        const bi = lbl.slice(k, k + 2);
        if (bi.length === 2 && !/^(的|與|及|或|本|請|依|各|並|於)$/.test(bi) && subj.includes(bi)) {
          score += 2;
          if (!reason) reason = `符合「${bi}」`;
        }
      }
      if (score >= 4 && (!best || score > best.score)) {
        best = { index: i, label: t.label, score, reason };
      }
    }
    return best ? { index: best.index, label: best.label, reason: best.reason } : null;
  };

  // 各校案次號格式工具（純本機：只記樣式 padded=01 / unpadded=1，絕不存文號、分類號或公文文字）
  function detectCaseStyle(caseNo) {
    const s = String(caseNo || '').trim();
    if (/^0\d+$/.test(s)) return 'padded';
    if (/^[1-9]$/.test(s)) return 'unpadded';
    return '';
  }
  function convertCaseNo(caseNo, targetStyle) {
    const s = String(caseNo || '').trim();
    if (targetStyle === 'unpadded' && /^0\d+$/.test(s)) return s.replace(/^0+/, '') || '1';
    if (targetStyle === 'padded' && /^[1-9]$/.test(s)) return '0' + s;
    return s;
  }
  function findCaseStyleMismatches(list, style) {
    if (!style || !Array.isArray(list)) return [];
    return list.filter((c) => {
      if (!c || !String(c.cls || '').trim()) return false;
      const cur = String(c.caseNo || '01').trim() || '01';
      return convertCaseNo(cur, style) !== cur;
    });
  }
  function applyCaseStyleToClasses(list, style) {
    if (!style || !Array.isArray(list)) return Array.isArray(list) ? list.map((c) => ({ ...c })) : [];
    return list.map((c) => {
      const cur = String((c && c.caseNo) || '01').trim() || '01';
      return { ...c, caseNo: convertCaseNo(cur, style) };
    });
  }
  // 只看「便簽」上已帶出保存年限的檔號（略過來文正文，避免誤拿發文機關的案次號格式）
  function extractCaseStyleFromDocs(docs) {
    for (const d of docs || []) {
      if (!d) continue;
      let clsText = '';
      let keepText = '';
      try {
        const liCls = d.querySelector && d.querySelector('ol#檔號 li[data-bullet*="檔"]');
        const liKeep = d.querySelector && d.querySelector('ol#檔號 li[data-bullet*="保存年限"]');
        if (liCls) clsText = (liCls.textContent || '').trim();
        if (liKeep) keepText = (liKeep.textContent || '').trim();
      } catch (e) { /* ignore */ }
      if (clsText && keepText) {
        const m = clsText.match(/\d{2,3}\s*\/\s*\d{1,6}\s*\/\s*(\d{1,4})/);
        const style = m ? detectCaseStyle(m[1]) : '';
        if (style) return { style, sample: style === 'unpadded' ? '1' : '01' };
      }
      const txt = String((d.body && (d.body.innerText || d.body.textContent)) || '');
      if (!txt || /受\s*文\s*者|發\s*文\s*字\s*號/.test(txt)) continue;
      if (!/便\s*簽|擬\s*辦/.test(txt)) continue;
      if (!/保存年限\s*[：:]\s*\S+/.test(txt)) continue;
      const m = txt.match(/檔\s*號\s*[：:]\s*\d{2,3}\s*\/\s*\d{1,6}\s*\/\s*(\d{1,4})/);
      const style = m ? detectCaseStyle(m[1]) : '';
      if (style) return { style, sample: style === 'unpadded' ? '1' : '01' };
    }
    return null;
  }
  root.GW_CASE_STYLE = {
    detectStyle: detectCaseStyle,
    convertCaseNo,
    findMismatches: findCaseStyleMismatches,
    applyToClasses: applyCaseStyleToClasses,
    extractFromDocs: extractCaseStyleFromDocs,
    sampleOf: (style) => (style === 'unpadded' ? '1' : style === 'padded' ? '01' : ''),
    labelOf: (style) => (style === 'unpadded' ? '單碼（例如 1）' : style === 'padded' ? '補零（例如 01）' : ''),
  };

  // 新校「第 1 份試跑安全帶」：僅對從未簽辦過、且未手動切過自動傳送開關的新手生效；老用戶不受影響
  root.GW_FIRST_SIGN_GUARD = (st) => {
    const s = st || {};
    if (typeof s.signAutoSend === 'boolean') return false;
    if (Number(s.gwSignSuccessCount) > 0) return false;
    if (s.gwStats && Number(s.gwStats.sign) > 0) return false;
    return true;
  };

  // 套用使用者存的設定；設定不完整就維持預設（資訊組長版的預設本來就能用）
  function apply(cfg) {
    if (cfg && cfg.uiButtons) root.GW_UI_BUTTONS = normUiButtons(cfg.uiButtons);
    if (cfg && Array.isArray(cfg.emailGroups)) root.GW_EMAIL_GROUPS = normEmailGroups(cfg.emailGroups);
    if (cfg && typeof cfg.allowDecisionSend === 'boolean') root.GW_ALLOW_DECISION_SEND = cfg.allowDecisionSend;
    if (cfg) root.GW_REVIEW_TEMPLATES = normReviewTemplates(cfg.reviewTemplates);
    const ok = !!(cfg && Array.isArray(cfg.templates) && cfg.templates.length && Array.isArray(cfg.classes) && cfg.classes.length);
    if (!ok) {
      // 只收受會公文的老師可以只存會辦意見、不填檔號；原本有填、後來刪光的，也不能繼續用舊檔號
      if (cfg && Array.isArray(cfg.classes) && !cfg.classes.length) { classes.length = 0; root.GW_CONFIGURED = false; }
      return;
    }
    root.GW_PROFILE = { office: cfg.office || '', title: cfg.title || '' };
    templates.splice(0, templates.length, ...cfg.templates.map((t) => normTemplate(t)).filter((t) => t.label && t.text));
    classes.splice(0, classes.length, ...cfg.classes.map((c) => ({
      cls: String(c.cls || '').trim(), name: String(c.name || '').trim(), caseNo: String(c.caseNo || '01').trim() || '01',
    })).filter((c) => c.cls));
    root.GW_CONFIGURED = templates.length > 0 && classes.length > 0;
  }
  root.GW_APPLY_CONFIG = apply;
  let ready = Promise.resolve();
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      ready = chrome.storage.local.get('gwConfig').then((r) => apply(r && r.gwConfig)).catch(() => {});
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area === 'local' && ch.gwConfig) {
          apply(ch.gwConfig.newValue);
          try { root.dispatchEvent && root.dispatchEvent(new Event('gw-config-changed')); } catch (e) { /* ignore */ }
        }
      });
    }
  } catch (e) { /* 擴充功能剛更新：用預設值 */ }
  root.GW_CONFIG_READY = ready;
})(typeof globalThis !== 'undefined' ? globalThis : this);
