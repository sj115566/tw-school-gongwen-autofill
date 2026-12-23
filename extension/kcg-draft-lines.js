/*
 * 擬辦／便簽多行內容的分行規則（純函式、不碰畫面、不分縣市）
 *   目前只有高雄版（kcg-editor.js）載入；寫成不分縣市的形式，之後若原作者同意，可改名為共用檔給桃園與其他縣市使用。
 *
 * 範本是使用者在設定頁寫的純文字，每一行可能是：
 *   - 項次：開頭有編號（一、（一）1. (1) 甲、（甲）子、（子）…）。編號由公文系統自己產生，所以這裡只取編號後的文字，並判斷層級。
 *   - 本段：第一個項次之前沒有編號的行（例如「擬：」「擬由以下教師敘獎：」）。
 *   - 續行：項次後面沒有編號的行，屬於上一個項次。
 * 層級：公文的項次階層固定是 一、→（一）→ 1. →(1) → 甲、→（甲）→ 子、→（子）。
 *   範本裡實際用到的編號，依這個順序排名次：最上面的那種是第 1 層，下一種是第 2 層……
 *   例：「1. / (1)」→ 1. 是第 1 層、(1) 是第 2 層；「一、/（一）」→ 一、第 1 層、（一）第 2 層。
 *   階層不能跳級（公文系統也只能一層一層往下）：第一項最多第 1 層，其後每一項最多比上一項深一層。
 * 各縣市編輯器怎麼把這個結構寫進畫面（HTML、按 Enter／階層按鈕）由各自的程式處理。
 */
(function (root) {
  'use strict';

  const CN = '[一二三四五六七八九十]+';
  const GAN = '[甲乙丙丁戊己庚辛壬癸]';
  const ZHI = '[子丑寅卯辰巳午未申酉戌亥]';
  const paren = (inner) => new RegExp('^[（(]\\s*' + inner + '\\s*[)）]\\s*');
  // rank：在公文項次階層裡的位置（0 最上層）；比對順序：先比對較長、較特定的樣式
  const KINDS = [
    { kind: 'cjkParen', rank: 1, re: paren(CN) }, //                       （一）
    { kind: 'arabicParen', rank: 3, re: paren('\\d+') }, //                (1)
    { kind: 'ganParen', rank: 5, re: paren(GAN) }, //                      （甲）
    { kind: 'zhiParen', rank: 7, re: paren(ZHI) }, //                      （子）
    { kind: 'cjkComma', rank: 0, re: new RegExp('^' + CN + '\\s*、\\s*') }, // 一、
    { kind: 'arabicDot', rank: 2, re: /^\d+\s*[.．、]\s*/ }, //             1. 1、
    { kind: 'arabicHalfParen', rank: 3, re: /^\d+\s*[)）]\s*/ }, //         1)（與 (1) 同一層）
    { kind: 'ganComma', rank: 4, re: new RegExp('^' + GAN + '\\s*、\\s*') }, // 甲、
    { kind: 'zhiComma', rank: 6, re: new RegExp('^' + ZHI + '\\s*、\\s*') }, // 子、
  ];
  const RANK = Object.fromEntries(KINDS.map((k) => [k.kind, k.rank]));
  const MAX_LEVEL = 8;

  function matchMarker(line, allowed) {
    const s = String(line || '').replace(/^\s+/, '');
    for (const k of KINDS) {
      if (allowed && !allowed.includes(k.kind)) continue;
      const m = s.match(k.re);
      if (m) return { kind: k.kind, text: s.slice(m[0].length) };
    }
    return null;
  }

  /**
   * @param {string} text 範本文字
   * @param {object} [opts]
   * @param {string[]} [opts.kinds]  只把這些編號樣式當項次（預設全部）
   * @param {boolean} [opts.trim]    去掉每行頭尾空白並略過空行（預設 false：保留原樣）
   * @param {RegExp} [opts.dropLine] 符合的整行略過（例如高雄「擬辦：」標題固定，範本裡單獨一行的「擬：」不用再打）
   * @returns {{head: string[], items: {level: number, kind: string, text: string, cont: string[]}[]}}
   */
  function parseDraft(text, opts) {
    const o = opts || {};
    const head = [];
    const items = [];
    for (const raw of String(text == null ? '' : text).split(/\r?\n/)) {
      const line = o.trim ? raw.trim() : raw;
      if (o.trim && !line) continue;
      if (o.dropLine && o.dropLine.test(line.trim())) continue;
      const mk = matchMarker(line, o.kinds);
      if (mk) {
        items.push({ level: 1, kind: mk.kind, text: o.trim ? mk.text.trim() : mk.text, cont: [] });
      } else if (items.length) {
        items[items.length - 1].cont.push(line);
      } else {
        head.push(line);
      }
    }
    // 範本實際用到的階層依公文順序排名次，再限制不能跳級
    const ranks = [...new Set(items.map((it) => RANK[it.kind]))].sort((a, b) => a - b);
    let prev = 0;
    for (const it of items) {
      it.level = Math.min(ranks.indexOf(RANK[it.kind]) + 1, prev + 1, MAX_LEVEL);
      prev = it.level;
    }
    return { head, items };
  }

  // 比對用：所有實際會出現在畫面上的文字行（去掉編號、略過空行與 dropLine）
  function plainLines(text, opts) {
    const p = parseDraft(text, Object.assign({}, opts, { trim: true }));
    const out = [...p.head];
    for (const it of p.items) out.push(it.text, ...it.cont);
    return out.filter(Boolean);
  }

  const api = { parseDraft, plainLines, matchMarker, KINDS: KINDS.map((k) => k.kind), MAX_LEVEL };
  root.GW_DRAFT_LINES = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
