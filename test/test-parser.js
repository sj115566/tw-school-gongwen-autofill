// 用 Node 測試公文解析：node test/test-parser.js <公文_print.pdf> [附件...]
const fs = require('fs');
const path = require('path');
const P = require('../extension/parser.js');

(async () => {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('用法：node test/test-parser.js <公文_print.pdf> [附件...]');
    process.exit(1);
  }
  const quiet = console.warn;
  console.warn = () => {};
  const main = files.find((f) => P.isMainDocName(path.basename(f))) || files[0];
  const mainPdf = await P.readPdf(pdfjsLib, new Uint8Array(fs.readFileSync(main)));
  const g = P.parseGongwen(mainPdf);
  const links = [...g.links];
  const renamed = [];
  for (const f of files) {
    if (f === main) continue;
    const name = path.basename(f);
    renamed.push(name + '  →  ' + P.renameAttachment(name, g));
    if (/\.pdf$/i.test(f)) {
      const pdf = await P.readPdf(pdfjsLib, new Uint8Array(fs.readFileSync(f)), { maxPages: 10 });
      links.push(...P.labelLinks(pdf));
    }
  }
  console.warn = quiet;
  const title = P.buildTitle(g);
  const now = new Date(2026, 10, 5, 12, 0, 0);
  const out = {
    agency: g.agency, docType: g.docType, date: g.date, docNo: g.docNo,
    subject: g.subject, title, tag: P.guessTag(g, title),
    disable: P.guessDisableTime(g, now),
    attachmentMap: g.attachmentMap, renamed, links,
  };
  console.log(JSON.stringify(out, null, 2));
  const html = P.buildHtml(g, { links });
  console.log('\n----- HTML -----\n' + html);
  const probs = P.checkA11y(html);
  console.log('\n----- 無障礙檢查 -----\n' + (probs.length ? probs.join('\n') : '通過'));
  if (probs.length) process.exitCode = 1;
})();
