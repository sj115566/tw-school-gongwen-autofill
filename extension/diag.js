/*
 * 出錯時「📋 複製問題資訊」：產生可以直接貼給開發者的回報文字。
 * 原則：只輸出這個檔案裡寫好的固定文字（版本、畫面、步驟、錯誤代碼），原始錯誤訊息絕不輸出。
 * 原始訊息可能帶有公文系統原文、主旨、附件檔名、會辦人姓名、檔號，所以只拿來比對代碼。
 * 新增錯誤訊息時，請在 CODES 補一條（test/diag-copy.js 會檢查有沒有漏）。
 */
(function (root) {
  'use strict';
  const PLACES = {
    sign: '公文製作（簽辦／傳送）', archive: '公文製作（歸檔）', batch: '公文清單（批次歸檔）',
    list: '公文清單（送校網／存檔／轉寄）', email: '公文製作（轉寄 Email）', post: '校網公告面板',
  };
  const STEPS = ['便簽', '檔號', '決行層級', '內容', '會辦單位', '傳送', '標題', '發布者', '分類', '下架日期', '附件'];
  // 由上往下比對，先中先贏：越明確的放越前面
  const CODES = [
    ['A01', /分類號未立案|可能尚未立案|\b306\b/, '檔號還沒立案，或案次號位數不同'],
    ['A02', /Token|憑證已過期/i, '公文製作視窗登入過期'],
    ['A03', /編輯檔找不到|檔案不存在/, '公文系統找不到這份公文的編輯檔（404）'],
    ['A04', /公文系統已顯示提示/, '開始前公文系統已有提示視窗'],
    ['A05', /編輯畫面整個空白|畫面整個空白/, '公文系統開啟此件為空白編輯畫面（疑似後端草稿卡檔）'],
    ['S01', /已經在「決行」階段/, '公文已在決行階段，不能簽辦'],
    ['S02', /找不到右下角的「簽」/, '找不到「簽」按鈕'],
    ['S03', /因此沒有開啟便簽/, '公文系統跳出提示，便簽沒有開啟'],
    ['S04', /便簽沒有開出來/, '便簽沒有開出來'],
    ['S05', /找不到便簽編輯器/, '找不到便簽編輯器'],
    ['S06', /便簽沒有內容欄位/, '便簽沒有內容欄位'],
    ['S07', /便簽原本的內容沒有改動/, '老師選擇保留便簽原本的內容（不是出錯）'],
    ['F01', /還沒設定檔號/, '設定裡還沒填檔號'],
    ['F02', /找不到「檔號」按鈕/, '找不到「檔號」按鈕'],
    ['F03', /檔號設定視窗沒有開出來/, '檔號設定視窗沒有開出來'],
    ['F04', /設定檔號時公文系統提示/, '設定檔號時公文系統跳出提示'],
    ['F05', /保存年限沒有帶入/, '保存年限沒有帶入'],
    ['L01', /找不到「決行層級」按鈕/, '找不到「決行層級」按鈕'],
    ['L02', /決行層級視窗沒有開出來/, '決行層級視窗沒有開出來'],
    ['L03', /決行層級沒有「/, '決行層級沒有要選的項目'],
    ['L04', /決行層級沒有切換成功/, '決行層級沒有切換成功'],
    ['C01', /是示範名稱/, '會辦對象還是示範名稱'],
    ['C02', /單位清單裡找不到/, '單位清單找不到會辦對象或所屬單位'],
    ['C03', /找不到便簽上的「會辦單位」/, '找不到便簽上的「會辦單位」'],
    ['C04', /會辦單位設定視窗沒有開出來/, '會辦單位設定視窗沒有開出來'],
    ['C05', /找不到單位清單/, '找不到單位清單'],
    ['C06', /沒有加進會辦單位/, '會辦對象沒有加進去'],
    ['C07', /沒有切換成「平行會辦」/, '沒有切換成平行會辦'],
    ['T01', /這個畫面沒有「/, '這個畫面沒有傳送或歸檔功能'],
    ['T02', /因此沒有開出「線上簽核傳送」/, '公文系統跳出提示，傳送視窗沒有開啟'],
    ['T03', /傳送前自動存檔時系統說/, '傳送前自動存檔時公文系統跳出提示'],
    ['T04', /「線上簽核傳送」視窗沒有開出來/, '傳送視窗沒有開出來'],
    ['T05', /PIN 碼沒有記住/, '憑證 PIN 碼沒有被公文系統記住'],
    ['T06', /「線上簽核傳送」還開著/, '傳送視窗還開著，沒有送出'],
    ['T07', /已離開「線上簽核傳送」/, '已離開傳送視窗，沒有送出'],
    ['T08', /傳送方式/, '傳送方式和預期不同，已停止'],
    ['T09', /存檔後還沒有出現「傳送」按鈕/, '存檔後沒有出現「傳送」按鈕'],
    ['T12', /存檔未成功|目前是唯讀模式/, '存檔失敗、逾時或公文為唯讀模式，已安全暫停'],
    ['T10', /時公文系統說「|時系統說「/, '存檔或傳送時公文系統跳出提示'],
    ['T11', /已按確定，但公文系統尚未完成/, '按下確定後公文系統尚未完成送出（可能在等憑證簽章）'],
    ['B01', /沒收到歸檔結果/, '超過 90 秒沒收到歸檔結果'],
    ['D01', /公文系統回應/, '讀取附件清單失敗（可能已登出）'],
    ['D02', /沒有電子檔/, '這份公文沒有電子檔'],
    ['D03', /^下載「|下載「[^]*」失敗/, '附件下載失敗'],
    ['D04', /是空檔案/, '附件是空檔案'],
    ['D05', /沒有收到檔案/, '背景程式沒有收到檔案'],
    ['D06', /尚未設定貴校校網網址/, '還沒設定校網網址'],
    ['D09', /NSS 校網，只貼首頁/, 'NSS 校網只給了首頁，還沒貼公告頁'],
    ['D07', /整理轉寄/, '整理轉寄內容失敗'],
    ['D08', /解析元件未載入/, '公文解析元件沒有載入'],
    ['P01', /內容編輯器沒有回應/, '校網內容編輯器沒有回應'],
    ['P02', /填入內文失敗/, '校網內文填入失敗'],
    ['P03', /找不到 CKEditor/, '找不到校網內容編輯器'],
    ['P04', /找不到「附件」按鈕|附件下拉沒有顯示/, '校網附件功能沒有開出來'],
    ['P05', /檔案注入與拖放都被表單拒絕|檔案已注入但/, '校網附件沒有放進去'],
    ['P06', /找不到公告標題欄位/, '找不到校網標題欄位'],
    ['P07', /校網表單填入逾時/, '校網表單填入逾時'],
    ['P08', /填入 NSS 表單失敗/, '校網表單填入失敗'],
    ['P09', /有欄位沒填進去/, '校網有欄位沒填進去'],
    ['P10', /轉檔|轉 PDF|轉成 PDF/, '附件轉 PDF 失敗'],
    ['R01', /擴充功能沒有回應|message port closed|Receiving end does not exist/i, '外掛背景程式沒有回應'],
    ['R02', /Failed to fetch|NetworkError/i, '網路連線中斷'],
    ['R03', /InvalidPDF|Invalid PDF|PasswordException|No password given/i, 'PDF 檔案打不開或有密碼'],
  ];
  const UNKNOWN = ['X00', null, '未分類的錯誤'];
  const JS_ERRORS = ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'SecurityError', 'AbortError', 'QuotaExceededError', 'DataCloneError', 'NotFoundError'];

  function classify(msg) {
    const m = String(msg == null ? '' : msg);
    return (CODES.find(([, re]) => re.test(m)) || UNKNOWN)[0];
  }
  const known = (list) => STEPS.filter((s) => [].concat(list || []).includes(s));
  function env() {
    let ver = '';
    try { ver = 'v' + (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version); } catch (e) { /* 外掛剛更新時讀不到 */ }
    const ua = String((root.navigator && root.navigator.userAgent) || '');
    const br = (ua.match(/(Edg|Chrome)\/(\d+)/g) || []).pop() || '';
    const os = /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '其他系統';
    const label = root.GW_EDITION && root.GW_EDITION.label;
    return { ver: (ver || '讀不到') + (label ? `（${label}）` : ''), browser: `${br.replace('Edg/', 'Edge ').replace('/', ' ') || '讀不到'}／${os}` };
  }
  // info：{ place, code 或 msg, err, step, done, missing }，除了 msg／err 只用來比對，其餘都要在固定清單裡才會輸出
  function text(info) {
    const i = info || {};
    const raw = String(i.msg == null ? (i.err && i.err.message) || '' : i.msg);
    const code = i.code || classify(raw);
    const hit = CODES.find(([c]) => c === code) || UNKNOWN;
    const http = raw.match(/(?:回應|狀態碼)\s*[：:]?\s*([45]\d\d)(?!\d)|失敗（([45]\d\d)）/);
    const js = i.err && JS_ERRORS.includes(i.err.name) ? i.err.name : '';
    const extra = [http && 'HTTP ' + (http[1] || http[2]), js].filter(Boolean).join('、');
    const e = env();
    const t = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const step = known(i.step), done = known(i.done), missing = known(i.missing);
    return [
      '【公文自動填入 問題回報】',
      `外掛版本：${e.ver}`,
      `瀏覽器：${e.browser}`,
      `時間：${t.getFullYear()}/${p2(t.getMonth() + 1)}/${p2(t.getDate())} ${p2(t.getHours())}:${p2(t.getMinutes())}`,
      `畫面：${PLACES[i.place] || '其他'}`,
      step.length ? `停在：${step.join('、')}` : '',
      done.length ? `已完成：${done.join('、')}` : '',
      missing.length ? `沒填進去：${missing.join('、')}` : '',
      `錯誤代碼：${hit[0]} ${hit[2]}${extra ? `（${extra}）` : ''}`,
      '補充說明：（請寫一下當時按了什麼，不要貼公文內容或真實姓名）',
    ].filter(Boolean).join('\n');
  }
  async function write(str, doc) {
    const w = doc.defaultView || root;
    try { await w.navigator.clipboard.writeText(str); return true; } catch (e) { /* 改用舊方法 */ }
    const ta = doc.createElement('textarea');
    ta.value = str;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    doc.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = doc.execCommand('copy'); } catch (e) { /* 下面回報失敗 */ }
    ta.remove();
    return ok;
  }
  const LABEL = '📋 複製問題資訊';
  const TITLE = '只複製版本、步驟和錯誤代碼，不含公文內容與姓名';
  let backTimer = 0;
  async function copy(info, btn) {
    const ok = await write(text(info), btn.ownerDocument);
    btn.textContent = ok ? '✓ 已複製，貼給開發者即可' : '⚠ 複製失敗，請改用截圖';
    clearTimeout(backTimer);
    backTimer = setTimeout(() => { btn.textContent = LABEL; }, 4000);
    return ok;
  }
  // 做好一顆按鈕；info 可以是函式，按下時才取
  function button(doc, info, className, css) {
    const b = doc.createElement('button');
    b.type = 'button';
    if (className) b.className = className;
    if (css) b.style.cssText = css;
    b.textContent = LABEL;
    b.title = TITLE;
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); copy(typeof info === 'function' ? info() : info, b); });
    return b;
  }
  root.GW_DIAG = { classify, text, copy, button, LABEL, TITLE, CODES: CODES.map(([c, , t]) => [c, t]) };
})(typeof globalThis !== 'undefined' ? globalThis : this);
