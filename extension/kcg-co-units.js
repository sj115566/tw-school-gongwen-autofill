/*
 * 高雄市立各級學校「會辦處室」對照表（陳會流程自動排會辦用；設定頁維持與桃園相同的「會辦對象／所屬單位」兩格）
 *
 * 依據《高雄市立各級學校分層負責明細表》（112.9.28 高市教人字第 11237463500 號函修正）：
 *   會辦欄只寫處室（教務處、學務處、總務處、輔導處、圖書館、人事室、會計室、各處室），
 *   且人事業務多寫「人事室或總務處」──沒有人事室的學校由總務處辦理。
 * 所以老師在「會辦對象／所屬單位」寫處室、職稱或姓名都盡量讀懂，實際會給誰在送陳/會時才向公文系統查：
 *   處室主管＝系統角色含「主管」的人（各校職稱寫法不一，例如「教保員兼幼兒園主任」）；
 *   有好幾位主管時只認職稱對得上的那一位，找不到或不確定是誰就不加，交給使用者手動排。
 * 只放處室與職稱規則，不放任何人名。
 */
(function (root) {
  'use strict';
  const OFFICES = [
    { key: '教務處', aliases: ['教務處'], titles: ['教務主任'] },
    { key: '學務處', aliases: ['學務處', '訓導處', '學生事務處'], titles: ['學務主任', '訓導主任'] },
    { key: '總務處', aliases: ['總務處'], titles: ['總務主任'] },
    { key: '輔導處', aliases: ['輔導處', '輔導室'], titles: ['輔導主任'] },
    { key: '圖書館', aliases: ['圖書館', '圖書室'], titles: ['圖書館主任', '館長'] },
    { key: '人事室', aliases: ['人事室'], titles: ['人事主任', '人事管理員'], fallback: ['總務處'] },
    { key: '會計室', aliases: ['會計室', '主計室'], titles: ['會計主任', '主計主任', '會計員'] },
    { key: '幼兒園', aliases: ['幼兒園', '附設幼兒園', '附幼'], titles: ['幼兒園主任', '園長'] },
    { key: '實習處', aliases: ['實習處'], titles: ['實習主任'] },
    { key: '教官室', aliases: ['教官室'], titles: ['主任教官'] },
  ];
  const norm = (s) => String(s == null ? '' : s).replace(/[\s\u3000]+/g, '');
  // 「人事主任（請改姓名）」這類說明括號不算名字
  const stripNote = (s) => norm(s).replace(/[（(][^）)]*[）)]/g, '');

  function officeByName(name) {
    const n = stripNote(name);
    if (!n) return null;
    return OFFICES.find((o) => o.key === n || o.aliases.includes(n)) || null;
  }
  function officeByTitle(title) {
    const n = stripNote(title);
    if (!n) return null;
    return OFFICES.find((o) => o.titles.includes(n)) || null;
  }

  /*
   * 把範本的一筆會辦 {unit, parent} 判讀成：
   *   { office: '人事室' }                         會該處室主管
   *   { office: '學務處', person: '生教組長' }      會該處室裡指定的人（姓名或職稱）
   *   { person: '王小明' }                         只知道人，要全校找
   *   { demo: '人事主任（請改姓名）' }              還是內建範例字，不排流程
   */
  // 內建範例字（與 sign-templates.js 的 DEMO_UNIT 相同）代表老師還沒改設定，一律不解讀
  const DEMO_UNIT_RE = /^(曾主任|人事主任（請改姓名）)$/;
  function classify(co) {
    const rawUnit = norm(co && co.unit);
    if (DEMO_UNIT_RE.test(rawUnit)) return { demo: rawUnit };
    const unit = stripNote(co && co.unit);
    const parent = stripNote(co && co.parent);
    const pOffice = officeByName(parent);
    if (pOffice) {
      const uOffice = officeByName(unit) || officeByTitle(unit);
      if (!unit || (uOffice && uOffice.key === pOffice.key)) return { office: pOffice.key };
      return { office: pOffice.key, person: unit };
    }
    if (parent) return unit ? { dept: parent, person: unit } : { dept: parent };
    const uOffice = officeByName(unit);
    if (uOffice) return { office: uOffice.key };
    const tOffice = officeByTitle(unit);
    if (tOffice) return { office: tOffice.key };
    return unit ? { person: unit } : null;
  }

  root.GW_KCG_CO = { OFFICES, norm, stripNote, officeByName, officeByTitle, classify };
})(typeof globalThis !== 'undefined' ? globalThis : this);
