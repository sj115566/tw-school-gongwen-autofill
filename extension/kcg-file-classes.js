/*
 * 高雄市學校公文檔號分類表（0～9 大類，共 167 項，公開檔案分類代碼，不含任何個資）。
 * 供設定頁「我的檔號」速查與一鍵加入使用。
 */
(function (root) {
  'use strict';

  const GROUPS = [
    {
      code: '0',
      name: '校務行政類',
      items: [
        { cls: '0101', name: '綜合業務', years: 5 },
        { cls: '0102', name: '校務發展', years: 20 },
        { cls: '0103', name: '校務會議', years: 99 },
        { cls: '0104', name: '行政會議（報）', years: 99 },
        { cls: '0105', name: '視導與評鑑', years: 10 },
        { cls: '0106', name: '本機關自訂法規', years: 99 },
        { cls: '0107', name: '他機關制訂法規', years: 10 },
        { cls: '0199', name: '其他', years: 1 },
        { cls: '0201', name: '歷史文物', years: 99 },
        { cls: '0202', name: '校長移交業務', years: 20 },
        { cls: '0203', name: '組織沿革', years: 99 },
        { cls: '0299', name: '其他', years: 3 },
      ],
    },
    {
      code: '1',
      name: '教務類',
      items: [
        { cls: '1101', name: '教務會議', years: 5 },
        { cls: '1102', name: '全盤教育計畫', years: 10 },
        { cls: '1103', name: '課程與教學研究', years: 10 },
        { cls: '1104', name: '課務處理', years: 5 },
        { cls: '1105', name: '教學活動', years: 5 },
        { cls: '1106', name: '學藝活動及競賽', years: 5 },
        { cls: '1107', name: '教材選用', years: 20 },
        { cls: '1108', name: '學習成就評量', years: 5 },
        { cls: '1109', name: '教師專業成長', years: 5 },
        { cls: '1110', name: '教育實習', years: 5 },
        { cls: '1199', name: '其他', years: 1 },
        { cls: '1201', name: '招生宣導', years: 3 },
        { cls: '1202', name: '招生入學', years: 10 },
        { cls: '1203', name: '學籍管理', years: 99 },
        { cls: '1204', name: '學生異動', years: 99 },
        { cls: '1205', name: '升學', years: 5 },
        { cls: '1206', name: '獎(助)學金', years: 5 },
        { cls: '1207', name: '證明文件核發', years: 1 },
        { cls: '1299', name: '其他', years: 1 },
        { cls: '1301', name: '教育設備經費', years: 10 },
        { cls: '1302', name: '使用管理及維護', years: 3 },
        { cls: '1399', name: '其他', years: 1 },
        { cls: '1401', name: '網路管理', years: 5 },
        { cls: '1402', name: '資訊教育活動', years: 3 },
        { cls: '1499', name: '其他', years: 1 },
        { cls: '1501', name: '館務行政', years: 10 },
        { cls: '1502', name: '技術服務', years: 3 },
        { cls: '1503', name: '讀者服務', years: 3 },
        { cls: '1599', name: '其他', years: 1 },
      ],
    },
    {
      code: '2',
      name: '學務類',
      items: [
        { cls: '2101', name: '訓育行政', years: 5 },
        { cls: '2102', name: '學生校內外活動', years: 5 },
        { cls: '2103', name: '學生事務方案推展', years: 5 },
        { cls: '2104', name: '導師制度', years: 5 },
        { cls: '2105', name: '助學貸款', years: 10 },
        { cls: '2199', name: '其他', years: 1 },
        { cls: '2201', name: '生活教育輔導', years: 10 },
        { cls: '2202', name: '校園安全', years: 5 },
        { cls: '2203', name: '交通安全', years: 3 },
        { cls: '2204', name: '學生獎懲、申訴及救濟', years: 20 },
        { cls: '2299', name: '其他', years: 1 },
        { cls: '2301', name: '環境衛生', years: 3 },
        { cls: '2302', name: '學生健康資料', years: 10 },
        { cls: '2303', name: '學生團體保險', years: 20 },
        { cls: '2304', name: '餐飲衛生管理', years: 10 },
        { cls: '2305', name: '營養補助', years: 3 },
        { cls: '2399', name: '其他', years: 1 },
        { cls: '2401', name: '體育活動', years: 5 },
        { cls: '2402', name: '體育設施管理', years: 5 },
        { cls: '2499', name: '其他', years: 1 },
        { cls: '2501', name: '軍護行政', years: 5 },
        { cls: '2502', name: '軍護教育', years: 5 },
        { cls: '2503', name: '軍械管理', years: 15 },
        { cls: '2599', name: '其他', years: 1 },
      ],
    },
    {
      code: '3',
      name: '總務類',
      items: [
        { cls: '3101', name: '一般文書檔案管理', years: 5 },
        { cls: '3102', name: '管制考核', years: 10 },
        { cls: '3103', name: '檔案移轉、銷毀', years: 99 },
        { cls: '3104', name: '印信製換發、啟用', years: 99 },
        { cls: '3199', name: '其他', years: 1 },
        { cls: '3201', name: '物品採購與管理', years: 3 },
        { cls: '3202', name: '未達公告金額採購', years: 15 },
        { cls: '3203', name: '公告金額以上採購', years: 30 },
        { cls: '3204', name: '採購爭議處理', years: 20 },
        { cls: '3205', name: '校舍興建工程', years: 99 },
        { cls: '3206', name: '校舍管理', years: 10 },
        { cls: '3207', name: '不動產管理', years: 99 },
        { cls: '3208', name: '動產管理', years: 10 },
        { cls: '3209', name: '校園安全防護', years: 5 },
        { cls: '3210', name: '工友一般管理', years: 10 },
        { cls: '3299', name: '其他', years: 1 },
        { cls: '3301', name: '出納行政', years: 10 },
        { cls: '3302', name: '印鑑、票據', years: 10 },
        { cls: '3303', name: '收據報表', years: 10 },
        { cls: '3399', name: '其他', years: 1 },
        { cls: '3401', name: '為民服務', years: 10 },
        { cls: '3402', name: '國家賠償', years: 20 },
        { cls: '3499', name: '其他', years: 1 },
      ],
    },
    {
      code: '4',
      name: '輔導與諮商類',
      items: [
        { cls: '4101', name: '輔導計畫', years: 10 },
        { cls: '4102', name: '輔導活動', years: 5 },
        { cls: '4103', name: '資料管理', years: 10 },
        { cls: '4104', name: '學生輔導及諮商', years: 20 },
        { cls: '4199', name: '其他', years: 1 },
        { cls: '4201', name: '鑑定、安置與輔導', years: 10 },
        { cls: '4202', name: '特教教學及活動', years: 5 },
        { cls: '4203', name: '特教資源', years: 10 },
        { cls: '4299', name: '其他', years: 1 },
      ],
    },
    {
      code: '5',
      name: '人事類',
      items: [
        { cls: '5101', name: '綜合業務', years: 5 },
        { cls: '5102', name: '公職人員財產申報', years: 10 },
        { cls: '5103', name: '公務機密及安全維護', years: 10 },
        { cls: '5104', name: '政風查處', years: 20 },
        { cls: '5105', name: '人員推介', years: 3 },
        { cls: '5106', name: '兵役及緩召業務', years: 5 },
        { cls: '5199', name: '其他', years: 1 },
        { cls: '5201', name: '組織法規', years: 99 },
        { cls: '5202', name: '員額編制', years: 20 },
        { cls: '5203', name: '職務歸系', years: 50 },
        { cls: '5204', name: '人力計畫', years: 10 },
        { cls: '5299', name: '其他', years: 3 },
        { cls: '5301', name: '員工甄選遴用', years: 50 },
        { cls: '5302', name: '員工任審', years: 50 },
        { cls: '5303', name: '教師登記及檢定', years: 50 },
        { cls: '5304', name: '教師兼代課', years: 10 },
        { cls: '5399', name: '其他', years: 3 },
        { cls: '5401', name: '年度考核(績)及重大獎懲', years: 50 },
        { cls: '5402', name: '平時考核及一般獎懲', years: 10 },
        { cls: '5403', name: '服務獎章、資深優良', years: 50 },
        { cls: '5404', name: '推薦表揚', years: 10 },
        { cls: '5499', name: '其他', years: 3 },
        { cls: '5501', name: '員工差假管理', years: 3 },
        { cls: '5502', name: '員工出國管理', years: 10 },
        { cls: '5503', name: '員工進修、訓練', years: 10 },
        { cls: '5504', name: '員工研習活動', years: 5 },
        { cls: '5599', name: '其他', years: 1 },
        { cls: '5601', name: '兩性平權', years: 25 },
        { cls: '5602', name: '教職員工福利及補助', years: 10 },
        { cls: '5603', name: '公、勞、健保', years: 10 },
        { cls: '5604', name: '保障暨培訓', years: 10 },
        { cls: '5605', name: '輔購住宅', years: 30 },
        { cls: '5699', name: '其他', years: 1 },
        { cls: '5701', name: '退休、撫卹', years: 99 },
        { cls: '5702', name: '退撫基金繳款', years: 5 },
        { cls: '5703', name: '補繳退輔基金年資', years: 50 },
        { cls: '5704', name: '資遣、離職', years: 50 },
        { cls: '5799', name: '其他', years: 1 },
      ],
    },
    {
      code: '6',
      name: '會計類',
      items: [
        { cls: '6101', name: '概算、預算及追加減', years: 10 },
        { cls: '6102', name: '收支憑證', years: 10 },
        { cls: '6199', name: '其他', years: 3 },
        { cls: '6201', name: '會計報告、簿冊', years: 15 },
        { cls: '6202', name: '會計行政', years: 10 },
        { cls: '6299', name: '其他', years: 3 },
      ],
    },
    {
      code: '7',
      name: '實習就業輔導類',
      items: [
        { cls: '7101', name: '實習輔導', years: 5 },
        { cls: '7102', name: '工場管理', years: 10 },
        { cls: '7103', name: '就業輔導', years: 5 },
        { cls: '7104', name: '技藝競賽', years: 3 },
        { cls: '7105', name: '技能檢定', years: 3 },
        { cls: '7106', name: '建教技訓', years: 5 },
        { cls: '7199', name: '其他', years: 1 },
      ],
    },
    {
      code: '8',
      name: '社會教育及學校團體類',
      items: [
        { cls: '8101', name: '成人及推廣教育', years: 3 },
        { cls: '8102', name: '社區關係', years: 5 },
        { cls: '8103', name: '親職教育', years: 3 },
        { cls: '8199', name: '其他', years: 1 },
        { cls: '8201', name: '教師團體', years: 5 },
        { cls: '8202', name: '家長團體', years: 5 },
        { cls: '8203', name: '消費合作社', years: 10 },
        { cls: '8204', name: '校友團體', years: 10 },
        { cls: '8205', name: '其他團體', years: 3 },
        { cls: '8299', name: '其他', years: 1 },
      ],
    },
    {
      code: '9',
      name: '幼兒園類',
      items: [
        { cls: '9101', name: '綜合業務', years: 3 },
        { cls: '9102', name: '教學活動', years: 5 },
        { cls: '9103', name: '招生入學', years: 10 },
        { cls: '9104', name: '設備經費', years: 10 },
        { cls: '9105', name: '人事管理', years: 10 },
        { cls: '9106', name: '特教業務', years: 10 },
        { cls: '9107', name: '幼兒補助', years: 5 },
        { cls: '9108', name: '課後留園', years: 5 },
        { cls: '9199', name: '其他', years: 1 },
      ],
    },
  ];

  const LIST = [];
  for (const g of GROUPS) {
    for (const it of g.items) {
      LIST.push({ cls: it.cls, name: it.name, years: it.years, group: g.code, groupName: g.name });
    }
  }

  const KCG_REPO = 'https://github.com/sj115566/tw-school-gongwen-autofill'; // 高雄版專案（Releases／Issues）
  const isStoreBuild = (() => {
    if (root.GW_EDITION && typeof root.GW_EDITION.storeEdition === 'boolean') return root.GW_EDITION.storeEdition;
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function') {
        const mf = chrome.runtime.getManifest();
        if (mf && mf.manifest_version && !mf.key) return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  })();
  const storeUrl = (isStoreBuild && root.GW_EDITION && root.GW_EDITION.storeUrl) ? String(root.GW_EDITION.storeUrl) : '';

  // ---------- 設定頁「一鍵套用組長／處室主任範例」的高雄版內容（options.js 有這兩組就用這裡的，桃園版照舊） ----------
  // 檔號全部取自上面的高雄市學校檔號分類表，案次號 1；擬辦可分行，行首「一、」會排成多層項次。
  // 範例裡的會辦對象「人事主任（請改姓名）」是示範字，設定頁會提醒改成貴校實際姓名。
  const cls = (code, caseNo) => {
    const it = LIST.find((x) => x.cls === code);
    if (!it) throw new Error('範例檔號不在高雄分類表：' + code);
    return { cls: it.cls, name: it.name, caseNo: caseNo || '1' };
  };
  const T_PARTICIPATE = {
    label: '薦派教師參加研習（會人事）',
    text: '擬：\n一、依來文薦派本校教師參加「{活動}」，研習時間為{時間}。\n二、參加人員核予公(差)假登記，課務自理。\n三、敬會人事主任。',
    level: '第一層決行',
    coUnit: '人事主任（請改姓名）',
    coUnitParent: '人事室',
  };
  const T_PRINCIPAL = { label: '陳 鈞長 參酌', text: '陳 鈞長 參酌。', level: '第一層決行' };
  const T_FILE = { label: '擬存參', text: '擬存參。', level: '第二層決行' };
  const ROLE_PRESETS = {
    teaching: {
      office: '教務處', title: '教學組長',
      classes: [cls('1105'), cls('1109'), cls('1106')],
      templates: [
        { label: '公告周知，鼓勵師生報名', text: '擬：\n一、網路公告周知並轉知各班導師。\n二、鼓勵有興趣之師生踴躍報名參加。', level: '第二層決行' },
        { label: '轉知學年／領域教師參閱', text: '擬轉知相關學年及領域教師參閱辦理。', level: '第二層決行' },
        T_PARTICIPATE, T_PRINCIPAL, T_FILE,
      ],
    },
    student: {
      office: '學務處', title: '生教組長',
      classes: [cls('2201'), cls('2202'), cls('2203')],
      templates: [
        { label: '網站公告並於集會宣導', text: '擬：\n一、公告於學校網站周知。\n二、利用集會時間向學生加強宣導。\n三、陳閱後存查。', level: '第二層決行' },
        { label: '轉知各班導師協助宣導', text: '擬轉知各班導師協助於班級宣導周知。', level: '第二層決行' },
        T_PRINCIPAL, T_FILE,
      ],
    },
    general: {
      office: '總務處', title: '事務組長',
      classes: [cls('3206'), cls('3209'), cls('3201')],
      templates: [
        { label: '依說明辦理並存查', text: '擬依來文說明事項辦理，陳閱後存查。', level: '第二層決行' },
        { label: '公告周知並轉知相關同仁', text: '擬網路公告周知並轉知相關業務同仁配合辦理。', level: '第二層決行' },
        T_PRINCIPAL, T_FILE,
      ],
    },
    counseling: {
      office: '輔導室', title: '輔導組長',
      classes: [cls('4102'), cls('4104'), cls('4101')],
      templates: [
        { label: '公告周知並轉知親師生', text: '擬公告於學校網站並轉知全校親師生踴躍參與。', level: '第二層決行' },
        { label: '轉知輔導及特教團隊參閱', text: '擬轉知輔導及特教團隊同仁參閱辦理。', level: '第二層決行' },
        T_PARTICIPATE, T_PRINCIPAL, T_FILE,
      ],
    },
  };
  // 主任的範例分會辦（co）、核稿（check）兩組，套用時放進「我的會辦／核稿意見」，不動擬辦範本
  const T_OK = { label: '如擬', text: '如擬。', level: '第二層決行' };
  const T_OK_UP = { label: '擬如擬，陳 鈞長 核示', text: '擬如擬，陳 鈞長 核示。', level: '第一層決行' };
  const T_READ = { label: '閱畢，擬存查', text: '閱畢，擬存查。', level: '第二層決行' };
  const DIRECTOR_PRESETS = {
    acad_dir: {
      office: '教務處', title: '教務主任',
      classes: [cls('1101'), cls('1102'), cls('1199')],
      co: [
        { label: '本處無意見，敬悉', text: '本處無意見，敬悉。', level: '第二層決行' },
      ],
      check: [
        T_OK,
        T_OK_UP,
        { label: '依計畫辦理，請留意期程', text: '依計畫辦理，請相關組別留意辦理期程。', level: '第二層決行' },
        T_READ,
      ],
    },
    stud_dir: {
      office: '學務處', title: '學務主任',
      classes: [cls('2101'), cls('2103'), cls('2199')],
      co: [
        { label: '配合宣導辦理', text: '擬如擬，配合宣導辦理。', level: '第二層決行' },
        { label: '本處無意見，敬悉', text: '本處無意見，敬悉。', level: '第二層決行' },
      ],
      check: [
        T_OK,
        T_OK_UP,
        T_READ,
      ],
    },
    gen_dir: {
      office: '總務處', title: '總務主任',
      classes: [cls('3101'), cls('3201'), cls('3299')],
      co: [
        { label: '同意動支，請依規定核銷', text: '同意於相關經費項下動支，請依會計規定辦理核銷事宜。', level: '第一層決行' },
        { label: '本處無意見，配合辦理', text: '本處無意見，配合辦理。', level: '第二層決行' },
      ],
      check: [
        T_OK,
        T_OK_UP,
        T_READ,
      ],
    },
    coun_dir: {
      office: '輔導室', title: '輔導主任',
      classes: [cls('4101'), cls('4201'), cls('4199')],
      co: [
        { label: '配合輔導團隊辦理', text: '擬如擬，配合輔導室團隊辦理。', level: '第二層決行' },
        { label: '本室無意見，敬悉', text: '本室無意見，敬悉。', level: '第二層決行' },
      ],
      check: [
        T_OK,
        T_OK_UP,
        T_READ,
      ],
    },
    hr_dir: {
      office: '人事室', title: '人事主任',
      classes: [cls('5501'), cls('5503'), cls('5101')],
      co: [
        { label: '擬同意公（差）假登記', text: '擬同意以公（差）假登記，課務請依規定辦理。', level: '第一層決行' },
        { label: '本室無意見，敬悉', text: '本室無意見，敬悉。', level: '第二層決行' },
      ],
      check: [
        T_OK,
        T_OK_UP,
        T_READ,
      ],
    },
    acct_dir: {
      office: '會計室', title: '會計主任',
      classes: [cls('6101'), cls('6102'), cls('6199')],
      co: [
        { label: '同意動支，請依規定核銷', text: '同意依規定動支，並請於期限內檢據辦理核銷。', level: '第一層決行' },
        { label: '敬悉，依預算科目辦理', text: '敬悉，請依相關預算科目及經費支用規定辦理。', level: '第二層決行' },
        { label: '本室無意見', text: '本室無意見。', level: '第二層決行' },
      ],
      check: [
        T_OK_UP,
        T_READ,
      ],
    },
  };
  // 第一次勾選「我的會辦／核稿意見」時帶出的內容：就是原本紫色選單內建的六個
  const REVIEW_START = {
    co: [
      { label: '敬悉', text: '敬悉。', level: '第二層決行' },
      { label: '本處室無意見', text: '本處室無意見，敬悉。', level: '第二層決行' },
      { label: '配合辦理', text: '敬悉，配合辦理。', level: '第二層決行' },
      { label: '同意會辦', text: '同意會辦。', level: '第二層決行' },
    ],
    check: [T_OK, { label: '陳 鈞長 核示', text: '陳 鈞長 核示。', level: '第二層決行' }],
  };

  const CATALOG = {
    id: 'kcg',
    label: '高雄市',
    summary: '🏛 高雄市學校公文檔號速查（167 項一鍵加入）',
    groupAriaLabel: '高雄市檔號大類',
    searchPlaceholder: '搜尋檔號或名稱（例如 1499、資訊、研習）',
    searchAriaLabel: '搜尋高雄市檔號',
    emptyHint: '找不到符合條件的高雄市檔號。',
    defaultCaseNo: '1',
    // 高雄公文系統的檔號視窗打了分類表沒有的號碼會跳「無此檔號，請重新輸入」：設定頁的檔號改成只能從分類表選
    clsPickOnly: true,
    // 拿掉「開啟高雄市公文系統查檔號」按鈕，檔號速查清單直接放在那個位置
    pickerAtOpenOdis: true,
    decisionLevels: ['第一層決行', '第二層決行', '第三層決行', '第四層決行'],
    cmsUrlHint: '高雄市學校網站（SWeb）免填校網網址：按「📤 送校網」會自動由高雄市教育局資訊服務入口單一簽入轉導。',
    cmsTestUrl: 'https://portal.kh.edu.tw/redirect.php?func=kh:school',
    cmsTestLabel: '🚀 前往高雄市 SWeb 校網管理系統',
    hideAllowDecisionSend: true,
    hideStoreCopyBtn: !storeUrl,
    ...(storeUrl ? { storeUrl } : {}),
    // 範本可選「會辦方式」：2 位以上會辦時用分會（同時會）或順會（照順序一位接一位）；只有 1 位一定是順會
    coMethodChoice: true,
    rolePresets: ROLE_PRESETS,
    directorPresets: DIRECTOR_PRESETS,
    reviewStart: REVIEW_START,
    reviewNoLevel: true, // 核稿／會辦只填「我的意見」，不改承辦人選的決行層級，所以不顯示這一欄
    chiefPresetMsg: '已載入資訊組長範例（範例檔號 1499／1402 需依貴校今年檔號分類調整，確認後記得按「💾 儲存並套用」）。',
    shareGuideText: (isStoreBuild ? [
      '公文自動填入小幫手（高雄市學校公文系統 {ver}）安裝步驟：',
      '⚡ 支援高雄市第三代公文系統一鍵簽辦、核稿／會辦、待結案批核檢視與批次存查、待歸檔批次核對與 SWeb 校網送公告！',
      '',
      storeUrl
        ? '1️⃣ 前往 Chrome 線上應用程式商店安裝：' + storeUrl
        : '1️⃣ 前往 Chrome 線上應用程式商店搜尋「公文自動填入小幫手（高雄市學校公文系統）」，點選「加到 Chrome」即可安裝（商店會自動更新）',
      '2️⃣ 點 Chrome 右上角「🧩 拼圖」圖示釘選本外掛',
      '3️⃣ 進入「⚙ 我的設定」設定職稱與檔號（或按「⬆ 匯入設定檔」匯入同事分享的 .json 設定檔）並按「💾 儲存並套用」即可！',
    ] : [
      '公文自動填入小幫手（高雄市各校通用版 {ver}）安裝步驟：',
      '⚡ 支援高雄市第三代公文系統一鍵簽辦、核稿／會辦、待結案批核檢視與批次存查、待歸檔批次核對與 SWeb 校網送公告！',
      '',
      '1️⃣ 下載最新版：' + KCG_REPO + '/releases/latest/download/kaohsiung-gongwen-autofill.zip',
      '2️⃣ 在壓縮檔上按右鍵 →「解壓縮全部」，目的地改成「文件」資料夾 →「解壓縮」',
      '3️⃣ 打開資料夾裡的「【先看我】安裝說明.html」，照著圖文步驟做（約 3 分鐘）',
      '　 簡單說：Chrome 網址列輸入 chrome://extensions → 打開右上角「開發人員模式」→「載入未封裝項目」→ 選「擴充功能（安裝時選這個資料夾）」',
      '4️⃣ 點 Chrome 右上角「🧩 拼圖」圖示釘選本外掛，進入「⚙ 我的設定」設定職稱、檔號（或匯入同事分享的 .json 設定檔）並按「💾 儲存並套用」即可！',
    ]).join('\n'),
    tourSteps: [
      { sel: '#sec-me', block: 'center', title: '1. 填寫處室與職稱（SWeb 免填網址）', desc: '先選自己的處室與職稱（SWeb 校網公告會自動帶入處室／發布者），也能勾選公文清單要顯示哪些按鈕。高雄市 SWeb 校網會由資訊服務入口單一簽入自動轉導，不用填校網網址！' },
      { sel: '#sec-cls', block: 'center', title: '2. 設定我的檔號（從 167 項分類表選）', desc: '檔號直接從高雄市分類表選，不用自己打字；也可以展開「高雄市學校公文檔號速查」搜尋並一鍵加入（例如 1499 其他、1402 資訊教育活動）。案次號預設為 1；排第一個就是預設檔號。' },
      { sel: '#sec-tpl', block: 'start', title: '3. 客製我的擬辦範本', desc: '已內建常用擬辦範本可直接修改，也能設定「一鍵簽辦」自動填擬辦後進「送陳/會」流程頁（由您親自確認才送出，絕不自動按送出或決行）。收到受會或陳核案件時用的意見，在下一區「我的會辦／核稿意見」設定。' },
      { sel: '#sec-io', block: 'center', title: '4. 組長／六處室主任一鍵範例與備份', desc: '可一鍵套用各組長與六處室主任常用範本，也能匯出／匯入設定檔分享給同校同事，或設定常用轉寄 Email 收件人群組。' },
      { sel: '#savebar', block: 'end', title: '5. 按下「儲存並套用」就開工囉！', desc: '全部確認後按綠色「💾 儲存並套用」，接著點「🚀 前往高雄市公文系統開工」即可開始使用！' },
    ],
    // ---------- 設定頁的高雄版說明文字（options.js applyCountyUiText 逐條替換；桃園版沒有這個檔，完全不受影響） ----------
    previewHeader: '簽辦（自動填擬辦）',
    noConverter: true, // 高雄版沒有附 Word 轉 PDF 元件：完整度檢查不列這一項
    noCreateUrl: true, // 高雄 SWeb 經資訊服務入口自動進入，不用校網網址：儲存時清掉舊設定或匯入帶進來的網址，也不檢查格式
    previewAutoText: '填好後自動按「送陳/會」（停在流程頁由您確認送出）',
    emailPlaceholder: '例：a@example.kh.edu.tw, b@example.kh.edu.tw',
    clsPlaceholder: '例如 1499',
    clsNamePlaceholder: '例如 其他',
    caseNoPlaceholder: '例如 1',
    tplTextHint: '寫進「擬辦」的字，可以分行；行首打「一、」「（一）」等編號會排成多層項次',
    feedbackPageExample: '（例：承辦中／陳核案件／受會案件／待結案／待歸檔／SWeb 新增公告）',
    feedbackCopiedMsg: '✓ 已複製去識別化回報模板！請貼到高雄版 GitHub 專案的 Issues～',
    feedbackFailMsg: '複製失敗，請直接點「前往高雄版問題回報」留言。',
    uiText: [
      // 頁首：商店版維持 chrome.runtime.requestUpdateCheck 自動檢查更新；GitHub 手動版改開 Releases；教學影片是桃園系統畫面，先隱藏
      { sel: 'h1 + p', nodes: ['公文自動填入', { t: 'span', attrs: { id: 'ed-label' }, text: '（高雄市各校通用版）' }, '：填好自己的職稱、檔號和常用擬辦內容，公文系統的「✍ 簽辦」就會照你的設定自動填好擬辦。'] },
      ...(isStoreBuild
        ? [{ sel: '#check-update', attr: 'title', value: '透過 Chrome 線上應用程式商店檢查是否有新版本' }]
        : [
            { sel: '#check-update', attr: 'title', value: '到高雄版 GitHub Releases 下載最新版（解壓縮到原本的位置並取代檔案，再到擴充功能頁按「↻ 重新載入」）' },
            { sel: '#check-update', openUrl: KCG_REPO + '/releases/latest' },
          ]),
      { sel: '#hdr-video', hide: true },
      { sel: '#hdr-video2', hide: true },
      { sel: '#welcome-video-link', hide: true },
      { sel: '#welcome-video2-link', hide: true },
      { sel: '#fb-video-link', hide: true },
      { sel: '#fb-video2-link', hide: true },
      { sel: '#help-video-link', hide: true },
      { sel: '#help-video2-link', hide: true },
      { sel: '.tut-video-row', hide: true },
      { sel: '#hdr-feedback', attr: 'href', value: KCG_REPO + '/issues' },
      { sel: '#hdr-feedback', attr: 'title', value: '到高雄版 GitHub 專案回報問題或許願新功能' },
      // 第一次使用
      { sel: '#welcome li:nth-child(1)', nodes: [{ t: 'b', text: '我是誰' }, '：處室與職稱（高雄 SWeb 校網免填網址，送校網會自動經資訊服務入口轉導）。'] },
      { sel: '#welcome li:nth-child(2)', nodes: [{ t: 'b', text: '我的檔號' }, '：簽辦要用的檔號，第一個是預設；直接從高雄市分類表選，也可用「高雄市學校公文檔號速查」搜尋加入。'] },
      { sel: '#welcome .pin-tip', nodes: ['📌 ', { t: 'b', text: '超實用小步驟：' }, '點 Chrome 右上角「🧩 拼圖」圖示 → 找到「公文自動填入」按旁邊的「📌 釘選」，以後點工具列圖示就能一秒回來改範本與檔號。'] },
      // 我是誰：SWeb 不用填校網網址
      { sel: '#create-url', closest: 'label', hide: true },
      { sel: '#check li[data-k="url"]', hide: true },
      // 我的檔號
      { sel: '#sec-cls .tips > b', text: '⚠️ 填檔號前先確認：要用貴校今年已經立案的檔號！' },
      { sel: '#sec-cls .tips > ol', nodes: [
        { t: 'li', c: [{ t: 'b', text: '直接用選的' }, '：下方每一列的「檔號」是高雄市分類表的選單（顯示分類號和名稱），不用自己打字（公文系統打了分類表沒有的號碼會跳「無此檔號」）。'] },
        { t: 'li', c: [{ t: 'b', text: '搜尋加入' }, '：展開下面「🏛 高雄市學校公文檔號速查」，搜尋關鍵字或分類號（例如 ', { t: 'code', text: '1499' }, ' 其他）就能一鍵加入，案次號預設為 ', { t: 'code', text: '1' }, '。不確定用哪個，可以打開自己以前', { t: 'b', text: '已經簽辦過的公文' }, '，看編輯器上的「', { t: 'code', text: '檔號：115/分類號/案次號' }, '」。'] },
        { t: 'li', c: [{ t: 'b', text: '案次號' }, '：請依貴校實際立案的案次號填寫，不是 ', { t: 'code', text: '1' }, ' 的話直接修改即可。'] },
      ] },
      // 我的擬辦範本
      { sel: '#sec-tpl .tips li:nth-child(1)', text: '「按鈕名稱」是選單上看到的字；「填入內容」是真正寫進「擬辦」的字。' },
      { sel: '#sec-tpl .tips li:nth-child(2)', nodes: ['內容可以分好幾行，每行會變成一個項次（一、二、…）；行首打「', { t: 'code', text: '（一）' }, '」「', { t: 'code', text: '1.' }, '」等編號，會用編輯器的「增加／減少階層」排成下一層（最多八層）。'] },
      { sel: '#sec-tpl .tips li:nth-child(4)', text: '需要會辦時勾「要會辦」：會辦單位直接填單位名稱（例如：人事室）；會辦個人要填姓名和他所屬的單位。自動送陳/會時會排進會辦流程：2 位以上依範本的「會辦方式」用分會（同時會）或順會（照順序一位接一位），只有 1 位一定是順會；找不到或不確定的對象不會加入，請在流程頁核對。' },
      // 我的會辦／核稿意見
      { sel: '#h-rv', nodes: [{ t: 'span', attrs: { class: 'no rv', 'aria-hidden': 'true' }, text: '✍' }, '我的會辦／核稿意見（選填）'] },
      { sel: '#sec-rv > p.hint:first-of-type', text: '收到受會或陳核案件時，公文列上紫色「✍ 核稿／會辦」選單裡的意見。跟上面自己承辦時用的擬辦範本分開放，不會混在一起。' },
      { sel: '#sec-rv .opt-chk span', nodes: [
        { t: 'b', text: '紫色「✍ 核稿／會辦」選單只顯示我在這一區設定的意見' },
        { t: 'small', text: '打勾後會先帶出原本的六個意見，可以改、可以刪、可以加。從清單選意見只會打開公文、填進「我的意見」，看完擬辦後，受會案件請自己按「會畢」、陳核案件請自己按「送陳/會」' },
      ] },
      { sel: '#rv-off-hint', text: '目前沒有使用這一區，紫色選單維持原本的樣子：六個內建意見，加上您沒有設會辦對象、沒有用到 {活動} 等變數的擬辦範本。' },
      // 使用回饋
      { sel: '#h-fb', nodes: [{ t: 'span', attrs: { class: 'no' }, text: '5' }, '使用回饋與問題回報'] },
      { sel: '#sec-feedback > p.hint:first-of-type', nodes: ['使用上有卡關、發現公文格式對不上，或是有想要的新功能？歡迎到 ', { t: 'b', text: '高雄版 GitHub 專案的 Issues' }, ' 留言回報。'] },
      { sel: '#fb-wish-link', text: '💬 前往高雄版問題回報（GitHub Issues）' },
      { sel: '#fb-wish-link', attr: 'href', value: KCG_REPO + '/issues' },
      { sel: '#fb-home-link', text: '🏫 原專案（阿凱老師・桃園版）' },
      { sel: '#fb-home-link', attr: 'href', value: 'https://github.com/cagoooo/tw-school-gongwen-autofill' },
      // 頁尾：保留原作者署名，加上高雄版專案
      { sel: '.site-credit', nodes: [
        'Made with ',
        { t: 'span', attrs: { 'aria-label': '愛心' }, text: '❤️' },
        ' by ',
        { t: 'a', attrs: { href: 'https://cagoooo.github.io/Akai/', target: '_blank', rel: 'noopener noreferrer', class: 'site-credit__author' }, text: '阿凱老師' },
        '（原始專案）・高雄版改編維護：',
        { t: 'a', attrs: { href: KCG_REPO, target: '_blank', rel: 'noopener noreferrer', class: 'site-credit__author' }, text: 'sj115566' },
      ] },
      // 幫助：更新亮點與常見問題
      { sel: '.help-whatsnew ul', nodes: [
        { t: 'li', c: [{ t: 'b', text: '會辦／核稿意見可以自己設定' }, '：「我的會辦／核稿意見」分兩組，可改、可刪、可加，紫色選單只顯示這一區；沒設定就維持原本選單'] },
        { t: 'li', c: [{ t: 'b', text: '多層次擬辦' }, '：範本打「一、」「（一）」等編號，會用編輯器的「增加／減少階層」自動排好層級'] },
        { t: 'li', c: [{ t: 'b', text: '送陳/會自動排會辦' }, '：依範本加入會辦對象，2 位以上可選分會或順會（預設分會），1 位用順會；不確定的人不加，用紅框提醒核對，永遠不按「送出」'] },
        { t: 'li', c: [{ t: 'b', text: '待結案「👁 批核」' }, '：不用開公文就能看主管意見、決行紀錄與整條簽核流程'] },
        { t: 'li', c: [{ t: 'b', text: '批次存查' }, '：預設全不勾，「只勾如擬」只勾整句同意的；欄位空白、文號不符或查不到存查紀錄都會自動暫停'] },
        { t: 'li', c: [{ t: 'b', text: 'SWeb 送校網' }, '：經資訊服務入口轉導進 SWeb，到「新增公告」自動帶入標題、有效期限、內文與附件，不自動按確定'] },
      ] },
      { sel: '.help-body > details.qa:nth-of-type(1)', nodes: [
        { t: 'summary', text: '檔號要怎麼填才不會出錯？' },
        { t: 'p', c: ['高雄版的檔號是從分類表選的，不會打錯號碼。不確定該選哪一個時，打開以前成功簽辦過的公文，看編輯器上「', { t: 'code', text: '檔號：115/分類號/案次號' }, '」，再到「我的檔號」選同一個分類號（或展開「高雄市學校公文檔號速查」搜尋加入）。'] },
      ] },
      { sel: '.help-body > details.qa:nth-of-type(2)', nodes: [
        { t: 'summary', c: ['案次號要填 ', { t: 'code', text: '1' }, ' 還是 ', { t: 'code', text: '01' }, '？'] },
        { t: 'p', c: ['請依貴校實際立案的案次號填寫。用檔號速查加入時案次號預設為 ', { t: 'code', text: '1' }, '；如果貴校立案成其他號碼，直接在「我的檔號」修改即可。'] },
      ] },
      { sel: '.help-body > details.qa:nth-of-type(3)', nodes: [
        { t: 'summary', text: '自然人憑證 PIN 碼會不會有安全疑慮？' },
        { t: 'p', c: ['完全不會！外掛', { t: 'b', text: '絕不讀取、不儲存、也不填入 PIN 碼或任何密碼' }, '，需要憑證或密碼的步驟一律由你親自操作。'] },
      ] },
      { sel: '.help-body > details.qa:nth-of-type(4)', nodes: [
        { t: 'summary', text: '批次存查／批次歸檔怎麼用最安全？' },
        { t: 'p', c: ['在「待結案」清單點上方「', { t: 'b', text: '🗄 批次存查' }, '」，或在「待歸檔」清單點「', { t: 'b', text: '🗄 批次歸檔' }, '」。核對視窗會先讀每件的主管批示（整句是', { t: 'code', text: '如擬' }, '、', { t: 'code', text: '同意' }, '才綠標，其他一律黃標），而且', { t: 'b', text: '預設全部不勾選' }, '，確認後才逐件處理；存查時任何欄位空白、文號不符或查不到存查紀錄都會自動暫停。也可以先按每列的「👁 批核」看主管意見。'] },
      ] },
      { sel: '.help-body > details.qa:nth-of-type(5)', nodes: [
        { t: 'summary', text: '送校網時 Word／Excel 附件跳出「高雄版不會自動轉檔」的提示？' },
        { t: 'p', c: ['這不是故障喔！校網無障礙規範建議上傳 PDF 或 ODT／ODS 這類開放格式，高雄版沒有附自動轉檔元件，請用免安裝的做法：在 Word／Excel 按「檔案 → 另存新檔」，要讓人下載回去填寫的（報名表、調查表）存成 ', { t: 'b', text: 'ODT／ODS' }, '（轉成 PDF 就不能填了），只給人看的存成 ', { t: 'b', text: 'PDF' }, '，再回公告面板點「', { t: 'b', text: '🔄 改選已轉好的 PDF／ODT' }, '」換上去即可。本來就是 PDF 的附件不受影響。'] },
      ] },
      { sel: '.help-body > details.qa:nth-of-type(6)', nodes: [
        { t: 'summary', text: '我們學校的校網不是 SWeb，也能用嗎？' },
        { t: 'p', c: ['可以！簽辦、核稿／會辦、存查、歸檔、存檔、轉寄 Email 都不受影響；要發公告時，可以用轉寄視窗的「', { t: 'b', text: '</> 複製無障礙 HTML' }, '」貼到其他校網。'] },
      ] },
      { sel: '.help-body > details.qa:nth-of-type(7)', nodes: [
        { t: 'summary', text: '按鈕突然點了沒反應怎麼辦？' },
        { t: 'p', c: isStoreBuild
          ? ['如果外掛剛在背景自動更新了版本，原本開著的公文分頁按 ', { t: 'code', text: 'F5' }, ' 重新整理，就會用到新版。']
          : ['如果剛在擴充功能頁按過「', { t: 'b', text: '↻ 重新載入' }, '」或更新了版本，原本開著的公文分頁要按 ', { t: 'code', text: 'F5' }, ' 重新整理，才會用到新版。'] },
      ] },
      { sel: '.help-fb', nodes: [
        { t: 'span', c: ['💬 ', { t: 'b', text: '找不到解答，或想許願新功能？' }] },
        { t: 'span', attrs: { style: 'display:inline-flex;flex-wrap:wrap;gap:8px;align-items:center' }, c: [
          { t: 'a', attrs: { class: 'btn sm pri', href: KCG_REPO + '/issues', target: '_blank', rel: 'noopener noreferrer' }, text: '前往高雄版問題回報 →' },
        ] },
      ] },
    ],
    odisHomeUrl: 'https://dmedu.kcg.gov.tw/',
    odisHomeLabel: '🚀 前往高雄市公文系統開工',
    openOdisLabel: '📂 開啟高雄市公文系統查檔號',
    groups: GROUPS,
    list: LIST,
  };

  root.GW_COUNTY_CATALOGS = root.GW_COUNTY_CATALOGS || {};
  root.GW_COUNTY_CATALOGS.kcg = CATALOG;
  root.GW_KCG_FILE_CLASSES = GROUPS;
  root.GW_KCG_CLASS_LIST = LIST;
  if (typeof module !== 'undefined' && module.exports) module.exports = { groups: GROUPS, list: LIST, catalog: CATALOG };
})(typeof globalThis !== 'undefined' ? globalThis : this);
