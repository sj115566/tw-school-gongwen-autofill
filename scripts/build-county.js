/*
 * 縣市版本建置腳本：從 extension/ 共用核心＋各縣市轉接模組打包至 dist/
 *
 * 用法：
 *   node scripts/build-county.js [tycg|public|kcg|all] [--zip]   （預設 all）
 *   node scripts/build-county.js kcg --store                     產出 Chrome 商店上架專用乾淨包（dist/kcg-store 與根目錄含 manifest.json 的 ZIP，去 key／update_url）
 *   node scripts/build-county.js kcg --latest                    發布後執行：dist/kcg 換成剛發布的版本
 *
 * 產出：
 *   dist/tycg    桃園市通用版（排除所有 kcg-*.js、移除高雄權限與選項腳本）
 *   dist/public  公開通用版（同 tycg，維持全桃園 *.tyc.edu.tw 相容）
 *   dist/kcg-v版本號  高雄市各校通用版（排除桃園 edms / school-news-fab、Word 轉 PDF 元件，只留高雄網域與版設定）。
 *                每個版本各自一個資料夾，例如 dist/kcg-v1.9.81-kcg.4；已發布過的版本號不能再打包
 *   dist/kcg     最新發布的版本（--latest 從發布的壓縮檔解出來，平常使用就載入這個資料夾）
 *   測試時設環境變數 GW_DIST_DIR，產物會改放到那個資料夾，不會動到 dist/ 裡要發布的檔案。
 *   --zip        另外產生要放到 GitHub Releases 的兩個壓縮檔（版本號見 scripts/kcg-release.json）：
 *                  dist/kaohsiung-gongwen-autofill.zip               最新版（檔名固定，下載連結永遠不變）
 *                  dist/kaohsiung-gongwen-autofill-v1.9.81-kcg.1.zip 有版本號的同一份內容（保存各版本）
 *                版本已經發布過（有同名 tag）就會停下來，不會重新打包，避免蓋掉發布檔。
 *                壓縮檔最外層是跟檔名同名的資料夾，裡面只有「【先看我】安裝說明.html」、「擴充功能（安裝時選這個資料夾）」和 MIT 授權聲明 LICENSE。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'extension');
const DIST = process.env.GW_DIST_DIR ? path.resolve(process.env.GW_DIST_DIR) : path.join(ROOT, 'dist');

const KCG_DOMAIN_RE = /(?:kcg\.gov\.tw|kh\.edu\.tw)/i;

function replaceRequired(text, re, replacement, label) {
  if (!re.test(text)) {
    throw new Error(`buildKcgEdition 替換失敗（找不到 ${label}）`);
  }
  return text.replace(re, replacement);
}

function copyTree(srcDir, dstDir, shouldSkipFile) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(srcPath, dstPath, shouldSkipFile);
    } else if (entry.isFile()) {
      if (shouldSkipFile && shouldSkipFile(entry.name, srcPath)) continue;
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function buildTaoyuan(targetName) {
  const outDir = path.join(DIST, targetName);
  fs.rmSync(outDir, { recursive: true, force: true });
  copyTree(SRC, outDir, (name) => /^kcg-.*\.js$/i.test(name));

  // 移除 options.html 中所有 <script src="kcg-*.js"></script> 整行（kcg-file-classes.js、kcg-savedir.js、kcg-options.js…）
  const optHtmlPath = path.join(outDir, 'options.html');
  const optHtml = fs.readFileSync(optHtmlPath, 'utf8')
    .replace(/^[ \t]*<script\s+src=["']kcg-[\w.-]+\.js["']\s*><\/script>[ \t]*\r?\n?/gim, '');
  fs.writeFileSync(optHtmlPath, optHtml, 'utf8');

  // 清理 manifest.json 中高雄網域的 host_permissions 與 content_scripts
  const mfPath = path.join(outDir, 'manifest.json');
  const mf = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
  mf.host_permissions = (mf.host_permissions || []).filter((h) => !KCG_DOMAIN_RE.test(h));
  mf.content_scripts = (mf.content_scripts || [])
    .map((cs) => ({
      ...cs,
      matches: (cs.matches || []).filter((m) => !KCG_DOMAIN_RE.test(m)),
    }))
    .filter((cs) => cs.matches.length > 0);
  fs.writeFileSync(mfPath, JSON.stringify(mf, null, 2) + '\n', 'utf8');
  return outDir;
}

function buildKcgEdition(srcEditionText, opts = {}) {
  const storeMode = !!(opts && opts.store);
  let out = srcEditionText;
  out = replaceRequired(
    out,
    /id:\s*'general',\s*\r?\n\s*label:\s*'桃園各校通用版',/,
    [
      "id: 'kcg',",
      "    county: 'kcg',",
      `    storeEdition: ${storeMode ? 'true' : 'false'},`,
      "    label: '高雄市各校通用版',",
      "    odisHomeUrl: 'https://dmedu.kcg.gov.tw/',",
      "    odisHomeLabel: '🚀 前往高雄市公文系統開工',",
      "    openOdisLabel: '📂 開啟高雄市公文系統查檔號',",
      "    defaultCaseNo: '1',",
    ].join('\n    '),
    'id/label'
  );
  out = replaceRequired(
    out,
    /convertHost:\s*'tw\.edu\.smes\.gw_convert'/,
    "convertHost: 'tw.edu.smes.gw_convert_kcg'",
    'convertHost'
  );
  out = replaceRequired(
    out,
    /classes:\s*\[\s*\r?\n[\s\S]*?\]\s*,/,
    [
      'classes: [',
      "        { cls: '1499', name: '其他', caseNo: '1' },",
      "        { cls: '1402', name: '資訊教育活動', caseNo: '1' },",
      '      ],',
    ].join('\n'),
    'chiefPreset.classes'
  );
  out = replaceRequired(
    out,
    /(?:\/\/|\*)\s*版本設定（桃園各校通用版）[^\r\n]*/,
    '* 版本設定（高雄市各校通用版）——預設完全乾淨、不含特定學校網址與真實人名。',
    'header comment'
  );
  return out;
}

const KCG_RELEASE = path.join(__dirname, 'kcg-release.json');
const KCG_ZIP_BASE = 'kaohsiung-gongwen-autofill';
const KCG_EXT_DIR = '擴充功能（安裝時選這個資料夾）';
const KCG_GUIDE_NAME = '【先看我】安裝說明.html';
const KCG_GUIDE_SRC = path.join(ROOT, 'docs', 'kcg', 'install-guide.html');
const KCG_LICENSE_SRC = path.join(ROOT, 'LICENSE'); // MIT 授權聲明：散布時要附上

// 高雄版版本號：原專案版本＋高雄修改次數。Chrome 的 version 只能是數字，所以另存 version_name 給人看。
//   version      1.9.81.1       （Chrome 比對新舊用）
//   version_name 1.9.81-kcg.1   （擴充功能頁、設定頁顯示）
function kcgVersion(upstreamVersion, strict) {
  const rel = JSON.parse(fs.readFileSync(KCG_RELEASE, 'utf8'));
  if (rel.upstreamVersion !== upstreamVersion) {
    const msg = `scripts/kcg-release.json 的 upstreamVersion（${rel.upstreamVersion}）跟 extension/manifest.json 的版本（${upstreamVersion}）不同：合併原專案新版本後，請把 upstreamVersion 改成 ${upstreamVersion}、kcgRevision 改回 1`;
    if (strict) throw new Error(msg);
    console.warn(`⚠ ${msg}（這次先標成開發版）`);
    return { version: `${upstreamVersion}.0`, name: `${upstreamVersion}-kcg.dev`, key: rel.publicKey };
  }
  const rev = Number(rel.kcgRevision);
  if (!Number.isInteger(rev) || rev < 1 || rev > 65535) throw new Error('scripts/kcg-release.json 的 kcgRevision 要是 1 以上的整數');
  return { version: `${upstreamVersion}.${rev}`, name: `${upstreamVersion}-kcg.${rev}`, key: rel.publicKey };
}

// 安裝說明：把 docs/kcg/install-guide.html 引用的本機圖片換成內嵌，壓縮檔裡只要一個 html 檔
function buildKcgGuide(versionName) {
  if (!fs.existsSync(KCG_GUIDE_SRC)) throw new Error('找不到 docs/kcg/install-guide.html');
  const dir = path.dirname(KCG_GUIDE_SRC);
  let html = fs.readFileSync(KCG_GUIDE_SRC, 'utf8');
  html = html.replace(/(<img\b[^>]*\bsrc=")([^"]+\.png)(")/gi, (m, a, src, b) => {
    if (/^[a-z]+:/i.test(src)) return m;
    const file = path.join(dir, src);
    if (!fs.existsSync(file)) throw new Error(`安裝說明的圖片不存在：${src}`);
    return a + 'data:image/png;base64,' + fs.readFileSync(file).toString('base64') + b;
  });
  return html.replace(/\{\{VERSION\}\}/g, versionName);
}

// 已發布的版本不能再打包：同一個版本號只能對應一份內容
function assertNotPublished(versionName, tags) {
  if (tags.includes(`v${versionName}`)) {
    throw new Error(`v${versionName} 已經發布過，不能重新打包。請在新分支修改，發布前把 scripts/kcg-release.json 的 kcgRevision 加 1`);
  }
}

// 本機與 GitHub（origin）上的 tag 都查；連不上 GitHub 時只查本機
function publishedTags() {
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, stdio: 'pipe', encoding: 'utf8', timeout: 20000 });
  let out = '';
  try { out += git('tag', '-l'); } catch (e) { /* 不是 git 資料夾 */ }
  try { out += '\n' + git('ls-remote', '--tags', 'origin'); } catch (e) { console.warn('⚠ 連不上 GitHub，只用本機的 tag 檢查版本是否發布過'); }
  return out.split(/\r?\n/).map((l) => l.replace(/^.*refs\/tags\//, '').replace(/\^\{\}$/, '').trim()).filter(Boolean);
}

// 發布後：dist/kcg 換成剛發布的版本（從帶版號的壓縮檔解出來，內容和 Release 上的一樣）
function promoteKcgLatest(versionName, tags) {
  if (!tags.includes(`v${versionName}`)) {
    throw new Error(`v${versionName} 還沒發布，不能放進 dist/kcg（dist/kcg 只放已發布的最新版）`);
  }
  const zipPath = path.join(DIST, `${KCG_ZIP_BASE}-v${versionName}.zip`);
  if (!fs.existsSync(zipPath)) throw new Error(`找不到 ${path.relative(ROOT, zipPath)}，請先從 Release 下載這個檔案放進 dist/`);
  const latestDir = path.join(DIST, 'kcg');
  const stage = path.join(DIST, 'kcg-latest-tmp');
  fs.rmSync(stage, { recursive: true, force: true });
  const pyCode = [
    'import os, sys, zipfile',
    'src, dst, mark = sys.argv[1:4]',
    'with zipfile.ZipFile(src) as zf:',
    '    for info in zf.infolist():',
    '        if info.is_dir() or mark not in info.filename: continue',
    '        rel = info.filename.split(mark, 1)[1]',
    '        assert rel and ".." not in rel.split("/") and not rel.startswith("/"), rel',
    '        out = os.path.join(dst, *rel.split("/"))',
    '        os.makedirs(os.path.dirname(out), exist_ok=True)',
    '        with open(out, "wb") as f: f.write(zf.read(info))',
  ].join('\n');
  execFileSync('python', ['-I', '-c', pyCode, zipPath, stage, `${KCG_EXT_DIR}/`], { stdio: 'pipe', encoding: 'utf8' });
  const mf = JSON.parse(fs.readFileSync(path.join(stage, 'manifest.json'), 'utf8'));
  if (mf.version_name !== versionName) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw new Error(`壓縮檔裡的版本是 ${mf.version_name}，不是 ${versionName}`);
  }
  fs.rmSync(latestDir, { recursive: true, force: true });
  fs.renameSync(stage, latestDir);
  // 開發時用的同版本資料夾，內容一樣就收掉（不一樣就留著提醒）
  const devDir = path.join(DIST, `kcg-v${versionName}`);
  if (fs.existsSync(devDir)) {
    const list = (dir) => {
      const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.relative(dir, path.join(d, e.name))]));
      return walk(dir).sort();
    };
    const a = list(latestDir);
    const b = list(devDir);
    const same = a.length === b.length && a.every((f, i) => f === b[i] && fs.readFileSync(path.join(latestDir, f)).equals(fs.readFileSync(path.join(devDir, f))));
    if (same) fs.rmSync(devDir, { recursive: true, force: true });
    else console.warn(`⚠ ${path.relative(ROOT, devDir)} 和發布的內容不一樣，先留著，請自己確認`);
  }
  return latestDir;
}

function packKcgZips(outDir) {
  const mf = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
  if (!/-kcg\.\d+$/.test(mf.version_name || '')) throw new Error(`版本號不是正式版（${mf.version_name}），不能打包發布`);
  const stage = path.join(DIST, 'kcg-guide');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  const guidePath = path.join(stage, KCG_GUIDE_NAME);
  fs.writeFileSync(guidePath, buildKcgGuide(mf.version_name), 'utf8');
  if (!fs.existsSync(KCG_LICENSE_SRC) || !/MIT License/.test(fs.readFileSync(KCG_LICENSE_SRC, 'utf8'))) throw new Error('找不到專案的 MIT 授權聲明 LICENSE');
  const out = [];
  for (const top of [KCG_ZIP_BASE, `${KCG_ZIP_BASE}-v${mf.version_name}`]) {
    const zipPath = path.join(DIST, `${top}.zip`);
    fs.rmSync(zipPath, { force: true });
    const pyCode = [
      'import os, sys, zipfile',
      'src, guide, dst, top, extdir, guidename, lic = sys.argv[1:8]',
      'with zipfile.ZipFile(dst, "w", compression=zipfile.ZIP_DEFLATED) as zf:',
      '    zf.write(guide, top + "/" + guidename)',
      '    zf.write(lic, top + "/LICENSE")',
      '    for root, _, files in os.walk(src):',
      '        for fn in sorted(files):',
      '            fp = os.path.join(root, fn)',
      '            arc = os.path.relpath(fp, src).replace(os.sep, "/")',
      '            zf.write(fp, top + "/" + extdir + "/" + arc)',
      'with zipfile.ZipFile(dst, "r") as zf:',
      '    names = zf.namelist()',
      '    assert all(n.startswith(top + "/") for n in names), "everything must be inside the top folder"',
      '    assert top + "/" + extdir + "/manifest.json" in names, "missing manifest.json"',
      '    assert top + "/LICENSE" in names and b"MIT License" in zf.read(top + "/LICENSE"), "missing LICENSE"',
      '    assert all("\\\\" not in n for n in names), "backslash in zip path"',
      '    assert not any(n.endswith(("/edms.js", ".ps1", ".bat", ".cmd", ".exe")) for n in names), "unexpected file"',
      '    assert not any("/native/" in n for n in names), "converter leaked"',
    ].join('\n');
    execFileSync('python', ['-c', pyCode, outDir, guidePath, zipPath, top, KCG_EXT_DIR, KCG_GUIDE_NAME, KCG_LICENSE_SRC], { stdio: 'pipe', encoding: 'utf8' });
    out.push(zipPath);
  }
  fs.rmSync(stage, { recursive: true, force: true });
  return out;
}

// Chrome 線上應用程式商店專用 ZIP：manifest.json 直接位於 ZIP 根目錄、全 POSIX 正斜線路徑、不含外層資料夾、不夾帶安裝說明與 LICENSE
function packKcgStoreZip(outDir) {
  const mf = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
  if (mf.key) throw new Error('商店版 manifest.json 不可包含 key 欄位');
  if (mf.update_url) throw new Error('商店版 manifest.json 不可包含 update_url 欄位');
  const verTag = mf.version_name || mf.version || 'dev';
  const zipPath = path.join(DIST, `${KCG_ZIP_BASE}-store-v${verTag}.zip`);
  fs.rmSync(zipPath, { force: true });
  const pyCode = [
    'import json, os, sys, zipfile',
    'src, dst = sys.argv[1:3]',
    'with zipfile.ZipFile(dst, "w", compression=zipfile.ZIP_DEFLATED) as zf:',
    '    for root, _, files in os.walk(src):',
    '        for fn in sorted(files):',
    '            fp = os.path.join(root, fn)',
    '            arc = os.path.relpath(fp, src).replace(os.sep, "/")',
    '            assert not arc.startswith("/") and ".." not in arc.split("/"), f"unsafe path: {arc}"',
    '            zf.write(fp, arc)',
    'with zipfile.ZipFile(dst, "r") as zf:',
    '    names = zf.namelist()',
    '    assert "manifest.json" in names, "missing root manifest.json"',
    '    assert all("\\\\" not in n for n in names), "backslash in zip path"',
    '    assert not any(n.endswith((".ps1", ".bat", ".cmd", ".exe", ".sh", ".pem")) for n in names), "forbidden executable/key file"',
    '    assert not any(n == "LICENSE" or n.endswith("安裝說明.html") for n in names), "unexpected guide or LICENSE in store zip"',
    '    assert not any(n.startswith("native/") or "/native/" in n for n in names), "converter leaked"',
    '    assert not any(n in ("edms.js", "edms-main.js", "school-news-fab.js", "nss.js", "kcg-store-notice.js") for n in names), "non-store script leaked"',
    '    mf = json.loads(zf.read("manifest.json").decode("utf-8"))',
    '    assert "key" not in mf, "manifest.json must not contain key"',
    '    assert "update_url" not in mf, "manifest.json must not contain update_url"',
    '    desc = mf.get("description", "")',
    '    assert 1 <= len(desc) <= 132, f"description length invalid: {len(desc)}"',
    '    for n in names:',
    '        if n.endswith(".js") and not n.startswith("vendor/"):',
    '            txt = zf.read(n).decode("utf-8", errors="replace")',
    '            for bad in ("install-converter.ps1", "raw.githubusercontent.com", "ExecutionPolicy Bypass", "store-notice.json"):',
    '                assert bad not in txt, f"forbidden string {bad} in {n}"',
  ].join('\n');
  execFileSync('python', ['-c', pyCode, outDir, zipPath], { stdio: 'pipe', encoding: 'utf8' });
  return zipPath;
}

// 從 manifest 出發找出真的會載入的檔案：內容腳本、背景程式、設定頁，加上頁面的 <script src>／<link href>
// 與程式裡寫死的 'xxx.js' 字串（importScripts、getURL）。回傳 { used, missing }
function kcgReferencedFiles(outDir, mf) {
  const used = new Set();
  const missing = [];
  const queue = [];
  const add = (rel, from) => {
    const r = String(rel || '').replace(/^\.?\//, '').split(/[?#]/)[0];
    if (!r || /^[a-z]+:/i.test(r) || used.has(r)) return;
    if (!fs.existsSync(path.join(outDir, r))) { missing.push(`${from} → ${r}`); return; }
    used.add(r);
    queue.push(r);
  };
  for (const cs of mf.content_scripts || []) for (const f of [...(cs.js || []), ...(cs.css || [])]) add(f, 'manifest.json');
  if (mf.background && mf.background.service_worker) add(mf.background.service_worker, 'manifest.json');
  if (mf.options_ui && mf.options_ui.page) add(mf.options_ui.page, 'manifest.json');
  if (mf.options_page) add(mf.options_page, 'manifest.json');
  if (mf.action && mf.action.default_popup) add(mf.action.default_popup, 'manifest.json');
  for (const w of mf.web_accessible_resources || []) for (const f of w.resources || []) if (!/[*]/.test(f)) add(f, 'manifest.json');
  for (const f of Object.values(mf.icons || {})) add(f, 'manifest.json');
  while (queue.length) {
    const rel = queue.shift();
    const dir = path.posix.dirname(rel);
    const text = /\.(js|html|css)$/i.test(rel) ? fs.readFileSync(path.join(outDir, rel), 'utf8') : '';
    if (/\.html$/i.test(rel)) {
      for (const m of text.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) add(path.posix.join(dir, m[1]), rel);
    }
    if (/\.js$/i.test(rel)) {
      for (const m of text.matchAll(/['"`]([A-Za-z0-9_./-]+\.(?:js|html|css))['"`]/g)) {
        if (fs.existsSync(path.join(outDir, m[1]))) add(m[1], rel);
      }
    }
  }
  return { used, missing };
}

// 每個版本放自己的資料夾，打包新版本不會蓋掉舊版本（測試用的暫存資料夾固定叫 kcg；--store 獨立輸出至 kcg-store）
function kcgOutDir(opts = {}) {
  if (opts && opts.store) return path.join(DIST, 'kcg-store');
  if (process.env.GW_DIST_DIR) return path.join(DIST, 'kcg');
  const { version } = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
  return path.join(DIST, `kcg-v${kcgVersion(version, false).name}`);
}

const KCG_STORE_DESC = '協助高雄市各級學校行政人員簡化公文自動填入、簽辦範本與無障礙校網公告流程，支援批次存查歸檔，全程於瀏覽器本機運行，不接外部 AI，也不讀取自然人憑證 PIN 碼。';

function buildKcg(strictVersion, opts = {}) {
  const storeMode = !!(opts && opts.store);
  const outDir = kcgOutDir({ store: storeMode });
  const skipSet = new Set(['edms.js', 'edms-main.js', 'school-news-fab.js']);
  // Chrome 商店版（--store）完全排除離線版專用「上架換裝通知」腳本，確保零遠端通知請求
  if (storeMode) skipSet.add('kcg-store-notice.js');
  fs.rmSync(outDir, { recursive: true, force: true });
  // Word 轉 PDF 元件（native/）不放進高雄版：要另外安裝 LibreOffice、執行 .bat，一般老師容易混淆
  copyTree(SRC, outDir, (name, srcPath) => skipSet.has(name) || path.relative(SRC, srcPath).split(path.sep)[0] === 'native');
  fs.rmSync(path.join(outDir, 'native'), { recursive: true, force: true });

  // manifest.json：換成高雄版名稱、自然白話簡介，並只保留 kcg.gov.tw 與 kh.edu.tw
  const mfPath = path.join(outDir, 'manifest.json');
  const mf = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
  mf.name = '公文自動填入小幫手（高雄市學校公文系統）';
  mf.description = KCG_STORE_DESC;
  // 版本號與固定 ID（key）：GitHub 手動載入版維持固定 ID；Chrome 商店版（--store）移除 key 與 update_url
  const ver = kcgVersion(mf.version, strictVersion);
  mf.version = ver.version;
  mf.version_name = ver.name;
  if (storeMode) {
    delete mf.key;
    delete mf.update_url;
  } else {
    mf.key = ver.key;
  }
  // 沒有附 Word 轉 PDF 元件，就不要求「與本機程式通訊」權限（最小權限）
  mf.permissions = (mf.permissions || []).filter((p) => p !== 'nativeMessaging');
  mf.host_permissions = (mf.host_permissions || []).filter((h) => KCG_DOMAIN_RE.test(h));
  mf.content_scripts = (mf.content_scripts || [])
    .map((cs) => ({
      ...cs,
      matches: (cs.matches || []).filter((m) => KCG_DOMAIN_RE.test(m)),
      ...(storeMode && Array.isArray(cs.js) ? { js: cs.js.filter((f) => f !== 'kcg-store-notice.js') } : {}),
    }))
    .filter((cs) => cs.matches.length > 0);
  fs.writeFileSync(mfPath, JSON.stringify(mf, null, 2) + '\n', 'utf8');

  if (storeMode) {
    const optHtmlPath = path.join(outDir, 'options.html');
    if (fs.existsSync(optHtmlPath)) {
      const optHtml = fs.readFileSync(optHtmlPath, 'utf8')
        .replace(/^[ \t]*<script\s+src=["']kcg-store-notice\.js["']\s*><\/script>[ \t]*\r?\n?/gim, '');
      fs.writeFileSync(optHtmlPath, optHtml, 'utf8');
    }
  }

  // edition.js：高雄市版設定（--store 注入 storeEdition: true）
  const edPath = path.join(outDir, 'edition.js');
  const kcgEd = buildKcgEdition(fs.readFileSync(edPath, 'utf8'), { store: storeMode });
  fs.writeFileSync(edPath, kcgEd, 'utf8');

  // options.js：高雄版無 Word 轉 PDF 元件，移除桃園版遠端 .ps1 下載安裝指令字串，避免商店靜態安全掃描誤判
  const optJsPath = path.join(outDir, 'options.js');
  if (fs.existsSync(optJsPath)) {
    const optJs = replaceRequired(
      fs.readFileSync(optJsPath, 'utf8'),
      /[ \t]*\/\* @GW_CONVERTER_CMD_START \*\/[\s\S]*?\/\* @GW_CONVERTER_CMD_END \*\/[ \t]*\r?\n?/,
      '',
      'GW_CONVERTER_CMD block in options.js'
    );
    fs.writeFileSync(optJsPath, optJs, 'utf8');
  }

  // 拿掉高雄版用不到的程式（例如只有桃園校網用的 nss.js），並確認每個被引用的檔案都在
  const { used, missing } = kcgReferencedFiles(outDir, mf);
  if (missing.length) throw new Error('高雄版有檔案被引用但不存在：\n  ' + missing.join('\n  '));
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [path.relative(outDir, p).split(path.sep).join('/')];
  });
  for (const rel of walk(outDir)) {
    if (/\.js$/i.test(rel) && !rel.startsWith('vendor/') && !used.has(rel)) fs.rmSync(path.join(outDir, rel));
  }
  for (const rel of walk(outDir)) {
    if (/\.(ps1|bat|cmd|exe|sh)$/i.test(rel) || /(^|\/)native\//.test(rel) || /^(edms|edms-main|school-news-fab|nss)\.js$/.test(rel)) {
      throw new Error(`高雄版不應包含：${rel}`);
    }
    if (/\.js$/i.test(rel) && !rel.startsWith('vendor/')) {
      const content = fs.readFileSync(path.join(outDir, rel), 'utf8');
      const forbiddenStrs = storeMode
        ? ['install-converter.ps1', 'raw.githubusercontent.com', 'ExecutionPolicy Bypass', 'store-notice.json']
        : ['install-converter.ps1', 'raw.githubusercontent.com', 'ExecutionPolicy Bypass'];
      for (const bad of forbiddenStrs) {
        if (content.includes(bad)) throw new Error(`高雄版 ${rel} 不應殘留遠端指令字串：${bad}`);
      }
    }
  }

  return outDir;
}

function main() {
  const args = process.argv.slice(2);
  const wantZip = args.includes('--zip');
  const wantStore = args.includes('--store');
  const wantLatest = args.includes('--latest');
  const targetArgs = args.filter((a) => !a.startsWith('-'));
  const arg = (targetArgs[0] || 'all').toLowerCase();
  const valid = new Set(['tycg', 'public', 'kcg', 'all']);
  if (!valid.has(arg)) {
    console.error(`未知的建置目標：${arg}（可用：tycg, public, kcg, all，可加 --zip 或 --store）`);
    process.exit(1);
  }
  if (wantLatest) {
    if (arg !== 'kcg' || wantZip || wantStore) {
      console.error('--latest 只能這樣用：node scripts/build-county.js kcg --latest');
      process.exit(1);
    }
    const { version } = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
    const name = kcgVersion(version, true).name;
    console.log(`已更新：${path.relative(ROOT, promoteKcgLatest(name, publishedTags()))}（${name}）`);
    return;
  }
  if (wantStore) {
    if (arg !== 'kcg' || wantZip) {
      console.error('--store 只能這樣用：node scripts/build-county.js kcg --store');
      process.exit(1);
    }
    const kcgStoreDir = buildKcg(false, { store: true });
    console.log(`已建置（商店版）：${path.relative(ROOT, kcgStoreDir)}`);
    const storeZip = packKcgStoreZip(kcgStoreDir);
    console.log(`已封裝（商店版 ZIP）：${path.relative(ROOT, storeZip)}`);
    return;
  }
  if (!process.env.GW_DIST_DIR && (arg === 'kcg' || arg === 'all')) {
    const { version } = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
    assertNotPublished(kcgVersion(version, wantZip).name, publishedTags());
  }
  const built = [];
  let kcgDir = null;
  if (arg === 'tycg' || arg === 'all') built.push(buildTaoyuan('tycg'));
  if (arg === 'public' || arg === 'all') built.push(buildTaoyuan('public'));
  if (arg === 'kcg' || arg === 'all') {
    kcgDir = buildKcg(wantZip);
    built.push(kcgDir);
  }
  for (const dir of built) {
    console.log(`已建置：${path.relative(ROOT, dir)}`);
  }
  if (wantZip && kcgDir) {
    for (const zipPath of packKcgZips(kcgDir)) console.log(`已封裝：${path.relative(ROOT, zipPath)}`);
  }
}

if (require.main === module) main();
module.exports = { buildTaoyuan, buildKcg, buildKcgEdition, packKcgZips, packKcgStoreZip, kcgVersion, kcgReferencedFiles, assertNotPublished, promoteKcgLatest };
