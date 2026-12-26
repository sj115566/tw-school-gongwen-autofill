/*
 * 高雄市公文編輯器：從「來文」PDF 檢視器的文字層取出主旨／說明，給簽辦範本的 {活動}{時間} 自動帶入。
 *   解析規則同步自桃園版 edms-main.js 的 parseIncoming / pickTime / fillWith（含 test/incoming-time.js 全部案例），
 *   修改時請兩邊一併同步，並以 `node test/incoming-time.js extension/kcg-incoming.js` 驗證。
 * 純本機解析，不上傳任何公文內容。
 */
(function (root) {
  'use strict';
  if (root.GW_KCG_INCOMING) return;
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
      quotedWithSuffix(subj) || (subj.match(/「([^」]+)」/) || [])[1] || nameFromSubject(subj)).replace(/[，,。]$/, '');
    return { name, time: pickTime(body) };
  }
  // 高雄版補充：「」只括住一部分、後面才是活動名詞時（「辦理115學年度1月「虛構領域」教師研習，請…」），
  // 取「辦理」後面到活動名詞為止的整段，而不是只取「虛構領域」
  function quotedWithSuffix(subj) {
    const m = subj.match(/(?:辦理|舉辦|召開|主辦)(?:之|的)?([^，。；「」]{0,20}「[^」]+」[^，。；「」]{0,12}?(?:研習|活動|會議|課程|說明會|講座|工作坊|研討會|論壇|營隊|比賽|競賽|典禮|座談會?))/);
    return m && m[1].length <= 50 ? m[1] : '';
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
  // 抓不到時間時，把含 {時間} 的那一小句整句拿掉，不留下「會議時間為，」這種不通順的句子
  //   「…「{活動}」，會議時間為{時間}，已完成…」→「…「{活動}」，已完成…」
  // 今天的民國日期，寫法和原專案相同：{今日}（115年12月26日）、{今日斜線}（115/12/26）、{民國年}（115）
  function fillDates(text, now) {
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
  function fillWith(text, info, now) {
    info = info || { name: '', time: '' };
    if (!info.time) {
      text = text.replace(/[，,；;][^，,；;。\n]*\{時間\}/g, '')
        // 句首就是時間的（「1.會議時間為{時間}，已完成…」）：保留編號，拿掉到下一個逗號
        .replace(/^((?:\d+[.、]|[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）)?)[^，,；;。\n]*\{時間\}[，,；;]?/gm, '$1');
    }
    return fillDates(text.replace(/\{活動\}/g, info.name || '').replace(/\{時間\}/g, info.time || ''), now);
  }

  // 高雄第三代編輯器的「來文」是內嵌 pdf.js 檢視器（iframe.kd-pdf-frame → viewer.html），文字層每行之間有空行，
  // 還夾著裝訂線的「.」「裝」「訂」「線」、頁首「第 1 頁，共 2 頁」與頁尾檔號條碼，先清掉再交給 parseIncoming。
  function cleanPdfText(raw) {
    return String(raw || '')
      .split(/\n/)
      .map((l) => l.replace(/\s+$/, ''))
      .filter((l) => {
        const t = l.trim();
        if (!t || /^[.．。裝訂線]$/.test(t)) return false;
        if (/^第\s*\d+\s*頁[，,]\s*共\s*\d+\s*頁$/.test(t)) return false;
        // 頁尾的檔號／保存年限欄、收文章（「某某國民小學 1151222」）、條碼「*1159900001*」與孤立頁碼
        if (/^(?:檔|號[:：]?|檔\s*號[:：]?|保存年限[:：]?)$/.test(t)) return false;
        if (/^\*\d{6,}\*$/.test(t) || /^\d{1,2}$/.test(t)) return false;
        // 收文章：短短一行「機關／學校名＋空白＋民國年月日 7 碼」，不含句讀；正文剛好以 7 碼數字結尾的不刪
        if (/^[^。，,、：:；;「」()（）]{2,30}\s+1\d{6}$/.test(t)) return false;
        return true;
      })
      .join('\n');
  }
  function readIncomingText(doc) {
    const d = doc || document;
    const frames = [...d.querySelectorAll('iframe.kd-pdf-frame, iframe')];
    for (const f of frames) {
      let fd = null;
      try { fd = f.contentDocument; } catch (e) { fd = null; }
      if (!fd) continue;
      const layers = [...fd.querySelectorAll('.textLayer')];
      if (!layers.length) continue;
      const txt = cleanPdfText(layers.map((t) => t.innerText || t.textContent || '').join('\n'));
      if (/主\s*旨/.test(txt) && /說\s*明/.test(txt)) return txt;
    }
    return '';
  }
  // 只看要讀來文的 {活動}{時間}；日期變數不用讀來文，由 fillDates 直接換掉
  function hasVars(text) {
    return /\{活動\}|\{時間\}/.test(String(text || ''));
  }

  root.GW_KCG_INCOMING = { parse: parseIncoming, fill: fillWith, fillDates, readIncomingText, cleanPdfText, hasVars };
  root.__gwParseIncoming = parseIncoming; // 給 test/incoming-time.js 用
  root.__gwFillWith = fillWith; // 給 test/incoming-time.js 用
})(typeof window !== 'undefined' ? window : globalThis);
