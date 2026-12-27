// 改規則前後，拿下載夾裡「全部真實公文（含附件）」比對新舊版輸出，看有沒有把別份改壞。
// 用法：node test/compare-all.js [比對的舊版，預設 HEAD] [公文資料夾，預設 <個人目錄>/Downloads/公文]
// 比對兩件事：
//   1. parser.js 轉出的校網 HTML（含附件裡的連結）
//   2. edms-main.js 從來文抓的活動名稱與時間（便簽 {活動}{時間}）
// 結果寫到 test/out/compare-<時間>.txt（out 已在 .gitignore 外就自己刪），主控台只印摘要。
// 注意：這台電腦光載入 jsdom 就要約 50 秒，整個跑完約 2～4 分鐘，不是卡住。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ref = process.argv[2] || 'HEAD';
const base = process.argv[3] || path.join(os.homedir(), 'Downloads', '公文');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-compare-'));
const oldFile = (p) => {
  const f = path.join(tmp, path.basename(p));
  fs.writeFileSync(f, execSync(`git show ${ref}:${p}`, { cwd: ROOT }));
  return f;
};

const { pathToFileURL } = require('url');
const OLD = require(oldFile('extension/parser.js'));
const NEW = require(path.join(ROOT, 'extension/parser.js'));

// 每個公文資料夾：底下第二層，裡面有「…（公文）.pdf」
const dirs = [];
for (const m of fs.readdirSync(base)) {
  const p = path.join(base, m);
  if (!fs.statSync(p).isDirectory()) continue;
  for (const d of fs.readdirSync(p)) {
    const q = path.join(p, d);
    if (fs.statSync(q).isDirectory()) dirs.push(q);
  }
}

const diffLines = (a, b) => {
  const A = a.split('\n'), B = b.split('\n');
  return A.filter((x) => !B.includes(x)).map((x) => '  - ' + x.trim())
    .concat(B.filter((x) => !A.includes(x)).map((x) => '  + ' + x.trim())).join('\n');
};

(async () => {
  const pdfjsLib = await import(pathToFileURL(path.join(ROOT, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);
  const quiet = console.warn;
  console.warn = () => {};
  const read = async (f, opts) => {
    const doc = await pdfjsLib.getDocument({
      data: new Uint8Array(fs.readFileSync(f)),
      disableFontFace: true,
      isEvalSupported: false,
      useSystemFonts: false,
      verbosity: 0,
    }).promise;
    const out = { numPages: doc.numPages, pages: [] };
    for (let p = 1; p <= Math.min(doc.numPages, (opts && opts.maxPages) || 99); p++) {
      const pg = await doc.getPage(p);
      const tc = await pg.getTextContent();
      // 照 PDF 的換行切行，來文判讀才看得到「時間：…」一行一行的樣子
      out.pages.push(tc.items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join(''));
    }
    return out;
  };
  let report = '';
  let n = 0, htmlDiff = 0, timeDiff = 0;
  const texts = [];
  for (const d of dirs) {
    const files = fs.readdirSync(d).filter((f) => /\.pdf$/i.test(f));
    const main = files.find((f) => /（公文）\.pdf$/.test(f));
    if (!main) continue;
    n++;
    const res = {};
    for (const [k, P] of [['old', OLD], ['new', NEW]]) {
      const g = P.parseGongwen(await P.readPdf(pdfjsLib, new Uint8Array(fs.readFileSync(path.join(d, main)))));
      const links = [...g.links];
      for (const f of files) {
        if (f === main) continue;
        try { links.push(...P.labelLinks(await P.readPdf(pdfjsLib, new Uint8Array(fs.readFileSync(path.join(d, f))), { maxPages: 10 })).map((l) => ({ ...l, from: f }))); } catch (e) { /* 讀不到就略過 */ }
      }
      res[k] = P.buildHtml(g, { links });
    }
    if (res.old !== res.new) {
      htmlDiff++;
      report += `\n【HTML】${path.basename(d)}\n${diffLines(res.old, res.new)}\n`;
    }
    texts.push({ name: path.basename(d), txt: (await read(path.join(d, main))).pages.join('\n') });
  }
  console.warn = quiet;

  // 來文判讀（活動名稱、時間）：edms-main.js 要在 jsdom 裡跑
  const { JSDOM } = require(path.join(ROOT, 'node_modules/jsdom'));
  const load = (f) => {
    const dom = new JSDOM('<body></body>', { runScripts: 'outside-only' });
    dom.window.eval(fs.readFileSync(f, 'utf8'));
    return dom.window.__gwParseIncoming;
  };
  const oldParse = load(oldFile('extension/edms-main.js'));
  const newParse = load(path.join(ROOT, 'extension/edms-main.js'));
  for (const t of texts) {
    const a = oldParse ? oldParse(t.txt) : { name: '（舊版沒有這個功能）', time: '' };
    const b = newParse(t.txt);
    if (a.name !== b.name || a.time !== b.time) {
      timeDiff++;
      report += `\n【活動／時間】${t.name}\n  舊：「${a.name}」${a.time}\n  新：「${b.name}」${b.time}\n`;
    }
  }

  const outDir = path.join(__dirname, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `compare-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`);
  const head = `跟 ${ref} 比：共 ${n} 份公文，校網 HTML 有差異 ${htmlDiff} 份，活動／時間有差異 ${timeDiff} 份\n`;
  fs.writeFileSync(out, head + report);
  console.log(head + '詳細差異：' + out + '\n每一處不同都要看懂：是原本壞了現在修好，還是新改壞的。');
  fs.rmSync(tmp, { recursive: true, force: true });
})();
