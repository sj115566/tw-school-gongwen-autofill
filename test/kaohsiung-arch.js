// 縣市模組隔離架構與打包產物驗證（純 Node.js，零外部套件）
// 用法：node test/kaohsiung-arch.js
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
// 產物放暫存資料夾，不動 dist/ 裡要發布的檔案
const DIST = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-dist-'));
process.env.GW_DIST_DIR = DIST;
process.on('exit', () => fs.rmSync(DIST, { recursive: true, force: true }));
const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};

const EXPECTED_PERMS = ['storage', 'downloads', 'debugger', 'nativeMessaging'];
// 高雄版不包 Word 轉 PDF 元件，所以拿掉 nativeMessaging
const KCG_PERMS = ['storage', 'downloads', 'debugger'];
const KCG_LEAK_RE = /dmedu\.kcg\.gov\.tw|schoolmgn\.kh\.edu\.tw|portal\.kh\.edu\.tw|kcgTrustedInput|高雄市/;
const SENSITIVE_RE = /JSESSIONID|PUBLIC_APP_USER_SSO_TOKEN|BIGipServer/;

function walkFiles(dir, skipDirs = new Set()) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      out.push(...walkFiles(path.join(dir, entry.name), skipDirs));
    } else if (entry.isFile()) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

// 1. 執行 build-county.js all
let buildOk = false;
let buildErr = '';
try {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-county.js'), 'all'], {
    cwd: ROOT,
    stdio: 'pipe',
    encoding: 'utf8',
  });
  buildOk = true;
} catch (e) {
  buildErr = String((e && e.stderr) || (e && e.message) || e);
}
check('node scripts/build-county.js all 建置成功', buildOk, buildErr);

// 2. 五個共用核心零命中高雄特徵
const coreFiles = ['odis.js', 'panel.js', 'background.js', 'options.html', 'options.js'];
for (const f of coreFiles) {
  const src = fs.readFileSync(path.join(ROOT, 'extension', f), 'utf8');
  const m = src.match(KCG_LEAK_RE);
  check(`共用核心 extension/${f} 不含任何高雄網域或高雄專有字串`, !m, m ? `命中：${m[0]}` : '');
}

// 3. 驗證 dist/tycg 與 dist/public 純淨
for (const target of ['tycg', 'public']) {
  const dir = path.join(DIST, target);
  const files = walkFiles(dir).map((p) => path.relative(dir, p).replace(/\\/g, '/'));
  const hasKcgFile = files.some((f) => /(^|\/)kcg-/.test(f));
  const optHtml = fs.readFileSync(path.join(dir, 'options.html'), 'utf8');
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const mfStr = JSON.stringify({ host_permissions: mf.host_permissions, content_scripts: mf.content_scripts });
  const permsOk = JSON.stringify(mf.permissions) === JSON.stringify(EXPECTED_PERMS);
  check(`dist/${target} 不含 kcg-* 檔案、options.html 無任何 kcg-*.js（檔號表、自選存檔資料夾、導覽列）、manifest 無高雄網域且維持 4 項權限`,
    !hasKcgFile &&
    !/kcg-[\w.-]+\.js/.test(optHtml) &&
    !/(kcg\.gov\.tw|kh\.edu\.tw)/i.test(mfStr) &&
    permsOk,
    JSON.stringify({ hasKcgFile, hasOptScript: (optHtml.match(/kcg-[\w.-]+\.js/g) || []), perms: mf.permissions })
  );
}

// 4. 驗證 dist/kcg 純淨與版設定
{
  const dir = path.join(DIST, 'kcg');
  const files = walkFiles(dir).map((p) => path.relative(dir, p).replace(/\\/g, '/'));
  const forbidden = files.filter((f) => /(^|\/)(edms\.js|edms-main\.js|school-news-fab\.js)$/.test(f));
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const hostsOk = Array.isArray(mf.host_permissions) &&
    mf.host_permissions.length > 0 &&
    mf.host_permissions.every((h) => /(kcg\.gov\.tw|kh\.edu\.tw)/i.test(h));
  const csOk = Array.isArray(mf.content_scripts) &&
    mf.content_scripts.length > 0 &&
    mf.content_scripts.every((cs) => cs.matches.length > 0 && cs.matches.every((m) => /(kcg\.gov\.tw|kh\.edu\.tw)/i.test(m)));
  const permsOk = JSON.stringify(mf.permissions) === JSON.stringify(KCG_PERMS) &&
    !fs.existsSync(path.join(dir, 'native')) &&
    /^\d+\.\d+\.\d+\.\d+$/.test(mf.version) && /-kcg\.(\d+|dev)$/.test(mf.version_name || '') && !!mf.key;
  const edSrc = fs.readFileSync(path.join(dir, 'edition.js'), 'utf8');
  const edCtx = { console };
  edCtx.globalThis = edCtx;
  vm.createContext(edCtx);
  vm.runInContext(edSrc, edCtx);
  const ed = edCtx.GW_EDITION || {};
  check('dist/kcg 不含 edms* / school-news-fab.js / native/、manifest 只留高雄網域與 3 項權限、含 version_name 與 key',
    forbidden.length === 0 && hostsOk && csOk && permsOk,
    JSON.stringify({ forbidden, hosts: mf.host_permissions, perms: mf.permissions, version: mf.version, version_name: mf.version_name, key: !!mf.key })
  );
  const kcgOpt = fs.readFileSync(path.join(dir, 'options.html'), 'utf8');
  check('dist/kcg 含自選存檔資料夾與設定頁導覽列（kcg-savedir.js、kcg-options.js 都有載入）',
    files.includes('kcg-savedir.js') && files.includes('kcg-options.js') &&
    kcgOpt.includes('<script src="kcg-savedir.js"></script>') && kcgOpt.includes('<script src="kcg-options.js"></script>') &&
    /importScripts\('kcg-savedir\.js'\)/.test(fs.readFileSync(path.join(dir, 'kcg-background.js'), 'utf8')),
    JSON.stringify(files.filter((f) => /^kcg-/.test(f))));
  check("dist/kcg/edition.js 含 county: 'kcg'、獨立 convertHost、空 defaultCreateUrl 與去識別化高雄範例檔號（無桃園殘留）",
    ed.id === 'kcg' &&
    ed.county === 'kcg' &&
    ed.convertHost === 'tw.edu.smes.gw_convert_kcg' &&
    ed.defaultCreateUrl === '' &&
    !edSrc.includes('桃園各校通用版') &&
    !edSrc.includes("'019'") &&
    !edSrc.includes("'141'") &&
    Array.isArray(ed.defaults && ed.defaults.classes) &&
    ed.defaults.classes.length === 0 &&
    Array.isArray(ed.chiefPreset && ed.chiefPreset.classes) &&
    ed.chiefPreset.classes.some((c) => c.cls === '1499' && c.caseNo === '1'),
    JSON.stringify({ id: ed.id, county: ed.county, convertHost: ed.convertHost, defaultCreateUrl: ed.defaultCreateUrl, chiefClasses: ed.chiefPreset && ed.chiefPreset.classes })
  );

  // 4b. 驗證 node scripts/build-county.js kcg --zip 產出合法 zip 且無 edms.js
  let zipCheckOk = false;
  let zipDetail = '';
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-county.js'), 'kcg', '--zip'], {
      cwd: ROOT,
      stdio: 'pipe',
      encoding: 'utf8',
    });
    // 建置後 dist/kcg 的 manifest 已是正式版號；兩個 zip：固定檔名（最新版）＋帶版號
    const built = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const zips = ['kaohsiung-gongwen-autofill', `kaohsiung-gongwen-autofill-v${built.version_name}`];
    const pyCheck = [
      'import sys, zipfile, os',
      'p = sys.argv[1]; top = os.path.basename(p)[:-4] + "/"',
      'ext = top + "擴充功能（安裝時選這個資料夾）/"',
      'with zipfile.ZipFile(p, "r") as zf:',
      '    names = zf.namelist()',
      '    assert all(n.startswith(top) for n in names), "entry outside top folder"',
      '    assert top + "【先看我】安裝說明.html" in names, "missing guide"',
      '    assert ext + "manifest.json" in names, "missing manifest.json"',
      '    assert ext + "kcg-odis.js" in names, "missing kcg-odis.js"',
      '    assert top + "LICENSE" in names, "missing LICENSE"',
      '    lic = zf.read(top + "LICENSE").decode("utf-8")',
      '    assert lic.startswith("MIT License") and "Permission is hereby granted" in lic, "LICENSE is not MIT"',
      '    assert open(sys.argv[2], encoding="utf-8").read().replace(chr(13), "") == lic.replace(chr(13), ""), "LICENSE differs from repo"',
      '    assert all(chr(92) not in n for n in names), "backslash found"',
      '    assert not any(n.endswith("/edms.js") or "/native/" in n or n.endswith((".ps1", ".bat", ".cmd", ".exe")) for n in names), "forbidden file found"',
      'print(len(names))',
    ].join('\n');
    zipCheckOk = zips.every((z) => {
      const zipPath = path.join(DIST, `${z}.zip`);
      if (!fs.existsSync(zipPath)) { zipDetail += `missing ${z}.zip; `; return false; }
      const out = execFileSync('python', ['-c', pyCheck, zipPath, path.join(ROOT, 'LICENSE')], { cwd: ROOT, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
      return Number(out.trim()) > 0;
    });
  } catch (e) {
    zipDetail = String((e && e.stderr) || (e && e.message) || e);
  }
  check('node scripts/build-county.js kcg --zip 產出兩個合法 zip（最外層同名資料夾、含安裝說明、擴充功能資料夾與 MIT 授權聲明 LICENSE、POSIX 路徑、無 edms.js / native / 可執行檔）', zipCheckOk, zipDetail);

  // 4b-store. 驗證 node scripts/build-county.js kcg --store 產出合規商店包（根目錄 manifest.json、無 key / update_url、description 合規、無遠端 .ps1 字串、storeEdition=true）
  let storeCheckOk = false;
  let storeDetail = '';
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-county.js'), 'kcg', '--store'], {
      cwd: ROOT,
      stdio: 'pipe',
      encoding: 'utf8',
    });
    const storeDir = path.join(DIST, 'kcg-store');
    const storeMf = JSON.parse(fs.readFileSync(path.join(storeDir, 'manifest.json'), 'utf8'));
    const storeZip = path.join(DIST, `kaohsiung-gongwen-autofill-store-v${storeMf.version_name}.zip`);
    const desc = String(storeMf.description || '');
    const dunCount = (desc.match(/、/g) || []).length;
    const edStoreSrc = fs.readFileSync(path.join(storeDir, 'edition.js'), 'utf8');
    const edStoreCtx = { console };
    edStoreCtx.globalThis = edStoreCtx;
    vm.createContext(edStoreCtx);
    vm.runInContext(edStoreSrc, edStoreCtx);
    vm.runInContext(fs.readFileSync(path.join(storeDir, 'kcg-file-classes.js'), 'utf8'), edStoreCtx);
    const storeCat = edStoreCtx.GW_COUNTY_CATALOGS && edStoreCtx.GW_COUNTY_CATALOGS.kcg;
    const hasOpenUrlOnUpd = !!(storeCat && Array.isArray(storeCat.uiText) && storeCat.uiText.some((r) => r.sel === '#check-update' && r.openUrl));
    const shareHasDevMode = !!(storeCat && /開發人員模式|載入未封裝項目/.test(String(storeCat.shareGuideText || '')));
    const optJsStore = fs.readFileSync(path.join(storeDir, 'options.js'), 'utf8');
    const optHtmlStore = fs.readFileSync(path.join(storeDir, 'options.html'), 'utf8');
    const hasPs1Str = /install-converter\.ps1|raw\.githubusercontent\.com|ExecutionPolicy Bypass/.test(optJsStore);
    const hasStoreNoticeLeak = fs.existsSync(path.join(storeDir, 'kcg-store-notice.js')) ||
      optHtmlStore.includes('kcg-store-notice.js') ||
      JSON.stringify(storeMf.content_scripts || []).includes('kcg-store-notice.js');
    const pyStoreCheck = [
      'import json, sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
      '    names = zf.namelist()',
      '    assert "manifest.json" in names, "missing root manifest.json"',
      '    assert "kcg-store-notice.js" not in names, "store-notice leaked into store zip"',
      '    assert all("\\\\" not in n for n in names), "backslash in path"',
      '    assert not any(n == "LICENSE" or n.endswith("安裝說明.html") for n in names), "extra guide/license"',
      '    mf = json.loads(zf.read("manifest.json").decode("utf-8"))',
      '    assert "key" not in mf and "update_url" not in mf, "key/update_url present"',
      'print(len(names))',
    ].join('\n');
    const zCount = Number(execFileSync('python', ['-c', pyStoreCheck, storeZip], { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' }).trim());
    storeCheckOk = !('key' in storeMf) && !('update_url' in storeMf) &&
      desc.length >= 60 && desc.length <= 90 && dunCount <= 2 &&
      edStoreCtx.GW_EDITION && edStoreCtx.GW_EDITION.storeEdition === true &&
      !hasOpenUrlOnUpd && !shareHasDevMode && !hasPs1Str && !hasStoreNoticeLeak && zCount > 0;
    if (!storeCheckOk) {
      storeDetail = JSON.stringify({ key: 'key' in storeMf, updateUrl: 'update_url' in storeMf, descLen: desc.length, dunCount, storeEdition: edStoreCtx.GW_EDITION && edStoreCtx.GW_EDITION.storeEdition, hasOpenUrlOnUpd, shareHasDevMode, hasPs1Str, hasStoreNoticeLeak, zCount });
    }
  } catch (e) {
    storeDetail = String((e && e.stderr) || (e && e.message) || e);
  }
  check('node scripts/build-county.js kcg --store 產出商店專用包（根目錄 manifest.json、無 key/update_url、description 合規、無遠端 .ps1 與 store-notice 殘留、商店版更新與分享文案正確）', storeCheckOk, storeDetail);
}

// 4c. 已發布的版本不能重新打包
{
  const { assertNotPublished } = require('../scripts/build-county.js');
  const blocked = (tags) => { try { assertNotPublished('1.9.81-kcg.2', tags); return false; } catch (e) { return /已經發布過/.test(e.message); } };
  check('已有同名 tag 的版本不能重新打包，新的版本號可以',
    blocked(['v1.9.81-kcg.1', 'v1.9.81-kcg.2']) && !blocked(['v1.9.81-kcg.1', 'v1.9.81-kcg.20']));
}

// 4d. 發布後才能把版本放進 dist/kcg，放進去的內容就是發布的壓縮檔
{
  const { promoteKcgLatest } = require('../scripts/build-county.js');
  const name = JSON.parse(fs.readFileSync(path.join(DIST, 'kcg', 'manifest.json'), 'utf8')).version_name;
  let refused = false;
  try { promoteKcgLatest(name, []); } catch (e) { refused = /還沒發布/.test(e.message); }
  // 4b 打包時 dist/kcg 是建置資料夾：先改名成開發資料夾，模擬「發布後把開發資料夾併進 dist/kcg」
  const devDir = path.join(DIST, `kcg-v${name}`);
  fs.renameSync(path.join(DIST, 'kcg'), devDir);
  let promoted = false;
  let detail = '';
  try {
    const out = promoteKcgLatest(name, [`v${name}`]);
    const mf = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
    promoted = mf.version_name === name && fs.existsSync(path.join(out, 'kcg-odis.js')) && !fs.existsSync(devDir);
  } catch (e) { detail = e.message; }
  check('沒發布的版本不能放進 dist/kcg；發布後放進去的就是發布的壓縮檔，開發資料夾一樣就收掉', refused && promoted, detail);
}

// 5. 全專案（排除 vendor/、node_modules/、.git/）掃描敏感字串（含本測試檔案自身須避開直接寫出完整字面值外，已先定義 RegExp，故掃描時排除自身此行或改用動態組合）
{
  const textExts = new Set(['.js', '.json', '.html', '.py', '.md', '.txt', '.css', '.bat', '.ps1']);
  const hits = [];
  for (const fp of walkFiles(ROOT, new Set(['vendor', 'node_modules', '.git', '__pycache__']))) {
    if (!textExts.has(path.extname(fp).toLowerCase())) continue;
    if (path.resolve(fp) === __filename) continue;
    const content = fs.readFileSync(fp, 'utf8');
    const m = content.match(SENSITIVE_RE);
    if (m) hits.push(`${path.relative(ROOT, fp)}: ${m[0]}`);
  }
  check('全專案（排除 vendor/）不含 JSESSIONID / SSO Token / BIGipServer 等敏感資訊',
    hits.length === 0,
    hits.join('; ')
  );
}

console.log(results.join('\n'));
process.exit(results.every((r) => r.startsWith('通過')) ? 0 : 1);
