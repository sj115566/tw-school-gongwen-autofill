/*
 * 測試四項借鏡自桃園他校工具的新功能（純本機、零 AI）：
 *   1. PDF 附件第 1～2 頁標題擷取（單行、折行合併、雜訊排除）
 *   2. 轉寄 Email 干擾檔過濾、速別標記、主旨／內文／連結組裝
 *   3. 本機關鍵字推薦簽辦範本（GW_RECOMMEND_TEMPLATE）
 *   4. 面板按鈕顯示開關（GW_UI_BUTTONS）預設與更新
 */
'use strict';
const assert = require('assert');
const P = require('../extension/parser.js');

// 模擬 pdf.js 輸出結構
function mkPdf(rows) {
  return {
    numPages: 1,
    pages: [{
      page: 1,
      width: 595,
      height: 842,
      links: [],
      items: rows.map((r) => ({ str: r.str, x: r.x || 72, y: r.y, w: r.w || 200, h: r.h || 12 })),
    }],
  };
}

let pass = 0;
function test(name, fn) {
  fn();
  console.log('✓', name);
  pass++;
}

test('擷取附件第 1 頁明確大標題（實施計畫）', () => {
  const pdf = mkPdf([
    { str: '附件1', y: 780, h: 11 },
    { str: '桃園市115學年度雙語課程亮點學校公開觀議課實施計畫', y: 740, h: 18 },
    { str: '一、依據：桃園市政府教育局函辦理', y: 690, h: 12 },
    { str: '二、目的：提升雙語教學品質', y: 660, h: 12 },
    { str: '三、對象：全市國民小學教師', y: 630, h: 12 },
    { str: '第 1 頁', y: 40, h: 10 },
  ]);
  assert.strictEqual(P.extractAttachmentTitle(pdf), '桃園市115學年度雙語課程亮點學校公開觀議課實施計畫');
});

test('擷取折行成兩列的附件標題（主標題＋實施計畫）', () => {
  const pdf = mkPdf([
    { str: '桃園市115年度數位學習深耕學校', y: 760, h: 17 },
    { str: '實施計畫', y: 736, h: 17 },
    { str: '一、依據：教育局年度計畫', y: 680, h: 12 },
    { str: '二、期程：115年1月至12月', y: 650, h: 12 },
    { str: '三、方式：線上與實體並行', y: 620, h: 12 },
    { str: '四、經費：相關經費由專案支應', y: 590, h: 12 },
  ]);
  assert.strictEqual(P.extractAttachmentTitle(pdf), '桃園市115年度數位學習深耕學校實施計畫');
});

test('排除只有雜訊或地址電話的附件第 1 頁', () => {
  const pdf = mkPdf([
    { str: '地址：330桃園市縣府路1號', y: 780, h: 12 },
    { str: '電話：03-3322101', y: 755, h: 12 },
    { str: '附件 2', y: 730, h: 12 },
    { str: '第 1 頁', y: 40, h: 12 },
  ]);
  assert.strictEqual(P.extractAttachmentTitle(pdf), '');
});

test('轉寄 Email：過濾操作手冊干擾檔與標示速別', () => {
  assert.strictEqual(P.isNoiseAttachment('文書編輯處理操作手冊.pdf'), true);
  assert.strictEqual(P.isNoiseAttachment('公文整合資訊系統操作手冊_v2.pdf'), true);
  assert.strictEqual(P.isNoiseAttachment('實施計畫.pdf'), false);
  assert.strictEqual(P.speedPrefix('最速件'), '【最速件】');
  assert.strictEqual(P.speedPrefix('速 件'), '【速件】');
  assert.strictEqual(P.speedPrefix('普通件'), '');

  const draft = P.buildEmailDraft({
    agency: '桃園市政府教育局',
    date: '中華民國115年12月18日',
    docNo: '桃教字第1150001234號',
    speed: '最速件',
    subject: '檢送「115年度資訊安全研習」簡章乙份，請查照。',
    sectionOrder: ['主旨', '說明'],
    paragraphs: { 說明: [{ level: 1, text: '一、研習訂於115年12月25日辦理。' }] },
    links: [{ url: 'https://example.edu.tw/apply', label: '報名表單' }],
  }, {}, ['115年度資訊安全研習_簡章.pdf'], ['文書編輯處理操作手冊.pdf']);
  assert.ok(draft.subject.startsWith('【最速件】'), draft.subject);
  assert.ok(draft.plainBody.includes('115年度資訊安全研習_簡章.pdf'));
  assert.ok(draft.htmlBody.includes('https://example.edu.tw/apply'));
  assert.ok(draft.gmailUrl.startsWith('https://mail.google.com/mail/?view=cm&fs=1&su='));
  assert.deepStrictEqual(draft.skipped, ['文書編輯處理操作手冊.pdf']);
});

test('本機關鍵字推薦範本與按鈕顯示開關', () => {
  globalThis.GW_EDITION = { defaults: { configured: true, templates: [], classes: [] } };
  delete require.cache[require.resolve('../extension/sign-templates.js')];
  require('../extension/sign-templates.js');
  const tpls = [
    { label: '網路公告周知', text: '網路公告周知', level: '第二層決行' },
    { label: '出差研習', text: '擬派員出席{活動}', level: '第一層決行' },
    { label: '經費核銷', text: '辦理補助經費核銷', level: '第一層決行' },
  ];
  const r1 = globalThis.GW_RECOMMEND_TEMPLATE(tpls, '召開115學年度雙語課程說明會開會通知');
  assert.ok(r1 && r1.label === '出差研習', JSON.stringify(r1));
  const r2 = globalThis.GW_RECOMMEND_TEMPLATE(tpls, '轉知本市115年環境教育繪本徵選活動簡章');
  assert.ok(r2 && r2.label === '網路公告周知', JSON.stringify(r2));
  const r3 = globalThis.GW_RECOMMEND_TEMPLATE(tpls, '檢送本案補助經費撥款核銷事宜');
  assert.ok(r3 && r3.label === '經費核銷', JSON.stringify(r3));
  assert.strictEqual(globalThis.GW_RECOMMEND_TEMPLATE(tpls, '毫無關聯的測試文字'), null);

  assert.strictEqual(globalThis.GW_UI_BUTTONS.post, true);
  globalThis.GW_APPLY_CONFIG({ uiButtons: { post: false, email: true } });
  assert.strictEqual(globalThis.GW_UI_BUTTONS.post, false);
  assert.strictEqual(globalThis.GW_UI_BUTTONS.save, true);
  assert.strictEqual(globalThis.GW_UI_BUTTONS.email, true);

  globalThis.GW_APPLY_CONFIG({ emailGroups: [{ name: '教務處', to: 'a@school.tyc.edu.tw, b@school.tyc.edu.tw' }, { name: '', to: 'x@y.z' }] });
  assert.strictEqual(globalThis.GW_EMAIL_GROUPS.length, 1);
  assert.strictEqual(globalThis.GW_EMAIL_GROUPS[0].name, '教務處');
});

test('轉寄草稿同步產出 AA/AAA 無障礙 HTML（含主旨與附件連結）', () => {
  const draft = P.buildEmailDraft({
    agency: '桃園市政府教育局',
    date: '中華民國115年12月18日',
    docNo: '桃教字第1150001234號',
    subject: '檢送「數位學習工作坊」實施計畫，請查照。',
    sectionOrder: ['主旨', '說明'],
    paragraphs: { 說明: [{ level: 1, text: '一、詳情請見 https://example.edu.tw/ws' }] },
    links: [
      { url: 'https://example.edu.tw/ws', label: '工作坊資訊' },
      { url: 'https://forms.gle/demoSignup123', label: '線上報名表單' },
    ],
  }, {}, [], []);
  assert.ok(draft.a11yHtml && /<(?:ol|ul|p)/i.test(draft.a11yHtml), draft.a11yHtml);
  assert.ok(draft.a11yHtml.includes('<strong>主旨：</strong>'), '應包含主旨：' + draft.a11yHtml);
  assert.ok(draft.a11yHtml.includes('https://forms.gle/demoSignup123'), '應包含附件報名連結：' + draft.a11yHtml);
  assert.ok(draft.a11yHtml.includes('另開新視窗'), draft.a11yHtml);
});

test('年底跨年公文下架日期、康熙部首字與跨中午 Google 日曆解析', () => {
  const decNow = new Date(2026, 11, 25, 10, 0, 0);
  // 12 月公文寫「1月15日前報名」（沒寫年份）→ 應推為隔年 2027-01-15，不可當成過去日期
  const cross = P.guessDisableTime({
    date: '中華民國115年12月25日',
    subject: '檢送「寒假營隊」簡章，請查照。',
    paragraphs: { 說明: [{ text: '二、請於1月15日前完成報名，營隊日期為1月18日至20日。' }] },
  }, decNow);
  assert.strictEqual(cross.value, '2027-01-20 23:59:59', JSON.stringify(cross));
  assert.ok(!cross.warning, '跨年未來日期不可誤報已過期：' + JSON.stringify(cross));

  // 康熙部首字「⽉」「⽇」正規化
  assert.strictEqual(P.cleanText('115年12\u2F4928\u2F47'), '115年12月28日');
  const kangxi = P.guessDisableTime({
    date: '中華民國115年12\u2F4920\u2F47',
    subject: '轉知活動，請查照。',
    paragraphs: { 說明: [{ text: '二、活動訂於12\u2F4930\u2F47辦理。' }] },
  }, decNow);
  assert.strictEqual(kangxi.value, '2026-12-30 23:59:59', JSON.stringify(kangxi));

  // Google 日曆：12 月公文沒寫年份的「1月15日」排在隔年 2027，且「上午9時至1時」不倒轉
  const calCross = P.buildCalendarUrl({
    date: '中華民國115年12月25日',
    subject: '召開「新學期資訊整備會議」',
    paragraphs: {
      會議資訊: [{ text: '開會時間：1\u2F4915\u2F47上午9時至1時' }],
    },
  });
  assert.ok(calCross && calCross.url.includes('20270115T090000%2F20270115T130000'), JSON.stringify(calCross));
});

test('Google 日曆新增連結解析與群組全形逗號自動修正', () => {
  const cal1 = P.buildCalendarUrl({
    agency: '龍科國小籌備處',
    date: '中華民國115年12月11日',
    docNo: '龍小籌字第1150000510號',
    subject: '召開「雙語課程亮點學校公開觀議課實施說明會」，請派員出席。',
    paragraphs: {
      會議資訊: [
        { level: 0, text: '開會時間：中華民國115年12月16日(星期三)上午10時至11時30分' },
        { level: 0, text: '開會地點：Google Meet 線上會議' },
      ],
    },
  });
  assert.ok(cal1 && cal1.hasTime === true, JSON.stringify(cal1));
  assert.ok(cal1.url.includes('20261216T100000%2F20261216T113000'), cal1.url);
  assert.ok(cal1.url.includes('location=Google%20Meet'), cal1.url);

  const cal2 = P.buildCalendarUrl({
    date: '中華民國115年12月11日',
    subject: '本市115年12月28日辦理資訊教育成果展',
    paragraphs: {},
  });
  assert.ok(cal2 && cal2.hasTime === false, JSON.stringify(cal2));
  assert.ok(cal2.url.includes('20261228%2F20261229'), cal2.url);

  assert.strictEqual(P.buildCalendarUrl({ subject: '沒有任何日期的公文', paragraphs: {} }), null);

  // 「依據○○115年12月24日…號函辦理」是來文的發文日，不是活動日期（2026-12-29 對照花蓮版時發現桃園也會誤抓）
  const calOf = (texts, subject) => P.buildCalendarUrl({
    date: '中華民國115年12月29日',
    subject: subject || '檢送「測試研習」實施計畫1份，請查照。',
    paragraphs: { 說明: texts.map((text) => ({ level: 1, text })) },
  });
  const event = '二、研習訂於116年1月21日上午9時至12時辦理。';
  for (const ref of [
    '一、依據測試部115年12月24日測教字第1150000001號函辦理。',
    '一、復貴校115年12月24日測教字第1150000001號函。',
    '一、本局115年12月24日測教字第1150000001號函諒達，請協助辦理。',
    '一、依據測試部 115 年 12 月 24 日測教字第 1150000001 號函及本市研習計畫辦理。',
  ]) {
    const c = calOf([ref, event]);
    assert.ok(c && c.url.includes('20270121T090000%2F20270121T120000'), ref + JSON.stringify(c));
    assert.strictEqual(calOf([ref, '二、請鼓勵所屬參加。']), null, ref); // 只有發文日就不給日曆，免得帶錯
  }
  // 同一段裡前半句是來文、後半句才是活動日期，時間也要跟著留住
  const sameLine = calOf(['依據測試部115年12月24日測教字第1150000001號函，研習訂於116年1月21日，上午9時至12時辦理。']);
  assert.ok(sameLine && sameLine.url.includes('20270121T090000%2F20270121T120000'), JSON.stringify(sameLine));
  // 主旨裡引用的來文日期一樣不算
  assert.strictEqual(calOf(['請鼓勵所屬參加。'], '轉知測試部115年12月24日測教字第1150000001號函，請查照。'), null);

  assert.strictEqual(
    globalThis.GW_NORM_EMAIL_LIST('a@smes.tyc.edu.tw，b@smes.tyc.edu.tw；c@smes.tyc.edu.tw\n'),
    'a@smes.tyc.edu.tw, b@smes.tyc.edu.tw, c@smes.tyc.edu.tw'
  );
});

test('處室主任關鍵字推薦與 allowDecisionSend 開關', () => {
  const dirTpls = [
    { label: '如擬', text: '如擬', level: '第二層決行' },
    { label: '本處無意見，敬悉', text: '本處無意見，敬悉。', level: '第二層決行' },
    { label: '同意動支，請依規定核銷', text: '同意依規定動支，請依會計規定辦理核銷。', level: '第一層決行' },
    { label: '擬同意公（差）假登記', text: '擬同意以公（差）假登記。', level: '第一層決行' },
  ];
  assert.strictEqual(globalThis.GW_RECOMMEND_TEMPLATE(dirTpls, '受會：有關本校校慶園遊會協助事項').label, '本處無意見，敬悉');
  assert.strictEqual(globalThis.GW_RECOMMEND_TEMPLATE(dirTpls, '簽請核示教師參加研習公假登記案').label, '擬同意公（差）假登記');
  assert.strictEqual(globalThis.GW_RECOMMEND_TEMPLATE(dirTpls, '本案經費動支核銷請核准').label, '同意動支，請依規定核銷');
  globalThis.GW_APPLY_CONFIG({ allowDecisionSend: true });
  assert.strictEqual(globalThis.GW_ALLOW_DECISION_SEND, true);
  globalThis.GW_APPLY_CONFIG({ allowDecisionSend: false });
  assert.strictEqual(globalThis.GW_ALLOW_DECISION_SEND, false);
});

console.log(`全部 ${pass} 項新功能單元測試通過！`);
