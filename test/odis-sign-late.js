// jsdom 重現 2026-11-09：主辦分頁「晚一步」才被標成選取時，簽辦按鈕要自動補上（以前會漏掉）
// 用法：node test/odis-sign-late.js extension/odis.js   （各處室版：extension-office/odis.js，要先載 sign-templates.js）
const { JSDOM } = require(process.cwd() + '/node_modules/jsdom');
const fs = require('fs');
const target = process.argv[2] || 'extension/odis.js';
const html = `<table><tr><td id="t0" class="UltraWebTab1_0">主辦公文(1)</td><td id="t1" class="UltraWebTab1_0">受會公文(0)</td><td id="t2" class="UltraWebTab1_0">決行公文(2)</td><td id="t3" class="UltraWebTab1_2">會核公文(4)</td></tr></table>
<input type="text"><input type="submit" value="查  詢">
<table><tr><td>速別</td><td>公文文號</td><td>主旨</td></tr>
<tr><td><input type="image" onclick="javascript:EDMS_Open_File('x')"></td><td onclick="OpenPopMenuUser(event,'1','1150007564')"><a onclick="js_clsGDOC.EDOCWinOpen('376439751Y','376439638X')">1150007564</a></td><td onclick="OpenPopMenuUser(event,'1','1150007564')">主旨</td></tr></table>`;
const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx' });
dom.window.chrome = { storage: { local: { get: (k, cb) => { const r = {}; if (cb) cb(r); return Promise.resolve(r); }, set: () => Promise.resolve() }, onChanged: { addListener() {} } }, runtime: { sendMessage() {} } };
const ed = target.includes('extension-office') ? 'extension-office' : 'extension';
dom.window.eval(fs.readFileSync(`${ed}/edition.js`, 'utf8'));
dom.window.eval(fs.readFileSync(`${ed}/sign-templates.js`, 'utf8'));
dom.window.eval(fs.readFileSync(target, 'utf8'));
const d = dom.window.document;
const count = () => d.querySelectorAll('.gw-btn.sign').length;
const kind = () => { const x = d.querySelector('.gw-btn.sign'); return !x ? '沒有' : x.classList.contains('review') ? '紫色會辦' : '簽辦'; };
const before = count();
const beforeKind = kind();
// 公文系統稍後才把「主辦」標成選取、「會核」取消選取（只改 class）：紫色「✍ 會辦」要換回「✍ 簽辦」，不能兩顆都在或卡著錯的
d.getElementById('t0').className = 'UltraWebTab1_2';
d.getElementById('t3').className = 'UltraWebTab1_0';
setTimeout(() => {
  const after = count();
  const ok1 = before === 1 && beforeKind === '紫色會辦' && after === 1 && kind() === '簽辦';
  console.log(`${target}：會核分頁 ${before} 顆（${beforeKind}），改選主辦後 ${after} 顆（${kind()}） → ${ok1 ? '通過' : '失敗'}`);
  // 情境二（2026-11-09 使用者回報）：送校網完成後簽辦按鈕不見 → 訊息一更新就要補回來
  const btn = d.querySelector('.gw-btn.sign');
  if (btn) btn.remove();
  d.querySelector('.gw-msg').textContent = '✓ 已送出 2 個檔案，並存檔';
  setTimeout(() => {
    const back = count();
    const ok2 = back === 1;
    console.log(`${target}：送校網完成後簽辦按鈕 ${back} 個 → ${ok2 ? '通過' : '失敗'}`);
    process.exit(ok1 && ok2 ? 0 : 1);
  }, 200);
}, 200);
