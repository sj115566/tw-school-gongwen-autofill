/*
 * 公文 PDF 解析器（石門國小校網公告自動填入）
 * - 讀取公文系統下載的「*_print.pdf」（公文本文）與「*_ATTACHn.*」（附件）
 * - 轉成校網公告需要的：標題、內文 HTML、標籤、下架時間、附檔新檔名、報名連結
 * 同一份程式在 Chrome 擴充功能與 Node 測試共用。
 */
(function (root) {
  'use strict';

  const CJK = '⺀-鿿豈-﫿＀-￯　-〿';
  const RE_CJK_SPACE = new RegExp('([' + CJK + '])[ \\t]+(?=[' + CJK + '])', 'g');
  const CN_NUM = '一二三四五六七八九十';

  // ---------- 1. 讀 PDF ----------
  async function readPdf(pdfjsLib, data, opts = {}) {
    const maxPages = opts.maxPages || 30;
    const doc = await pdfjsLib.getDocument({
      data,
      disableFontFace: true,
      isEvalSupported: false,
      useSystemFonts: false,
      verbosity: 0,
    }).promise;
    const pages = [];
    const n = Math.min(doc.numPages, maxPages);
    for (let p = 1; p <= n; p++) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = tc.items
        .filter((it) => it.str && it.str.trim())
        .map((it) => ({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          w: it.width || 0,
          h: it.height || Math.abs(it.transform[3]) || 0,
        }));
      let links = [];
      try {
        const annots = await page.getAnnotations();
        links = annots
          .filter((a) => a.subtype === 'Link' && a.url && /^https?:\/\//i.test(String(a.url || '').trim()))
          .map((a) => ({ url: a.url, rect: a.rect }));
      } catch (e) { /* 沒有連結就算了 */ }
      pages.push({ page: p, width: vp.width, height: vp.height, items, links });
    }
    try { await doc.destroy(); } catch (e) { /* ignore */ }
    return { numPages: doc.numPages, pages };
  }

  const pdfPlainText = (pdf) => pdf.pages.map((p) => p.items.map((i) => i.str).join('')).join('\n');

  // ---------- 2. 文字整理 ----------
  function cleanText(s) {
    return String(s)
      // 有些公文 PDF 的「月」「日」「一」是康熙部首字（⽉⽇⼀），長得一樣但日期與編號會讀不到
      .replace(/[\u2F00-\u2FDF]/g, (c) => c.normalize('NFKC'))
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/ /g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  // 公文系統左右對齊時，常在折行後第一個字後面塞空白（「教 師研習」），只修這種情況，
  // 「樂技科技 林琪正老師」這種刻意空格保留
  const RE_LEAD_JUSTIFY = new RegExp('^([' + CJK + '])[ \\t]+(?=[' + CJK + '])');
  const fixLineStart = (s) => s.replace(RE_LEAD_JUSTIFY, '$1');

  // 依 y 座標把文字片段組成「行」
  function buildLines(pdf) {
    const lines = [];
    for (const pg of pdf.pages) {
      // 先丟掉左側裝訂線的點點與「裝訂線」字，還有右邊界外騎縫章的數字（不丟的話「112年」會變成「1123年」）
      const items = pg.items
        .filter((it) => !(it.x < pg.width * 0.09 || (it.x > pg.width * 0.9 && /^\d{1,3}$/.test(it.str.trim())) || /^[.．·]+$/.test(it.str.trim())))
        .sort((a, b) => b.y - a.y || a.x - b.x);
      const pageLines = [];
      for (const it of items) {
        const tol = Math.max(2, (it.h || 10) * 0.35);
        const maxGap = Math.max(40, it.h * 3);
        // 同一行而且水平距離不遠才合併（避免把右下角收文章和本文併在一起）
        let line = pageLines.find((l) => Math.abs(l.y - it.y) <= tol &&
          (it.x >= l.right - 2 ? it.x - l.right < maxGap
            : it.x + it.w <= l.x + 2 && l.x - (it.x + it.w) < maxGap));
        if (!line) {
          line = { page: pg.page, pageW: pg.width, pageH: pg.height, y: it.y, x: it.x, right: it.x + it.w, h: it.h, parts: [] };
          pageLines.push(line);
        }
        line.parts.push(it);
        line.x = Math.min(line.x, it.x);
        line.right = Math.max(line.right, it.x + it.w);
        line.h = Math.max(line.h, it.h);
      }
      for (const l of pageLines) {
        l.parts.sort((a, b) => a.x - b.x);
        let text = '';
        let prevEnd = null;
        for (const p of l.parts) {
          if (prevEnd !== null && p.x - prevEnd > (p.h || 10) * 0.8) text += ' ';
          text += p.str;
          prevEnd = p.x + p.w;
        }
        l.text = fixLineStart(cleanText(text));
      }
      pageLines.sort((a, b) => b.y - a.y || a.x - b.x);
      lines.push(...pageLines);
    }
    // 研習代碼、日期剛好折到下一行、自己成一行時，長得跟頁碼、收文章一樣。
    // 位置在內文的左半邊，字級又跟前面幾行內文一樣大，就是內文，不能刪（比照原專案 v2.0.0）
    const recent = [];
    return lines.filter((l) => {
      const inBody = l.x > l.pageW * 0.09 && l.x < l.pageW * 0.45 && l.y > 60 && l.y < l.pageH - 60;
      if (isJunkLine(l, inBody && recent.some((h) => Math.abs(h - l.h) <= 1))) return false;
      if (inBody) { recent.push(l.h); if (recent.length > 5) recent.shift(); }
      return true;
    });
  }

  function isJunkLine(l, wrapped) {
    const t = l.text;
    if (!t) return true;
    if (/^[.．·。\s]*$/.test(t)) return true;
    if (/^[裝訂線]$/.test(t)) return true;
    if (/^第\s*\d+\s*頁/.test(t)) return true;
    if (/■/.test(t)) return true;
    if (/^有附件$/.test(t)) return true;
    if (!wrapped && /^\d+$/.test(t)) return true; // 頁碼、收文號、裝訂線旁數字
    if (!wrapped && /^\d{2,3}\/\d{1,2}\/\d{1,2}/.test(t)) return true; // 收文章時間
    if (/^檔\s*號|^保存年限/.test(t)) return true;
    if (l.x < l.pageW * 0.09) return true; // 左側裝訂線
    if (l.x > l.pageW * 0.9) return true;
    // 右下角收文章、右上角檔號區
    if (l.x > l.pageW * 0.62 && (l.y < 75 || l.y > l.pageH - 60)) return true;
    return false;
  }

  // ---------- 3. 公文結構 ----------
  const RE_SECTION = /^(主\s*旨|開\s*會\s*事\s*由|說\s*明|辦\s*法|公\s*告\s*事\s*項|依\s*據|擬\s*辦|備\s*註)\s*[：:]\s*/;
  const RE_MEET_ITEM = /^(開\s*會\s*時\s*間|開\s*會\s*地\s*點|主\s*持\s*人|聯\s*絡\s*人\s*及\s*電\s*話|聯\s*絡\s*人|聯\s*絡\s*電\s*話)\s*[：:]\s*/;
  const RE_END = /^(正\s*本|副\s*本|抄\s*本|附\s*件\s*抄\s*本|出\s*席\s*者|列\s*席\s*者)\s*[：:]/;
  const RE_FIELD = /^(受\s*文\s*者|發\s*文\s*日\s*期|發\s*文\s*字\s*號|速\s*別|密\s*等\s*及\s*解\s*密\s*條\s*件\s*或\s*保\s*密\s*期\s*限|附\s*件|地\s*址|承\s*辦\s*人|聯\s*絡\s*人|電\s*話|傳\s*真|電\s*子\s*信\s*箱)\s*[：:]\s*/;

  function markerLevel(t) {
    if (new RegExp('^[' + CN_NUM + ']+[、，]').test(t)) return 1;
    if (new RegExp('^[(（][' + CN_NUM + ']+[)）]').test(t)) return 2;
    // 「1.5」是小數不是編號，但「１、1/13（三）」的頓號後面接日期仍是編號（2026-12-01 山腳國中來文）
    if (/^[0-9０-９]{1,2}(?:、|[．.](?![0-9０-９]))/.test(t)) return 3;
    if (/^[(（][0-9０-９]{1,2}[)）]/.test(t)) return 4;
    if (/^[甲乙丙丁戊己庚辛壬癸][、．.]/.test(t)) return 5;
    return 0;
  }

  function parseGongwen(pdf) {
    const lines = buildLines(pdf);
    const res = {
      agency: '', docType: '', date: '', docNo: '', speed: '',
      attachmentText: '', attachmentMap: [],
      sections: {}, sectionOrder: [], links: [],
    };

    // 抬頭：「桃園市立大成國民中學 函」
    for (const l of lines.slice(0, 8)) {
      const m = l.text.match(/^(.+?)\s*(函|書函|開會通知單|公告|令|簽|移文單)$/);
      if (m && !RE_FIELD.test(l.text)) { res.agency = cleanText(m[1]); res.docType = m[2]; break; }
    }

    let cur = null; // 目前所在區段
    let fieldBuf = null; // 可能換行的欄位（附件）
    let maxRight = 0;
    for (const l of lines) {
      const t = l.text;
      if (RE_END.test(t)) { cur = 'END'; continue; }
      if (cur === 'END') continue;
      const sm = t.match(RE_SECTION);
      if (sm) {
        const rawSec = sm[1].replace(/\s+/g, '');
        cur = rawSec === '開會事由' ? '主旨' : rawSec;
        fieldBuf = null;
        if (!res.sections[cur]) { res.sections[cur] = []; res.sectionOrder.push(cur); }
        const rest = t.slice(sm[0].length);
        if (rest) res.sections[cur].push({ ...l, text: rest, first: true });
        continue;
      }
      // 開會通知單的會議資訊欄位（開會時間、開會地點、主持人、聯絡人及電話）：自動跳出「主旨」並獨立成條
      const mm = cur && t.match(RE_MEET_ITEM);
      if (mm) {
        const label = mm[1].replace(/\s+/g, '');
        const rest = t.slice(mm[0].length).trim();
        cur = '會議資訊';
        fieldBuf = null;
        if (!res.sections[cur]) { res.sections[cur] = []; res.sectionOrder.push(cur); }
        res.sections[cur].push({ ...l, text: `${label}：${rest}`, first: true });
        maxRight = Math.max(maxRight, l.right);
        continue;
      }
      if (cur) {
        res.sections[cur].push(l);
        maxRight = Math.max(maxRight, l.right);
        continue;
      }
      const fm = t.match(RE_FIELD);
      if (fm) {
        const key = fm[1].replace(/\s+/g, '');
        const v = t.slice(fm[0].length).trim();
        fieldBuf = key;
        if (key === '發文日期') res.date = v;
        else if (key === '發文字號') res.docNo = v;
        else if (key === '速別') res.speed = v;
        else if (key === '附件') res.attachmentText = v;
        continue;
      }
      if (fieldBuf === '附件' && !res.agency.includes(t)) res.attachmentText += t;
    }

    res.attachmentText = cleanText(res.attachmentText);
    res.attachmentMap = parseAttachmentMap(res.attachmentText);

    // 主旨整成一行
    res.subject = cleanText((res.sections['主旨'] || []).map((l) => l.text).join(''));

    // 其他區段：把換行接回段落
    res.paragraphs = {};
    for (const key of res.sectionOrder) {
      if (key === '主旨') continue;
      res.paragraphs[key] = joinParagraphs(res.sections[key], maxRight);
    }

    // 內文「說明」裡寫的附件名稱對照（例：五、檢附…架構(附件1)、…標籤(附件2)）
    res.bodyAttachmentMap = parseBodyAttachmentNames(res);

    // 公文本文裡的超連結
    for (const pg of pdf.pages) for (const lk of pg.links) res.links.push({ url: lk.url, label: '' });
    return res;
  }

  // 公文左右對齊時會在網址中間塞空白：「https://meet.go ogle.com」「/koqzxch- wof」（2026-12-01 山腳國中來文），
  // 連結在空白處斷掉，校網出現「線上研習連結」「相關網頁（ogle.com）」兩個壞連結。
  // 只在「明顯還沒結束」時把空白拿掉：網域還沒出現完整結尾（.go）、或空白前是 - . / _ = & ? #、或空白後以 / ? # 開頭
  const URL_CH = 'A-Za-z0-9\\-._~:\\/?#\\[\\]@!$&*+,;=%';
  const RE_URL_SPACED = new RegExp('((?:https?:\\/\\/|www\\.)[' + URL_CH + ']+)((?: [' + URL_CH + ']+)+)', 'g');
  const RE_TLD_END = /\.(?:tw|com|org|net|edu|gov|gle|io|me|ly|cc|app|dev|info|biz|be|to|us|jp|cn|hk|uk|co|ai|is|id|ms|gd|gg|page|link|site)$/i;
  // Google Meet 會議代碼固定 3-4-3 碼（abc-defg-hij）；公文常漏掉或多打「-」（「koqzxch-wof」其實是 koq-zxch-wof）
  const fixMeet = (s) => s.replace(/(meet\.google\.com\/)([a-z-]{10,14})(?![a-z-])/gi, (all, pre, code) => {
    const c = code.replace(/-/g, '');
    return c.length === 10 ? pre + c.slice(0, 3) + '-' + c.slice(3, 7) + '-' + c.slice(7) : all;
  });
  function fixUrlSpaces(s) {
    return fixMeet(String(s).replace(RE_URL_SPACED, (all, head, rest) => {
      let url = head;
      for (const tok of rest.split(' ').slice(1)) {
        const noScheme = url.replace(/^https?:\/\//i, '');
        const host = noScheme.split(/[/?#]/)[0];
        const inHost = !/[/?#]/.test(noScheme);
        const join = /[-._\/=&?#]$/.test(url) || /^[\/?#]/.test(tok) || (inHost && !RE_TLD_END.test(host) && /^[A-Za-z0-9.\-]+/.test(tok));
        url += (join ? '' : ' ') + tok;
      }
      return url;
    }));
  }
  // 折行後的開頭剛好像項目編號，其實是上一行的後半句：
  //   「…第十一條第」＋「一、二項規定」、「…教育字」＋「第1150009999號函」、「…6月10日」＋「(五)前檢附」（星期五）
  const RE_WEEKDAY_HEAD = /^[(（][一二三四五六日][)）](?:[前止至起、，。；及與和上下中晚]|$)/;
  function isWrapped(prev, l, maxRight) {
    if (!prev || l.first) return false;
    const before = prev.text.trim();
    if (/第$/.test(before)) return true;
    if (/字$/.test(before) && /^第\s*[0-9０-９]/.test(l.text)) return true;
    // 真的項目 (一)(二) 前面那行通常沒寫滿；寫滿而且停在「日」，才當成星期幾
    return /日$/.test(before) && RE_WEEKDAY_HEAD.test(l.text) && prev.right > Math.max(maxRight - l.h * 4, l.pageW * 0.78);
  }
  function joinParagraphs(lines, maxRight) {
    const paras = [];
    let prev = null;
    for (const l0 of lines) {
      const l = { ...l0, text: fixUrlSpaces(l0.text) };
      const wrapped = isWrapped(prev, l, maxRight);
      const lvl = wrapped ? 0 : markerLevel(l.text);
      // 上一行離右邊界還有 2.5 個字以上的空間 → 上一段已經結束
      const prevShort = prev && prev.right < maxRight - Math.max(28, l.h * 2.5);
      // 「講師：」「時間：」「地點：」這類小標開頭也視為新段落
      // 上一行寫滿、最後一個字是中英文字（沒有標點）時是折行，不是小標（「（LINE 社」＋「群連結：https…」）
      const isLabel = /^[一-鿿]{2,6}\s*[：:]/.test(l.text) && prev && !/[，、：:（(「]$/.test(prev.text) &&
        (prevShort || !/[一-鿿A-Za-z0-9]$/.test(prev.text.trim()));
      // 網址被折成兩行（「https://youtu.be」＋下一行「/cZYsuce7zLk」，或「報名網址：」＋下一行「apple.co/apl」）：
      // 公文系統常在 / . 或冒號後提早換行，上一行看起來沒寫滿，會被當成段落結束。下一行是網址接續或冒號後緊接網址時一律接回去
      const prevTrim = prev ? prev.text.trim() : '';
      const nextTrim = l.text.trim();
      const urlCont = prev && lvl === 0 && (
        (/(?:https?:\/\/|www\.)[A-Za-z0-9\-._~:\/?#\[\]@!$&*+,;=%]*$/.test(prevTrim) &&
          /^[A-Za-z0-9\/._~%?#&=+\-]/.test(nextTrim) &&
          (/[.\/?&=#_\-:]$/.test(prevTrim) || /^[\/?#&.=_\-]/.test(nextTrim))) ||
        (/[：:]$/.test(prevTrim) && RE_URL_START.test(nextTrim))
      );
      if (urlCont || wrapped) {
        paras[paras.length - 1].text = paras[paras.length - 1].text.replace(/\s+$/, '') + l.text.replace(/^\s+/, '');
      } else if (!prev || l.first || lvl > 0 || prevShort || isLabel) {
        paras.push({ level: lvl, text: l.text });
      } else {
        // 公文換行是排版折行，中文直接接回去
        paras[paras.length - 1].text += l.text;
      }
      prev = l;
    }
    // 接回折行後再整理一次（「…/koqzxch-」＋下一行「 wof。」接起來後中間還有空白）
    return paras.map((p) => ({ ...p, text: cleanText(fixUrlSpaces(p.text)) }));
  }

  /*
   * 公文「附件：」欄 → [{ name: 中文名稱, file: 系統流水號檔名 }]
   * 各機關系統格式不同，都要認得：
   *   115年11研習整合文件 (376439638X_1150008525_ATTACH1.pdf)、報名表 (xxx_ATTACH2.odt)
   *   AI世代的兒少網路安全與數位素養_座談會暨研習營.pdf(115AH00144_1_02143706367.pdf)
   */
  const RE_EXT = /\.(?:pdf|odt|ods|odp|docx?|xlsx?|pptx?|zip|7z|rar|jpe?g|png|gif|txt|csv|rtf|html?|mp4|mp3)$/i;
  function parseAttachmentMap(text) {
    const out = [];
    const re = /([^()（）]*?)\s*[(（]\s*([^()（）\s]+?\.[A-Za-z0-9]{2,5})\s*[)）]/g;
    let m;
    while ((m = re.exec(text))) {
      const name = m[1]
        .replace(/^[、，,；;\s]+/, '')
        .replace(/^附件\s*[0-9０-９一二三四五六七八九十]*\s*[：:、.．]?\s*/, '')
        .replace(new RegExp('^(?:[' + CN_NUM + ']+[、.]|[(（][' + CN_NUM + '0-9]+[)）]|[0-9]+[、.．])\\s*'), '')
        .replace(RE_EXT, '')
        .trim();
      out.push({ name, file: m[2].trim() });
    }
    return out;
  }

  // ---------- 4. 標題 ----------
  const TITLE_PAPER = '(?:(?:原函|來函|函文|公文|函)(?:影本)?|活動(?:消息|訊息|資訊|簡章|辦法|計畫|海報)|(?:宣導|宣傳)?(?:海報|文宣|單張)|實施(?:計畫|要點)|計畫|簡章|辦法|須知|報名(?:表|簡章)|課程表|議程|流程表|附件|資料|文件|DM)';
  const RE_TITLE_PAPERS = new RegExp('([」』])\\s*(?:之|的)?\\s*' + TITLE_PAPER + '(?:\\s*[及與和暨、]\\s*' + TITLE_PAPER + ')*\\s*各?\\s*(?:乙|一|1)\\s*[份則]$', 'i');
  function buildTitle(g) {
    let s = g.subject || '';
    // 去掉尾巴的公文套語
    s = s.replace(/[，,；;]\s*(?:詳如|詳見|詳|請|敬請|惠請|煩請|務請|歡迎|惠予|並請|如說明|檢附|希|諒請|即請|敬邀|鼓勵|俾|以利|期|特此).*$/, '');
    s = s.replace(/[。．.]+$/, '');
    // 去掉開頭動詞
    for (let i = 0; i < 3; i++) {
      s = s.replace(/^(?:檢送|檢陳|檢附|轉知|轉發|轉送|函轉|函送|有關|關於|為|茲|謹|敬邀|惠請|請|本府|本局|本部|本署|本處)\s*/, '');
    }
    let selfRef = false;
    if (/^(?:本校|本中心|本會|本院|本所|本館|本公司|本團|本協會|本基金會)/.test(s)) {
      selfRef = true;
      s = s.replace(/^(?:本校|本中心|本會|本院|本所|本館|本公司|本團|本協會|本基金會)\s*/, '');
    }
    // 「本市辦理…」→「桃園市辦理…」（用發文機關的縣市名）
    const city = (String(g.agency || '').match(/^(.{2,3}?[市縣])/) || [])[1];
    if (city) s = s.replace(/^本[市縣]/, city);
    s = s.replace(/[（(]\s*如附件\s*[)）]/g, '');
    s = s.replace(/(?:乙|一|1)\s*案$/, '').replace(/之相關事宜$|相關事宜$|事宜$/, '');
    // 「…宣導」原函與活動消息1份」→「…宣導」」：書名號後面整串都是附件名稱、又寫了份數，才整串去掉
    s = s.replace(RE_TITLE_PAPERS, '$1');
    // 「…研習營」簡章一份」→「…研習營」」；「簡章及報名表各1份」只去掉「各1份」
    s = s.replace(/(?:\s*各|(?:簡章|實施計畫|計畫|海報|資料|文件)?)\s*(?:乙|一|1)\s*[份則]$/, '');
    s = s.replace(/^[「『]/, (m) => m).trim();
    // 去掉後只剩「辦理…」「與…合作」時，補上發文機關名稱
    if (selfRef && /^(?:辦理|舉辦|主辦|訂於|將於|於|與|和|偕同|聯合)/.test(s) && g.agency) s = g.agency + s;
    // 「本校科技中心辦理…」去掉「本校」後只剩「科技中心辦理…」，看不出是哪一校（2026-12-05 南崁國中來文）
    // 剩下的開頭是校內單位（…中心／…室／…處／…組…）再接辦理類動詞時，也補上發文機關名稱
    // 已經寫縣市全名的（「本校桃園市大成自造教育及科技中心辦理…」）不補，免得變成學校名＋中心全名
    else if (selfRef && g.agency && !/^[一-鿿]{2,3}?[市縣]/.test(s) && /^[一-鿿A-Za-z0-9]{1,12}?(?:中心|室|處|組|館|部|科|隊|團|社|小組|委員會)\s*(?:辦理|舉辦|主辦|訂於|將於|於|與|和|偕同|聯合|特辦)/.test(s)) s = g.agency + s;
    return s.trim();
  }

  // ---------- 5. 內文 HTML ----------
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /*
   * 無障礙規則（依阿凱老師「無障礙格式 Gem」：WCAG 2.2 AAA＋NVDA 報讀優化，貼入 XOOPS CKEditor）
   * - 連結文字要有描述性，嚴禁把網址字串當連結文字
   * - title 只寫特殊行為／格式（「另開新視窗」「PDF文件」），不得重複連結文字
   * - Email 不加連結
   * - 不自行加標題；清單用 Bootstrap 5 的 list-unstyled，避免和中文編號重複出現圓點
   */
  function sanitizeHttpUrl(rawUrl) {
    const unescaped = String(rawUrl || '').trim().replace(/&amp;/g, '&');
    if (!unescaped || /[\s"'<>]/.test(unescaped)) return '';
    try {
      const u = new URL(unescaped);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return unescaped;
    } catch (e) {
      return '';
    }
  }
  function aNewWindow(href, text) {
    const safeHref = sanitizeHttpUrl(href);
    if (!safeHref) return text;
    const isPdf = /\.pdf(?:$|[?#])/i.test(safeHref);
    const title = isPdf ? 'PDF文件，另開新視窗' : '另開新視窗';
    return '<a href="' + esc(safeHref) + '" target="_blank" rel="noopener" title="' + title + '">' + text + '</a>';
  }
  // 內文裡的網址：用前面的小標（「報名網址：https://…」→「報名網址」）當連結文字，網址本身不顯示
  function linkify(escaped) {
    // 網址只收英數與網址符號：公文常把中文直接接在網址後面（「…/WLYSJCk4xNu5yGZv9並送出就有機會…」），
    // 以前把中文也吃進網址，連結整個壞掉（2026-11-19 教育產業工會來文）
    // 2026-11-30：公文常直接寫「www.teu.org.tw」「forms.gle/xxx」不帶 https://，以前完全沒轉成連結，
    // 校網儲存時被擋「內容中有肉眼可見的網址」。現在 www. 開頭、或結尾是常見網域（.tw .com .org…）的也算網址，
    // 並自動補 https://；前面接 @（Email）、英數或 . / 的不算（避免把 Email、檔名誤當網址）
    const reUrl = RE_URL_G();
    if (!reUrl.test(escaped)) return escaped;
    reUrl.lastIndex = 0;
    let out = '';
    let last = 0;
    let m;
    while ((m = reUrl.exec(escaped))) {
      let before = escaped.slice(last, m.index);
      // 句尾的英文標點不是網址的一部分
      const shown = m[0].replace(/[.,;:!?]+$/, '');
      const tail = m[0].slice(shown.length);
      const url = /^https?:\/\//i.test(shown) ? shown : 'https://' + shown;
      let text = '';
      const lab = before.match(/([^，,。；;、\s：:()（）]{2,24})\s*[：:]\s*$/);
      // 「完整填寫表單https://…」：網址前面緊接著「表單／連結／網址…」，就用這幾個字當連結文字
      const noun = !lab && before.match(/([^，,。；;、！!\s：:()（）「」]{0,10}(?:表單|連結|網址|網站|網頁|專頁|問卷|平臺|平台))\s*$/);
      // 「至本會網站www.…」「請至官網…」：開頭的動詞介系詞留在連結外面，連結文字只留「本會網站」
      // 「17:00前請至google表單https://…」：期限（…前／止／起）也留在外面，不然會切成「17:0」＋連結「0前請至google表單」
      const verb = noun && (noun[1].match(/^.{0,6}?(?:前|止|起)(?:請)?(?:逕)?(?:至|到|於|前往|登入|進入|瀏覽|造訪|參閱|參考|洽詢|詳見)+/) ||
        noun[1].match(/^(?:請)?(?:至|到|於|上|前往|登入|進入|瀏覽|造訪|參閱|參考|洽詢|詳見)+/));
      const nounText = noun ? noun[1].slice(verb ? verb[0].length : 0) : '';
      if (lab) {
        // 「報名網址：https://…」→「<a>報名網址</a>」
        text = lab[1];
        out += before.slice(0, before.length - lab[0].length) + aNewWindow(url, text);
      } else if (noun && nounText.length >= 2) {
        out += before.slice(0, before.length - noun[0].length) + (verb ? verb[0] : '') + aNewWindow(url, nounText);
      } else {
        let host = '';
        try { host = new URL(url.replace(/&amp;/g, '&')).hostname.replace(/^www\./, ''); } catch (e) { host = '網站'; }
        out += before + aNewWindow(url, '相關網頁（' + host + '）');
      }
      out += tail;
      last = m.index + m[0].length;
    }
    return out + escaped.slice(last);
  }
  // 網址比對（每次呼叫產生新的 RegExp，避免全域旗標的 lastIndex 殘留）
  // 1. https?:// 開頭  2. www. 開頭  3. 常見網域裸網址（forms.gle/xxx、apple.co/apl、reurl.cc/xxx、claude.ai）
  // 4. 需接 /路徑 的超短國碼短網址（pse.is/xxx、aka.ms/xxx、s.id/xxx、is.gd/xxx、gg.gg/xxx），避免誤判 user.id / this.is
  const URL_CHARS = 'A-Za-z0-9\\-._~:\\/?#\\[\\]@!$&*+,;=%';
  const URL_TLD = 'com|org|net|edu|gov|tw|info|io|cc|tv|biz|gle|be|ly|gl|ee|me|co|ai|app|dev|page|link|site';
  const URL_PATH_TLD = 'is|id|ms|gd|to|gg';
  const URL_PATTERN =
    '(?:https?:\\/\\/[' + URL_CHARS + ']+' +
    '|(?<![A-Za-z0-9@._\\-\\/])(?:www\\.[A-Za-z0-9\\-]+(?:\\.[A-Za-z0-9\\-]+)+(?:\\/[' + URL_CHARS + ']*)?' +
    '|[A-Za-z0-9\\-]+(?:\\.[A-Za-z0-9\\-]+)*\\.(?:' + URL_TLD + ')(?![A-Za-z0-9\\-]|\\.[A-Za-z0-9])(?:\\/[' + URL_CHARS + ']*)?' +
    '|[A-Za-z0-9\\-]+(?:\\.[A-Za-z0-9\\-]+)*\\.(?:' + URL_PATH_TLD + ')\\/[' + URL_CHARS + ']+))';
  const RE_URL_START = new RegExp('^' + URL_PATTERN, 'i');
  function RE_URL_G() {
    return new RegExp(URL_PATTERN, 'gi');
  }
  // 內文裡還看得到的網址（沒被包成連結）：回傳網址字串陣列
  function findVisibleUrls(html) {
    const text = String(html).replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, ' ').replace(/<[^>]+>/g, ' ');
    return (text.match(RE_URL_G()) || []).map((u) => u.replace(/[.,;:!?]+$/, ''));
  }

  // 「(一)大成」→「(一) 大成」：括號編號後補一個空格，報讀與閱讀都比較清楚
  function tidyMarker(t) {
    return t
      .replace(new RegExp('^(\\([' + CN_NUM + '0-9０-９]+\\))\\s*'), '$1 ')
      .replace(new RegExp('([' + CJK + '])[:]$'), '$1：');
  }

  function buildTree(paras) {
    const roots = [];
    const stack = [];
    let lastNode = null;
    for (const p of paras) {
      if (p.level === 0 && lastNode) { lastNode.lines.push(p.text); continue; }
      const node = { level: p.level, text: p.text, lines: [], children: [] };
      // 沒有編號的引言段（例如「各場次主題內容如下：」）不當上層
      while (stack.length && (stack[stack.length - 1].level >= node.level || stack[stack.length - 1].level === 0)) stack.pop();
      if (stack.length && node.level > 0) stack[stack.length - 1].children.push(node);
      else roots.push(node);
      stack.push(node);
      lastNode = node;
    }
    return roots;
  }

  function renderInline(node) {
    if (node.html) return node.html;
    return [tidyMarker(node.text), ...node.lines].map((t) => linkify(esc(t))).join('<br>\n');
  }
  // 清單層級：第 1、2 層用 <ol>（一、(一) 有順序），第 3 層以下用 <ul>；全部 list-unstyled 不顯示圓點
  const indent = (n) => '  '.repeat(n);
  function renderList(nodes, depth, pad) {
    const tag = depth <= 2 ? 'ol' : 'ul';
    const cls = depth === 1 ? 'list-unstyled' : 'list-unstyled ps-3';
    const lines = [indent(pad) + '<' + tag + ' class="' + cls + '">'];
    for (const n of nodes) {
      const liCls = depth >= 2 && n.children.length ? ' class="mb-3"' : '';
      if (!n.children.length && !n.listHtml) {
        lines.push(indent(pad + 1) + '<li' + liCls + '>' + renderInline(n).replace(/\n/g, '') + '</li>');
      } else {
        lines.push(indent(pad + 1) + '<li' + liCls + '>');
        lines.push(renderInline(n).split('\n').map((s) => indent(pad + 2) + s).join('\n'));
        lines.push(n.listHtml ? n.listHtml(pad + 2) : renderList(n.children, depth + 1, pad + 2));
        lines.push(indent(pad + 1) + '</li>');
      }
    }
    lines.push(indent(pad) + '</' + tag + '>');
    return lines.join('\n');
  }

  function cnNumber(n) {
    if (n <= 10) return CN_NUM[n - 1];
    if (n < 20) return '十' + (n % 10 ? CN_NUM[(n % 10) - 1] : '');
    return String(n);
  }

  // 一段區段（說明／辦法…）：沒編號的引言用 <p>，連續的編號項目包成一個清單
  function renderRoots(roots) {
    const out = [];
    let run = [];
    const flush = () => {
      if (!run.length) return;
      const depth = run[0].level >= 2 ? 2 : 1;
      out.push(renderList(run, depth, 0));
      run = [];
    };
    for (const r of roots) {
      if (r.level === 0) { flush(); out.push('<p>' + renderInline(r).replace(/\n/g, '') + '</p>'); } else run.push(r);
    }
    flush();
    return out.join('\n');
  }

  function buildHtml(g, opts = {}) {
    const parts = [];
    if (opts.includeSubject && g.subject) parts.push('<p><strong>主旨：</strong>' + linkify(esc(g.subject)) + '</p>');
    const keys = g.sectionOrder.filter((k) => k !== '主旨');
    const sections = keys.map((key) => ({ key, roots: buildTree(g.paragraphs[key] || []) }));

    // 附件裡的報名連結：接在最後一個區段的編號清單後面（例如「六、報名連結：」）
    // 內文已經有同一個網址（已變成內文連結）就不再列一次
    const bodyText = keys.map((k) => (g.paragraphs[k] || []).map((p) => p.text).join('\n')).join('\n') + '\n' + (g.subject || '');
    const norm = (u) => u.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    const links = (opts.links || []).filter((l) => l && l.url && /^https?:\/\//i.test(String(l.url || '').trim()) && !bodyText.includes(norm(l.url)));
    if (links.length) {
      const allSignup = links.every((l) => /drp\.tyc\.edu\.tw|報名|forms\.gle|docs\.google\.com\/forms/i.test(l.url + l.label));
      const sameName = (l) => links.filter((x) => x.label && x.label === l.label);
      const items = links.map((l, i) => {
        let text = l.label || (allSignup ? '報名連結 ' : '相關連結 ') + (i + 1);
        // 兩個附件各有一個「將相關申請資料上傳雲端硬碟」，連到不同表單：補上是哪個附件，不然點了才知道
        const dup = l.label ? sameName(l) : [];
        if (dup.length > 1) {
          const att = String(l.from || '').match(/附件\s*(\d+)/);
          text += att ? '（附件' + att[1] + '）' : '（' + (dup.indexOf(l) + 1) + '）';
        }
        // 「本會FB粉絲專頁連結」放到校網上看不出是誰，換成發文機關
        if (g.agency) text = text.replace(/^本(?:會|局|處|中心|館|署|部)/, g.agency);
        // 連結文字本身就要說清楚用途（AAA：只看連結文字也懂）
        // 名稱已經寫明要做什麼（「將相關申請資料上傳雲端硬碟」）就不再加「報名」
        if (allSignup && !/報名|申請|上傳|填寫|填報|登記|問卷/.test(text)) {
          text = text.replace(/^(\d{1,2}\/\d{1,2})\s+(.+)$/, '$1「$2」');
          text += /」$/.test(text) ? '報名' : ' 報名';
        }
        return '<li>' + aNewWindow(esc(l.url), esc(text)) + '</li>';
      });
      const head = allSignup ? '報名連結' : '相關連結';
      const last = sections[sections.length - 1];
      const tops = last ? last.roots.filter((r) => r.level === 1) : [];
      const linkList = (pad) => [indent(pad) + '<ul class="list-unstyled ps-3">', ...items.map((s) => indent(pad + 1) + s), indent(pad) + '</ul>'].join('\n');
      if (last && tops.length && last.roots[last.roots.length - 1].level === 1) {
        last.roots.push({ level: 1, html: cnNumber(tops.length + 1) + '、' + head + '：', lines: [], children: [], listHtml: linkList });
      } else {
        sections.push({ key: '', raw: '<p>' + head + '：</p>\n' + linkList(0).replace(' ps-3', '') });
      }
    }

    for (const s of sections) {
      if (s.raw) { parts.push(s.raw); continue; }
      if (keys.length > 1 || opts.includeSubject) parts.push('<p><strong>' + esc(s.key) + '：</strong></p>');
      parts.push(renderRoots(s.roots));
    }
    // 保底：若公文沒有「說明」等內文區段（例如只有單段主旨的簡函），至少輸出主旨文字，避免產生空白公告
    if (!parts.join('').trim() && g.subject) {
      parts.push('<p>' + linkify(esc(g.subject)) + '</p>');
    }
    return parts.join('\n') + '\n';
  }

  // ---------- 5b. 無障礙自我檢查（對照無障礙網頁規範 2.1 / Freego 常見內文檢測） ----------
  // 規則同阿凱老師的「無障礙格式 Gem」（WCAG 2.2 AAA、NVDA 報讀、XOOPS CKEditor）
  function checkA11y(html) {
    const problems = [];
    const anchors = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
    for (const a of anchors) {
      const text = a.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const title = (a.match(/\btitle="([^"]*)"/i) || [])[1];
      const blank = /\btarget="_blank"/i.test(a);
      if (!text) problems.push('有空白的超連結（沒有連結文字）');
      if (/^(https?:\/\/|www\.)/i.test(text)) problems.push(`連結文字不能直接放網址：${text.slice(0, 40)}`);
      if (/^(點此|點這裡|這裡|按此|請點選|連結|more|click|here)$/i.test(text)) problems.push(`連結文字「${text}」看不出目的地`);
      if (/href="mailto:/i.test(a)) problems.push(`Email 不要加連結：${text}`);
      if (blank && !/另開新視窗/.test(title || '')) problems.push(`連結「${text}」另開新視窗，title 要寫「另開新視窗」`);
      if (!blank && /另開新視窗/.test(title || '')) problems.push(`連結「${text}」沒有另開新視窗，title 不可寫「另開新視窗」`);
      if (title !== undefined && title.replace(/[，,、（）()\s]|另開新視窗|PDF文件|ODT文件|ODS文件|Word文件|Excel文件|檔案下載/g, '')) {
        problems.push(`連結「${text}」的 title 只能寫特殊行為或格式（例如「另開新視窗」「PDF文件」），目前是「${title}」`);
      }
    }
    // 校網儲存時會跳「內容中有肉眼可見的網址」：連結以外的文字不可出現網址
    const visible = findVisibleUrls(html);
    if (visible.length) problems.push(`內文有肉眼可見的網址（${visible.slice(0, 3).join('、')}），請改成有描述的連結文字`);
    if (/<h[12]\b/i.test(html)) problems.push('不可使用 h1、h2，標題一律從 h3 開始');
    for (const img of html.match(/<img\b[^>]*>/gi) || []) {
      if (!/\balt="/i.test(img)) problems.push('有圖片缺少替代文字（alt；裝飾圖用 alt=""）');
      if (!/\bclass="[^"]*\bimg-fluid\b/i.test(img)) problems.push('圖片要加 class="img-fluid"');
      if (/style="[^"]*(?:width|height)\s*:/i.test(img)) problems.push('圖片不可在 style 寫死寬高');
    }
    for (const cap of html.match(/<caption\b[^>]*>/gi) || []) {
      if (!/caption-side:\s*top/i.test(cap)) problems.push('表格 caption 要加 style="caption-side: top;"');
    }
    if (/<table\b/i.test(html) && !/<th\b/i.test(html)) problems.push('表格缺少標題儲存格（th）');
    if (/<(p|li)\b[^>]*>\s*(&nbsp;|<br\s*\/?>)?\s*<\/\1>/i.test(html)) problems.push('有空白段落或空白清單項目');
    if (/<font\b|<center\b|<blink\b|<marquee\b/i.test(html)) problems.push('使用了已淘汰的排版標籤');
    if (/style="[^"]*color\s*:/i.test(html)) problems.push('有自訂文字顏色，請確認對比達 7:1（AAA）且不是只靠顏色傳達資訊');
    return [...new Set(problems)];
  }

  // ---------- 6. 附件裡的連結（例如 QR Code 報名）加上說明文字 ----------
  // 項目編號（柒、（一）1.）與 QR 說明不能當連結名稱：2026-11-19 工會附件抓成「柒、參加步驟：」「玖」「二」
  const RE_ITEM_MARK = /^(?:[壹貳參肆伍陸柒捌玖拾一二三四五六七八九十]+、?|[（(][^）)]{1,3}[）)]|\d{1,2}[.、．])\s*/;
  const tidyLinkLabel = (s) => cleanText(s)
    .replace(RE_ITEM_MARK, '')
    .replace(/(?:及|和)?\s*(?:QR\s*code|Qrcode|QR碼|QRCode)\s*/gi, '')
    .replace(/[：:→＞>、，,。．(（\s]+$/, '')
    // 開頭落單的括號：「)報名連結」「(創用CC…授權條款」
    .replace(/^[)）]+/, '')
    .replace(/^[(（](?![^)）]*[)）])/, '')
    .trim();
  const RE_LINK_NOUN = /([^，。！!、：:；;\s（）()]{0,12}(?:表單|連結|網址|網站|網頁|專頁|問卷|平臺|平台))/;
  function labelLinks(pdf) {
    const out = [];
    const seen = new Set();
    for (const pg of pdf.pages) {
      // 同一列的字接成一行，才看得出「本會FB粉絲專頁連結及Qrcode→」這種完整說明
      const rows = [];
      for (const it of [...pg.items].sort((a, b) => b.y - a.y || a.x - b.x)) {
        const r = rows.find((row) => Math.abs(row.y - it.y) <= 3);
        if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
      }
      for (const r of rows) r.text = r.items.sort((a, b) => a.x - b.x).map((i) => i.str).join('').replace(/https?:\/\/\S+/g, ' ');
      for (const lk of pg.links) {
        // PDF 自己做壞的連結：「www.teu.org.tw）或本會FB…」被轉成 xn-- 網址，含括號，不收
        if (/[()（）\s]/.test(lk.url) || !/^https?:\/\/[^/]+\.[A-Za-z]/.test(lk.url)) continue;
        if (seen.has(lk.url)) continue;
        seen.add(lk.url);
        const [x1, y1, x2, y2] = lk.rect;
        const cy = (y1 + y2) / 2;
        // 0. 同一列、連結左邊的說明（「軟體下載：https://…」「八德區　永豐高中　https://…」）最準
        const leftItems = pg.items.filter((it) => it.y >= y1 - 3 && it.y <= y2 + 3 && it.x + it.w <= x1 + 3 && it.str.trim())
          .sort((a, b) => a.x - b.x);
        const sameRow = leftItems.map((i) => i.str).join('').replace(/https?:\/\/\S+/g, '');
        // 左邊的字跟網址中間空很大一段＝表格裡另一格（2026-12-01 PBL 徵選附件：
        //   「核心素養(請填代碼)國-E-A2、國-E-B1…」那格不是連結說明，說明在網址正上方「…【部定課程綱要】」）
        const leftEnd = leftItems.length ? Math.max(...leftItems.map((i) => i.x + i.w)) : -1;
        const otherCell = leftEnd >= 0 && x1 - leftEnd > 12;
        // 只有「(」這種標點在左邊也算網址自己一行（「…上傳雲端硬碟／(https://…)」）
        const ownRow = !leftItems.some((it) => /[0-9A-Za-z一-鿿]/.test(it.str)) || otherCell;
        let rowLabel = tidyLinkLabel(sameRow.split(/[。；]/).pop())
          // 表格列「1中壢區中壢家商105」：去掉頭尾的序號、人數（「115年」「第8屆」這種不動）
          .replace(/^\d{1,3}(?=[一-鿿])(?![年月日屆週期場梯次號])/, '').replace(/([一-鿿）)])\d+$/, '$1');
        // 「歷屆得獎作品與教學資源：廣達游於智線上教學資源平台」→ 取冒號前的小標
        const colon = rowLabel.match(/^([^：:]{2,16})[：:]/);
        if (colon) rowLabel = colon[1];
        // 1. 附近 45pt 內有「…表單／連結／網址／專頁」的說明行，取最近的那一行
        const near = rows.filter((r) => r.y >= y1 - 45 && r.y <= y2 + 45)
          .map((r) => ({ r, m: tidyLinkLabel(r.text).match(RE_LINK_NOUN) }))
          .filter((c) => c.m && c.m[1].length >= 2)
          .sort((a, b) => Math.abs(a.r.y - cy) - Math.abs(b.r.y - cy));
        // 連結底下印著網址文字（文字式連結）才用 0、1 的說明行；QR Code、按鈕、海報走 2 的標題字
        const urlText = pg.items.some((it) => it.y >= y1 - 3 && it.y <= y2 + 3 && it.x < x2 && it.x + it.w > x1 &&
          /https?:|www\.|\.(?:com|tw|org|net|gle|edu|gov)\b/i.test(it.str));
        // 0b. 網址自己一行（或在表格格子裡）：看正上方同一欄那一行
        //   「沉浸教案示例／https://…」「…，將相關申請資料上傳雲端硬碟／(https://…)」→ 取最後一句
        let above = '';
        if (urlText && ownRow) {
          const up = pg.items.filter((it) => it.y > y2 - 2 && it.y <= y2 + 26 && it.str.trim() &&
            it.x + it.w > x1 - 15 && it.x < x2 + 10 && !/https?:|www\./i.test(it.str));
          if (up.length) {
            const ly = Math.min(...up.map((it) => it.y));
            const line = pg.items.filter((it) => Math.abs(it.y - ly) <= 3 && it.x >= x1 - 15 && !/https?:|www\./i.test(it.str))
              .sort((a, b) => a.x - b.x).map((i) => i.str).join('');
            const br = line.match(/【([^】]{2,30})】/);
            above = tidyLinkLabel(br ? br[1] : line.split(/[，,。；;]/).filter((x) => x.trim()).pop() || '');
            if (!new RegExp('[一-鿿]{2}').test(above) || above.length > 30 ||
              /^(?:報名)?(?:網址|連結|網站|超連結|相關連結|QR\s*code)$/i.test(above)) above = '';
          }
        }
        const rowOk = new RegExp('[一-鿿]{2}').test(rowLabel) && rowLabel.length <= 30;
        // 同一欄上下還有別的網址＝一列一個網址的清單表格（「中壢區 中壢家商 http://…」），
        //   正上方是表頭（「平台登入網址」），還是用同一列的學校名稱
        const listCol = pg.links.some((o) => o.url !== lk.url && Math.abs(o.rect[0] - x1) < 15 &&
          Math.abs((o.rect[1] + o.rect[3]) / 2 - cy) < 60);
        let label = !urlText ? ''
          : rowOk && (!otherCell || listCol) ? rowLabel
          : above ? above
          : rowOk ? rowLabel
          : near.length ? tidyLinkLabel(near[0].m[1]) : '';
        if (!label) {
          // 2. 海報式附件：連結左邊最大的中文字（研習主題），同大小取最近
          const band = pg.items.filter((it) => it.y >= y1 - 45 && it.y <= y2 + 45);
          const isCjk = (s) => new RegExp('[一-鿿]').test(s);
          const bad = /掃碼|報名$|QR|點選|請見/i;
          const titleCands = band.filter((it) => it.x < x1 - 5 && isCjk(it.str) && !bad.test(it.str));
          titleCands.sort((a, b) => b.h - a.h || Math.abs(a.y - cy) - Math.abs(b.y - cy));
          const dateIt = band.find((it) => /^\s*\d{1,2}\s*[\/／]\s*\d{1,2}\s*$/.test(it.str));
          label = titleCands[0] ? tidyLinkLabel(titleCands[0].str) : '';
          if (dateIt) label = dateIt.str.replace(/\s+/g, '') + ' ' + label;
        }
        // 只剩一兩個字（「玖」「二」）看不出用途，寧可用「相關連結 N」
        if (label.replace(/[\d\/\s]/g, '').length < 2) label = '';
        out.push({ url: lk.url, label: label.trim() });
      }
    }
    return out;
  }

  // ---------- 7. 標籤 ----------
  const TAG_RULES = [
    ['比賽', /比賽|競賽|徵選|徵文|徵稿|甄選|選拔|大賽/],
    ['營隊', /營隊|夏令營|冬令營|營$/],
    ['研習', /研習|工作坊|講座|增能|社群|培訓|座談|研討|課程/],
    ['活動', /活動|展覽|展演|體驗|參訪|嘉年華|節/],
    ['資源', /資源|平台|教材|系統|網站|手冊|資料/],
  ];
  function guessTag(g, title) {
    const s = (title || '') + ' ' + (g.subject || '');
    for (const [tag, re] of TAG_RULES) if (re.test(s)) return tag;
    return '公告';
  }

  // ---------- 8. 下架時間：公文裡最晚的日期當天 23:59:59 ----------
  function rocToDate(y, m, d) {
    let yy = Number(y);
    if (yy < 1911) yy += 1911;
    const mo = Number(m);
    const da = Number(d);
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    const dt = new Date(yy, mo - 1, da, 23, 59, 59);
    if (isNaN(dt) || dt.getMonth() !== mo - 1 || dt.getDate() !== da) return null;
    return dt;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

  // 把省略的月份、年份補齊：「1月8、9日」「1月8日至10日」「翌年1月5日」
  function expandDateText(raw) {
    let s = cleanText(raw)
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/／/g, '/');
    let prev;
    do {
      prev = s;
      s = s
        .replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*[、及和與](?=(?:\d{1,2}[、及和與])*\d{1,2}\s*日)/g, '$1月$2日、$1月')
        .replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*日((?:[（(][^）)]{1,6}[）)])?)\s*[、及和與至到~～\-－—–]\s*(\d{1,2})\s*日/g, '$1月$2日$3、$1月$4日');
    } while (s !== prev);
    return s
      .replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*日([^，。；;\n]{0,15}?)同(?:年)?同?月\s*(\d{1,2})\s*日/g, '$1月$2日$3$1月$4日')
      .replace(/(\d{2,4})\s*年\s*(\d{1,2}\s*月\s*\d{1,2}\s*日[^，。；;\n]{0,15}?)[翌次隔]年\s*(?=\d)/g, (_, y, mid) => `${y}年${mid}${Number(y) + 1}年`);
  }
  // 沒寫年份的「M月D日」：比基準日早超過半年（如 12 月公文寫「1月15日前報名」）自動當作隔年
  function resolveNoYearDate(baseYear, m, d, refDate) {
    let dt = rocToDate(baseYear, m, d);
    if (!dt) return null;
    if (refDate && refDate.getTime() - dt.getTime() > 180 * 86400000) {
      const next = rocToDate(baseYear + 1, m, d);
      if (next) dt = next;
    }
    return dt;
  }
  const RE_REF_DATE_CLAUSE = /依據|字第|號函|諒達|計達/;

  function guessDisableTime(g, now = new Date(), fallbackDays = 21) {
    const cleanDate = cleanText((g && g.date) || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    const docDate = (cleanDate.match(/(\d{2,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/) || cleanDate.match(/(\d{2,4})\s*[/.]\s*(\d{1,2})\s*[/.]\s*(\d{1,2})/) || []);
    const baseYear = docDate[1] ? Number(docDate[1]) : now.getFullYear() - 1911;
    const issued = docDate[1] ? rocToDate(docDate[1], docDate[2], docDate[3]) : null;
    const refDate = issued || now;
    const texts = [(g && g.subject) || ''];
    for (const k of Object.keys((g && g.paragraphs) || {})) {
      for (const p of g.paragraphs[k]) if (!/^[一二三四五六七八九十]+、\s*依據/.test(p.text)) texts.push(p.text);
    }
    const dates = [];
    for (const clause of expandDateText(texts.join('\n')).split(/[，。；;\n]/)) {
      if (!clause || RE_REF_DATE_CLAUSE.test(clause)) continue;
      let m;
      const re1 = /(\d{2,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g;
      while ((m = re1.exec(clause))) dates.push(rocToDate(m[1], m[2], m[3]));
      const reSlash = /(?<![\d./])(1\d{2}|20\d{2})([./])(\d{1,2})\2(\d{1,2})(?!\d|[./]\d)/g;
      while ((m = reSlash.exec(clause))) dates.push(rocToDate(m[1], m[3], m[4]));
      const re2 = /(?<![\d年])(\d{1,2})\s*月\s*(\d{1,2})\s*日/g;
      while ((m = re2.exec(clause))) dates.push(resolveNoYearDate(baseYear, m[1], m[2], refDate));
    }
    const valid = dates.filter((d) => d && d > now);
    if (valid.length) {
      const max = new Date(Math.max(...valid.map((d) => d.getTime())));
      return { value: fmt(max), reason: '公文中最晚的日期當天結束時下架' };
    }
    const d = new Date(now.getTime() + fallbackDays * 86400000);
    const out = { value: fmt(d), reason: `公文內沒有未來日期，預設 ${fallbackDays} 天後下架` };
    // 發文日之後的日期都過了＝活動或報名可能已截止；發文日以前的多半是引用別的公文，不算
    const passed = issued ? dates.filter((x) => x && x > issued) : [];
    if (passed.length) {
      const last = new Date(Math.max(...passed.map((x) => x.getTime())));
      const lastText = `${last.getFullYear() - 1911}年${last.getMonth() + 1}月${last.getDate()}日`;
      out.warning = `⏰ 公文裡最晚的日期 ${lastText}已經過了，活動或報名可能已截止，請先確認還要不要公告`;
      out.reason = `公文裡最晚的日期 ${lastText}已經過了，先預設 ${fallbackDays} 天後下架`;
    }
    return out;
  }

  // ---------- 9. 附檔改名與附檔無障礙檢查 ----------
  function sanitizeFileName(s) {
    return String(s).replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 90);
  }
  // 同一批附件檔名重複時加「(2)」；taken 是已經用掉的檔名（小寫），會一起更新
  function uniqueFileName(name, taken) {
    const dot = name.lastIndexOf('.');
    let out = name;
    for (let i = 2; taken.has(out.toLowerCase()); i++) out = dot > 0 ? `${name.slice(0, dot)}(${i})${name.slice(dot)}` : `${name}(${i})`;
    taken.add(out.toLowerCase());
    return out;
  }
  // 流水號檔名裡的附件序號：「…_ATTACH2.pdf」→ 2、「115AH00144_1_0214….pdf」→ 1
  function attachIndex(fileName) {
    const s = String(fileName);
    const m = s.match(/_ATT(?:ACH)?(\d+)\.[A-Za-z0-9]+$/i) || s.match(/_(\d{1,2})_[A-Za-z0-9]+\.[A-Za-z0-9]+$/);
    return m ? Number(m[1]) : 0;
  }
  // 系統產生的流水號檔名（看不懂、不該直接給人看）
  const looksLikeSerialName = (name) => /^[A-Za-z0-9_\-]+\.[A-Za-z0-9]+$/.test(String(name)) && /\d{5,}/.test(String(name));

  // 公文「附件：」欄常見的參照語（例如「如說明五」「如文」），不是實際文件名稱，不可直接拿來當檔名
  const RE_REF_ONLY_NAME = /^(?:詳?如(?:說明|主旨|附件|文|後|下|表|列|附)[一二三四五六七八九十\d０-９（）()第點項款目]*|附件\s*[一二三四五六七八九十\d０-９]*|如文|如附|詳附件)$/;
  function isMeaninglessAttachName(name) {
    const s = String(name || '').replace(RE_EXT, '').trim();
    return !s || RE_REF_ONLY_NAME.test(s);
  }

  // 把中文／全形數字轉成正整數（支援 1～29）
  function parseAttachOrdinal(raw) {
    const s = String(raw || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).trim();
    if (/^\d+$/.test(s)) return Number(s);
    const map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    if (s === '十') return 10;
    if (s.startsWith('十') && map[s[1]]) return 10 + map[s[1]];
    if (s.endsWith('十') && map[s[0]]) return map[s[0]] * 10;
    if (s.length === 3 && s[1] === '十' && map[s[0]] && map[s[2]]) return map[s[0]] * 10 + map[s[2]];
    return map[s] || 0;
  }

  // 整理從公文「說明」擷取出的附件名稱（去掉開頭項次編號、連接詞與公文動詞）
  function tidyBodyAttachName(raw) {
    let s = cleanText(raw || '')
      .replace(/^[、，,；;。．：:\s]+/, '')
      .replace(new RegExp('^(?:[' + CN_NUM + ']+[、.．]|[(（][' + CN_NUM + '0-9０-９]+[)）]|[0-9０-９]+[、.．])\\s*'), '')
      .replace(/^(?:及|與|和|以及|並|另|茲|特|惠請|敬請|煩請|請)\s*/, '')
      .replace(/^(?:隨函|隨文|併案|另|並|一併)?(?:檢附|檢送|檢陳|附送|附上|檢具|併附|詳見|詳如|參閱|填寫|填具|下載|參考)\s*/, '')
      .replace(/^(?:旨揭|本案|本次|本活動|上述|前揭)\s*/, '')
      .replace(/[、，,；;。．：:\s]+$/, '')
      .trim();
    // 整串被成對引號包起來時去掉外層引號（「報名表」→ 報名表）；部分引號則保留（「…課程」申請表）
    if (/^「[^「」]+」$/.test(s) || /^『[^『』]+』$/.test(s)) s = s.slice(1, -1).trim();
    return s;
  }

  /*
   * 從公文「說明」等內文段落解析附件名稱對照表：{ 1: '教師數位教學增能培訓架構', 2: '...', ... }
   * 支援兩種常見公文寫法：
   *   1. 名稱在括號前：「五、檢附教師數位教學增能培訓架構(附件1)、全教網開課屬性標籤(附件2)…」
   *   2. 附件在冒號前：「附件1：教師數位教學增能培訓架構、附件2：全教網開課屬性標籤」
   */
  function parseBodyAttachmentNames(g) {
    const out = {};
    if (!g) return out;
    const texts = [];
    if (g.paragraphs) {
      for (const k of Object.keys(g.paragraphs)) {
        for (const p of g.paragraphs[k] || []) if (p && p.text) texts.push(p.text);
      }
    }
    if (g.subject) texts.push(g.subject);

    for (const text of texts) {
      // 寫法 1：〈名稱〉(附件1) 或 〈名稱〉（如附件二）
      const reBefore = /[（(]\s*(?:詳?如)?附件\s*([0-9０-９一二三四五六七八九十]{1,3})\s*[)）]/g;
      let m;
      let lastEnd = 0;
      while ((m = reBefore.exec(text))) {
        const n = parseAttachOrdinal(m[1]);
        const seg = text.slice(lastEnd, m.index);
        lastEnd = reBefore.lastIndex;
        if (!n || out[n]) continue;
        const parts = seg.split(/[、，,；;。：:）)]/);
        const candidate = tidyBodyAttachName(parts[parts.length - 1]);
        if (candidate && candidate.length >= 2 && candidate.length <= 50 && !isMeaninglessAttachName(candidate)) {
          out[n] = candidate;
        }
      }
      // 寫法 2：附件1：〈名稱〉
      const reAfter = /附件\s*([0-9０-９一二三四五六七八九十]{1,3})\s*[：:為係]\s*([^、，,；;。\n]{2,50})/g;
      while ((m = reAfter.exec(text))) {
        const n = parseAttachOrdinal(m[1]);
        if (!n || out[n]) continue;
        const candidate = tidyBodyAttachName(m[2].replace(/[（(][^）)]*[)）]$/, ''));
        if (candidate && candidate.length >= 2 && candidate.length <= 50 && !isMeaninglessAttachName(candidate)) {
          out[n] = candidate;
        }
      }
    }
    return out;
  }

  // 副檔名對應的可讀格式標示（給「檔名結尾加格式標示」選配使用，避免隱藏副檔名的校網列表看不出格式）
  function formatTagForExt(ext) {
    const e = String(ext || '').toLowerCase();
    if (e === '.pdf') return '(PDF)';
    if (e === '.doc' || e === '.docx') return '(Word)';
    if (e === '.xls' || e === '.xlsx' || e === '.csv') return '(Excel)';
    if (e === '.ppt' || e === '.pptx') return '(PPT)';
    if (e === '.odt') return '(ODT)';
    if (e === '.ods') return '(ODS)';
    if (e === '.odp') return '(ODP)';
    if (/^\.(?:png|jpe?g|gif|webp|bmp)$/.test(e)) return '(圖片)';
    if (/^\.(?:zip|7z|rar)$/.test(e)) return '(壓縮檔)';
    return '';
  }

  function applyFormatTag(fileName, enabled) {
    if (!enabled) return fileName;
    const m = String(fileName).match(/^(.*?)(\.[A-Za-z0-9]+)$/);
    if (!m) return fileName;
    const [, stem, ext] = m;
    const tag = formatTagForExt(ext);
    if (!tag) return fileName;
    const inner = tag.slice(1, -1);
    if (new RegExp('[（(]' + inner + '[)）]$', 'i').test(stem.trim())) return fileName;
    return sanitizeFileName(stem.trim() + tag) + ext;
  }

  // 民國日期簡碼：「中華民國115年12月15日」「115/12/15」「2026-12-15」→「1151215」
  function rocDateCompact(dateStr) {
    const s = String(dateStr || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\s+/g, '');
    const m = s.match(/(?<!\d)(\d{2,4})[年/.\-](\d{1,2})[月/.\-](\d{1,2})/);
    if (!m) return '';
    let y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y > 1911) y -= 1911;
    if (y <= 0 || mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return String(y) + String(mo).padStart(2, '0') + String(d).padStart(2, '0');
  }

  // 精簡公文核心主題（優先取「…」中的活動名稱，避免檔名過長把結尾截斷）
  function shortTopicName(g) {
    const title = sanitizeFileName(buildTitle(g));
    if (!title) return '公文';
    const quoted = title.match(/[「『]([^「」『』]{4,28})[」』]/);
    if (quoted && quoted[1]) return sanitizeFileName(quoted[1]);
    return title.length > 24 ? title.slice(0, 24).replace(/[、，,；;：:（(「『-]+$/, '') : title;
  }

  // 依副檔名推測符合 AA 無障礙的語意標籤（絕不使用「附件1／附件2」）
  function inferAttachmentLabel(ext, usedNames, topic) {
    const e = String(ext || '').toLowerCase();
    let pool;
    if (/^\.(?:png|jpe?g|gif|webp|bmp)$/.test(e)) pool = ['活動海報', '宣傳圖卡', '活動圖說', '活動圖片'];
    else if (e === '.pdf') pool = ['實施計畫', '活動簡章', '相關說明資料', '參考文件'];
    else if (/^\.(?:docx?|odt|rtf)$/.test(e)) pool = ['報名表', '申請表單', '填報資料', '說明文件'];
    else if (/^\.(?:xlsx?|ods|csv)$/.test(e)) pool = ['統計名冊', '調查表', '清冊資料'];
    else if (/^\.(?:pptx?|odp)$/.test(e)) pool = ['說明簡報', '活動簡報', '參考簡報'];
    else if (/^\.(?:zip|7z|rar)$/.test(e)) pool = ['相關資料壓縮包', '活動資料包'];
    else pool = ['相關說明資料', '參考文件', '補充資料'];

    const used = usedNames instanceof Set ? usedNames : null;
    for (const label of pool) {
      const key = `${topic}_${label}${e}`.toLowerCase();
      if (!used || !used.has(key)) {
        if (used) used.add(key);
        return label;
      }
    }
    const cn = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
    for (let k = 0; k < cn.length; k++) {
      const label = `${pool[0]}（${cn[k]}）`;
      const key = `${topic}_${label}${e}`.toLowerCase();
      if (!used || !used.has(key)) {
        if (used) used.add(key);
        return label;
      }
    }
    return pool[0];
  }

  /*
   * 附件改成公文「附件：」欄或「說明」裡的真實中文名稱。
   * 比對順序：
   *   1. 「附件：」欄（若名稱不是「如說明五」這類參照語）
   *   2. 「說明」內文的 (附件N)／附件N：對照表
   *   3. 仍是流水號或無意義參照語時，依副檔名推測具語意的中文名稱（如「實施計畫」「活動海報」），
   *      絕不產生會被校網 AA 無障礙擋下的「_附件1／_附件2」
   * opts 可選：{ total, order, appendFileType, usedNames, meta }
   */
  function renameAttachment(fileName, g, opts = {}) {
    const ext = (String(fileName).match(/\.[A-Za-z0-9]+$/) || [''])[0];
    const map = (g && g.attachmentMap) || [];
    const lower = String(fileName).toLowerCase();
    const idx = attachIndex(fileName);
    const hit = map.find((a) => a.file.toLowerCase() === lower) ||
      (idx ? map.find((a) => attachIndex(a.file) === idx) : null) ||
      (map.length === 1 && opts.total === 1 ? map[0] : null);
    let outName = '';
    if (hit && hit.name && !isMeaninglessAttachName(hit.name)) {
      outName = sanitizeFileName(hit.name) + ext;
    } else {
      const bodyMap = (g && g.bodyAttachmentMap) || parseBodyAttachmentNames(g);
      const hitIdx = idx || (hit && attachIndex(hit.file)) || opts.order || 0;
      const bodyHit = (hitIdx && bodyMap[hitIdx]) || '';
      if (bodyHit && (looksLikeSerialName(fileName) || isMeaninglessAttachName(fileName) || (hit && isMeaninglessAttachName(hit.name)))) {
        outName = sanitizeFileName(bodyHit) + ext;
      } else if ((looksLikeSerialName(fileName) || isMeaninglessAttachName(fileName)) && g) {
        const topic = shortTopicName(g);
        const label = inferAttachmentLabel(ext, opts.usedNames, topic);
        outName = sanitizeFileName(`${topic}_${label}`) + ext;
        if (opts.meta) {
          opts.meta.inferred = true;
          opts.meta.inferredLabel = label;
          opts.meta.topic = topic;
        }
      } else {
        outName = fileName;
      }
    }
    return applyFormatTag(outName, !!opts.appendFileType);
  }

  // 公文本文（…_print.pdf）的檔名；opts 可選：{ includeDocNoInMain, appendFileType, fallbackDate }
  function mainDocFileName(g, opts = {}) {
    let base = (buildTitle(g) || '公文') + '（公文）';
    if (opts.includeDocNoInMain && g) {
      const dt = rocDateCompact(g.date) || rocDateCompact(opts.fallbackDate);
      const docType = g.docType || '函';
      if (dt) base = `${dt}${docType}-${base}`;
      else if (g.docNo) base = `${String(g.docNo).replace(/\s+/g, '')}-${base}`;
    }
    return applyFormatTag(sanitizeFileName(base) + '.pdf', !!opts.appendFileType);
  }

  // ---------- 9b. 存檔資料夾命名格式（下載／公文／年月／…） ----------
  const SAVE_FOLDER_FORMATS = ['docno_title', 'date_title', 'date_subject', 'date_docno_title'];
  function normSaveFolderFormat(v) {
    return SAVE_FOLDER_FORMATS.includes(v) ? v : 'docno_title';
  }
  function cleanFolderSegment(s, n) {
    return String(s || '')
      .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
      .replace(/\s+/g, '')
      .replace(/[.。]+$/, '')
      .slice(0, n)
      .replace(/[，,、；;：:（(「『_\-]+$/, '');
  }
  function rocMonthFolder(dateStr, now) {
    const s = String(dateStr || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\s+/g, '');
    const m = s.match(/(?<!\d)(\d{2,4})[年/.\-](\d{1,2})/);
    if (m) {
      let y = Number(m[1]);
      const mo = Number(m[2]);
      if (y > 1911) y -= 1911;
      if (y > 0 && mo >= 1 && mo <= 12) return `${y}年${String(mo).padStart(2, '0')}月`;
    }
    const d = now instanceof Date ? now : new Date();
    return `${d.getFullYear() - 1911}年${String(d.getMonth() + 1).padStart(2, '0')}月`;
  }
  // 依設定組合「下載／公文／年月／資料夾」路徑；預設 docno_title 與既有用戶行為完全一致
  function buildSaveFolder(g, meta = {}, opts = {}) {
    const fmt = normSaveFolderFormat(opts.saveFolderFormat);
    const m = meta || {};
    const docNo = String(m.docNo || '').trim();
    const gTitle = g && g.subject ? buildTitle(g) : '';
    const metaTitle = m.subject ? (buildTitle({ subject: m.subject, agency: m.agency || '' }) || m.subject) : '';
    const shortSubj = gTitle || metaTitle;
    const fullSubj = String((g && g.subject) || m.subject || '').trim();
    const dateCode = rocDateCompact(g && g.date) || rocDateCompact(m.date);
    const useIssueMonth = fmt !== 'docno_title';
    const month = rocMonthFolder(useIssueMonth ? ((g && g.date) || m.date) : (m.date || (g && g.date)), opts.now);
    let leaf = '';
    if (fmt === 'date_title') {
      leaf = cleanFolderSegment([dateCode || docNo, cleanFolderSegment(shortSubj, 40)].filter(Boolean).join('_'), 70);
    } else if (fmt === 'date_subject') {
      leaf = cleanFolderSegment([dateCode || docNo, cleanFolderSegment(fullSubj || shortSubj, 68)].filter(Boolean).join('_'), 76);
    } else if (fmt === 'date_docno_title') {
      leaf = cleanFolderSegment([dateCode, docNo, cleanFolderSegment(shortSubj, 40)].filter(Boolean).join('_'), 70);
    } else {
      leaf = cleanFolderSegment([docNo, cleanFolderSegment(shortSubj, 40)].filter(Boolean).join('_'), 70);
    }
    const folderName = leaf || '未命名公文';
    return { month, folderName, path: ['公文', month, folderName].join('/') };
  }

  // 附檔無障礙檢查（WCAG 2.4.4 連結目的明確＋圖片替代文字提醒）
  function checkAttachmentA11y(attachments) {
    const perFile = [];
    const summary = [];
    for (const a of attachments || []) {
      const warns = [];
      if (a && a.include !== false) {
        const name = String(a.name || '').trim();
        const stem = name.replace(RE_EXT, '').replace(/[（(](?:PDF|Word|Excel|PPT|ODT|ODS|ODP|圖片|壓縮檔)[)）]$/i, '').trim();
        const mAttach = !a.isMain && stem.match(/([_＿\s-]?附件\s*\d+(?:\(\d+\))?)$/);
        if (isMeaninglessAttachName(stem)) {
          warns.push(`檔名「${stem}」會被校網 AA 無障礙擋下，請改成具體文件名稱（如實施計畫、簡章、海報）（無障礙 WCAG 2.4.4）`);
        } else if (looksLikeSerialName(name)) {
          warns.push('檔名仍是系統流水號，會被校網 AA 無障礙擋下，請改成看得懂的中文名稱（無障礙 WCAG 2.4.4）');
        } else if (mAttach) {
          warns.push(`檔名含有「${mAttach[1].replace(/^[_＿\s-]+/, '')}」，校網 AA 無障礙會擋下，請點下方標籤或改成實際文件名稱（無障礙 WCAG 2.4.4）`);
        }
        if (/\.(?:png|jpe?g|gif|webp|bmp)$/i.test(name)) {
          warns.push('圖片檔若內含文字或活動資訊，請確認公告內文已有文字說明');
        }
        for (const w of warns) summary.push(`附檔「${name || '未命名'}」：${w}`);
      }
      perFile.push(warns);
    }
    return { perFile, summary };
  }

  const isMainDocName = (name) => /_print\.pdf$/i.test(name);
  const looksLikeGongwen = (pdf) => /(?:主\s*旨|開\s*會\s*事\s*由)\s*[：:]/.test(pdfPlainText(pdf));

  // ---------- 10. 純規則式讀附件 PDF 第 1～2 頁抓真實標題（免 AI、零外傳） ----------
  const RE_TITLE_END = /(?:實施計畫|執行計畫|作業計畫|活動計畫|推動計畫|工作計畫|徵選計畫|徵選辦法|實施辦法|活動辦法|競賽辦法|報名簡章|活動簡章|比賽簡章|甄選簡章|競賽簡章|簡章|計畫|辦法|報名表|申請表|調查表|意願書|同意書|切結書|推薦表|核銷表|統計名冊|參加名冊|錄取名單|名單|名冊|清冊|課程表|議程表|議程|流程表|行程表|期程表|時間表|操作手冊|使用手冊|說明手冊|參考手冊|手冊|指引|要點|規定|注意事項|海報|宣傳單|一覽表|對照表|彙整表|分配表|配當表|檢核表|評分表|獎項表|作品規格|徵選須知|須知|說明書|公告|通知)$/;
  const RE_TITLE_NOISE = /^(?:第\s*\d+\s*頁|裝訂線|機密|普通|速件|最速件|密等|正本|副本|抄本|附件\s*[0-9０-９一二三四五六七八九十]*$|附表\s*[0-9０-９一二三四五六七八九十]*$|\d+[/.\-年]\d+[/.\-月]\d+|中華\s*民國|地址[：:]|電話[：:]|傳真[：:]|電子信箱[：:]|聯絡人[：:]|承辦人[：:]|受文者[：:]|發文日期[：:]|發文字號[：:]|https?:\/\/|www\.)/i;
  function extractAttachmentTitle(pdf, opts = {}) {
    if (!pdf || !Array.isArray(pdf.pages) || !pdf.pages.length) return '';
    const maxPages = opts.maxPages || 2;
    const pages = pdf.pages.slice(0, maxPages);
    const allRows = [];
    for (const pg of pages) {
      const items = (pg.items || []).filter((it) => it && it.str && it.str.trim());
      if (!items.length) continue;
      const rows = [];
      for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
        const tol = Math.max(2.5, (it.h || 10) * 0.45);
        let row = rows.find((r) => Math.abs(r.y - it.y) <= tol);
        if (!row) { row = { y: it.y, items: [], h: it.h || 10, page: pg.page || 1, pageH: pg.height || 842 }; rows.push(row); }
        row.items.push(it);
        row.h = Math.max(row.h, it.h || 0);
      }
      for (const r of rows) {
        r.items.sort((a, b) => a.x - b.x);
        const joined = cleanText(r.items.map((i) => i.str).join('').replace(RE_CJK_SPACE, '$1'));
        allRows.push({ text: joined, h: r.h, y: r.y, page: r.page, pageH: r.pageH });
      }
      if (pg.page === 1 && allRows.length >= 6) break;
    }
    if (!allRows.length) return '';
    const hs = allRows.map((r) => r.h).filter((h) => h > 0).sort((a, b) => a - b);
    const medH = hs.length ? hs[Math.floor(hs.length / 2)] : 12;

    let best = null;
    for (let i = 0; i < Math.min(allRows.length, 14); i++) {
      const r = allRows[i];
      let t = r.text
        .replace(/^附件\s*[0-9０-９一二三四五六七八九十]{1,3}\s*[：:、._\-\s]+/, '')
        .replace(/^[(（]\s*附件\s*[0-9０-９一二三四五六七八九十]{1,3}\s*[)）]\s*/, '')
        .replace(/[。．.，,；;：:\s]+$/, '')
        .trim();
      if (!t || t.length < 3 || t.length > 52) continue;
      if (RE_TITLE_NOISE.test(t)) continue;
      const cjkCount = (t.match(/[一-鿿]/g) || []).length;
      if (cjkCount < 3) continue;
      if (isMeaninglessAttachName(t)) continue;
      // 跳過「說明：」「主旨：」「依據：」這類條列句，避免抓到公文內文
      if (/^(?:主旨|說明|辦法|依據|備註|一、|二、|三、|四、|五、)/.test(t)) continue;
      let score = 0;
      if (RE_TITLE_END.test(t)) score += 6;
      if (medH > 0 && r.h >= medH * 1.18) score += 4;
      if (medH > 0 && r.h >= medH * 1.45) score += 2;
      if (r.page === 1 && r.y >= r.pageH * 0.62) score += 2;
      if (i <= 4) score += 2;
      if (t.length >= 6 && t.length <= 34) score += 2;
      // 若剛好與下一行組成常見結尾詞（例如標題折行成兩列：「…公開觀議課」＋「實施計畫」）
      if (i + 1 < allRows.length && !RE_TITLE_END.test(t) && Math.abs(r.h - allRows[i + 1].h) <= 2.5) {
        const nextT = allRows[i + 1].text.replace(/[。．.，,；;：:\s]+$/, '').trim();
        if (nextT && nextT.length <= 20 && RE_TITLE_END.test(nextT) && !RE_TITLE_NOISE.test(nextT)) {
          const combo = (t + nextT).trim();
          if (combo.length <= 44 && !isMeaninglessAttachName(combo)) {
            t = combo;
            score += 7;
          }
        }
      }
      if (!best || score > best.score) best = { text: t, score };
    }
    if (!best || best.score < 6) return '';
    return sanitizeFileName(best.text).slice(0, 42);
  }

  // ---------- 11. 純本機「一鍵轉寄 Email」內容整理（零 AI、零外部上傳） ----------
  const RE_NOISE_ATTACH = /(?:文書編輯處理操作手冊|公文(?:整合資訊)?系統.*操作手冊|電子公文.*操作手冊)/i;
  const isNoiseAttachment = (name) => RE_NOISE_ATTACH.test(String(name || ''));
  function speedPrefix(speedText) {
    const s = String(speedText || '').replace(/\s+/g, '');
    if (/最速件/.test(s)) return '【最速件】';
    if (/速件/.test(s)) return '【速件】';
    return '';
  }
  // ---------- 12. 純本機組裝 Google 日曆新增連結（免 API 權限、免登入） ----------
  function parseCalDateTime(raw, baseRocYear, baseDocDate) {
    const s = cleanText(raw || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/／/g, '/').replace(/\s+/g, '');
    const dm = s.match(/(\d{2,4})年(\d{1,2})月(\d{1,2})日/) || s.match(/(\d{2,4})[/.](\d{1,2})[/.](\d{1,2})/);
    let y = 0, mo = 0, d = 0;
    if (dm) {
      y = Number(dm[1]);
      if (y < 1911) y += 1911;
      mo = Number(dm[2]);
      d = Number(dm[3]);
    } else {
      const m2 = s.match(/(?<!\d)(\d{1,2})月(\d{1,2})日/);
      if (!m2) return null;
      const baseY = baseRocYear ? (baseRocYear < 1911 ? baseRocYear + 1911 : baseRocYear) : new Date().getFullYear();
      mo = Number(m2[1]);
      d = Number(m2[2]);
      const resolved = resolveNoYearDate(baseY, mo, d, baseDocDate || null);
      if (!resolved) return null;
      y = resolved.getFullYear();
    }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const p2 = (n) => String(n).padStart(2, '0');
    const parseClock = (part, fallbackPm) => {
      if (!part) return null;
      const pm = /下午|晚上|傍晚/.test(part) || (fallbackPm && !/上午|中午|凌晨/.test(part));
      const hm = part.match(/(\d{1,2})\s*[時:點]\s*(\d{1,2})?/);
      if (!hm) return null;
      let hh = Number(hm[1]);
      const mm = Number(hm[2] || 0);
      if (pm && hh >= 1 && hh <= 11) hh += 12;
      if (/凌晨/.test(part) && hh === 12) hh = 0;
      if (hh > 23 || mm > 59) return null;
      return { hh, mm };
    };
    const rangeM = s.match(/((?:上午|下午|中午|晚上)?\d{1,2}[時:點](?:\d{1,2}分?)?)\s*(?:至|到|~|～|-|—|–)\s*((?:上午|下午|中午|晚上)?\d{1,2}[時:點](?:\d{1,2}分?)?)/);
    let st = null, en = null;
    if (rangeM) {
      st = parseClock(rangeM[1], false);
      en = parseClock(rangeM[2], st && st.hh >= 12);
      // 跨中午未標下午（如「上午9時至1時」）：結束比開始早且未寫上午／凌晨，自動當下午
      if (st && en && en.hh < st.hh && en.hh >= 1 && en.hh <= 11 && !/上午|凌晨/.test(rangeM[2])) {
        en = { hh: en.hh + 12, mm: en.mm };
      }
    } else {
      const single = s.match(/((?:上午|下午|中午|晚上)?\d{1,2}[時:點](?:\d{1,2}分?)?)/);
      if (single) {
        st = parseClock(single[1], false);
        if (st) {
          const endMin = st.hh * 60 + st.mm + 60;
          en = { hh: Math.min(23, Math.floor(endMin / 60)), mm: endMin >= 1440 ? 59 : endMin % 60 };
        }
      }
    }
    const dayStr = `${y}${p2(mo)}${p2(d)}`;
    if (st && en) {
      const dates = `${dayStr}T${p2(st.hh)}${p2(st.mm)}00/${dayStr}T${p2(en.hh)}${p2(en.mm)}00`;
      return { dates, dateLabel: `${y}/${p2(mo)}/${p2(d)} ${p2(st.hh)}:${p2(st.mm)}–${p2(en.hh)}:${p2(en.mm)}`, hasTime: true };
    }
    const next = new Date(y, mo - 1, d + 1);
    const nextStr = `${next.getFullYear()}${p2(next.getMonth() + 1)}${p2(next.getDate())}`;
    return { dates: `${dayStr}/${nextStr}`, dateLabel: `${y}/${p2(mo)}/${p2(d)}（全天）`, hasTime: false };
  }
  // 「依據○○115年12月24日…字第…號函辦理」的日期是來文的發文日，不是活動日期：整小句拿掉再找日期（標點留著，後面的時間才接得上）
  // （2026-12-29 對照花蓮版時發現：這種句子幾乎都帶「辦理」，原本沒擋住，日曆會帶到發文日）
  function dropRefClauses(text) {
    return String(text || '').split(/(?<=[，。；;\n])/).filter((c) => !RE_REF_DATE_CLAUSE.test(c)).join('');
  }
  function buildCalendarUrl(g, meta = {}) {
    const obj = g || {};
    const rawDocDate = cleanText(obj.date || meta.date || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    const mDate = rawDocDate.match(/(\d{2,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/) || rawDocDate.match(/(\d{2,4})\s*[/.]\s*(\d{1,2})\s*[/.]\s*(\d{1,2})/) || rawDocDate.match(/(\d{2,4})\s*年/);
    const baseRocYear = mDate ? Number(mDate[1]) : (new Date().getFullYear() - 1911);
    const baseDocDate = (mDate && mDate[2] && mDate[3]) ? rocToDate(mDate[1], mDate[2], mDate[3]) : null;
    const allTexts = [];
    if (obj.paragraphs && obj.paragraphs['會議資訊']) {
      for (const p of obj.paragraphs['會議資訊']) if (p && p.text) allTexts.push(p.text);
    }
    const timeLine = allTexts.find((x) => /^(?:開會時間|時間|日期)[：:]/.test(x)) || '';
    const locLine = allTexts.find((x) => /^(?:開會地點|地點)[：:]/.test(x)) || '';
    let dt = timeLine ? parseCalDateTime(timeLine, baseRocYear, baseDocDate) : null;
    if (!dt && obj.paragraphs) {
      for (const k of Object.keys(obj.paragraphs)) {
        for (const p of obj.paragraphs[k] || []) {
          const txt = dropRefClauses(p && p.text);
          if (/依據|報名|截止|收件|繳交|發文/.test(txt) && !/開會|研習|說明會|舉辦|辦理|訂於/.test(txt)) continue;
          const tryDt = parseCalDateTime(txt, baseRocYear, baseDocDate);
          if (tryDt) { dt = tryDt; break; }
        }
        if (dt) break;
      }
    }
    if (!dt && (obj.subject || meta.subject)) dt = parseCalDateTime(dropRefClauses(obj.subject || meta.subject), baseRocYear, baseDocDate);
    if (!dt) return null;
    const text = (obj.subject ? buildTitle(obj) : '') || meta.subject || '公文行程';
    const location = locLine ? locLine.replace(/^(?:開會地點|地點)[：:]\s*/, '').trim().slice(0, 120) : '';
    const details = [
      obj.docNo ? `文號：${obj.docNo}` : (meta.docNo ? `文號：${meta.docNo}` : ''),
      obj.agency ? `發文機關：${obj.agency}` : '',
      obj.subject ? `主旨：${obj.subject}` : '',
    ].filter(Boolean).join('\n');
    const url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(text)}&dates=${encodeURIComponent(dt.dates)}&details=${encodeURIComponent(details)}${location ? '&location=' + encodeURIComponent(location) : ''}`;
    return { url, text, dateLabel: dt.dateLabel, location, hasTime: dt.hasTime };
  }

  function buildEmailDraft(g, meta = {}, keptNames = [], skippedNames = []) {
    const obj = g || {};
    const spdRaw = obj.speed || meta.speed || '';
    const prefix = speedPrefix(spdRaw);
    const coreTitle = (obj.subject ? buildTitle(obj) : '') || meta.subject || '公文轉知';
    const subject = `${prefix}${coreTitle}`.trim();
    const lines = [];
    lines.push('各位同仁好：');
    lines.push('');
    if (obj.subject || meta.subject) lines.push(`主旨：${obj.subject || meta.subject}`);
    if (obj.agency || meta.agency) lines.push(`發文機關：${obj.agency || meta.agency}`);
    if (obj.date || meta.date) lines.push(`發文日期：${obj.date || meta.date}`);
    if (obj.docNo) lines.push(`發文字號：${obj.docNo}`);
    if (spdRaw) lines.push(`速別：${spdRaw}`);
    const bodySecs = (obj.sectionOrder || []).filter((k) => k !== '主旨');
    for (const sec of bodySecs) {
      const ps = (obj.paragraphs && obj.paragraphs[sec]) || [];
      if (!ps.length) continue;
      lines.push('');
      lines.push(`${sec}：`);
      for (const p of ps) if (p && p.text) lines.push(p.text);
    }
    if (obj.links && obj.links.length) {
      lines.push('');
      lines.push('相關連結：');
      for (const lk of obj.links.slice(0, 12)) {
        if (!lk || !lk.url) continue;
        lines.push(`- ${lk.label ? lk.label + '：' : ''}${lk.url}`);
      }
    }
    if (keptNames && keptNames.length) {
      lines.push('');
      lines.push(`隨信附件（共 ${keptNames.length} 份）：`);
      for (const nm of keptNames) lines.push(`- ${nm}`);
    }
    const plainBody = lines.join('\n').trim();
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const htmlParts = [];
    htmlParts.push('<div style="font-family:\'Microsoft JhengHei\',sans-serif;font-size:15px;line-height:1.7;color:#1c2a21;">');
    htmlParts.push('<p>各位同仁好：</p>');
    if (obj.subject || meta.subject) htmlParts.push(`<p><strong>主旨：</strong>${esc(obj.subject || meta.subject)}</p>`);
    const infoBits = [];
    if (obj.agency || meta.agency) infoBits.push(`發文機關：${esc(obj.agency || meta.agency)}`);
    if (obj.date || meta.date) infoBits.push(`發文日期：${esc(obj.date || meta.date)}`);
    if (obj.docNo) infoBits.push(`發文字號：${esc(obj.docNo)}`);
    if (spdRaw) infoBits.push(`速別：${esc(spdRaw)}`);
    if (infoBits.length) htmlParts.push(`<p style="color:#475569;font-size:13.5px;">${infoBits.join('｜')}</p>`);
    if (bodySecs.length && obj.paragraphs) {
      for (const sec of bodySecs) {
        const ps = obj.paragraphs[sec] || [];
        if (!ps.length) continue;
        htmlParts.push(`<p><strong>${esc(sec)}：</strong></p>`);
        for (const p of ps) if (p && p.text) htmlParts.push(`<p style="margin:4px 0 6px 1em;">${esc(p.text)}</p>`);
      }
    }
    if (obj.links && obj.links.length) {
      const safeLinks = obj.links.slice(0, 12)
        .map((lk) => (lk && lk.url ? { label: lk.label, url: sanitizeHttpUrl(lk.url) } : null))
        .filter((lk) => lk && lk.url);
      if (safeLinks.length) {
        htmlParts.push('<p><strong>相關連結：</strong></p><ul>');
        for (const lk of safeLinks) {
          htmlParts.push(`<li>${lk.label ? esc(lk.label) + '：' : ''}<a href="${esc(lk.url)}">${esc(lk.url)}</a></li>`);
        }
        htmlParts.push('</ul>');
      }
    }
    if (keptNames && keptNames.length) {
      htmlParts.push(`<p><strong>隨信附件（共 ${keptNames.length} 份）：</strong></p><ul>`);
      for (const nm of keptNames) htmlParts.push(`<li>${esc(nm)}</li>`);
      htmlParts.push('</ul>');
    }
    htmlParts.push('</div>');
    const htmlBody = htmlParts.join('');
    // Gmail URL 有長度上限，過長時截斷並提示使用者可按「複製內文」貼上完整版
    const safeBodyForUrl = plainBody.length > 1500 ? plainBody.slice(0, 1480) + '\n…（完整內容已備妥，可按外掛「複製內文」貼上）' : plainBody;
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(safeBodyForUrl)}`;
    const mailtoUrl = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(safeBodyForUrl)}`;
    // 獨立產出符合校網 AA/AAA 規範的無障礙 HTML 原始碼（非 XOOPS 學校也能複製去貼 Google Sites／公告板）
    let a11yHtml = '';
    try {
      if (obj.subject || (bodySecs.length && obj.paragraphs)) {
        a11yHtml = buildHtml(obj, { includeSubject: true, links: obj.links || [] });
      }
    } catch (e) { a11yHtml = ''; }
    if (!a11yHtml) a11yHtml = htmlBody;
    const calendar = buildCalendarUrl(obj, meta);
    return { subject, speed: spdRaw, speedPrefix: prefix, plainBody, htmlBody, a11yHtml, calendar, gmailUrl, mailtoUrl, skipped: skippedNames || [] };
  }

  const api = {
    readPdf, pdfPlainText, buildLines, parseGongwen, buildTitle, buildHtml, labelLinks, checkA11y, findVisibleUrls,
    guessTag, guessDisableTime, renameAttachment, sanitizeFileName, uniqueFileName, isMainDocName, looksLikeGongwen,
    markerLevel, cleanText, parseAttachmentMap, parseBodyAttachmentNames, isMeaninglessAttachName,
    applyFormatTag, checkAttachmentA11y, attachIndex, mainDocFileName, joinParagraphs, shortTopicName,
    rocDateCompact, normSaveFolderFormat, rocMonthFolder, buildSaveFolder,
    extractAttachmentTitle, isNoiseAttachment, speedPrefix, buildEmailDraft, buildCalendarUrl,
  };
  root.GongwenParser = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
