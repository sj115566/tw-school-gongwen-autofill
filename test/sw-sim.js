// 模擬擴充功能背景程式（Service Worker：沒有 document、沒有 Worker）跑「📥 存檔」，檢查存檔檔名
// 用法：node test/sw-sim.js <公文_print.pdf> [附件...]
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ext = path.join(__dirname, '..', 'extension');
const downloads = [];
const listeners = [];
const ctx = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, structuredClone,
  atob, btoa, TextDecoder, TextEncoder, URL, URLSearchParams, Blob, Response, Request, Headers,
  DOMException, ReadableStream, WritableStream, TransformStream, MessageChannel, AbortController,
  AbortSignal, performance, crypto, navigator: { userAgent: 'Chrome/131', language: 'zh-TW' },
  fetch: undefined,
  chrome: {
    storage: { local: { get: async () => ({ saveCopy: true }), set: async () => {}, remove: async () => {} } },
    downloads: { download: async (o) => { downloads.push(o.filename); return downloads.length; } },
    runtime: {
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: { addListener: () => {} },
      openOptionsPage: async () => {},
    },
    action: { onClicked: { addListener: () => {} } },
    tabs: { create: async () => {} },
  },
};
ctx.self = ctx;
ctx.globalThis = ctx;
ctx.importScripts = (...files) => {
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ext, f), 'utf8'), ctx, { filename: f });
};
vm.createContext(ctx);
ctx.importScripts('background.js');

const files = process.argv.slice(2).map((f) => ({
  name: path.basename(f), type: 'application/pdf', b64: fs.readFileSync(f).toString('base64'),
}));
const msg = { type: 'GW_HANDOFF', action: 'save', meta: { docNo: '1150007414', subject: '檢送本會與Google台灣合作辦理研習', agency: '115/11/11', date: '115/11/11' }, files };
listeners[0](msg, {}, (res) => {
  console.log('pdfjsLib 載入：', !!ctx.pdfjsLib, '／ parser 載入：', !!ctx.GongwenParser);
  console.log(JSON.stringify(res));
  for (const d of downloads) console.log('  ' + d);
});
