/*
 * 縣市版本建置腳本：從 extension/ 共用核心＋各縣市轉接模組打包至 dist/
 *
 * 用法：
 *   node scripts/build-county.js [tycg|public|kcg|all]   （預設 all）
 *
 * 產出：
 *   dist/tycg    桃園市通用版（排除所有 kcg-*.js、移除高雄權限與選項腳本）
 *   dist/public  公開通用版（同 tycg，維持全桃園 *.tyc.edu.tw 相容）
 *   dist/kcg     高雄市各校通用版（排除桃園 edms / school-news-fab、只留高雄網域與版設定）
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'extension');
const DIST = path.join(ROOT, 'dist');

const KCG_DOMAIN_RE = /(?:kcg\.gov\.tw|kh\.edu\.tw)/i;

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

  // 移除 options.html 中的 <script src="kcg-file-classes.js"></script> 整行
  const optHtmlPath = path.join(outDir, 'options.html');
  const optHtml = fs.readFileSync(optHtmlPath, 'utf8')
    .replace(/^[ \t]*<script\s+src=["']kcg-file-classes\.js["']\s*><\/script>[ \t]*\r?\n?/gim, '');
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

function buildKcgEdition(srcEditionText) {
  let out = srcEditionText;
  out = out.replace(
    /id:\s*'general',\s*\r?\n\s*label:\s*'桃園各校通用版',/,
    [
      "id: 'kcg',",
      "    county: 'kcg',",
      "    label: '高雄市各校通用版',",
      "    odisHomeUrl: 'https://dmedu.kcg.gov.tw/',",
      "    odisHomeLabel: '🚀 前往高雄市公文系統開工',",
      "    openOdisLabel: '📂 開啟高雄市公文系統查檔號',",
      "    defaultCaseNo: '1',",
    ].join('\n    ')
  );
  out = out.replace(
    /classes:\s*\[\s*\r?\n[\s\S]*?\]\s*,/,
    [
      'classes: [',
      "        { cls: '1499', name: '其他', caseNo: '1' },",
      "        { cls: '1402', name: '資訊教育活動', caseNo: '1' },",
      '      ],',
    ].join('\n')
  );
  out = out.replace(/\/\/\s*版本設定（桃園各校通用版）[^\r\n]*/, '// 版本設定（高雄市各校通用版）——預設完全乾淨、不含特定學校網址與真實人名。');
  return out;
}

function buildKcg() {
  const outDir = path.join(DIST, 'kcg');
  const skipSet = new Set(['edms.js', 'edms-main.js', 'school-news-fab.js']);
  fs.rmSync(outDir, { recursive: true, force: true });
  copyTree(SRC, outDir, (name) => skipSet.has(name));

  // manifest.json：換成高雄版名稱、說明，並只保留 kcg.gov.tw 與 kh.edu.tw
  const mfPath = path.join(outDir, 'manifest.json');
  const mf = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
  mf.name = '公文自動填入小幫手（高雄市學校公文系統）';
  mf.description = '高雄市第三代公文系統一鍵簽辦、核稿／會辦快速意見、待結案批核檢視與批次逐件存查、待歸檔批次核對、純本機轉寄 Email＋加入 Google 日曆、限辦提醒、SWeb 校網送公告與 Word 自動轉 PDF；零新增權限、不接外部 AI。';
  mf.host_permissions = (mf.host_permissions || []).filter((h) => KCG_DOMAIN_RE.test(h));
  mf.content_scripts = (mf.content_scripts || [])
    .map((cs) => ({
      ...cs,
      matches: (cs.matches || []).filter((m) => KCG_DOMAIN_RE.test(m)),
    }))
    .filter((cs) => cs.matches.length > 0);
  fs.writeFileSync(mfPath, JSON.stringify(mf, null, 2) + '\n', 'utf8');

  // edition.js：高雄市版設定
  const edPath = path.join(outDir, 'edition.js');
  const kcgEd = buildKcgEdition(fs.readFileSync(edPath, 'utf8'));
  fs.writeFileSync(edPath, kcgEd, 'utf8');

  return outDir;
}

function main() {
  const arg = (process.argv[2] || 'all').toLowerCase();
  const valid = new Set(['tycg', 'public', 'kcg', 'all']);
  if (!valid.has(arg)) {
    console.error(`未知的建置目標：${arg}（可用：tycg, public, kcg, all）`);
    process.exit(1);
  }
  const built = [];
  if (arg === 'tycg' || arg === 'all') built.push(buildTaoyuan('tycg'));
  if (arg === 'public' || arg === 'all') built.push(buildTaoyuan('public'));
  if (arg === 'kcg' || arg === 'all') built.push(buildKcg());
  for (const dir of built) {
    console.log(`已建置：${path.relative(ROOT, dir)}`);
  }
}

if (require.main === module) main();
module.exports = { buildTaoyuan, buildKcg, buildKcgEdition };
