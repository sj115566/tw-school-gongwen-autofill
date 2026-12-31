// 高雄版 SWeb 公告面板：公文 zip 解壓（kcg-zip.js）與「附件可先點開確認」單元測試（全去識別化假資料，zip 在記憶體裡現做）
// 用法：node test/kaohsiung-zip.js
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const Z = require(path.join(process.cwd(), 'extension', 'kcg-zip.js'));

const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 在記憶體裡做 zip ----------
// entry: { name: string | Buffer, data: Buffer, method: 0|8, flags, lieSize, lieCrc, dir }
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.isBuffer(e.name) ? e.name : Buffer.from(e.name, 'utf8');
    const data = e.data || Buffer.alloc(0);
    const method = e.method == null ? 8 : e.method;
    const comp = method === 8 ? zlib.deflateRawSync(data) : data;
    const crc = e.lieCrc != null ? e.lieCrc : Z.crc32(new Uint8Array(data));
    const size = e.lieSize != null ? e.lieSize : data.length;
    const flags = e.flags != null ? e.flags : (Buffer.isBuffer(e.name) ? 0 : 0x800);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(size, 22);
    lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, nameBuf, comp);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}
const zipFile = (entries, name = '公文.zip') => new File([makeZip(entries)], name, { type: 'application/zip' });
const fakePdf = (tag) => Buffer.from(`%PDF-1.4\n% ${tag}\n%%EOF\n`);
// 「附件說明測試_print.pdf」的 Big5 位元組（Windows 中文版內建壓縮不設 UTF-8 旗標）
const BIG5_NAME = Buffer.concat([Buffer.from('aafea5f3bba1a9fab4fab8d55f7072696e74', 'hex'), Buffer.from('.pdf')]);

async function expectError(promise, code) {
  try { await promise; return { ok: false, got: 'no error' }; } catch (e) { return { ok: e.code === code, got: e.code, msg: e.message }; }
}

async function testExtract() {
  const pdfA = fakePdf('main');
  const txt = Buffer.from('報名表說明'.repeat(50));
  const r = await Z.extract(zipFile([
    { name: '公文本文_print.pdf', data: pdfA, method: 0 },
    { name: '附件/報名表.txt', data: txt, method: 8 },
    { name: '附件/', data: Buffer.alloc(0), method: 0 },
  ]));
  const names = r.files.map((f) => f.name);
  const txtBack = r.files[1] ? Buffer.from(await r.files[1].arrayBuffer()).toString() : '';
  const pdfBack = r.files[0] ? Buffer.from(await r.files[0].arrayBuffer()) : Buffer.alloc(0);
  check('STORED 與 DEFLATE 條目都能正確解開，資料夾條目略過、子資料夾扁平化只取檔名',
    names.join('|') === '公文本文_print.pdf|報名表.txt' && pdfBack.equals(pdfA) && txtBack === txt.toString() &&
      r.files[0].type === 'application/pdf',
    JSON.stringify(names));

  const r2 = await Z.extract(zipFile([
    { name: BIG5_NAME, data: fakePdf('b5'), flags: 0 },
    { name: Buffer.from('沒有旗標的UTF8.pdf', 'utf8'), data: fakePdf('u8'), flags: 0 },
    { name: '有旗標.pdf', data: fakePdf('flag') },
  ]));
  check('Big5 檔名（無 UTF-8 旗標）、無旗標的 UTF-8 檔名、有旗標的 UTF-8 檔名都解得正確',
    r2.files.map((f) => f.name).join('|') === '附件說明測試_print.pdf|沒有旗標的UTF8.pdf|有旗標.pdf',
    r2.files.map((f) => f.name).join('|'));

  const r3 = await Z.extract(zipFile([
    { name: '__MACOSX/._附件.pdf', data: fakePdf('mac') },
    { name: '資料夾/.DS_Store', data: Buffer.from('x') },
    { name: 'desktop.ini', data: Buffer.from('x') },
    { name: 'Thumbs.db', data: Buffer.from('x') },
    { name: '~$報名表.docx', data: Buffer.from('x') },
    { name: '附件.pdf', data: fakePdf('ok') },
  ]));
  check('忽略 __MACOSX、.DS_Store、desktop.ini、Thumbs.db、~$ 暫存檔，只留真正的附件',
    r3.files.length === 1 && r3.files[0].name === '附件.pdf' && r3.skipped.filter((s) => s.reason === 'junk').length === 5,
    JSON.stringify({ files: r3.files.map((f) => f.name), skipped: r3.skipped }));

  const r4 = await Z.extract(zipFile([
    { name: '../../../Windows/evil.pdf', data: fakePdf('1') },
    { name: '..\\..\\boot.pdf', data: fakePdf('2') },
    { name: '/abs/path/abs.pdf', data: fakePdf('3') },
    { name: 'a/..', data: fakePdf('4') },
    { name: 'C:\\x\\con<>:"|?*.pdf', data: fakePdf('5') },
  ]));
  const n4 = r4.files.map((f) => f.name);
  check('路徑穿越 ../、反斜線、絕對路徑都只取最後一段，「..」名稱略過、Windows 禁用字元換成底線',
    n4.join('|') === 'evil.pdf|boot.pdf|abs.pdf|con_______.pdf' && n4.every((n) => !n.includes('..') && !/[\\/]/.test(n)),
    n4.join('|'));

  const taken = new Set(['附件.pdf']);
  const r5 = await Z.extract(zipFile([
    { name: '甲/附件.pdf', data: fakePdf('a') },
    { name: '乙/附件.pdf', data: fakePdf('b') },
    { name: '丙/附件.PDF', data: fakePdf('c') },
  ]), { taken });
  check('子資料夾同名檔扁平化後自動去重（也避開一起拖入的散檔）',
    r5.files.map((f) => f.name).join('|') === '附件 (2).pdf|附件 (3).pdf|附件 (4).PDF',
    r5.files.map((f) => f.name).join('|'));

  const enc = await expectError(Z.extract(zipFile([{ name: '機密.pdf', data: fakePdf('x'), flags: 0x801 }])), 'ENCRYPTED');
  check('加密 zip 整包拒絕並提示「這個壓縮檔有密碼，請先解壓縮再拖進來」',
    enc.ok && enc.msg === '這個壓縮檔有密碼，請先解壓縮再拖進來。', JSON.stringify(enc));

  const big = await expectError(Z.extract({ name: '大.zip', size: 51 * 1024 * 1024, arrayBuffer: async () => { throw new Error('不應讀取'); } }), 'TOO_BIG');
  check('超過 50MB 的壓縮檔不讀取直接擋下', big.ok && /50 MB/.test(big.msg), JSON.stringify(big));

  const bombHonest = await expectError(Z.extract(zipFile([{ name: '零.txt', data: Buffer.alloc(81 * 1024 * 1024) }])), 'BOMB');
  check('解開後超過 80MB（zip bomb）在解壓前就擋下', bombHonest.ok, JSON.stringify(bombHonest));

  const bombLie = await expectError(Z.extract(zipFile([{ name: '騙.txt', data: Buffer.alloc(2 * 1024 * 1024), lieSize: 1000 }])), 'BOMB');
  check('宣告大小造假（實際解出比宣告大）時邊解邊算、立即中止', bombLie.ok, JSON.stringify(bombLie));

  const many = await expectError(Z.extract(zipFile(Array.from({ length: 51 }, (_, i) => ({ name: `f${i}.txt`, data: Buffer.from('x'), method: 0 })))), 'TOO_MANY');
  check('超過 50 個檔案的壓縮檔擋下', many.ok && /51 個/.test(many.msg), JSON.stringify(many));

  const r6 = await Z.extract(zipFile([{ name: '壞.pdf', data: fakePdf('x'), lieCrc: 12345 }, { name: '好.pdf', data: fakePdf('y') }]));
  check('CRC 不符的條目略過並列出，不影響其他檔案',
    r6.files.map((f) => f.name).join('|') === '好.pdf' && r6.skipped.some((s) => s.name === '壞.pdf' && s.reason === 'crc'),
    JSON.stringify(r6.skipped));

  const notZip = await expectError(Z.extract(new File([Buffer.from('這不是壓縮檔'.repeat(10))], '假.zip')), 'BAD_ZIP');
  check('不是 zip 格式時清楚提示讀不出來', notZip.ok, JSON.stringify(notZip));

  const onlyJunk = await expectError(Z.extract(zipFile([{ name: '__MACOSX/a', data: Buffer.from('x') }])), 'EMPTY');
  check('壓縮檔裡只有系統暫存檔時提示沒有可用檔案', onlyJunk.ok, JSON.stringify(onlyJunk));
}

async function testPreviewHelpers() {
  const kinds = ['a.pdf', 'b.PNG', 'c.jpeg', 'd.webp', 'e.bmp', 'f.gif', 'g.txt', 'h.csv', 'i.docx', 'j.xlsx', 'k.odt', 'l.ods', 'm.rtf', 'n.zip']
    .map((n) => Z.previewKind(n));
  check('PDF／圖片另開分頁、txt／csv 轉文字預覽、Word／Excel／ODF／rtf／zip 改下載',
    kinds.join(',') === 'tab,tab,tab,tab,tab,tab,text,text,download,download,download,download,download,download', kinds.join(','));
  const big5Csv = new File([Buffer.from('a5d3bdd0aaed', 'hex')], '名冊.csv'); // 「申請表」的 Big5
  const blob = await Z.toPreviewBlob(big5Csv);
  const pdfBlob = await Z.toPreviewBlob(new File([fakePdf('x')], '本文.pdf'));
  check('Big5 csv 預覽前轉成 UTF-8 不會亂碼；PDF 預覽 MIME 為 application/pdf',
    blob.type === 'text/plain;charset=utf-8' && (await blob.text()) === '申請表' && pdfBlob.type === 'application/pdf',
    JSON.stringify({ type: blob.type, text: await blob.text(), pdf: pdfBlob.type }));
  check('isZipFile 依副檔名或 MIME 判斷',
    Z.isZipFile({ name: 'a.ZIP' }) && Z.isZipFile({ name: 'x', type: 'application/x-zip-compressed' }) && !Z.isZipFile({ name: 'a.pdf', type: 'application/pdf' }));
}

// ---------- 跟公告面板整合（jsdom 模擬 SWeb 新增公告頁） ----------
async function setupPanel() {
  const dom = new JSDOM(`<!doctype html><html><body>
    <form id="doit" name="doit" method="post" enctype="multipart/form-data">
      <input type="text" id="Subject" name="Subject" maxlength="40" value="">
      <span id="Content_parent" class="mceEditor"></span>
      <input type="file" name="attach_0" id="attach_0">
      <input type="button" id="b1" name="b1" value="確定">
    </form>
  </body></html>`, { runScripts: 'outside-only', url: 'https://schoolmgn.kh.edu.tw/manage/index.php' });
  const w = dom.window;
  const log = { created: [], revoked: [], clicks: [], submits: 0, b1: 0 };
  w.document.getElementById('doit').addEventListener('submit', (e) => { e.preventDefault(); log.submits++; });
  w.document.getElementById('b1').addEventListener('click', () => { log.b1++; });
  w.URL.createObjectURL = (b) => { log.created.push(b); return 'blob:test/' + log.created.length; };
  w.URL.revokeObjectURL = (u) => { log.revoked.push(u); };
  w.HTMLAnchorElement.prototype.click = function () { log.clicks.push({ href: this.href, target: this.target, download: this.download, rel: this.rel }); };
  w.chrome = {
    storage: { local: { get: (k, cb) => { const r = { attachMain: false, saveCopy: true }; if (typeof cb === 'function') cb(r); return Promise.resolve(r); }, set: () => Promise.resolve() } },
    runtime: { id: 'test-ext-id', getManifest: () => ({ version: '1.9.92' }), sendMessage() {} },
  };
  w.pdfjsLib = { __mock: true };
  w.eval(fs.readFileSync('extension/parser.js', 'utf8'));
  w.GongwenParser.readPdf = async () => ({
    pages: [{ page: 1, w: 595, h: 842, links: [], items: [
      { str: '範例市政府範例局 函', x: 50, y: 780, h: 14 },
      { str: '發文日期：中華民國115年12月20日', x: 50, y: 750, h: 12 },
      { str: '發文字號：範字第1159900001號', x: 50, y: 730, h: 12 },
      { str: '主旨：檢送範例研習實施計畫一份，請查照。', x: 50, y: 700, h: 12 },
      { str: '說明：一、請於116年1月5日前完成報名。', x: 50, y: 670, h: 12 },
    ] }],
  });
  w.eval(fs.readFileSync('extension/edition.js', 'utf8'));
  w.eval(fs.readFileSync('extension/kcg-sweb.js', 'utf8'));
  w.GW_ZIP = Z; // 跟 manifest 一樣在 panel.js 之前載入（解壓用 Node 內建的 DecompressionStream，等同瀏覽器）
  w.eval(fs.readFileSync('extension/panel.js', 'utf8'));
  await sleep(80);
  const shadow = w.document.getElementById('gongwen-autofill-host').shadowRoot;
  const drop = (files) => {
    const ev = new w.Event('drop', { bubbles: true, cancelable: true });
    ev.dataTransfer = { files };
    shadow.getElementById('drop').dispatchEvent(ev);
  };
  return { w, shadow, log, drop };
}

async function testPanelIntegration() {
  const { shadow, log, drop } = await setupPanel();
  const dropText = shadow.getElementById('drop').textContent;
  check('拖放區提示「可拖入 PDF、附件，或直接拖入公文 zip」，選檔按鈕 accept 含 .zip',
    dropText.includes('可拖入 PDF、附件，或直接拖入公文 zip') && /\.zip/.test(shadow.getElementById('file').accept), dropText);

  drop([zipFile([
    { name: '880001_1159900001_print.pdf', data: fakePdf('main') },
    { name: '附件/880001_1159900001_ATTACH1.pdf', data: fakePdf('a1') },
    { name: '附件/880001_1159900001_ATTACH2.docx', data: Buffer.from('PK fake docx') },
    { name: '__MACOSX/._880001_1159900001_ATTACH1.pdf', data: Buffer.from('x') },
  ], '1159900001.zip')]);
  await sleep(300);
  const status = shadow.getElementById('status').textContent;
  const rows = [...shadow.getElementById('files').querySelectorAll('.row')];
  const prevBtns = rows.map((r) => r.querySelector('.prev-btn'));
  check('拖入公文 zip：解開後本文＋2 個附件交給原本的解析流程，狀態列說明已解開與略過的系統檔',
    shadow.getElementById('result').classList.contains('show') && rows.length === 3 &&
      /已解開「1159900001\.zip」：3 個檔案/.test(status) && /略過 1 個系統暫存檔/.test(status) &&
      shadow.getElementById('title').value.includes('範例研習'),
    JSON.stringify({ rows: rows.length, title: shadow.getElementById('title').value, status }));
  check('本文與每個附件都有「👁 開啟」按鈕，且是 type=button（不會送出 SWeb 表單）',
    prevBtns.length === 3 && prevBtns.every((b) => b && b.type === 'button' && b.textContent.includes('👁')), '');

  const findRow = (re) => rows.find((r) => re.test(r.querySelector('input[type=text]').value));
  const mainRow = rows.find((r) => r.querySelector('.size').textContent.includes('公文本文'));
  const docxRow = findRow(/\.docx$/i);
  const cbBefore = rows.map((r) => r.querySelector('input[type=checkbox]').checked).join(',');
  const nameBefore = rows.map((r) => r.querySelector('input[type=text]').value).join('|');
  mainRow.querySelector('.prev-btn').click();
  await sleep(50);
  mainRow.querySelector('.prev-btn').click();
  await sleep(50);
  check('點本文 PDF 的「👁 開啟」：用 application/pdf 的 blob 另開分頁（noopener），重複點不重複建立網址',
    log.created.length === 1 && log.created[0].type === 'application/pdf' && log.clicks.length === 2 &&
      log.clicks.every((c) => c.target === '_blank' && c.rel === 'noopener' && c.href === 'blob:test/1' && !c.download),
    JSON.stringify(log.clicks));
  docxRow.querySelector('.prev-btn').click();
  await sleep(50);
  const st2 = shadow.getElementById('status').textContent;
  check('點 Word 附件的「👁 開啟」：改用原檔下載並提示「此格式瀏覽器無法直接預覽，已為您下載」',
    log.clicks.length === 3 && !!log.clicks[2].download && /\.docx$/i.test(log.clicks[2].download) && st2.includes('此格式瀏覽器無法直接預覽，已為您下載'),
    JSON.stringify({ click: log.clicks[2], st2 }));
  check('點開確認不會送出表單、不會點 SWeb「確定」，也不改附件勾選與檔名',
    log.submits === 0 && log.b1 === 0 &&
      rows.map((r) => r.querySelector('input[type=checkbox]').checked).join(',') === cbBefore &&
      rows.map((r) => r.querySelector('input[type=text]').value).join('|') === nameBefore, JSON.stringify(log));

  shadow.getElementById('reset').click();
  await sleep(20);
  check('按「重新選檔」時釋放預覽用的 blob 網址（避免記憶體洩漏）', log.revoked.includes('blob:test/1'), JSON.stringify(log.revoked));

  drop([zipFile([{ name: '機密.pdf', data: fakePdf('x'), flags: 0x801 }], '有密碼.zip')]);
  await sleep(150);
  const st3 = shadow.getElementById('status');
  check('拖入有密碼的 zip：面板清楚提示先解壓縮，不顯示結果',
    st3.textContent.includes('這個壓縮檔有密碼，請先解壓縮再拖進來') && st3.className.includes('err') &&
      !shadow.getElementById('result').classList.contains('show'), st3.textContent);

  // zip 跟散檔一起拖入：同名自動去重
  drop([
    new File([fakePdf('loose')], '880001_1159900001_print.pdf', { type: 'application/pdf' }),
    zipFile([{ name: 'x/880001_1159900001_print.pdf', data: fakePdf('dup') }, { name: '報名表.odt', data: Buffer.from('odt') }], '補件.zip'),
  ]);
  await sleep(300);
  const rows2 = [...shadow.getElementById('files').querySelectorAll('.row')];
  check('zip 與散檔一起拖入時一起解析，zip 內同名檔不會蓋掉散檔', rows2.length === 3, String(rows2.length));
}

function testWiring() {
  const mf = JSON.parse(fs.readFileSync('extension/manifest.json', 'utf8'));
  const sweb = mf.content_scripts.find((cs) => (cs.matches || []).some((m) => m.includes('schoolmgn')) && (cs.js || []).includes('panel.js'));
  const js = (sweb && sweb.js) || [];
  check('manifest：kcg-zip.js 只掛在 SWeb 公告頁，且在 panel.js 之前載入',
    js.indexOf('kcg-zip.js') >= 0 && js.indexOf('kcg-zip.js') < js.indexOf('panel.js') &&
      mf.content_scripts.filter((cs) => (cs.js || []).includes('kcg-zip.js')).length === 1, JSON.stringify(js));
  const src = fs.readFileSync('extension/kcg-zip.js', 'utf8');
  check('kcg-zip.js 不用 innerHTML、不連外、不用原生 alert／confirm',
    !/innerHTML|fetch\(|XMLHttpRequest|\balert\(|\bconfirm\(/.test(src), '');
}

Promise.resolve()
  .then(testExtract)
  .then(testPreviewHelpers)
  .then(testPanelIntegration)
  .then(testWiring)
  .then(() => {
    console.log(results.join('\n'));
    process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
