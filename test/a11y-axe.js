// 用 axe-core（國際通用無障礙檢測引擎）檢查擴充功能產生的公告內文
// 用法：node test/a11y-axe.js <公文_print.pdf> [附件...]
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const P = require('../extension/parser.js');

(async () => {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const files = process.argv.slice(2);
  const quiet = console.warn;
  console.warn = () => {};
  const main = files.find((f) => P.isMainDocName(path.basename(f))) || files[0];
  const g = P.parseGongwen(await P.readPdf(pdfjsLib, new Uint8Array(fs.readFileSync(main))));
  const links = [...g.links];
  for (const f of files) {
    if (f !== main && /\.pdf$/i.test(f)) {
      links.push(...P.labelLinks(await P.readPdf(pdfjsLib, new Uint8Array(fs.readFileSync(f)), { maxPages: 10 })));
    }
  }
  console.warn = quiet;
  const html = P.buildHtml(g, { links });

  const dom = new JSDOM(
    `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><title>${P.buildTitle(g)}</title></head>` +
    `<body><main><h1>${P.buildTitle(g)}</h1><article>${html}</article></main></body></html>`,
    { runScripts: 'outside-only', pretendToBeVisual: true },
  );
  dom.window.eval(axeSource);
  const r = await dom.window.axe.run(dom.window.document.querySelector('article'), {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'wcag2aaa', 'best-practice'] },
    rules: { 'color-contrast': { enabled: false }, 'color-contrast-enhanced': { enabled: false } }, // 內文沒設顏色，沿用校網樣式
  });
  console.log(`axe-core ${dom.window.axe.version}`);
  console.log(`通過規則 ${r.passes.length} 項：${r.passes.map((p) => p.id).join(', ')}`);
  console.log(`違規 ${r.violations.length} 項`);
  for (const v of r.violations) console.log(`  ✗ [${v.impact}] ${v.id}：${v.help}（${v.nodes.length} 處）\n    例：${v.nodes[0].html.slice(0, 140)}`);
  console.log(`需人工判斷 ${r.incomplete.length} 項`);
  for (const v of r.incomplete) console.log(`  ? ${v.id}：${v.help}（${v.nodes.length} 處）`);
  const own = P.checkA11y(html);
  console.log(`面板自我檢查：${own.length ? own.join('；') : '通過'}`);
  if (r.violations.length || own.length) process.exitCode = 1;
})();
