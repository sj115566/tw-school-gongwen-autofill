// 無障礙格式規則單元測試（不需要 PDF）：node test/unit.js
const assert = require('assert');
const P = require('../extension/parser.js');

const g = {
  subject: '檢送本校辦理研習，請查照。',
  sectionOrder: ['說明'],
  paragraphs: {
    說明: [
      { level: 1, text: '一、報名網址：https://forms.gle/abc123，請於期限內完成。' },
      { level: 1, text: '二、詳細資訊請見 https://www.example.edu.tw/news?id=1&x=2 。' },
      { level: 1, text: '三、聯絡信箱：someone@tyc.edu.tw' },
      { level: 1, text: '四、研習資訊如下:' },
      { level: 2, text: '(一)時間：115年12月1日' },
      { level: 2, text: '（二）地點：本校會議室' },
    ],
  },
  links: [],
};
const html = P.buildHtml(g, { links: [{ url: 'https://example.org/簡章.pdf', label: '研習簡章' }] });
console.log(html);

assert(!/>https?:\/\//.test(html), '連結文字不可是網址');
assert(/<a [^>]*>報名網址<\/a>/.test(html), '「報名網址：URL」要變成「報名網址」連結');
assert(/相關網頁（example\.edu\.tw）/.test(html), '沒有小標的網址要用網域說明');
assert(!/mailto:/.test(html), 'Email 不可加連結');
assert(/someone@tyc\.edu\.tw/.test(html), 'Email 文字要保留');
assert(/\(一\) 時間/.test(html) && /（二）地點/.test(html), '半形括號編號後補空格，全形不補');
assert(/研習資訊如下：/.test(html), '段尾半形冒號改全形');
assert(/title="PDF文件，另開新視窗"/.test(html), 'PDF 連結 title 標示格式');
assert(/<ol class="list-unstyled">/.test(html) && /<ol class="list-unstyled ps-3">/.test(html), '清單層級與 class');
assert(!/<h[12]/.test(html), '不可有 h1/h2');
assert.deepStrictEqual(P.checkA11y(html), [], '產生的內文要通過自我檢查');

// 自我檢查要抓得到違規
const bad = '<h2>標題</h2><p><a href="https://x.tw" target="_blank" title="x.tw 網站（另開新視窗）">https://x.tw</a>' +
  '<a href="mailto:a@b.tw">a@b.tw</a><a href="/a" title="另開新視窗">內部</a></p><img src="a.png">';
const probs = P.checkA11y(bad);
console.log(probs);
for (const kw of ['h1、h2', '直接放網址', 'Email', 'title 只能寫', '不可寫「另開新視窗」', 'alt', 'img-fluid']) {
  assert(probs.some((p) => p.includes(kw)), '應抓到：' + kw);
}
// 附件檔名：各種公文系統的「附件：」欄格式都要換成中文名稱，不留流水號
{
  const m1 = P.parseAttachmentMap('115年11研習整合文件 (376439638X_1150008525_ATTACH1.pdf)、報名表 (376439638X_1150008525_ATTACH2.odt)');
  assert.deepStrictEqual(m1.map((a) => a.name), ['115年11研習整合文件', '報名表']);
  const g1 = { subject: '檢送本校研習，請查照。', agency: '某某國中', attachmentMap: m1 };
  assert.strictEqual(P.renameAttachment('376439638X_1150008525_ATTACH2.odt', g1), '報名表.odt', 'ATTACH 序號對應');

  const m2 = P.parseAttachmentMap('AI世代的兒少網路安全與數位素養_座談會暨研習營.pdf(115AH00144_1_02143706367.pdf)');
  assert.deepStrictEqual(m2, [{ name: 'AI世代的兒少網路安全與數位素養_座談會暨研習營', file: '115AH00144_1_02143706367.pdf' }], '名稱已含 .pdf 時不重複');
  const g2 = { subject: '檢送本會與Google台灣合作辦理「AI世代座談會」簡章一份（如附件），請查照。', agency: '台灣展翅協會', attachmentMap: m2 };
  assert.strictEqual(P.renameAttachment('115AH00144_1_02143706367.pdf', g2), 'AI世代的兒少網路安全與數位素養_座談會暨研習營.pdf');
  assert.strictEqual(P.buildTitle(g2), '台灣展翅協會與Google台灣合作辦理「AI世代座談會」', '標題去「簡章一份（如附件）」並補機關');
  assert.strictEqual(P.mainDocFileName(g2), '台灣展翅協會與Google台灣合作辦理「AI世代座談會」（公文）.pdf');

  // 附件欄寫法對不上序號，但只有一個附件 → 直接對上
  const g3 = { subject: '轉知研習，請查照。', agency: '桃園市政府教育局', attachmentMap: [{ name: '實施計畫', file: 'abc.pdf' }] };
  assert.strictEqual(P.renameAttachment('9999999999_77777.pdf', g3, { total: 1 }), '實施計畫.pdf');
  // 附件欄沒寫 → 依副檔名推測符合 AA 無障礙的語意名稱（不再產生會被校網 AA 擋下的「_附件N」）
  const g4 = { subject: '轉知研習，請查照。', agency: '桃園市政府教育局', attachmentMap: [] };
  const meta4 = {};
  assert.strictEqual(P.renameAttachment('376439638X_1150008525_ATTACH2.pdf', g4, { meta: meta4 }), '研習_實施計畫.pdf');
  assert.strictEqual(meta4.inferred, true, '應標記為系統推測命名');
  // 多個同類型流水號附檔不撞名、且精簡引號內主題（不再被長標題截斷）
  const g5 = { subject: '檢送國立科學工藝博物館辦理「115學年度科技教育創意實作競賽」簡章，請查照。', agency: '桃園市政府教育局', attachmentMap: [] };
  const used5 = new Set();
  const f5a = P.renameAttachment('1150009999_ATTACH1.pdf', g5, { usedNames: used5 });
  const f5b = P.renameAttachment('1150009999_ATTACH2.pdf', g5, { usedNames: used5 });
  const f5c = P.renameAttachment('1150009999_ATTACH3.jpg', g5, { usedNames: used5 });
  assert.strictEqual(f5a, '115學年度科技教育創意實作競賽_實施計畫.pdf');
  assert.strictEqual(f5b, '115學年度科技教育創意實作競賽_活動簡章.pdf');
  assert.strictEqual(f5c, '115學年度科技教育創意實作競賽_活動海報.jpg');
  assert.deepStrictEqual(P.checkAttachmentA11y([{ name: f5a, include: true, isMain: false }, { name: f5b, include: true, isMain: false }]).summary, [], '推測出的語意 PDF 檔名應通過 AA 無障礙檢查');
  // 本來就是中文檔名 → 不動
  assert.strictEqual(P.renameAttachment('報名表.pdf', g4), '報名表.pdf');
}

// 網址被折成兩行要接回去；滿行折到下一行的「群連結：」不是小標（2026-11-17 小公視來文）
{
  const L = (text, right) => ({ text, right, h: 14 });
  const ps = P.joinParagraphs([
    L('１、《媒體放大鏡》中字預告：https://youtu.be', 300),
    L('/cZYsuce7zLk', 120),
    L('２、線上研習連結：https://meet.google.com/srt-zmcc-', 380),
    L('pzw。', 60),
    L('３、現承攬廠商設有專屬社群（LINE 社', 500),
    L('群連結：https://line.me/ti/g2/abc ），歡迎加入。', 300),
    L('(一)時間：115年12月9日', 200),
    L('地點：本校會議室', 160),
  ], 500);
  assert.strictEqual(ps[0].text.replace(/\s/g, ''), '１、《媒體放大鏡》中字預告：https://youtu.be/cZYsuce7zLk');
  assert.ok(/srt-zmcc-pzw。$/.test(ps[1].text), ps[1].text);
  assert.ok(/社群連結：https:\/\/line\.me/.test(ps[2].text.replace(/\s/g, '')), ps[2].text);
  assert.strictEqual(ps.length, 5, '短行後的「地點：」仍是新段落');
  console.log('通過：折行網址接回、滿行折行的「群連結：」不當小標');
}

// 網址後面直接接中文、附件連結名稱不可是項目編號（2026-11-19 教育產業工會來文）
{
  const g = { subject: '本會辦理抽獎活動，請宣傳周知。', agency: '桃園市教育產業工會', sectionOrder: ['說明'], paragraphs: { 說明: [
    { level: 1, text: '四、參加步驟：完整填寫表單https://forms.gle/WLYSJCk4xNu5yGZv9並送出就有機會獲贈超值好禮！(表單連結Qrcode放置附件-活動實施計畫)' },
  ] } };
  const it = (str, x, y) => ({ str, x, y, w: str.length * 7, h: 14 });
  const pdf = { pages: [{ items: [
    it('柒、參加步驟：', 36, 475), it('完整填寫表單並送出就有機會獲贈超值好禮！', 134, 475),
    it('https://forms.gle/WLYSJCk4xNu5yGZv9', 141, 455), it('表單連結', 295, 435), it('Qrcode', 355, 435), it('→', 404, 435),
    it('本會', 134, 375), it('FB', 166, 375), it('粉絲專頁連結', 183, 375), it('及', 267, 375), it('Qrcode', 284, 375), it('→', 334, 375),
    it('https://www.facebook.com/share/18x55dBXMM/', 134, 355), it('玖', 36, 315), it('二', 135, 135),
  ], links: [
    { url: 'https://forms.gle/WLYSJCk4xNu5yGZv9', rect: [139, 451, 388, 471] },
    { url: 'https://www.facebook.com/share/18x55dBXMM/', rect: [132, 351, 430, 371] },
    { url: 'http://www.teu.org.xn--tw)fb-zm6jx8zmjal11o/', rect: [357, 131, 551, 151] },
  ] }] };
  const links = P.labelLinks(pdf);
  assert.deepStrictEqual(links.map((l) => l.url), ['https://forms.gle/WLYSJCk4xNu5yGZv9', 'https://www.facebook.com/share/18x55dBXMM/'], '做壞的網址不收');
  assert.ok(links.every((l) => !/^[柒玖二]|、$|：$/.test(l.label)), JSON.stringify(links));
  const h = P.buildHtml(g, { links });
  assert.ok(h.includes('href="https://forms.gle/WLYSJCk4xNu5yGZv9"'), '網址不可吃進中文');
  assert.ok(/>完整填寫表單<\/a>並送出/.test(h), '網址前的「…表單」當連結文字，後面中文保留');
  assert.strictEqual((h.match(/forms\.gle\/WLYSJCk4xNu5yGZv9/g) || []).length, 1, '內文有的網址不再列進相關連結');
  assert.ok(/>桃園市教育產業工會FB粉絲專頁連結</.test(h), '「本會」換成發文機關：' + h);
  assert.deepStrictEqual(P.checkA11y(h), []);
  console.log('通過：網址後接中文、附件連結名稱、內文重複網址');
}

// 沒有 https:// 的網址（www.xxx、forms.gle/xxx）也要轉成連結，Email／檔名不可誤判（2026-11-30 教育產業工會團購票券來文）
{
  const mk = (text) => ({ subject: '', agency: '桃園市教育產業工會', sectionOrder: ['說明'], paragraphs: { 說明: [{ level: 1, text }] } });
  let h = P.buildHtml(mk('三、至本會網站www.teu.org.tw之「會員福利」→「優惠券團購」，請參酌附件一。'));
  assert.ok(h.includes('href="https://www.teu.org.tw"'), 'www 網址補 https:// 並成連結：' + h);
  assert.ok(/三、至<a [^>]*>本會網站<\/a>之「會員福利」/.test(h), '「至」留在連結外、連結文字是「本會網站」：' + h);
  assert.deepStrictEqual(P.checkA11y(h), []);
  h = P.buildHtml(mk('一、報名：forms.gle/AbC123xyz，或洽 abc@smes.tyc.edu.tw、附件ATTACH1.pdf、版本1.5。'));
  assert.ok(h.includes('href="https://forms.gle/AbC123xyz"'), '裸網址 forms.gle 成連結：' + h);
  assert.ok(/abc@smes\.tyc\.edu\.tw/.test(h) && !/href="[^"]*smes\.tyc/.test(h), 'Email 不加連結：' + h);
  assert.strictEqual((h.match(/<a /g) || []).length, 1, '檔名、版本號不誤判：' + h);
  h = P.buildHtml(mk('二、詳見 http://www.example.com.tw/a?b=1&c=2 說明。'));
  assert.strictEqual((h.match(/<a /g) || []).length, 1, 'https 網址只轉一次：' + h);
  assert.ok(P.checkA11y('<p>請上 www.teu.org.tw 查詢</p>').some((p) => /肉眼可見的網址/.test(p)), '無障礙檢查要抓得到裸露網址');
  assert.deepStrictEqual(P.checkA11y('<p>洽 abc@smes.tyc.edu.tw</p>'), [], 'Email 不算裸露網址');
  console.log('通過：www／裸網址轉連結、Email 與檔名不誤判、無障礙檢查抓得到肉眼可見網址');
}

// 左右對齊在網址中間塞空白、Meet 代碼少「-」、「１、1/13」是編號（2026-12-01 山腳國中來文）
{
  const L = (text, right) => ({ text, right, h: 16 });
  const ps = P.joinParagraphs([
    L('(二) 場次二：AI 智慧編修：AI Agent 協作升級自己的教學遊戲，', 500),
    L('１、1/13（三）14:10–16:00；', 300),
    L('４、線上研習連結：https://meet.go ogle.com', 455),
    L('/utkzqcc- nmu。', 270),
    L('五、詳見 https://www.example.com 及附件', 300),
  ], 500);
  assert.strictEqual(ps.length, 4, JSON.stringify(ps));
  assert.strictEqual(ps[1].level, 3, '「１、1/13」要當第 3 層編號');
  assert.strictEqual(ps[2].text, '４、線上研習連結：https://meet.google.com/utk-zqcc-nmu。');
  assert.ok(/https:\/\/www\.example\.com 及附件/.test(ps[3].text), '網址後的正常空白不動：' + ps[3].text);
  console.log('通過：網址中間的對齊空白、Meet 代碼補「-」、頓號後接日期的編號');
}

// 附件連結名稱：表格旁邊那格不是說明、網址自己一行看正上方、兩個附件同名要分開（2026-12-01 PBL 徵選附件）
{
  const it = (str, x, y, w) => ({ str, x, y, w: w || str.length * 13, h: 13 });
  const spaced = '前，將相關申請資料上傳雲端硬碟'.split('').map((c, i) => it(c, 122 + i * 30, 538, 13));
  const pdf2 = { pages: [{ items: [
    ...spaced, it('(', 122, 520, 6), it('https://forms.gle/QRNeRNajfxRjiF1L9', 128, 520, 227), it('，申請資料如有遺漏', 367, 520),
    // 表格：左格「核心素養(請填代碼) 國-E-A2…」、右格「參考資料-點選網頁左側【…】」＋網址
    it('核心素養', 68, 330), it('國-E-A2、國-E-B1…', 128, 314, 110), it('參考資料-點選網頁左側【國中小及普高-部定課程綱要】', 272, 330, 230),
    it('https://cirn.moe.edu.tw/Guildline/index.aspx?sid=11', 272, 314, 230),
    it('□四學模式 □遊戲式學習 □其他：_________', 41, 200, 300), it('沉浸教案示例', 462, 210, 80),
    it('https://proj.moe.edu.tw', 442, 196, 110),
  ], links: [
    { url: 'https://forms.gle/QRNeRNajfxRjiF1L9', rect: [126, 515, 358, 533] },
    { url: 'https://cirn.moe.edu.tw/Guildline/index.aspx?sid=11', rect: [269, 310, 505, 325] },
    { url: 'https://proj.moe.edu.tw/ivr/cp.aspx?n=7701', rect: [440, 192, 557, 206] },
  ] }] };
  const got = P.labelLinks(pdf2).map((l) => l.label);
  assert.deepStrictEqual(got, ['將相關申請資料上傳雲端硬碟', '國中小及普高-部定課程綱要', '沉浸教案示例'], JSON.stringify(got));
  const g = { subject: '徵選作業', sectionOrder: ['說明'], paragraphs: { 說明: [{ level: 1, text: '一、詳如附件。' }] } };
  const h = P.buildHtml(g, { links: [
    { url: 'https://forms.gle/SQxcJg6MbhqaXru97', label: '將相關申請資料上傳雲端硬碟', from: '徵選作業_附件1.pdf' },
    { url: 'https://forms.gle/QRNeRNajfxRjiF1L9', label: '將相關申請資料上傳雲端硬碟', from: '徵選作業_附件2.pdf' },
  ] });
  assert.ok(/>將相關申請資料上傳雲端硬碟（附件1）</.test(h) && />將相關申請資料上傳雲端硬碟（附件2）</.test(h), h);
  console.log('通過：表格旁格不當連結名稱、網址自己一行看上一行、同名連結補附件編號');
}

// 「本校科技中心辦理…」：去掉本校後補發文學校；已寫縣市全名的中心不重複補（2026-12-05 南崁國中來文）
{
  assert.strictEqual(P.buildTitle({ agency: '桃園市立南崁國民中學', subject: '檢送本校科技中心辦理「116年1月學生自主學習空間開放活動」實施計畫，請惠予公告，鼓勵貴校學生踴躍報名參加。' }),
    '桃園市立南崁國民中學科技中心辦理「116年1月學生自主學習空間開放活動」實施計畫');
  assert.strictEqual(P.buildTitle({ agency: '桃園市立大成國民中學', subject: '檢送本校桃園市大成自造教育及科技中心辦理115年11月教師研習，請查照。' }),
    '桃園市大成自造教育及科技中心辦理115年11月教師研習');
  console.log('通過：本校科技中心辦理→補上發文學校名');
}

// 附件欄寫「如說明五」、真正檔名在說明五裡；附檔無障礙檢查與命名選配（2026-12-15 KOMO 組長建議）
{
  const gKomo = {
    agency: '桃園市立平鎮國民中學',
    docType: '函',
    date: '中華民國115年12月15日',
    docNo: '桃鎮中教字第1150001234號',
    subject: '檢送學校開設「教師數位教學增能培訓課程」名稱及屬性標籤，請查照。',
    attachmentMap: [{ name: '如說明五', file: '376439638X_1150009999_ATTACH4.xlsx' }],
    paragraphs: {
      說明: [
        { level: 1, text: '五、檢附教師數位教學增能培訓架構(附件1)、全教網開課屬性標籤(附件2)、入口網開課專案類別(附件3)、修改已結案課程內容申請表(附件4)各1份。' },
      ],
    },
  };
  gKomo.bodyAttachmentMap = P.parseBodyAttachmentNames(gKomo);
  assert.deepStrictEqual(gKomo.bodyAttachmentMap, {
    1: '教師數位教學增能培訓架構',
    2: '全教網開課屬性標籤',
    3: '入口網開課專案類別',
    4: '修改已結案課程內容申請表',
  }, '應從說明五擷取 4 個附件的真實名稱');

  assert.strictEqual(P.renameAttachment('376439638X_1150009999_ATTACH1.pdf', gKomo, { total: 4, order: 1 }), '教師數位教學增能培訓架構.pdf');
  assert.strictEqual(P.renameAttachment('376439638X_1150009999_ATTACH2.png', gKomo, { total: 4, order: 2 }), '全教網開課屬性標籤.png');
  assert.strictEqual(P.renameAttachment('376439638X_1150009999_ATTACH3.png', gKomo, { total: 4, order: 3 }), '入口網開課專案類別.png');
  assert.strictEqual(P.renameAttachment('376439638X_1150009999_ATTACH4.xlsx', gKomo, { total: 4, order: 4 }), '修改已結案課程內容申請表.xlsx');
  assert.strictEqual(P.renameAttachment('如說明五.xlsx', gKomo, { total: 4, order: 4 }), '修改已結案課程內容申請表.xlsx', '原檔名直接叫「如說明五」也要換成真實名稱');

  // 另一種說明寫法：「附件1：…」
  const bm2 = P.parseBodyAttachmentNames({
    paragraphs: { 說明: [{ level: 1, text: '三、附件1：研習實施計畫、附件2：課程表。' }] },
  });
  assert.deepStrictEqual(bm2, { 1: '研習實施計畫', 2: '課程表' });

  // 選配開關：檔名補格式標示 (PDF)/(Excel)/(圖片)、公文本文加發文日期
  assert.strictEqual(
    P.renameAttachment('376439638X_1150009999_ATTACH1.pdf', gKomo, { total: 4, order: 1, appendFileType: true }),
    '教師數位教學增能培訓架構(PDF).pdf'
  );
  assert.strictEqual(P.applyFormatTag('教師數位教學增能培訓架構(PDF).pdf', true), '教師數位教學增能培訓架構(PDF).pdf', '已有 (PDF) 不重複加');
  assert.strictEqual(
    P.renameAttachment('376439638X_1150009999_ATTACH2.png', gKomo, { total: 4, order: 2, appendFileType: true }),
    '全教網開課屬性標籤(圖片).png'
  );
  assert.strictEqual(
    P.mainDocFileName(gKomo, { includeDocNoInMain: true, appendFileType: true }),
    '1151215函-學校開設「教師數位教學增能培訓課程」名稱及屬性標籤（公文）(PDF).pdf'
  );

  // 附檔無障礙檢查（WCAG 2.4.4＋圖片提醒）
  const attChk = P.checkAttachmentA11y([
    { name: '如說明五.xlsx', include: true, isMain: false },
    { name: '教師培訓_附件1.pdf', include: true, isMain: false },
    { name: '系統操作畫面.png', include: true, isMain: false },
    { name: '教師數位教學增能培訓架構.pdf', include: true, isMain: false },
    { name: '如說明五.xlsx', include: false, isMain: false },
  ]);
  assert.ok(attChk.perFile[0].some((w) => w.includes('WCAG 2.4.4') && w.includes('如說明五')), '應抓出「如說明五」');
  assert.ok(attChk.perFile[1].some((w) => w.includes('附件1') && w.includes('AA 無障礙會擋下')), '應明確警告「附件1」會被校網 AA 無障礙擋下');
  assert.ok(attChk.perFile[2].some((w) => w.includes('圖片檔')), '應溫和提醒圖片檔補文字說明');
  assert.deepStrictEqual(attChk.perFile[3], [], '清楚的 PDF 檔名應通過');
  assert.deepStrictEqual(attChk.perFile[4], [], '未勾選上傳的附檔不報警');
  console.log('通過：說明內文附件解析、如說明五過濾、命名選配開關與附檔無障礙檢查');
}

// 寬字距「主　旨：」與開會通知單「開會事由：」應可正常解析
{
  const makePdf = (rows) => ({
    pages: [{
      items: rows.map((str, i) => ({ str, x: 50, y: 700 - i * 20, w: str.length * 12, h: 14 })),
      links: [],
    }],
  });
  const pdfSpace = makePdf([
    '桃園市政府教育局 函',
    '發 文 日 期 ：中華民國115年12月18日',
    '主　旨：有關「英語讀者劇場競賽」一案，請查照。',
    '說　明：',
    '一、請鼓勵學生踴躍參加。',
  ]);
  const gSpace = P.parseGongwen(pdfSpace);
  assert.ok(P.looksLikeGongwen(pdfSpace), '寬字距主旨應辨識為公文');
  assert.strictEqual(gSpace.date, '中華民國115年12月18日', '寬字距發文日期應解析');
  assert.ok(gSpace.subject.includes('英語讀者劇場競賽'), '寬字距主旨應解析');
  assert.ok((gSpace.paragraphs['說明'] || []).length === 1, '寬字距說明應解析');

  const pdfMeet = makePdf([
    '桃園市範例國民小學 開會通知單',
    '開會事由：召開「115學年度雙語課程亮點學校公開觀議',
    '課實施說明會」，請貴校指派業務主任及承辦人員各1名出席。',
    '開會時間：中華民國115年12月16日(星期三)上午10時',
    '開會地點：Google Meet 線上會議，會議連結 https://meet.',
    'google.com/abc-defg-hij',
    '主持人：王小明校長',
    '聯絡人及電話：雙語辦公室林老師03-1234567#10',
    '出席者：範例國小、測試國小、示範國小',
    '列席者：',
    '副本：',
  ]);
  const gMeet = P.parseGongwen(pdfMeet);
  assert.ok(P.looksLikeGongwen(pdfMeet), '開會通知單應辨識為公文');
  assert.ok(gMeet.subject.includes('公開觀議課實施說明會'), '開會事由應當成主旨');
  assert.ok(!gMeet.subject.includes('開會時間'), '主旨不可吃進開會時間');
  assert.ok(!gMeet.subject.includes('範例國小'), '主旨不可吃進出席者名單');
  const htmlMeet = P.buildHtml(gMeet);
  assert.ok(htmlMeet.includes('開會時間：中華民國115年12月16日'), '內文應包含開會時間');
  assert.ok(htmlMeet.includes('https://meet.google.com/abc-defg-hij'), '跨行 Google Meet 網址應接回並轉成連結');
  assert.ok(htmlMeet.includes('主持人：王小明校長'), '內文應包含主持人');
  assert.ok(htmlMeet.includes('聯絡人及電話：雙語辦公室林老師'), '內文應包含聯絡人及電話');
  assert.ok(!htmlMeet.includes('範例國小'), '出席者名單應被截斷不進公告');
  // 保底：只有主旨沒有說明的簡函，也不應產生空白內文
  const gOnlySubj = P.parseGongwen(makePdf(['桃園市政府教育局 函', '主旨：測試單段公文，請查照。']));
  assert.ok(P.buildHtml(gOnlySubj).includes('測試單段公文'), '無說明段落時應保底輸出主旨');
  console.log('通過：寬字距「主　旨：」與開會通知單完整欄位分段解析');
}

// 短網址裸網域（apple.co/apl、pse.is/xxx、aka.ms/xxx、foo.ai）與「報名網址：」跨行接回轉成無障礙超連結
{
  const lines = [
    { x: 50, right: 500, h: 14, first: false, text: '二、旨揭課程資訊如下：' },
    { x: 64, right: 520, h: 14, first: false, text: '（一）課程主題：Mac｜轉用Mac，報名網址：apple.co/apl。' },
    { x: 64, right: 410, h: 14, first: false, text: '（二）課程主題：OS｜iPadOS 27 & macOS，報名網址：' },
    { x: 78, right: 190, h: 14, first: false, text: 'apple.co/apl。' },
    { x: 64, right: 500, h: 14, first: false, text: '（三）其他短網址：pse.is/5demo1、簡報網址：aka.ms/edu-demo、工具網站：demo.ai。' },
    { x: 50, right: 460, h: 14, first: false, text: '三、聯絡信箱：contact@mail.example.edu.tw，請勿誤判 user.id 或 this.is 或 計畫.pdf。' },
  ];
  const paras = P.joinParagraphs(lines, 540);
  const html = P.buildHtml({ subject: '測試', sectionOrder: ['說明'], paragraphs: { '說明': paras }, links: [] });
  assert.strictEqual((html.match(/href="https:\/\/apple\.co\/apl"[^>]*>報名網址<\/a>/g) || []).length, 2, '同行與跨行的 apple.co/apl 都應轉成「報名網址」超連結：\n' + html);
  assert.ok(html.includes('href="https://pse.is/5demo1"'), 'pse.is 短網址應轉成連結');
  assert.ok(html.includes('href="https://aka.ms/edu-demo"'), 'aka.ms 短網址應轉成連結');
  assert.ok(html.includes('href="https://demo.ai"'), '.ai 裸網域應轉成連結');
  assert.ok(!html.includes('href="https://user.id') && !html.includes('href="https://this.is') && !html.includes('href="https://mail.example'), '不應誤判 user.id、this.is 或 Email');
  assert.deepStrictEqual(P.findVisibleUrls(html), [], '轉完後不應殘留肉眼可見網址');
  console.log('通過：apple.co / pse.is / aka.ms / .ai 裸短網址與冒號跨行轉無障礙超連結');
}

// 存檔資料夾命名格式（文號在前／發文日期在前精簡或完整主旨／發文日期＋文號）與日期容錯
{
  assert.strictEqual(P.rocDateCompact('中華民國115年9月15日'), '1150915');
  assert.strictEqual(P.rocDateCompact('中華民國 115 年 9 月 5 日'), '1150905');
  assert.strictEqual(P.rocDateCompact('115/09/15'), '1150915');
  assert.strictEqual(P.rocDateCompact('2026-09-15'), '1150915');
  assert.strictEqual(P.rocDateCompact('無效日期'), '');

  const gAcc = {
    agency: '桃園市政府教育局',
    docType: '函',
    date: '中華民國115年9月15日',
    docNo: '桃教會字第1150000457號',
    subject: '為編製本局115年9月會計月報需要，請貴校協助查填115年度9月「重大計畫預算執行績效分析表」，並請依說明事項配合辦理，請查照。',
  };
  const metaAcc = {
    docNo: '1150000457',
    date: '115/09/16',
    subject: gAcc.subject,
    agency: gAcc.agency,
  };

  // 預設 docno_title：與既有用戶原行為完全一致
  assert.strictEqual(
    P.buildSaveFolder(gAcc, metaAcc).path,
    '公文/115年09月/1150000457_編製本局115年9月會計月報需要'
  );
  // date_title：發文日期在前＋精簡主旨
  assert.strictEqual(
    P.buildSaveFolder(gAcc, metaAcc, { saveFolderFormat: 'date_title' }).path,
    '公文/115年09月/1150915_編製本局115年9月會計月報需要'
  );
  // date_subject：發文日期在前＋完整主旨（保留「重大計畫預算執行績效分析表」）
  assert.strictEqual(
    P.buildSaveFolder(gAcc, metaAcc, { saveFolderFormat: 'date_subject' }).path,
    '公文/115年09月/1150915_為編製本局115年9月會計月報需要，請貴校協助查填115年度9月「重大計畫預算執行績效分析表」，並請依說明事項配合辦理，請查照'
  );
  // date_docno_title：發文日期＋文號＋精簡主旨
  assert.strictEqual(
    P.buildSaveFolder(gAcc, metaAcc, { saveFolderFormat: 'date_docno_title' }).path,
    '公文/115年09月/1150915_1150000457_編製本局115年9月會計月報需要'
  );
  // 跨月來文（8/31 發文、9/1 收文）：預設沿用清單收文月，發文日期模式改依發文年月歸類
  const gCross = { ...gAcc, date: '中華民國115年8月31日' };
  const metaCross = { ...metaAcc, date: '115/09/01' };
  assert.strictEqual(P.buildSaveFolder(gCross, metaCross, { saveFolderFormat: 'docno_title' }).month, '115年09月');
  assert.strictEqual(P.buildSaveFolder(gCross, metaCross, { saveFolderFormat: 'date_title' }).path, '公文/115年08月/1150831_編製本局115年9月會計月報需要');
  // 掃描檔無解析文字（g=null）→ 改用清單日期；連日期都沒有 → 退回文號不出現開頭底線
  assert.strictEqual(P.buildSaveFolder(null, metaAcc, { saveFolderFormat: 'date_title' }).path, '公文/115年09月/1150916_編製本局115年9月會計月報需要');
  assert.strictEqual(P.buildSaveFolder(null, { docNo: '1150000457', date: '', subject: '測試主旨' }, { saveFolderFormat: 'date_title', now: new Date(2026, 8, 1) }).path, '公文/115年09月/1150000457_測試主旨');
  // 超長完整主旨安全截斷且不留孤立標點；未知格式自動退回預設
  const longSubj = '為辦理本市115學年度第一學期國民中小學各領域教師專業成長研習暨課程計畫審查作業，請各校於規定日期前完成線上填報與紙本核章資料上傳作業，逾期不候，請查照。';
  const longRes = P.buildSaveFolder({ date: '中華民國115年9月15日', subject: longSubj }, metaAcc, { saveFolderFormat: 'date_subject' });
  assert.ok(longRes.folderName.startsWith('1150915_') && longRes.folderName.length <= 76 && !/[，,、；;：:（(「『_\-]$/.test(longRes.folderName), longRes.folderName);
  assert.strictEqual(P.normSaveFolderFormat('unknown'), 'docno_title');
  // 本文檔名：PDF 沒讀到發文日期但清單有日期時，使用 fallbackDate
  assert.strictEqual(
    P.mainDocFileName({ docType: '函', date: '', subject: '轉知研習，請查照。' }, { includeDocNoInMain: true, fallbackDate: '115/09/15' }),
    '1150915函-研習（公文）.pdf'
  );
  console.log('通過：存檔資料夾 4 種命名格式（文號／發文日期／完整主旨／日期＋文號）與跨月／掃描檔容錯');
}

// 標題尾巴的「原函與活動消息1份」要整串去掉，書名號裡面和沒有份數的不動（2026-12-24 自強國中實測回饋）
{
  const t = (subject) => P.buildTitle({ agency: '桃園市政府教育局', subject });
  assert.strictEqual(t('檢送教育部轉知「116年iWIN網路內容防護機構 - 網路安全校園宣導」原函與活動消息1份，請查照。'),
    '教育部轉知「116年iWIN網路內容防護機構 - 網路安全校園宣導」');
  assert.strictEqual(t('檢送教育部「某活動」原函影本1份，請查照。'), '教育部「某活動」');
  assert.strictEqual(t('檢送「某競賽」實施計畫及報名表各1份，請查照。'), '「某競賽」');
  assert.strictEqual(t('檢送「某研習」之簡章、海報及報名表各乙份，請查照。'), '「某研習」');
  assert.strictEqual(t('檢送某研習簡章及報名表各1份，請查照。'), '某研習簡章及報名表', '沒有書名號時只去掉「各1份」');
  // 不可誤刪：書名號後面接的是真正的內容，或沒有寫份數
  assert.strictEqual(t('檢送「某競賽」成果發表會簡章1份，請查照。'), '「某競賽」成果發表會');
  assert.strictEqual(t('轉知「某競賽」報名表填寫說明會，請查照。'), '「某競賽」報名表填寫說明會');
  assert.strictEqual(t('檢送本校科技中心辦理「某活動」實施計畫，請查照。'), '桃園市政府教育局科技中心辦理「某活動」實施計畫');
  console.log('通過：標題尾巴的原函、簡章、報名表等附件清單整串去掉');
}

// 活動日期已過要提醒；發文日以前的日期多半是引用別的公文，不算（2026-12-24）
{
  const now = new Date(2026, 11, 24, 14, 58, 0);
  const doc = (text, extra = {}) => ({
    date: '中華民國115年12月16日', subject: '檢送「某活動」1份，請查照。', sectionOrder: ['說明'],
    paragraphs: { 說明: [{ text: '一、依據教育部115年12月14日臺教資通字第1150000000號函辦理。' }, { text }] }, ...extra,
  });
  const past = P.guessDisableTime(doc('二、旨揭活動自即日起至115年12月20日止，貴校得洽主辦單位申請。'), now);
  assert.ok(/115年12月20日/.test(past.warning) && /已經過了/.test(past.warning), JSON.stringify(past));
  assert.strictEqual(past.value, '2027-01-14 14:58:00', '過期時仍先給預設 21 天，不可填成過去的時間');
  const noYear = P.guessDisableTime(doc('二、請於12月20日前完成報名。'), now);
  assert.ok(/115年12月20日/.test(noYear.warning), '沒寫年份也要認得');
  const none = (r, why) => assert.ok(!r.warning, why + '：' + JSON.stringify(r));
  none(P.guessDisableTime(doc('二、活動至115年12月31日止。'), now), '還沒到期');
  none(P.guessDisableTime(doc('二、報名至115年12月20日止，活動日期116年1月10日。'), now), '還有未來日期');
  none(P.guessDisableTime(doc('二、活動至115年12月24日止。'), now), '最後一天當天還沒過');
  none(P.guessDisableTime(doc('二、本局115年11月3日函諒達。'), now), '發文日以前的日期是引用別的公文');
  none(P.guessDisableTime(doc('二、請鼓勵師生參加。'), now), '沒有日期');
  none(P.guessDisableTime(doc('二、活動至115年12月20日止。', { date: '' }), now), '讀不到發文日期就不猜');
  console.log('通過：活動日期已過會提醒，引用舊公文的日期不誤報');
}

// 公文 PDF 折行與騎縫章（比照原專案 v2.0.0，資料皆為虛構，位置照真公文）
{
  const it = (str, x, y, h = 16) => ({ str, x, y, h, w: [...str].reduce((n, ch) => n + (ch.charCodeAt(0) < 256 ? h / 2 : h), 0) });
  const page = (items, no = 1) => ({ page: no, items, links: [], width: 595, height: 842 });
  const head = [it('虛構市政府　函', 234, 749, 20), it('受文者：虛構國民小學', 72, 640), it('主旨：虛構研習，請踴躍參加。', 72, 480), it('說明：', 72, 420)];
  const parse = (...pages) => P.parseGongwen({ numPages: pages.length, pages });
  const html = (g) => P.buildHtml(g, { links: [] });
  const paras = (g) => g.paragraphs['說明'].map((x) => x.text.replace(/\s+/g, ''));

  // 單獨一行的研習代碼、日期是內文；頁碼、收文章、文號條碼照樣拿掉
  const codes = parse(
    page([...head, it('一、請於下列日期前報名：', 84, 390), it('116/1/20前完成。', 116, 361), it('二、研習代碼如下：', 84, 332), it('(一)基礎組：研習代碼', 100, 87),
      it('1150009999', 391, 20, 11), it('115/12/22', 430, 34, 11), it('115/12/23', 80, 200, 11), it('6', 290, 30, 16)]),
    page([it('1234567', 132, 760), it('(二)進階組：研習代碼', 100, 732), it('7654321', 132, 703), it('三、請查照。', 84, 675), it('7', 100, 640, 11), it('正本：虛構', 72, 600, 12)], 2),
  );
  assert.deepStrictEqual(paras(codes), ['一、請於下列日期前報名：116/1/20前完成。', '二、研習代碼如下：', '(一)基礎組：研習代碼1234567', '(二)進階組：研習代碼7654321', '三、請查照。']);

  // 高雄版先前重現的案例：研習代碼 5234567、日期 115/12/31 折到下一行自己成一行
  const kcg = parse(page([...head, it('一、本研習請各校教師踴躍報名參加，研習代碼為', 84, 390), it('5234567', 116, 361), it('二、請各校於下列日期前完成線上報名作業：', 84, 332), it('115/12/31', 116, 303), it('三、請查照。', 84, 274)]));
  assert.deepStrictEqual(paras(kcg), ['一、本研習請各校教師踴躍報名參加，研習代碼為5234567', '二、請各校於下列日期前完成線上報名作業：115/12/31', '三、請查照。']);

  // 真的頁碼照樣拿掉：頁面底部（y <= 60）、居中、右半邊，或字級跟內文不同
  const pageNo = parse(page([...head, it('一、請查照。', 84, 390), it('二、請踴躍參加。', 84, 361),
    it('1', 290, 30), it('2', 116, 50), it('3', 300, 330), it('4', 400, 300), it('115/12/30', 300, 270), it('5', 116, 240, 9), it('116/1/2', 116, 220, 9)]));
  assert.deepStrictEqual(paras(pageNo), ['一、請查照。', '二、請踴躍參加。']);
  // 前面沒有內文可比字級（頁首附近單獨的數字）也照舊拿掉
  const noRecent = parse(page([it('8', 100, 800), it('虛構市政府　函', 234, 749, 20), it('受文者：虛構國民小學', 72, 640), it('主旨：虛構研習，請踴躍參加。', 72, 480), it('說明：', 72, 420), it('一、請查照。', 84, 390)]));
  assert.deepStrictEqual(paras(noRecent), ['一、請查照。']);

  // 右邊騎縫章的數字不可混進主旨、內文，也不可讓整篇每一行都被當成沒寫滿而拆開
  const full = '一、請貴校依據虛構經費核定表儘速辦理相關事宜，並請於112';
  const seam = parse(page([it('虛構市政府　函', 234, 749, 20), it('受文者：虛構國民小學', 72, 640), it('主旨：', 72, 480), it('本縣虛構研習補助申請案，請貴校承辦人於113年2月29日', 120, 480), it('4', 567, 480, 14),
    it('前完成申請，請查照。', 120, 452), it('說明：', 72, 420), it(full, 84, 390), it('3', 567, 390, 14), it('年11月17日前送達。', 116, 361)]));
  assert.strictEqual(seam.subject, '本縣虛構研習補助申請案，請貴校承辦人於113年2月29日前完成申請，請查照。');
  assert.deepStrictEqual(paras(seam), [full + '年11月17日前送達。']);

  // 折行後開頭像編號的後半句要接回去；真的 (一)(二) 照舊分項
  const row = '二、為儘速辦理虛構補助款撥付作業，請於111年6月10日';
  const wrap = parse(page([...head, it('一、依據虛構採購契約第十條第三項及同契約第十一條第', 84, 390), it('一、二項規定辦理。', 116, 361), it(row, 84, 332), it('(五)前檢附領據。', 116, 303), it('(一)領據一份。', 100, 274),
    it('(二)另依虛構市政府115年1月2日虛構教育字', 100, 245), it('第1150009999號函辦理。', 132, 216)]));
  assert.deepStrictEqual(paras(wrap), ['一、依據虛構採購契約第十條第三項及同契約第十一條第一、二項規定辦理。', row + '(五)前檢附領據。', '(一)領據一份。', '(二)另依虛構市政府115年1月2日虛構教育字第1150009999號函辦理。']);
  assert.strictEqual(P.parseGongwen({ numPages: 1, pages: [page([...head, it(row, 84, 332), it('(五)前檢附領據。', 116, 303)])] }).paragraphs['說明'][0].level, 1, '接回去的段落維持上一行的層級');
  const real = parse(page([...head, it('一、虛構營隊時間為116年1月31日', 84, 390), it('(一)上午報到。', 100, 361), it('(二)下午結束。', 100, 332)]));
  assert.deepStrictEqual(paras(real), ['一、虛構營隊時間為116年1月31日', '(一)上午報到。', '(二)下午結束。']);

  // 期限留在連結外面；「提前上傳網址」這種詞不可被拆開
  const link = (text) => html(parse(page([...head, it(text, 84, 390, 12)])));
  assert.match(link('一、報名至3月5日17:00前請至google表單https://example.com/f 完成。'), /17:00前請至<a [^>]*>google表單<\/a>/);
  const kcgLink = link('一、請於3月5日17:00前請至google表單https://example.org/form填報。');
  assert.match(kcgLink, /17:00前請至<a [^>]*href="https:\/\/example\.org\/form"[^>]*>google表單<\/a>填報/);
  assert.ok(!/17:0<|>0前/.test(kcgLink), '不可切成「17:0」＋連結「0前請至google表單」：' + kcgLink);
  assert.match(link('一、請於3月5日前至本會網站https://example.com/f 報名。'), /3月5日前至<a [^>]*>本會網站<\/a>/);
  assert.match(link('一、請提前上傳網址https://example.com/f 備查。'), /<a [^>]*>[^<]*上傳網址<\/a>/);

  // 回歸：一般公文「主旨＋說明」照常解析
  const normal = parse(page([it('虛構市政府教育局　函', 200, 749, 20), it('受文者：虛構國民小學', 72, 640), it('發文日期：中華民國115年12月16日', 72, 610, 12),
    it('發文字號：虛教字第1150000001號', 72, 595, 12), it('主旨：檢送115年度虛構研習實施計畫1份，請查照。', 72, 480), it('說明：', 72, 420),
    it('一、依據本局115年12月1日虛教字第1150000000號函辦理。', 84, 390), it('二、研習時間：116年1月10日（星期六）。', 84, 361), it('三、請踴躍參加。', 84, 332),
    it('正本：虛構國民小學', 72, 280, 12), it('1', 290, 30, 11)]));
  assert.strictEqual(normal.subject, '檢送115年度虛構研習實施計畫1份，請查照。');
  assert.deepStrictEqual(paras(normal), ['一、依據本局115年12月1日虛教字第1150000000號函辦理。', '二、研習時間：116年1月10日（星期六）。', '三、請踴躍參加。']);
  console.log('通過：折行的研習代碼與日期保留、真頁碼與騎縫章數字拿掉、(五)前與第…號接回上一行、期限留在連結外、一般公文照常解析');
}

console.log('\n單元測試全部通過');
