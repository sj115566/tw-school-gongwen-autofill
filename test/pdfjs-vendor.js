// 檢查擴充功能打包進來的 vendor/pdf.min.js + pdf.worker.min.js（傳統腳本模式）
// 1. 版本號與 package.json 的 pdfjs-dist 一致
// 2. 在沒有 document、沒有 Web Worker 的背景程式沙盒內可正常載入
// 3. 實際用 GongwenParser.readPdf() 解析一份記憶體內產生的合成 PDF，確認抽出文字與連結不報錯
// 用法：node test/pdfjs-vendor.js
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const EXT = path.join(ROOT, 'extension');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const expectedVer = String((pkg.devDependencies && pkg.devDependencies['pdfjs-dist']) || '').replace(/^[^\d]*/, '');

// 產生一份最小合法 PDF（單頁、含 Helvetica 純文字與一筆外部連結註解），純程式合成不含任何個資
function makeMinimalPdf(text, url) {
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = `BT /F1 12 Tf 72 720 Td (${esc(text)}) Tj ET\n`;
  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}endstream\nendobj\n`,
    `6 0 obj\n<< /Type /Annot /Subtype /Link /Rect [72 700 260 720] /A << /S /URI /URI (${esc(url)}) >> >>\nendobj\n`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += o;
  }
  const xrefPos = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    body += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, 'ascii'));
}

let ok = 0;
let fail = 0;
function check(name, cond, detail) {
  if (cond) {
    ok++;
    console.log(`通過：${name}${detail ? '（' + detail + '）' : ''}`);
  } else {
    fail++;
    console.error(`失敗：${name}${detail ? '（' + detail + '）' : ''}`);
  }
}

(async () => {
  // 1. 模擬 Chrome Service Worker 沙盒（沒有 document、沒有 Worker）
  const ctx = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, structuredClone,
    atob, btoa, TextDecoder, TextEncoder, URL, URLSearchParams, Blob, Response, Request, Headers,
    DOMException, ReadableStream, WritableStream, TransformStream, MessageChannel, AbortController,
    AbortSignal, performance, crypto, navigator: { userAgent: 'Chrome/131', language: 'zh-TW' },
  };
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  for (const rel of ['vendor/pdf.min.js', 'vendor/pdf.worker.min.js', 'parser.js']) {
    const code = fs.readFileSync(path.join(EXT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }

  check('vendor/pdf.min.js 在經典腳本沙盒載入並掛出 pdfjsLib', !!ctx.pdfjsLib && typeof ctx.pdfjsLib.getDocument === 'function');
  check('vendor/pdf.worker.min.js 掛出 pdfjsWorker.WorkerMessageHandler', !!(ctx.pdfjsWorker && ctx.pdfjsWorker.WorkerMessageHandler));
  check('vendor/pdf.min.js 版本與 package.json 一致', ctx.pdfjsLib && ctx.pdfjsLib.version === expectedVer, `vendor=${ctx.pdfjsLib && ctx.pdfjsLib.version}, pkg=${expectedVer}`);

  // 2. 用沙盒內的 pdfjsLib + GongwenParser 解析合成 PDF
  const sampleBytes = makeMinimalPdf('Taoyuan School Gongwen Test 1150001234', 'https://example.edu.tw/register');
  const parsed = await ctx.GongwenParser.readPdf(ctx.pdfjsLib, sampleBytes);
  const fullText = parsed.pages.map((p) => p.items.map((i) => i.str).join('')).join('\n');
  const urls = parsed.pages.flatMap((p) => p.links.map((l) => l.url));
  check('readPdf 正確抽出頁數與文字', parsed.numPages === 1 && fullText.includes('1150001234'), fullText);
  check('readPdf 正確抽出 PDF 連結註解', urls.includes('https://example.edu.tw/register'), urls.join(', '));

  // 3. 檢查 Node ESM 版本（供測試腳本使用）也能讀出相同結果
  const nodePdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const P = require(path.join(EXT, 'parser.js'));
  const nodeParsed = await P.readPdf(nodePdfjs, makeMinimalPdf('Taoyuan School Gongwen Test 1150001234', 'https://example.edu.tw/register'));
  const nodeText = nodeParsed.pages.map((p) => p.items.map((i) => i.str).join('')).join('\n');
  check('Node ESM 版 pdfjs-dist 解析結果一致', nodePdfjs.version === expectedVer && nodeText.includes('1150001234'), `node=${nodePdfjs.version}`);

  console.log(`${fail ? '✗' : '✓'} ${ok}/${ok + fail} 項通過`);
  process.exit(fail ? 1 : 0);
})();
