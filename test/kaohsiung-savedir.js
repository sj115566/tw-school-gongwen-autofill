// 高雄版「自選存檔資料夾」（extension/kcg-savedir.js）純邏輯測試：路徑安全、不覆蓋、權限失效與寫到一半失敗要退回 Chrome 下載
// 用法：node test/kaohsiung-savedir.js（純 Node，不碰真實檔案：用記憶體裡的假資料夾）
'use strict';

const path = require('path');
const fs = require('fs');
const SD = require(path.join(__dirname, '..', 'extension', 'kcg-savedir.js'));

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail !== undefined ? '（' + JSON.stringify(detail) + '）' : ''}`);

function err(name) { const e = new Error(name); e.name = name; return e; }

// 記憶體假資料夾：行為對齊 File System Access API（找不到丟 NotFoundError，名稱含斜線或「..」丟 TypeError）
function fakeDir(name, opts = {}) {
  const kids = new Map();
  const assertName = (n) => { if (!n || n === '.' || n === '..' || /[\\/]/.test(n)) throw new TypeError('Name is not allowed: ' + n); };
  const dir = {
    kind: 'directory', name, kids,
    async queryPermission() { return opts.perm || 'granted'; },
    async getDirectoryHandle(n, o = {}) {
      assertName(n);
      const cur = kids.get(n);
      if (cur && cur.kind === 'directory') return cur;
      if (cur) throw err('TypeMismatchError');
      if (!o.create) throw err('NotFoundError');
      const d = fakeDir(n, opts);
      kids.set(n, d);
      return d;
    },
    async getFileHandle(n, o = {}) {
      assertName(n);
      const cur = kids.get(n);
      if (cur && cur.kind === 'file') return cur;
      if (cur) throw err('TypeMismatchError');
      if (!o.create) throw err('NotFoundError');
      const f = {
        kind: 'file', name: n, data: null,
        async createWritable() {
          if (opts.failOn && opts.failOn(n)) throw err('InvalidStateError');
          let buf = null;
          return { async write(b) { buf = b; }, async close() { f.data = buf; }, async abort() {} };
        },
      };
      kids.set(n, f);
      return f;
    },
    async removeEntry(n) { if (!kids.delete(n)) throw err('NotFoundError'); },
  };
  return dir;
}
const file = (name, text) => ({ name, b64: Buffer.from(text || name).toString('base64'), type: 'application/pdf' });

(async () => {
  // 1. 名稱消毒
  check('「..」「.」空白名稱換成底線', SD.safeSegment('..') === '_' && SD.safeSegment('.') === '_' && SD.safeSegment('   ') === '_' && SD.safeSegment('') === '_');
  check('斜線、反斜線、冒號等換掉，不會變成路徑', SD.safeSegment('a/b\\c:d*e?"f<g>h|i') === 'a_b_c_d_e_f_g_h_i');
  check('Windows 保留名稱（CON、NUL.pdf）前面加底線', SD.safeSegment('CON') === '_CON' && SD.safeSegment('nul.pdf') === '_nul.pdf');
  check('結尾的點與空白拿掉', SD.safeSegment('主旨。. . ') === '主旨。');
  check('太長的檔名截斷但保留副檔名', (() => { const s = SD.safeSegment('甲'.repeat(300) + '.pdf', 120); return s.length === 120 && s.endsWith('.pdf'); })());

  // 2. 路徑：拿掉開頭「公文」、丟掉「..」不會跑到上層
  check('「公文/年月/資料夾」寫在自選資料夾底下是「年月/資料夾」', JSON.stringify(SD.relSegments('公文/115年12月/1150000457_研習')) === JSON.stringify(['115年12月', '1150000457_研習']));
  check('「..」「.」整層丟掉，不會穿越到上層', JSON.stringify(SD.relSegments('公文/../../Windows/./x')) === JSON.stringify(['Windows', 'x']));
  check('轉寄附件資料夾（公文轉寄/主旨）照留', JSON.stringify(SD.relSegments('公文轉寄\\研習')) === JSON.stringify(['公文轉寄', '研習']));
  check('重名候選：a.pdf → a(2).pdf；沒副檔名 → a(3)', SD.dupName('a.pdf', 2) === 'a(2).pdf' && SD.dupName('a', 3) === 'a(3)' && SD.dupName('a.pdf', 1) === 'a.pdf');

  // 3. 還沒選資料夾：回報 unset，呼叫端改走 Chrome 下載
  {
    const save = SD.createSaver({ getHandle: async () => null });
    const r = await save('公文/115年12月/x', [file('a.pdf')]);
    check('沒選資料夾 → ok=false、written=0、reason=unset', !r.ok && r.written === 0 && r.reason === 'unset', r);
    check('沒選資料夾時有「下載前先詢問會跳視窗」的提醒文字', /下載前先詢問/.test(SD.HINT_ASK) && /自選存檔資料夾/.test(SD.HINT_ASK));
  }

  // 4. 權限失效（選了「這次允許」後關掉設定頁分頁，權限變回 prompt）：一個都不寫，提示到設定頁重新允許
  {
    const root = fakeDir('公文備份', { perm: 'prompt' });
    const r = await SD.createSaver({ getHandle: async () => root })('公文/115年12月/x', [file('a.pdf')]);
    check('權限是 prompt → 一個都不寫、reason=prompt、提示「重新允許」', !r.ok && r.written === 0 && r.reason === 'prompt' && /重新允許/.test(r.note) && root.kids.size === 0, r);
  }

  // 5. 已授權：寫入「年月/資料夾/檔案」，同名不覆蓋改 (2)、(3)
  {
    const root = fakeDir('我的公文');
    const save = SD.createSaver({ getHandle: async () => root });
    const r1 = await save('公文/115年12月/1150000457_研習', [file('本文（公文）.pdf', 'v1'), file('附件.pdf')]);
    const leaf = root.kids.get('115年12月').kids.get('1150000457_研習');
    check('已授權 → 全部寫進「年月／資料夾名稱」底下', r1.ok && r1.written === 2 && leaf && leaf.kids.has('本文（公文）.pdf') && leaf.kids.has('附件.pdf'), r1);
    check('回報位置文字含自選資料夾名稱', /自選資料夾「我的公文」／115年12月／1150000457_研習/.test(r1.where), r1.where);
    const r2 = await save('公文/115年12月/1150000457_研習', [file('本文（公文）.pdf', 'v2')]);
    const r3 = await save('公文/115年12月/1150000457_研習', [file('本文（公文）.pdf', 'v3')]);
    const first = leaf.kids.get('本文（公文）.pdf');
    const firstText = first && first.data ? Buffer.from(await first.data.arrayBuffer()).toString() : '';
    check('同名檔案不覆蓋：第二次變 (2)、第三次變 (3)，原檔內容不變',
      r2.names[0] === '本文（公文）(2).pdf' && r3.names[0] === '本文（公文）(3).pdf' && firstText === 'v1', { r2: r2.names, r3: r3.names, firstText });
    // 同名的是資料夾，也要跳過
    await leaf.getDirectoryHandle('附件(2).pdf', { create: true });
    const r4 = await save('公文/115年12月/1150000457_研習', [file('附件.pdf')]);
    check('同名的是資料夾也跳過，不會出錯', r4.ok && r4.names[0] === '附件(3).pdf', r4);
    const r5 = await save('公文/../115年12月/x', [file('../../evil.pdf')]);
    check('檔名或路徑帶「..」也只會寫在自選資料夾底下', r5.ok && root.kids.get('115年12月').kids.get('x').kids.has('.._.._evil.pdf') && !root.kids.has('..'), r5);
  }

  // 6. 寫到一半失敗：回報已寫幾個，剛建立的空檔收掉，剩下的由呼叫端改走 Chrome 下載
  {
    const root = fakeDir('公文', { failOn: (n) => n === 'b.pdf' });
    const r = await SD.createSaver({ getHandle: async () => root })('公文/115年12月/x', [file('a.pdf'), file('b.pdf'), file('c.pdf')]);
    const leaf = root.kids.get('115年12月').kids.get('x');
    check('第 2 個寫失敗 → written=1、reason=error、沒留下空的 b.pdf', !r.ok && r.written === 1 && r.reason === 'error' && leaf.kids.has('a.pdf') && !leaf.kids.has('b.pdf') && /改存到 Chrome 下載/.test(r.note), r);
  }

  // 7. 資料夾被刪除或移走
  {
    const root = fakeDir('公文');
    root.getDirectoryHandle = async () => { throw err('NotFoundError'); };
    const r = await SD.createSaver({ getHandle: async () => root })('公文/115年12月/x', [file('a.pdf')]);
    check('自選資料夾不見了 → reason=missing、提示重新選擇', !r.ok && r.written === 0 && r.reason === 'missing' && /重新選擇/.test(r.note), r);
  }

  // 8. 背景程式：先寫自選資料夾，沒寫完的才走 Chrome 下載；不新增權限
  {
    const bg = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
    check('background.js 存檔與轉寄附件都先試自選資料夾，再把剩下的用 Chrome 下載',
      (bg.match(/saveToPickedFolder\(/g) || []).length >= 3 && /if \(i < picked\.written\) continue;/.test(bg) && /done\.has\(i\)/.test(bg));
    const kbg = fs.readFileSync(path.join(__dirname, '..', 'extension', 'kcg-background.js'), 'utf8');
    check('kcg-background.js 載入 kcg-savedir.js', /importScripts\('kcg-savedir\.js'\)/.test(kbg));
    const mf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'extension', 'manifest.json'), 'utf8'));
    check('manifest 沒有為了這個功能新增權限（沒有 unlimitedStorage、offscreen、fileSystem）',
      !['unlimitedStorage', 'offscreen', 'fileSystem', 'fileSystemProvider'].some((p) => (mf.permissions || []).includes(p)));
    const opt = fs.readFileSync(path.join(__dirname, '..', 'extension', 'kcg-options.js'), 'utf8');
    check('設定頁程式不用原生 alert／confirm／prompt', !/\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(opt));
  }

  console.log(results.join('\n'));
  process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
