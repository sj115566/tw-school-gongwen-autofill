// 縣市模組隔離架構與打包產物驗證（純 Node.js，零外部套件）
// 用法：node test/kaohsiung-arch.js
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const results = [];
const check = (name, ok, detail) => {
  results.push(`${ok ? '通過' : '失敗'}：${name}${!ok && detail ? ' (' + detail + ')' : ''}`);
};

const EXPECTED_PERMS = ['storage', 'downloads', 'debugger', 'nativeMessaging'];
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
  const dir = path.join(ROOT, 'dist', target);
  const files = walkFiles(dir).map((p) => path.relative(dir, p).replace(/\\/g, '/'));
  const hasKcgFile = files.some((f) => /(^|\/)kcg-/.test(f));
  const optHtml = fs.readFileSync(path.join(dir, 'options.html'), 'utf8');
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const mfStr = JSON.stringify({ host_permissions: mf.host_permissions, content_scripts: mf.content_scripts });
  const permsOk = JSON.stringify(mf.permissions) === JSON.stringify(EXPECTED_PERMS);
  check(`dist/${target} 不含 kcg-* 檔案、options.html 無 kcg-file-classes.js、manifest 無高雄網域且維持 4 項權限`,
    !hasKcgFile &&
    !optHtml.includes('kcg-file-classes.js') &&
    !/(kcg\.gov\.tw|kh\.edu\.tw)/i.test(mfStr) &&
    permsOk,
    JSON.stringify({ hasKcgFile, hasOptScript: optHtml.includes('kcg-file-classes.js'), perms: mf.permissions })
  );
}

// 4. 驗證 dist/kcg 純淨與版設定
{
  const dir = path.join(ROOT, 'dist', 'kcg');
  const files = walkFiles(dir).map((p) => path.relative(dir, p).replace(/\\/g, '/'));
  const forbidden = files.filter((f) => /(^|\/)(edms\.js|edms-main\.js|school-news-fab\.js)$/.test(f));
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const hostsOk = Array.isArray(mf.host_permissions) &&
    mf.host_permissions.length > 0 &&
    mf.host_permissions.every((h) => /(kcg\.gov\.tw|kh\.edu\.tw)/i.test(h));
  const csOk = Array.isArray(mf.content_scripts) &&
    mf.content_scripts.length > 0 &&
    mf.content_scripts.every((cs) => cs.matches.length > 0 && cs.matches.every((m) => /(kcg\.gov\.tw|kh\.edu\.tw)/i.test(m)));
  const permsOk = JSON.stringify(mf.permissions) === JSON.stringify(EXPECTED_PERMS);
  const edSrc = fs.readFileSync(path.join(dir, 'edition.js'), 'utf8');
  const edCtx = { console };
  edCtx.globalThis = edCtx;
  vm.createContext(edCtx);
  vm.runInContext(edSrc, edCtx);
  const ed = edCtx.GW_EDITION || {};
  check('dist/kcg 不含 edms* / school-news-fab.js、manifest 只留高雄網域與 4 項權限',
    forbidden.length === 0 && hostsOk && csOk && permsOk,
    JSON.stringify({ forbidden, hosts: mf.host_permissions, perms: mf.permissions })
  );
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
    const zipPath = path.join(ROOT, 'dist', `公文自動填入-高雄版-v${mf.version}.zip`);
    const pyCheck = [
      'import sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
      '    names = zf.namelist()',
      '    assert "manifest.json" in names, "missing manifest.json"',
      '    assert "kcg-odis.js" in names, "missing kcg-odis.js"',
      '    assert all("\\\\" not in n for n in names), "backslash found"',
      '    assert not any(n == "edms.js" or n.endswith("/edms.js") for n in names), "edms.js found"',
      'print(len(names))',
    ].join('\n');
    const out = execFileSync('python', ['-c', pyCheck, zipPath], { cwd: ROOT, stdio: 'pipe', encoding: 'utf8' });
    zipCheckOk = fs.existsSync(zipPath) && Number(out.trim()) > 0;
  } catch (e) {
    zipDetail = String((e && e.stderr) || (e && e.message) || e);
  }
  check('node scripts/build-county.js kcg --zip 產出合法 zip（根目錄含 manifest.json、POSIX 路徑、無 edms.js）', zipCheckOk, zipDetail);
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
